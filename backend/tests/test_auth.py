USER = {
    "name": "Дима",
    "email": "dima@example.com",
    "password": "StudyBuddy-test-123",
}

LOGIN = {
    "email": USER["email"],
    "password": USER["password"],
}

def register_user(client):
    response = client.post("/register", json=USER)
    assert response.status_code == 201
    return response.json()

def test_me_without_token(client):
    response = client.get("/me")

    assert response.status_code == 401
    assert response.headers["WWW-Authenticate"] == "Bearer"

def test_me_with_invalid_token(client):
    headers = {"Authorization": "Bearer invalid-token"}
    response = client.get("/me", headers=headers)

    assert response.status_code == 401

def test_register(client):
    user = register_user(client)

    assert user["id"] > 0
    assert user["name"] == USER["name"]
    assert user["email"] == USER["email"]
    assert set(user) == {"id", "name", "email"}

def test_register_duplicate_email(client):
    register_user(client)

    response = client.post("/register", json=USER)

    assert response.status_code == 409

def test_register_short_password(client):
    data = {**USER, "password": "123"}

    response = client.post("/register", json=data)

    assert response.status_code == 422

def test_login_and_me(client):
    user = register_user(client)

    response = client.post("/login", json=LOGIN)
    assert response.status_code == 200

    token = response.json()
    assert token["token_type"] == "bearer"

    headers = {"Authorization": f"Bearer {token['access_token']}"}

    profile = client.get("/me", headers=headers)
    assert profile.status_code == 200
    assert profile.json() == user

def test_login_wrong_password(client):
    register_user(client)

    data = {**LOGIN, "password": "wrong-password"}

    response = client.post("/login", json=data)

    assert response.status_code == 401

def test_login_unknown_user(client):
    response = client.post("/login", json=LOGIN)

    assert response.status_code == 401