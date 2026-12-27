from fastapi import FastAPI, Depends, HTTPException, Query, Response, UploadFile, WebSocket, WebSocketException, WebSocketDisconnect
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt.exceptions import InvalidTokenError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.dialects.postgresql import insert
from database import SessionLocal, engine, get_db
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session, aliased
from schema import (
    TokenResponse,
    UserCreate,
    UserLogin,
    UserRead,
    GroupCreate,
    GroupCreated,
    GroupListItem,
    GroupJoin,
    GroupDetail,
    GroupMemberRead,
    QuestionCreate,
    QuestionRead,
    AnswerCreate,
    AnswerRead,
    MaterialRead,
    MaterialListItem,
    NoteCreate,
    NoteRead,
    MeetingCreate,
    MeetingRead,
    MeetingListItem,
)
from models import (
    Answer,
    Group,
    GroupMembership,
    Material,
    Meeting,
    MeetingAttendee,
    Note,
    Question,
    User,
)
from security import create_access_token, hash_password, read_access_token, verify_password
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
import secrets
from fastapi.middleware.cors import CORSMiddleware
from typing import Literal
import os
from pathlib import Path
from shutil import copyfileobj
from tempfile import NamedTemporaryFile
from starlette.concurrency import run_in_threadpool

from material_files import check_material_file
from note_storage import note_state

app = FastAPI(title="StudyBuddy API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
bearer_scheme = HTTPBearer(auto_error=False)

@app.exception_handler(RequestValidationError)
async def handle_validation_error(request, exc):
    errors = []

    for error in exc.errors():
        errors.append({
            "loc": error["loc"],
            "msg": error["msg"],
            "type": error["type"],
        })

    return JSONResponse(status_code=422, content={"detail": errors})

@app.get("/health")
async def health_check(db: Session = Depends(get_db)):
    """Health check endpoint с проверкой БД"""
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ok"}
    except Exception as e:
        return {"status": "error", "message": str(e)}

@app.get("/")
async def root():
    return {"message": "StudyBuddy API is running"}

@app.post("/register", status_code=201, response_model=UserRead)
def register(data: UserCreate, db: Session = Depends(get_db)):
    if len(data.password.encode("utf-8")) > 72:
        raise HTTPException(
            status_code=422,
            detail="Пароль должен занимать не более 72 байт в UTF-8",
        )
    hashed = hash_password(data.password)

    user = User(
        name=data.name,
        email=data.email,
        password_hash=hashed,
    )

    db.add(user)

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if (
            exc.orig.pgcode == "23505"
            and exc.orig.diag.constraint_name == "ix_users_email"
        ):
            raise HTTPException(
                status_code=409,
                detail="Этот email уже зарегистрирован",
            ) from exc
        raise

    db.refresh(user)
    return {"id": user.id, "name": user.name, "email": user.email}

@app.post("/login", response_model=TokenResponse)
def login(data: UserLogin, db: Session = Depends(get_db)):
    query = select(User).where(User.email == data.email)
    user = db.execute(query).scalar_one_or_none()

    if user is None or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Неверный email или пароль")

    access_token = create_access_token(user.id)
    return {"access_token": access_token, "token_type": "bearer"}
def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    unauthorized = HTTPException(
        status_code=401,
        detail="Требуется действительный токен",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if credentials is None:
        raise unauthorized

    try:
        user_id = read_access_token(credentials.credentials)
    except (InvalidTokenError, ValueError) as exc:
        raise unauthorized from exc

    user = db.get(User, user_id)
    if user is None:
        raise unauthorized

    return user


@app.get("/me", response_model=UserRead)
def me(user: User = Depends(get_current_user)):
    return {"id": user.id, "name": user.name, "email": user.email}

@app.post("/groups", response_model=GroupCreated, status_code=201)
def create_group(
    data: GroupCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = Group(
        name=data.name,
        description=data.description,
        invite_code=secrets.token_urlsafe(12),
    )

    try:
        db.add(group)
        db.flush()

        owner = GroupMembership(
            group_id=group.id,
            user_id=user.id,
            role="owner",
        )
        db.add(owner)

        result = GroupCreated(
            id=group.id,
            name=group.name,
            description=group.description,
            invite_code=group.invite_code,
            member_count=1,
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if exc.orig.diag.constraint_name == "groups_invite_code_key":
            raise HTTPException(
                status_code=503,
                detail="Не удалось подобрать код приглашения. Повтори создание группы.",
            ) from exc
        raise

    return result

@app.get("/groups", response_model=list[GroupListItem])
def list_my_groups(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    my_group_ids = select(GroupMembership.group_id).where(
        GroupMembership.user_id == user.id
    )
    my_membership = aliased(GroupMembership)

    query = (
        select(
            Group.id,
            Group.name,
            Group.description,
            func.count(GroupMembership.user_id).label("member_count"),
            my_membership.role.label("my_role"),
        )
        .join(GroupMembership, GroupMembership.group_id == Group.id)
        .join(my_membership, my_membership.group_id == Group.id)
        .where(
            Group.id.in_(my_group_ids),
            my_membership.user_id == user.id,
        )
        .group_by(
            Group.id,
            Group.name,
            Group.description,
            my_membership.role,
        )
        .order_by(Group.id)
    )

    return db.execute(query).mappings().all()

@app.post("/groups/join", status_code=201)
def join_group(
    data: GroupJoin,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    group_query = select(Group.id).where(Group.invite_code == data.invite_code)
    group_id = db.execute(group_query).scalar_one_or_none()

    if group_id is None:
        raise HTTPException(status_code=404, detail="Группа с таким кодом не найдена")

    join_query = (
        insert(GroupMembership)
        .values(group_id=group_id, user_id=user.id, role="member")
        .on_conflict_do_nothing(index_elements=["group_id", "user_id"])
        .returning(GroupMembership.group_id)
    )
    joined_group_id = db.execute(join_query).scalar_one_or_none()

    if joined_group_id is None:
        raise HTTPException(status_code=409, detail="Ты уже состоишь в этой группе")

    db.commit()
    return {"group_id": joined_group_id}

@app.get("/groups/{group_id}", response_model=GroupDetail)
def get_group_detail(
    group_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    my_membership = aliased(GroupMembership)

    query = (
        select(
            Group.id,
            Group.name,
            Group.description,
            Group.invite_code,
            func.count(GroupMembership.user_id).label("member_count"),
            my_membership.role.label("my_role"),
        )
        .select_from(Group)
        .join(GroupMembership, GroupMembership.group_id == Group.id)
        .join(my_membership, my_membership.group_id == Group.id)
        .where(Group.id == group_id, my_membership.user_id == user.id)
        .group_by(
            Group.id,
            Group.name,
            Group.description,
            Group.invite_code,
            my_membership.role,
        )
    )

    group = db.execute(query).mappings().one_or_none()
    if group is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    return group

@app.get("/groups/{group_id}/members", response_model=list[GroupMemberRead])
def list_group_members(
    group_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    my_membership = aliased(GroupMembership)

    query = (
        select(
            GroupMembership.user_id,
            User.name,
            GroupMembership.role,
        )
        .select_from(GroupMembership)
        .join(User, User.id == GroupMembership.user_id)
        .join(
            my_membership,
            my_membership.group_id == GroupMembership.group_id,
        )
        .where(
            GroupMembership.group_id == group_id,
            my_membership.user_id == user.id,
        )
        .order_by(
            (GroupMembership.role == "owner").desc(),
            User.name,
            GroupMembership.user_id,
        )
    )

    members = db.execute(query).mappings().all()

    if not members:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    return members

@app.delete("/groups/{group_id}/membership", status_code=204, response_class=Response)
def leave_group(
    group_id: int,
    new_owner_id: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = db.get(Group, group_id, with_for_update=True)
    membership = db.get(GroupMembership, (group_id, user.id))

    if group is None or membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    if membership.role == "owner":
        if new_owner_id is None:
            raise HTTPException(
                status_code=409,
                detail="Чтобы выйти, выбери нового владельца из участников группы",
            )

        successor = db.get(GroupMembership, (group_id, new_owner_id))
        if successor is None or successor.role != "member":
            raise HTTPException(
                status_code=422,
                detail="Выбери другого участника этой группы",
            )

        successor.role = "owner"

    elif new_owner_id is not None:
        raise HTTPException(
            status_code=403,
            detail="Только владелец может передать права",
        )

    db.delete(membership)
    db.commit()
    return Response(status_code=204)

@app.delete("/groups/{group_id}/members/{user_id}", status_code=204, response_class=Response)
def remove_group_member(
    group_id: int,
    user_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = db.get(Group, group_id, with_for_update=True)
    my_membership = db.get(GroupMembership, (group_id, user.id))

    if group is None or my_membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    if my_membership.role != "owner":
        raise HTTPException(status_code=403, detail="Только владелец может удалять участников")

    if user_id == user.id:
        raise HTTPException(status_code=409, detail="Для выхода передай права новому владельцу")

    target = db.get(GroupMembership, (group_id, user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="Участник не найден в группе")

    db.delete(target)
    db.commit()
    return Response(status_code=204)

@app.delete("/groups/{group_id}", status_code=204, response_class=Response)
def delete_group(
    group_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = db.get(Group, group_id, with_for_update=True)
    membership = db.get(GroupMembership, (group_id, user.id))

    if group is None or membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    if membership.role != "owner":
        raise HTTPException(
            status_code=403,
            detail="Только владелец может удалить группу",
        )

    materials = db.scalars(
        select(Material).where(Material.group_id == group_id)
    ).all()

    if materials:
        materials_dir = os.environ.get("MATERIALS_DIR")
        if not materials_dir:
            raise HTTPException(
                status_code=503,
                detail="Хранилище материалов недоступно. Повтори удаление позже.",
            )

        try:
            storage_dir = Path(materials_dir).resolve(strict=True)
        except OSError as error:
            raise HTTPException(
                status_code=503,
                detail="Хранилище материалов недоступно. Повтори удаление позже.",
            ) from error

        for material in materials:
            storage_key = material.storage_key
            if not storage_key or Path(storage_key).name != storage_key:
                raise HTTPException(
                    status_code=500,
                    detail="Некорректное имя файла в хранилище",
                )

            stored_path = (storage_dir / storage_key).resolve()
            if stored_path.parent != storage_dir:
                raise HTTPException(
                    status_code=500,
                    detail="Некорректный путь файла в хранилище",
                )
            material.delete_pending = True

        # Сначала фиксируем состояние удаления. Если хранилище временно
        # недоступно, запрос можно безопасно повторить.
        db.commit()

        for material in materials:
            try:
                (storage_dir / material.storage_key).resolve().unlink(missing_ok=True)
            except OSError as error:
                raise HTTPException(
                    status_code=503,
                    detail="Не удалось удалить файлы группы. Повтори удаление позже.",
                ) from error

    question_ids = select(Question.id).where(Question.group_id == group_id)
    meeting_ids = select(Meeting.id).where(Meeting.group_id == group_id)

    db.execute(delete(Answer).where(Answer.question_id.in_(question_ids)))
    db.execute(delete(Question).where(Question.group_id == group_id))
    db.execute(delete(Material).where(Material.group_id == group_id))
    db.execute(delete(Note).where(Note.group_id == group_id))
    db.execute(
        delete(MeetingAttendee).where(MeetingAttendee.meeting_id.in_(meeting_ids))
    )
    db.execute(delete(Meeting).where(Meeting.group_id == group_id))
    db.execute(delete(GroupMembership).where(GroupMembership.group_id == group_id))
    db.delete(group)
    db.commit()

    return Response(status_code=204)


@app.post("/groups/{group_id}/questions", status_code=201, response_model=QuestionRead)
def create_question(
    group_id: int,
    data: QuestionCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = db.get(Group, group_id, with_for_update=True)
    membership = db.get(GroupMembership, (group_id, user.id))

    if group is None or membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    question = Question(
        group_id=group_id,
        author_id=user.id,
        body=data.body,
    )

    db.add(question)
    db.commit()
    db.refresh(question)
    return question

@app.get("/groups/{group_id}/questions", response_model=list[QuestionRead])
def list_group_questions(
    group_id: int,
    status: Literal["all", "unanswered", "resolved"] = "all",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = db.get(GroupMembership, (group_id, user.id))
    if membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    query = select(Question).where(Question.group_id == group_id)

    if status == "unanswered":
        has_answer = (
            select(Answer.id)
            .where(Answer.question_id == Question.id)
            .exists()
        )
        query = query.where(~has_answer)
    elif status == "resolved":
        query = query.where(Question.is_resolved.is_(True))

    offset = (page - 1) * page_size
    query = (
        query.order_by(Question.created_at.desc(), Question.id.desc())
        .offset(offset)
        .limit(page_size)
    )

    return db.scalars(query).all()

def get_accessible_question_id(question_id: int, user_id: int, db: Session, *, for_update: bool = False) -> int:
    query = (
        select(Question.id)
        .join(GroupMembership, GroupMembership.group_id == Question.group_id)
        .where(Question.id == question_id, GroupMembership.user_id == user_id)
        .with_for_update(read=not for_update)
    )
    target_question_id = db.scalar(query)

    if target_question_id is None:
        raise HTTPException(status_code=404, detail="Вопрос не найден")

    return target_question_id

@app.delete("/questions/{question_id}", status_code=204, response_class=Response)
def delete_question(
    question_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    question = db.scalar(
        select(Question).where(Question.id == question_id).with_for_update()
    )
    if question is None:
        raise HTTPException(status_code=404, detail="Вопрос не найден")

    membership = db.get(GroupMembership, (question.group_id, user.id))
    if membership is None:
        raise HTTPException(status_code=404, detail="Вопрос не найден")

    if question.author_id != user.id and membership.role != "owner":
        raise HTTPException(
            status_code=403,
            detail="Удалить вопрос может только автор или владелец группы",
        )

    db.execute(delete(Answer).where(Answer.question_id == question_id))
    db.delete(question)
    db.commit()
    return Response(status_code=204)


@app.post("/questions/{question_id}/answers", status_code=201, response_model=AnswerRead)
def create_answer(
    question_id: int,
    data: AnswerCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target_question_id = get_accessible_question_id(question_id, user.id, db)

    answer = Answer(
        question_id=target_question_id,
        author_id=user.id,
        body=data.body,
    )
    db.add(answer)
    db.flush()

    result = AnswerRead(
        id=answer.id,
        question_id=answer.question_id,
        body=answer.body,
        author_id=answer.author_id,
        author_name=user.name,
        created_at=answer.created_at,
    )
    db.commit()
    return result

@app.get("/questions/{question_id}/answers", response_model=list[AnswerRead])
def list_question_answers(
    question_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target_question_id = get_accessible_question_id(question_id, user.id, db)

    query = (
        select(
            Answer.id,
            Answer.question_id,
            Answer.body,
            Answer.author_id,
            User.name.label("author_name"),
            Answer.created_at,
        )
        .select_from(Answer)
        .join(User, User.id == Answer.author_id)
        .where(Answer.question_id == target_question_id)
        .order_by(Answer.created_at.asc(), Answer.id.asc())
    )

    return db.execute(query).mappings().all()

@app.patch("/questions/{question_id}/resolve", response_model=QuestionRead)
def resolve_question(
    question_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target_question_id = get_accessible_question_id(
        question_id, user.id, db, for_update=True
    )
    question = db.get(Question, target_question_id)

    if question.author_id != user.id:
        raise HTTPException(
            status_code=403,
            detail="Только автор вопроса может отметить его решённым",
        )

    question.is_resolved = True
    db.commit()
    db.refresh(question)
    return question

@app.post("/groups/{group_id}/materials", status_code=201, response_model=MaterialRead)
def upload_material(
    group_id: int,
    file: UploadFile,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = db.get(Group, group_id, with_for_update={"read": True})
    membership = db.get(GroupMembership, (group_id, user.id))
    if group is None or membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    original_name, size = check_material_file(file)

    stored_file = NamedTemporaryFile(dir=os.environ["MATERIALS_DIR"], delete=False)
    stored_path = Path(stored_file.name)

    try:
        with stored_file:
            copyfileobj(file.file, stored_file)

        material = Material(
            group_id=group_id,
            author_id=user.id,
            original_name=original_name,
            storage_key=stored_path.name,
            size_bytes=size,
        )
        db.add(material)
        db.flush()
        result = MaterialRead.model_validate(material)
        db.commit()
    except Exception:
        db.rollback()
        stored_path.unlink(missing_ok=True)
        raise

    return result

@app.get("/groups/{group_id}/materials", response_model=list[MaterialListItem])
def list_group_materials(
    group_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = db.get(GroupMembership, (group_id, user.id), with_for_update={"read": True})
    if membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    query = (
        select(
            Material.id,
            Material.group_id,
            Material.author_id,
            Material.original_name,
            Material.size_bytes,
            Material.created_at,
            User.name.label("author_name"),
        )
        .select_from(Material)
        .join(User, User.id == Material.author_id)
        .where(Material.group_id == group_id, Material.delete_pending.is_(False))
        .order_by(Material.created_at.desc(), Material.id.desc())
    )
    return db.execute(query).mappings().all()

@app.get(
    "/materials/{material_id}/download",
    response_class=FileResponse,
    responses={
        200: {
            "content": {
                "application/octet-stream": {
                    "schema": {"type": "string", "format": "binary"}
                }
            }
        }
    },
)
def download_material(
    material_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = (
        select(Material)
        .join(GroupMembership, GroupMembership.group_id == Material.group_id)
        .where(
            Material.id == material_id,
            GroupMembership.user_id == user.id,
            Material.delete_pending.is_(False),
        )
    )
    material = db.scalar(query)

    if material is None:
        raise HTTPException(status_code=404, detail="Материал не найден")

    materials_dir = Path(os.environ["MATERIALS_DIR"]).resolve()
    stored_path = (materials_dir / material.storage_key).resolve()

    if stored_path.parent != materials_dir or not stored_path.is_file():
        raise HTTPException(status_code=404, detail="Файл не найден")

    return FileResponse(
        path=stored_path,
        filename=material.original_name,
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, no-store"},
    )

@app.delete("/materials/{material_id}", status_code=204, response_class=Response)
def delete_material(
    material_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = (
        select(Material)
        .join(GroupMembership, GroupMembership.group_id == Material.group_id)
        .where(Material.id == material_id, GroupMembership.user_id == user.id)
        .with_for_update()
    )
    material = db.scalar(query)

    if material is None:
        raise HTTPException(status_code=404, detail="Материал не найден")

    membership = db.get(GroupMembership, (material.group_id, user.id))
    if material.author_id != user.id and membership.role != "owner":
        raise HTTPException(
            status_code=403,
            detail="Удалить материал может только автор или владелец группы",
        )

    material.delete_pending = True
    db.commit()

    with db.begin():
        material = db.scalar(
            select(Material).where(Material.id == material_id).with_for_update()
        )
        if material is not None:
            key = material.storage_key
            if not key or Path(key).name != key or key in {".", ".."}:
                raise HTTPException(status_code=500, detail="Некорректное имя файла в хранилище")

            try:
                directory = Path(os.environ["MATERIALS_DIR"]).resolve(strict=True)
                (directory / key).unlink(missing_ok=True)
            except OSError as error:
                raise HTTPException(
                    status_code=503,
                    detail="Хранилище недоступно. Повтори удаление позже",
                ) from error

            db.delete(material)

    return Response(status_code=204)

@app.post("/groups/{group_id}/notes", status_code=201, response_model=NoteRead)
def create_note(
    group_id: int,
    data: NoteCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = db.get(Group, group_id, with_for_update={"read": True})
    membership = db.get(GroupMembership, (group_id, user.id))

    if group is None or membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    note = Note(
        group_id=group_id,
        author_id=user.id,
        title=data.title,
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return note

@app.get("/groups/{group_id}/notes", response_model=list[NoteRead])
def list_group_notes(
    group_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = db.get(GroupMembership, (group_id, user.id), with_for_update={"read": True})
    if membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    query = (
        select(Note.id, Note.group_id, Note.author_id, Note.title, Note.created_at)
        .where(Note.group_id == group_id)
        .order_by(Note.created_at.desc(), Note.id.desc())
    )
    return db.execute(query).mappings().all()

@app.delete("/notes/{note_id}", status_code=204, response_class=Response)
def delete_note(
    note_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    note = db.scalar(
        select(Note).where(Note.id == note_id).with_for_update()
    )
    if note is None:
        raise HTTPException(status_code=404, detail="Конспект не найден")

    membership = db.get(GroupMembership, (note.group_id, user.id))
    if membership is None:
        raise HTTPException(status_code=404, detail="Конспект не найден")

    if note.author_id != user.id and membership.role != "owner":
        raise HTTPException(
            status_code=403,
            detail="Удалить конспект может только автор или владелец группы",
        )

    db.delete(note)
    db.commit()
    return Response(status_code=204)


NOTE_PROTOCOL = "studybuddy-notes-v1"


def require_note_member(websocket: WebSocket, note_id: int) -> int:
    protocols = websocket.scope["subprotocols"]
    if len(protocols) != 2 or protocols[0] != NOTE_PROTOCOL:
        raise WebSocketException(code=1008)

    try:
        user_id = read_access_token(protocols[1])
    except (InvalidTokenError, ValueError):
        raise WebSocketException(code=1008)

    query = (
        select(Note.id)
        .join(GroupMembership, GroupMembership.group_id == Note.group_id)
        .where(Note.id == note_id, GroupMembership.user_id == user_id)
    )
    with SessionLocal() as db:
        if db.scalar(query) is None:
            raise WebSocketException(code=1008)

    return user_id

note_clients: dict[int, set[WebSocket]] = {}


async def broadcast_note(note_id: int, sender: WebSocket, message: str | bytes):
    for peer in tuple(note_clients.get(note_id, ())):
        if peer is sender:
            continue

        try:
            await run_in_threadpool(require_note_member, peer, note_id)
        except WebSocketException:
            continue

        try:
            if isinstance(message, bytes):
                await peer.send_bytes(message)
            else:
                await peer.send_text(message)
        except (WebSocketDisconnect, OSError, RuntimeError):
            continue


@app.websocket("/ws/notes/{note_id}")
async def note_socket(
    websocket: WebSocket,
    note_id: int,
    user_id: int = Depends(require_note_member),
):
    await websocket.accept(subprotocol=NOTE_PROTOCOL)
    peers = note_clients.setdefault(note_id, set())
    peers.add(websocket)

    try:
        await websocket.send_json({"type": "ready", "note_id": note_id, "user_id": user_id})

        while True:
            event = await websocket.receive()

            if event["type"] == "websocket.disconnect":
                return

            if event.get("text") == "ping":
                await websocket.send_text("pong")
                continue

            await run_in_threadpool(require_note_member, websocket, note_id)

            if event.get("text") == "sync":
                state = await run_in_threadpool(note_state, note_id, user_id)
                if state is not None:
                    await websocket.send_bytes(state)
                await websocket.send_json({"type": "synced"})

            elif event.get("bytes") is not None:
                update = event["bytes"]
                await run_in_threadpool(note_state, note_id, user_id, update)
                await broadcast_note(note_id, websocket, update)
                await websocket.send_json({"type": "saved"})

            else:
                await websocket.close(code=1003)
                return
    except (WebSocketDisconnect, OSError):
        pass
    finally:
        peers.discard(websocket)
        if not peers:
            note_clients.pop(note_id, None)

@app.post("/groups/{group_id}/meetings", status_code=201, response_model=MeetingRead)
def create_meeting(
    group_id: int,
    data: MeetingCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    group = db.get(Group, group_id, with_for_update={"read": True})
    membership = db.get(GroupMembership, (group_id, user.id))

    if group is None or membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    meeting = Meeting(
        group_id=group_id,
        author_id=user.id,
        title=data.title,
        starts_at=data.starts_at,
    )

    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    return meeting


def meeting_list_query():
    return (
        select(
            Meeting.id,
            Meeting.group_id,
            Meeting.author_id,
            Meeting.title,
            Meeting.starts_at,
            Meeting.created_at,
            func.count(GroupMembership.user_id).label("attendee_count"),
        )
        .select_from(Meeting)
        .outerjoin(MeetingAttendee, MeetingAttendee.meeting_id == Meeting.id)
        .outerjoin(
            GroupMembership,
            (GroupMembership.group_id == Meeting.group_id)
            & (GroupMembership.user_id == MeetingAttendee.user_id),
        )
        .group_by(Meeting.id)
        .order_by(Meeting.starts_at, Meeting.id)
    )


@app.get("/groups/{group_id}/meetings", response_model=list[MeetingListItem])
def list_group_meetings(
    group_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = db.get(
        GroupMembership,
        (group_id, user.id),
        with_for_update={"read": True},
    )

    if membership is None:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    query = meeting_list_query().where(Meeting.group_id == group_id)
    return db.execute(query).mappings().all()
def get_accessible_meeting_id(meeting_id: int, user_id: int, db: Session) -> int:
    query = (
        select(Meeting.id)
        .join(GroupMembership, GroupMembership.group_id == Meeting.group_id)
        .where(
            Meeting.id == meeting_id,
            GroupMembership.user_id == user_id,
        )
        .with_for_update(read=True)
    )

    target_meeting_id = db.scalar(query)

    if target_meeting_id is None:
        raise HTTPException(status_code=404, detail="Встреча не найдена")

    return target_meeting_id


@app.post("/meetings/{meeting_id}/attendees", status_code=201)
def attend_meeting(
    meeting_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    target_meeting_id = get_accessible_meeting_id(meeting_id, user.id, db)

    attend_query = (
        insert(MeetingAttendee)
        .values(meeting_id=target_meeting_id, user_id=user.id)
        .on_conflict_do_nothing(index_elements=["meeting_id", "user_id"])
        .returning(MeetingAttendee.meeting_id)
    )

    attended_meeting_id = db.scalar(attend_query)

    if attended_meeting_id is None:
        raise HTTPException(
            status_code=409,
            detail="Ты уже отметил, что придёшь на встречу",
        )

    db.commit()
    return {"meeting_id": attended_meeting_id}


@app.get("/me/meetings/upcoming", response_model=list[MeetingListItem])
def list_upcoming_meetings(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    my_group_ids = select(GroupMembership.group_id).where(
        GroupMembership.user_id == user.id
    )

    query = meeting_list_query().where(
        Meeting.group_id.in_(my_group_ids),
        Meeting.starts_at > func.now(),
    )

    return db.execute(query).mappings().all()

@app.delete("/meetings/{meeting_id}/attendees", status_code=204, response_class=Response)
def cancel_attendance(
    meeting_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target_meeting_id = get_accessible_meeting_id(meeting_id, user.id, db)

    delete_query = delete(MeetingAttendee).where(
        MeetingAttendee.meeting_id == target_meeting_id,
        MeetingAttendee.user_id == user.id,
    )

    db.execute(delete_query)
    db.commit()

    return Response(status_code=204)


@app.delete("/meetings/{meeting_id}", status_code=204, response_class=Response)
def delete_meeting(
    meeting_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = db.scalar(
        select(Meeting).where(Meeting.id == meeting_id).with_for_update()
    )
    if meeting is None:
        raise HTTPException(status_code=404, detail="Встреча не найдена")

    membership = db.get(GroupMembership, (meeting.group_id, user.id))
    if membership is None:
        raise HTTPException(status_code=404, detail="Встреча не найдена")

    if meeting.author_id != user.id and membership.role != "owner":
        raise HTTPException(
            status_code=403,
            detail="Удалить встречу может только её автор или владелец группы",
        )

    db.execute(
        delete(MeetingAttendee).where(MeetingAttendee.meeting_id == meeting_id)
    )
    db.delete(meeting)
    db.commit()
    return Response(status_code=204)
