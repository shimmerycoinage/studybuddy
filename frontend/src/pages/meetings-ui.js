import {
    createMeeting,
    getGroupMeetings,
    getUpcomingMeetings,
    deleteMeeting,
} from '../utils/meetings-api.js';
import { getCurrentUser, getMyGroups } from '../api/groups-api.js';

let initialized = false;

export function initializeMeetings() {
    if (initialized) return;

    const meetingsSection = document.getElementById('meetings-section');
    const meetingsStatus = document.getElementById('meetings-status');
    const meetingsList = document.getElementById('meetings-list');
    const createButton = document.getElementById('create-meeting-button');

    const dialog = document.getElementById('meeting-dialog');
    const form = document.getElementById('meeting-form');
    const titleInput = document.getElementById('meeting-title');
    const groupSelect = document.getElementById('meeting-group');
    const startInput = document.getElementById('meeting-start');
    const formError = document.getElementById('meeting-form-error');

    const upcomingEmpty = document.getElementById('meetings-empty');
    const nextMeetingsContainer = document.getElementById('next-meetings');

    const nextMeetingCard = document.getElementById('next-meeting');
    const nextMeetingTitle = document.getElementById('next-meeting-title');
    const nextMeetingDate = document.getElementById('next-meeting-date');
    const nextMeetingCountdown = document.getElementById('next-meeting-countdown');
    const joinNextMeetingButton = document.getElementById('join-next-meeting');

    const meetingRoom = document.getElementById('meeting-room');
    const meetingRoomTitle = document.getElementById('meeting-room-title');
    const meetingRoomStatus = document.getElementById('meeting-room-status');
    const jitsiContainer = document.getElementById('jitsi-container');
    const closeMeetingRoomButton = document.getElementById('close-meeting-room');
    const deleteCurrentMeetingButton = document.getElementById('delete-current-meeting');

    if (
        !meetingsSection ||
        !meetingsStatus ||
        !meetingsList ||
        !createButton ||
        !dialog ||
        !form ||
        !groupSelect ||
        !startInput ||
        !formError ||
        !meetingRoom ||
        !meetingRoomTitle ||
        !meetingRoomStatus ||
        !jitsiContainer
    ) {
        console.error('Не удалось инициализировать страницу встреч: отсутствуют необходимые элементы HTML.');
        return;
    }

    initialized = true;

    let groups = [];
    let currentUser = null;
    let activeMeetingId = null;
    let activeMeeting = null;
    let jitsiApi = null;
    let jitsiApiPromise = null;
    let nextMeetingTimer = null;
    let joinButtonsTimer = null;
    let roomRequestSequence = 0;
    let selectedNextMeeting = null;

    const upcomingList = document.createElement('div');
    upcomingList.className = 'meetings-upcoming-list';

    if (nextMeetingsContainer) {
        nextMeetingsContainer.append(upcomingList);
    }

    function getTimestamp(value) {
        const timestamp = new Date(value).getTime();
        return Number.isFinite(timestamp) ? timestamp : null;
    }

    function formatDate(value) {
        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return 'Дата не указана';
        }

        return new Intl.DateTimeFormat('ru-RU', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }).format(date);
    }

    function localDateTimeValue(date) {
        const localDate = new Date(
            date.getTime() - date.getTimezoneOffset() * 60_000,
        );

        return localDate.toISOString().slice(0, 16);
    }

    function showStatus(message, { error = false, retry = false } = {}) {
        meetingsStatus.replaceChildren();
        meetingsStatus.hidden = false;
        meetingsStatus.className = `meetings-status${error ? ' meetings-status--error' : ''}`;
        meetingsStatus.setAttribute('aria-busy', 'false');

        const text = document.createElement('p');
        text.textContent = message;
        meetingsStatus.append(text);

        if (retry) {
            const button = document.createElement('button');
            button.className = 'groups-secondary-button';
            button.type = 'button';
            button.textContent = 'Повторить';
            button.addEventListener('click', loadMeetings);
            meetingsStatus.append(button);
        }

        meetingsList.hidden = true;
    }

    function loadJitsiApi() {
        if (window.JitsiMeetExternalAPI) {
            return Promise.resolve(window.JitsiMeetExternalAPI);
        }

        if (!jitsiApiPromise) {
            jitsiApiPromise = new Promise((resolve, reject) => {
                const script = document.createElement('script');

                script.src = 'https://meet.jit.si/external_api.js';
                script.async = true;

                script.onload = () => {
                    if (window.JitsiMeetExternalAPI) {
                        resolve(window.JitsiMeetExternalAPI);
                    } else {
                        reject(new Error('Не удалось загрузить API Jitsi.'));
                    }
                };

                script.onerror = () => {
                    reject(new Error('Не удалось подключиться к Jitsi Meet.'));
                };

                document.head.append(script);
            }).catch((error) => {
                jitsiApiPromise = null;
                throw error;
            });
        }

        return jitsiApiPromise;
    }

    function closeMeetingRoom() {
        roomRequestSequence += 1;
        activeMeetingId = null;
        activeMeeting = null;
        if (deleteCurrentMeetingButton) deleteCurrentMeetingButton.hidden = true;

        if (jitsiApi) {
            jitsiApi.dispose();
            jitsiApi = null;
        }

        meetingRoom.hidden = true;
        meetingRoomStatus.hidden = true;
        meetingRoomStatus.textContent = '';
        jitsiContainer.replaceChildren();
    }

    async function openMeetingRoom(meeting) {
        const startsAt = getTimestamp(meeting.starts_at);

        if (startsAt === null) {
            meetingRoom.hidden = false;
            meetingRoomStatus.textContent = 'Не удалось определить время начала встречи.';
            meetingRoomStatus.hidden = false;
            return;
        }

        const allowedFrom = startsAt - 15 * 60 * 1000;

        if (Date.now() < allowedFrom) {
            meetingRoom.hidden = false;
            meetingRoomStatus.textContent =
                'Подключение станет доступно за 15 минут до начала встречи.';
            meetingRoomStatus.hidden = false;
            return;
        }

        closeMeetingRoom();

        const requestSequence = roomRequestSequence;
        activeMeetingId = meeting.id;
        activeMeeting = meeting;
        const groupInfo = groups.find((entry) => Number(entry.id) === Number(meeting.group_id));
        if (deleteCurrentMeetingButton) {
            deleteCurrentMeetingButton.hidden =
                currentUser?.id !== meeting.author_id && groupInfo?.my_role !== 'owner';
        }

        meetingRoom.hidden = false;
        meetingRoomTitle.textContent = meeting.title;
        meetingRoomStatus.textContent = 'Подключаем видеокомнату…';
        meetingRoomStatus.hidden = false;
        jitsiContainer.replaceChildren();

        try {
            const JitsiMeetExternalAPI = await loadJitsiApi();

            if (requestSequence !== roomRequestSequence) return;

            const roomName =
                `studybuddy-group-${meeting.group_id}-meeting-${meeting.id}`;

            const api = new JitsiMeetExternalAPI('meet.jit.si', {
                roomName,
                width: '100%',
                height: '520px',
                parentNode: jitsiContainer,
                lang: 'ru',
                configOverwrite: {
                    prejoinPageEnabled: true,
                },
            });

            jitsiApi = api;

            api.addListener('videoConferenceJoined', () => {
                if (jitsiApi === api) {
                    meetingRoomStatus.textContent = 'Вы подключились к встрече.';
                }
            });

            api.addListener('errorOccurred', (error) => {
                if (jitsiApi === api && error.isFatal) {
                    meetingRoomStatus.textContent =
                        'Возникла ошибка видеосоединения. Попробуйте подключиться снова.';
                    meetingRoomStatus.hidden = false;
                }
            });

            api.addListener('readyToClose', () => {
                if (jitsiApi === api) {
                    closeMeetingRoom();
                }
            });

            meetingRoom.scrollIntoView({
                behavior: 'smooth',
                block: 'start',
            });
        } catch (error) {
            if (requestSequence !== roomRequestSequence) return;

            meetingRoomStatus.textContent =
                error.message || 'Не удалось открыть видеокомнату.';
            meetingRoomStatus.hidden = false;
        }
    }

    function updateGroupOptions() {
        groupSelect.replaceChildren();

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Выберите группу';
        groupSelect.append(placeholder);

        groups.forEach((group) => {
            const option = document.createElement('option');
            option.value = String(group.id);
            option.textContent = group.name;
            groupSelect.append(option);
        });

        createButton.disabled = groups.length === 0;
    }

    function updateGroupCardMeetings(meetings) {
        const now = Date.now();

        document.querySelectorAll('[data-meeting-group]').forEach((element) => {
            const groupId = String(element.dataset.meetingGroup);

            const nextMeeting = meetings
                .filter((meeting) => String(meeting.group_id) === groupId)
                .filter((meeting) => {
                    const timestamp = getTimestamp(meeting.starts_at);
                    return timestamp !== null && timestamp > now;
                })
                .sort(
                    (a, b) => new Date(a.starts_at) - new Date(b.starts_at),
                )[0];

            element.textContent = nextMeeting
                ? `Ближайшая встреча: ${formatDate(nextMeeting.starts_at)}`
                : 'Нет запланированных встреч';
        });
    }

    function createMeetingCard(meeting) {
        const card = document.createElement('article');
        card.className = 'meeting-card';

        const top = document.createElement('div');
        top.className = 'meeting-card__topline';

        const content = document.createElement('div');

        const title = document.createElement('h3');
        title.className = 'meeting-card__title';
        title.textContent = meeting.title;

        const date = document.createElement('time');
        date.className = 'meeting-card__date';
        date.dateTime = meeting.starts_at || '';
        date.textContent = formatDate(meeting.starts_at);

        const group = document.createElement('p');
        group.className = 'meeting-card__hint';
        group.textContent = `Группа: ${meeting.group_name || `№${meeting.group_id}`}`;

        content.append(title, date, group);

        const status = document.createElement('span');
        status.className = 'meeting-card__status';

        const startsAt = getTimestamp(meeting.starts_at);

        if (startsAt === null) {
            status.textContent = 'Дата не указана';
        } else if (startsAt <= Date.now()) {
            status.textContent = 'Началась';
        } else {
            status.textContent = 'Запланирована';
        }

        top.append(content, status);

        const attendees = document.createElement('p');
        attendees.className = 'meeting-card__attendees';
        attendees.textContent = `Участников: ${meeting.attendee_count ?? 0}`;

        card.append(top, attendees);

        const groupInfo = groups.find((entry) => Number(entry.id) === Number(meeting.group_id));
        const canDelete =
            currentUser?.id === meeting.author_id || groupInfo?.my_role === 'owner';

        if (canDelete) {
            const deleteButton = document.createElement('button');
            deleteButton.type = 'button';
            deleteButton.className = 'meeting-card__delete content-delete-button';
            deleteButton.textContent = 'Удалить встречу';
            deleteButton.addEventListener('click', () => removeMeeting(meeting, deleteButton));
            card.append(deleteButton);
        }

        if (startsAt !== null) {
            const joinButton = document.createElement('button');

            joinButton.type = 'button';
            joinButton.className = 'meeting-card__join groups-secondary-button';
            joinButton.dataset.startsAt = String(startsAt);
            joinButton.textContent = 'Подключение за 15 минут';

            joinButton.addEventListener('click', () => {
                openMeetingRoom(meeting);
            });

            card.append(joinButton);
        }

        return card;
    }

    async function removeMeeting(meeting, button) {
        if (!window.confirm(`Удалить встречу «${meeting.title}»? Она исчезнет из расписания группы.`)) return;

        button.disabled = true;
        button.textContent = 'Удаляем…';
        try {
            await deleteMeeting(meeting.id);
            if (activeMeetingId === meeting.id) {
                closeMeetingRoom();
            }
            await loadMeetings();
        } catch (error) {
            showStatus(error.message || 'Не удалось удалить встречу.', { error: true, retry: true });
            button.disabled = false;
            button.textContent = 'Удалить встречу';
        }
    }

    function updateMeetingJoinButtons() {
        meetingsList.querySelectorAll('.meeting-card__join').forEach((button) => {
            const startsAt = Number(button.dataset.startsAt);

            const canJoin =
                Number.isFinite(startsAt) &&
                Date.now() >= startsAt - 15 * 60 * 1000;

            button.disabled = !canJoin;
            button.textContent = canJoin
                ? 'Подключиться'
                : 'Подключение за 15 минут';
        });
    }

    function renderMeetings(meetings) {
        meetingsList.replaceChildren();

        const sorted = [...meetings].sort(
            (a, b) => new Date(a.starts_at) - new Date(b.starts_at),
        );

        if (sorted.length === 0) {
            showStatus('Встреч пока нет. Запланируйте первую встречу!');
            return;
        }

        sorted.forEach((meeting) => {
            meetingsList.append(createMeetingCard(meeting));
        });

        meetingsStatus.hidden = true;
        meetingsList.hidden = false;

        updateMeetingJoinButtons();
    }

    function renderUpcomingMeetings(meetings) {
        if (!upcomingEmpty || !nextMeetingsContainer) return;

        upcomingList.replaceChildren();

        const sorted = [...meetings]
            .filter((meeting) => {
                const timestamp = getTimestamp(meeting.starts_at);
                return timestamp !== null && timestamp > Date.now();
            })
            .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))
            .slice(0, 3);

        if (sorted.length === 0) {
            upcomingEmpty.hidden = false;
            upcomingList.hidden = true;
            return;
        }

        upcomingEmpty.hidden = true;
        upcomingList.hidden = false;

        sorted.forEach((meeting) => {
            const item = document.createElement('article');
            item.className = 'meeting-upcoming-item';

            const title = document.createElement('h3');
            title.textContent = meeting.title;

            const date = document.createElement('time');
            date.dateTime = meeting.starts_at || '';
            date.textContent = formatDate(meeting.starts_at);

            const group = document.createElement('p');
            const groupName = groups.find(
                (entry) => Number(entry.id) === Number(meeting.group_id),
            )?.name;

            group.textContent = groupName || `Группа №${meeting.group_id}`;

            item.append(title, date, group);
            upcomingList.append(item);
        });
    }

    function renderNextMeeting(meetings) {
        const now = Date.now();

        if (nextMeetingTimer) {
            clearInterval(nextMeetingTimer);
            nextMeetingTimer = null;
        }

        const upcoming = [...meetings]
            .filter((meeting) => {
                const timestamp = getTimestamp(meeting.starts_at);
                return timestamp !== null && timestamp > now;
            })
            .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));

        if (upcoming.length === 0) {
            nextMeetingCard.hidden = true;
            selectedNextMeeting = null;
            return;
        }

        selectedNextMeeting = upcoming[0];

        const startsAt = new Date(selectedNextMeeting.starts_at);

        nextMeetingTitle.textContent = selectedNextMeeting.title;
        nextMeetingDate.dateTime = selectedNextMeeting.starts_at;
        nextMeetingDate.textContent = formatDate(selectedNextMeeting.starts_at);
        nextMeetingCard.hidden = false;

        function updateCountdown() {
            const remaining = startsAt.getTime() - Date.now();
            const fifteenMinutes = 15 * 60 * 1000;

            joinNextMeetingButton.disabled = remaining > fifteenMinutes;

            if (remaining > fifteenMinutes) {
                const minutes = Math.floor(remaining / 60_000);
                const seconds = Math.floor((remaining % 60_000) / 1000);

                nextMeetingCountdown.textContent =
                    `До начала ${minutes} мин ${seconds} сек. Подключение откроется за 15 минут.`;
            } else if (remaining > 0) {
                const minutes = Math.floor(remaining / 60_000);
                const seconds = Math.floor((remaining % 60_000) / 1000);

                nextMeetingCountdown.textContent =
                    `Можно подключаться! До начала ${minutes} мин ${seconds} сек.`;
            } else {
                nextMeetingCountdown.textContent =
                    'Встреча уже началась. Можно подключиться.';
                joinNextMeetingButton.disabled = false;
            }
        }

        updateCountdown();
        nextMeetingTimer = setInterval(updateCountdown, 1000);
    }

    async function loadMeetings() {
        meetingsStatus.hidden = false;
        meetingsStatus.className = 'meetings-status';
        meetingsStatus.setAttribute('aria-busy', 'true');
        meetingsStatus.textContent = 'Загружаем встречи…';
        meetingsList.hidden = true;

        try {
            const [groupResult, user] = await Promise.all([
                getMyGroups(),
                getCurrentUser().catch(() => null),
            ]);

            currentUser = user;

            if (!Array.isArray(groupResult)) {
                throw new Error('Сервер вернул некорректный список групп.');
            }

            groups = groupResult;
            updateGroupOptions();

            const [groupMeetings, upcomingMeetings] = await Promise.all([
                Promise.all(
                    groups.map(async (group) => {
                        const result = await getGroupMeetings(group.id);

                        if (!Array.isArray(result)) {
                            throw new Error('Сервер вернул некорректный список встреч.');
                        }

                        return result.map((meeting) => ({
                            ...meeting,
                            group_name: group.name,
                        }));
                    }),
                ),
                getUpcomingMeetings(),
            ]);

            if (!Array.isArray(upcomingMeetings)) {
                throw new Error('Сервер вернул некорректный список ближайших встреч.');
            }

            const allMeetings = groupMeetings.flat();

            renderMeetings(allMeetings);
            renderUpcomingMeetings(upcomingMeetings);
            renderNextMeeting(allMeetings);
            updateGroupCardMeetings(allMeetings);
        } catch (error) {
            showStatus(
                error.message || 'Не удалось загрузить встречи.',
                { error: true, retry: true },
            );
        }
    }

    function openCreateDialog() {
        form.reset();
        formError.hidden = true;
        formError.textContent = '';

        if (groups.length === 0) {
            formError.textContent =
                'Сначала создайте учебную группу или вступите в существующую.';
            formError.hidden = false;
            return;
        }

        const start = new Date(Date.now() + 60 * 60 * 1000);
        start.setMinutes(0, 0, 0);

        startInput.min = localDateTimeValue(new Date());
        startInput.value = localDateTimeValue(start);

        groupSelect.value = String(groups[0].id);

        dialog.showModal();
    }

    async function submitMeeting(event) {
        event.preventDefault();

        const title = titleInput.value.trim();
        const groupId = Number(groupSelect.value);
        const startsAt = new Date(startInput.value);

        formError.hidden = true;
        formError.textContent = '';

        if (!title) {
            formError.textContent = 'Введите название встречи.';
            formError.hidden = false;
            titleInput.focus();
            return;
        }

        if (!Number.isSafeInteger(groupId) || groupId < 1) {
            formError.textContent = 'Выберите учебную группу.';
            formError.hidden = false;
            groupSelect.focus();
            return;
        }

        if (
            Number.isNaN(startsAt.getTime()) ||
            startsAt.getTime() <= Date.now()
        ) {
            formError.textContent = 'Выберите дату и время в будущем.';
            formError.hidden = false;
            startInput.focus();
            return;
        }

        const submitButton = form.querySelector('[type="submit"]');

        submitButton.disabled = true;
        submitButton.textContent = 'Создаём…';

        try {
            await createMeeting(groupId, {
                title,
                startsAt: startsAt.toISOString(),
            });

            dialog.close();
            form.reset();

            await loadMeetings();
        } catch (error) {
            formError.textContent =
                error.message || 'Не удалось создать встречу.';
            formError.hidden = false;
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = 'Создать встречу';
        }
    }

    createButton.addEventListener('click', openCreateDialog);

    form.addEventListener('submit', submitMeeting);

    document.getElementById('close-meeting-dialog')
        ?.addEventListener('click', () => dialog.close());

    document.getElementById('cancel-meeting')
        ?.addEventListener('click', () => dialog.close());

    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) {
            dialog.close();
        }
    });

    closeMeetingRoomButton?.addEventListener('click', closeMeetingRoom);
    deleteCurrentMeetingButton?.addEventListener('click', () => {
        if (activeMeeting) removeMeeting(activeMeeting, deleteCurrentMeetingButton);
    });

    joinNextMeetingButton?.addEventListener('click', () => {
        if (selectedNextMeeting) {
            openMeetingRoom(selectedNextMeeting);
        }
    });

    joinButtonsTimer = setInterval(updateMeetingJoinButtons, 1000);

    window.addEventListener('pagehide', () => {
        if (nextMeetingTimer) {
            clearInterval(nextMeetingTimer);
        }

        if (joinButtonsTimer) {
            clearInterval(joinButtonsTimer);
        }

        closeMeetingRoom();
        initialized = false;
    }, { once: true });

    loadMeetings();
}
