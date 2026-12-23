import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from database import engine, get_db
from main import app


@pytest.fixture
def client(monkeypatch):
    if engine.url.host != "test-db" or engine.url.database != "studybuddy_test":
        raise RuntimeError("Запусти тесты через compose.test.yml")

    monkeypatch.setenv("JWT_SECRET", secrets.token_hex(32))

    with engine.connect() as connection:
        transaction = connection.begin()

        def test_db():
            with Session(connection, join_transaction_mode="create_savepoint") as db:
                yield db

        monkeypatch.setitem(app.dependency_overrides, get_db, test_db)

        try:
            with TestClient(app) as test_client:
                yield test_client
        finally:
            transaction.rollback()