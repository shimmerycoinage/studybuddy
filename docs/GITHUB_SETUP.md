# Настройки GitHub для StudyBuddy

[Репозиторий](https://github.com/shimmerycoinage/studybuddy) использует основную ветку `main`. Для неё действует [правило защиты](https://github.com/shimmerycoinage/studybuddy/rules/30423074) по [SB-2](https://linear.app/ekaterina-rogozinnikova/issue/SB-2/repozitorij-i-pravila-s).

## Как проверить защиту

1. В настройках репозитория откройте **Rules → Rulesets**.
2. Убедитесь, что правило для `refs/heads/main` имеет статус **Active**, требует pull request и минимум одно одобрение.
3. Откройте pull request в `main`. До одобрения другим участником GitHub должен блокировать слияние.

Администратор управляет доступом команды в **Settings → Collaborators**. Каждый приглашённый участник принимает приглашение со своего аккаунта.

В [шаблоне pull request](../.github/pull_request_template.md) укажите номер и ссылку на задачу Linear, изменения и результаты проверки. Для изменений интерфейса приложите скриншот без персональных данных и токенов. [Правила командной работы](../CONTRIBUTING.md).
