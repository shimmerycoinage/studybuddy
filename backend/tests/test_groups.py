import pytest

def test_groups_without_token(client):
    response = client.get("/groups")

    assert response.status_code == 401

def make_user(client, name):
    login = {
        "email": f"{name}@example.com",
        "password": "StudyBuddy-test-123",
    }

    registered = client.post("/register", json={**login, "name": name})
    assert registered.status_code == 201

    response = client.post("/login", json=login)
    assert response.status_code == 200

    token = response.json()["access_token"]

    return registered.json()["id"], {"Authorization": f"Bearer {token}"}

def join_group(client, name, code):
    user_id, headers = make_user(client, name)

    response = client.post(
        "/groups/join",
        json={"invite_code": code},
        headers=headers,
    )

    assert response.status_code == 201

    return user_id, headers

@pytest.fixture
def group(client):
    owner_id, owner = make_user(client, "anna")

    response = client.post(
        "/groups",
        json={"name": "Алгоритмы"},
        headers=owner,
    )

    assert response.status_code == 201
    data = response.json()

    member_id, member = join_group(client, "boris", data["invite_code"])
    _, outsider = make_user(client, "vera")

    return {
        "url": f"/groups/{data['id']}",
        "code": data["invite_code"],
        "owner_id": owner_id,
        "member_id": member_id,
        "owner": owner,
        "member": member,
        "outsider": outsider,
    }

def get_roles(client, group, headers):
    response = client.get(
        f"{group['url']}/members",
        headers=headers,
    )

    assert response.status_code == 200

    return {row["user_id"]: row["role"] for row in response.json()}

@pytest.mark.parametrize("role", ["owner", "member"])
def test_group_access(client, group, role):
    headers = group[role]

    response = client.get(group["url"], headers=headers)

    assert response.status_code == 200
    assert response.json()["my_role"] == role

    assert get_roles(client, group, headers) == {
        group["owner_id"]: "owner",
        group["member_id"]: "member",
    }

def test_outsider_cannot_read_group(client, group):
    headers = group["outsider"]
    url = group["url"]

    assert client.get(url, headers=headers).status_code == 404

    assert client.get(f"{url}/members", headers=headers).status_code == 404

    response = client.get("/groups", headers=headers)

    assert response.status_code == 200
    assert response.json() == []

@pytest.mark.parametrize(
    "actor, expected_status",
    [
        ("owner", 204),
        ("member", 403),
        ("outsider", 404),
    ],
)
def test_remove_member(client, group, actor, expected_status):
    target_id, target = join_group(client, "oleg", group["code"])

    url = f"{group['url']}/members/{target_id}"

    expected_roles = get_roles(client, group, group["owner"])

    assert expected_roles[target_id] == "member"

    response = client.delete(url, headers=group[actor])

    assert response.status_code == expected_status

    if actor == "owner":
        del expected_roles[target_id]

        assert client.get(group["url"], headers=target).status_code == 404

    assert get_roles(client, group, group["owner"]) == expected_roles

def test_owner_transfers_group_on_exit(client, group):
    url = f"{group['url']}/membership"

    owner = group["owner"]
    member_id = group["member_id"]

    assert client.delete(url, headers=owner).status_code == 409

    params = {"new_owner_id": member_id}

    response = client.delete(
        url,
        headers=owner,
        params=params,
    )

    assert response.status_code == 204

    assert get_roles(client, group, group["member"]) == {
        member_id: "owner"
    }

    assert client.get(group["url"], headers=owner).status_code == 404

@pytest.mark.parametrize(
    "actor, expected_status",
    [
        ("owner", 204),
        ("member", 403),
        ("outsider", 404),
    ],
)
def test_delete_group_permissions(client, group, actor, expected_status):
    response = client.delete(group["url"], headers=group[actor])

    assert response.status_code == expected_status

    if actor == "owner":
        assert client.get(group["url"], headers=group["owner"]).status_code == 404
        assert client.get(group["url"], headers=group["member"]).status_code == 404

        owner_groups = client.get("/groups", headers=group["owner"])
        member_groups = client.get("/groups", headers=group["member"])

        assert owner_groups.status_code == 200
        assert member_groups.status_code == 200
        assert owner_groups.json() == []
        assert member_groups.json() == []

def test_delete_question_by_author_or_owner(client, group):
    created = client.post(
        f"{group['url']}/questions",
        json={"body": "Вопрос для удаления"},
        headers=group["member"],
    )
    assert created.status_code == 201
    question_id = created.json()["id"]

    # The author can delete their own question.
    response = client.delete(
        f"/questions/{question_id}",
        headers=group["member"],
    )
    assert response.status_code == 204

    # The question is no longer visible to group members.
    questions = client.get(
        f"{group['url']}/questions",
        headers=group["owner"],
    )
    assert questions.status_code == 200
    assert all(item["id"] != question_id for item in questions.json())


def test_group_owner_can_moderate_question(client, group):
    created = client.post(
        f"{group['url']}/questions",
        json={"body": "Вопрос участника"},
        headers=group["member"],
    )
    assert created.status_code == 201
    question_id = created.json()["id"]

    assert client.delete(
        f"/questions/{question_id}",
        headers=group["owner"],
    ).status_code == 204


def test_non_author_member_cannot_delete_question(client, group):
    created = client.post(
        f"{group['url']}/questions",
        json={"body": "Вопрос владельца"},
        headers=group["owner"],
    )
    assert created.status_code == 201
    question_id = created.json()["id"]

    assert client.delete(
        f"/questions/{question_id}",
        headers=group["member"],
    ).status_code == 403


def test_delete_note_by_author_or_owner(client, group):
    created = client.post(
        f"{group['url']}/notes",
        json={"title": "Конспект для удаления"},
        headers=group["member"],
    )
    assert created.status_code == 201
    note_id = created.json()["id"]

    assert client.delete(f"/notes/{note_id}", headers=group["member"]).status_code == 204

    notes = client.get(f"{group['url']}/notes", headers=group["owner"])
    assert notes.status_code == 200
    assert all(item["id"] != note_id for item in notes.json())


def test_group_owner_can_moderate_note(client, group):
    created = client.post(
        f"{group['url']}/notes",
        json={"title": "Конспект участника"},
        headers=group["member"],
    )
    assert created.status_code == 201
    note_id = created.json()["id"]

    assert client.delete(f"/notes/{note_id}", headers=group["owner"]).status_code == 204


def test_non_author_member_cannot_delete_note(client, group):
    created = client.post(
        f"{group['url']}/notes",
        json={"title": "Конспект владельца"},
        headers=group["owner"],
    )
    assert created.status_code == 201
    note_id = created.json()["id"]

    assert client.delete(f"/notes/{note_id}", headers=group["member"]).status_code == 403


def test_delete_meeting_by_author_or_owner(client, group):
    created = client.post(
        f"{group['url']}/meetings",
        json={
            "title": "Встреча для удаления",
            "starts_at": "2099-01-01T12:00:00Z",
        },
        headers=group["member"],
    )
    assert created.status_code == 201
    meeting_id = created.json()["id"]

    assert client.delete(
        f"/meetings/{meeting_id}",
        headers=group["member"],
    ).status_code == 204

    meetings = client.get(f"{group['url']}/meetings", headers=group["owner"])
    assert meetings.status_code == 200
    assert all(item["id"] != meeting_id for item in meetings.json())


def test_group_owner_can_moderate_meeting(client, group):
    created = client.post(
        f"{group['url']}/meetings",
        json={
            "title": "Встреча участника",
            "starts_at": "2099-01-01T12:00:00Z",
        },
        headers=group["member"],
    )
    assert created.status_code == 201
    meeting_id = created.json()["id"]

    assert client.delete(
        f"/meetings/{meeting_id}",
        headers=group["owner"],
    ).status_code == 204


def test_non_author_member_cannot_delete_meeting(client, group):
    created = client.post(
        f"{group['url']}/meetings",
        json={
            "title": "Встреча владельца",
            "starts_at": "2099-01-01T12:00:00Z",
        },
        headers=group["owner"],
    )
    assert created.status_code == 201
    meeting_id = created.json()["id"]

    assert client.delete(
        f"/meetings/{meeting_id}",
        headers=group["member"],
    ).status_code == 403



def upload_material_for_test(client, group, actor, filename="study.pdf"):
    response = client.post(
        f"{group['url']}/materials",
        headers=group[actor],
        files={"file": (filename, b"%PDF-1.4\\nStudyBuddy test file\\n", "application/pdf")},
    )
    assert response.status_code == 201
    return response.json()["id"]


def test_material_author_and_group_owner_can_delete(client, group, tmp_path, monkeypatch):
    monkeypatch.setenv("MATERIALS_DIR", str(tmp_path))

    member_material_id = upload_material_for_test(client, group, "member")
    assert client.delete(
        f"/materials/{member_material_id}",
        headers=group["member"],
    ).status_code == 204

    another_member_material_id = upload_material_for_test(client, group, "member", "owner-delete.pdf")
    assert client.delete(
        f"/materials/{another_member_material_id}",
        headers=group["owner"],
    ).status_code == 204

    remaining = client.get(f"{group['url']}/materials", headers=group["member"])
    assert remaining.status_code == 200
    assert all(item["id"] not in {member_material_id, another_member_material_id} for item in remaining.json())


def test_regular_member_cannot_delete_another_members_material(client, group, tmp_path, monkeypatch):
    monkeypatch.setenv("MATERIALS_DIR", str(tmp_path))

    material_id = upload_material_for_test(client, group, "owner")

    response = client.delete(f"/materials/{material_id}", headers=group["member"])
    assert response.status_code == 403

    # The author still has permission after a rejected attempt.
    assert client.delete(f"/materials/{material_id}", headers=group["owner"]).status_code == 204


def test_outsider_cannot_delete_group_material(client, group, tmp_path, monkeypatch):
    monkeypatch.setenv("MATERIALS_DIR", str(tmp_path))

    material_id = upload_material_for_test(client, group, "member")

    response = client.delete(f"/materials/{material_id}", headers=group["outsider"])
    assert response.status_code == 404
