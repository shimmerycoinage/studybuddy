# StudyBuddy

StudyBuddy помогает студентам учиться в группах. Участники задают вопросы, обмениваются материалами и планируют встречи. На странице «Мои группы» видны ближайшие занятия и количество участников, отметивших «Приду».

[Сайт](https://studybuddy.localrucloud.ru/) · [Макет](https://claude.ai/artifact/JwHX4vet1xcKqzF3m2RezY) · [Дизайн](https://linear.app/ekaterina-rogozinnikova/document/dizajn-prilozheniya-cc2bd51feaeb) · [Задачи Linear](https://linear.app/ekaterina-rogozinnikova/team/SB/all)

## Что уже работает

- Регистрация, вход и проверка прав по JWT.
- Создание групп, приглашение по коду, передача прав владельца и управление участниками.
- Вопросы, ответы, фильтры и отметка «Решён».
- Загрузка и скачивание материалов группы. Удалять файл может его автор.
- Расписание по группам и планирование встреч. Запись и отмена участия доступны через API.
- Совместный конспект в [демо редактора](frontend/README.md#конспект) с синхронизацией через WebSocket и сохранением в PostgreSQL.
- Локальный план занятия по теме и длительности в разделе «Ассистент».

## Локальный запуск

Понадобятся Docker Compose, Node.js 24 с npm и Python 3 для генерации ключа. Запустите Docker Desktop и откройте PowerShell в корне репозитория.

1. Если в корневом `.env` уже задан `JWT_SECRET`, переходите к следующему шагу. Иначе сгенерируйте ключ и запишите его в этот файл в виде `JWT_SECRET=ваш_ключ`. Не публикуйте файл и сам ключ.

   ```powershell
   python -c 'import secrets; print(secrets.token_hex(32))'
   ```

2. Запустите API и PostgreSQL. При старте бэкенд применит миграции Alembic. Откройте [проверку состояния](http://localhost:8000/health) или [Swagger](http://localhost:8000/docs).

   ```powershell
   docker compose up --build -d backend
   ```

3. Установите зависимости клиента и запустите Vite.

   ```powershell
   cd frontend
   npm ci
   npm run dev -- --port 5173 --strictPort
   ```

4. Откройте [StudyBuddy](http://localhost:5173/). Для проверки создайте аккаунт и группу. [UI-kit](http://localhost:5173/ui) доступен без входа.

Чтобы остановить Vite, нажмите Ctrl+C. Из корня репозитория выполните `docker compose stop`, чтобы остановить API и базу с сохранением данных.

## Проверки

- В каталоге `frontend` выполните `npm run lint` и `npm run build`. [Проверка интерфейса](frontend/README.md).
- Из корня выполните `docker compose -f compose.test.yml up --build --exit-code-from tests`. Тесты pytest используют отдельную базу. [Запуск API, миграции и тесты](backend/README.md).

## Команда и разработка

| Участник | Направление |
| --- | --- |
| Анна Логинова | Фронтенд и бэкенд |
| Дмитрий Подмогаев | Бэкенд |
| Екатерина Рогозинникова | Фронтенд |

Клиент использует Vite, React и Yjs. Сервер работает на FastAPI, SQLAlchemy и PostgreSQL. Описания задач собраны в [плане](docs/REQUIREMENTS.md). Актуальные статусы ведём в Linear.

Изменения в `main` проходят через pull request с минимум одним одобрением коллеги. После слияния сервер автоматически проверяет новую версию и запускает обновление. Подробнее в [правилах работы](CONTRIBUTING.md) и [настройках GitHub](docs/GITHUB_SETUP.md).
