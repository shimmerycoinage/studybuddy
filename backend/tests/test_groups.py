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
