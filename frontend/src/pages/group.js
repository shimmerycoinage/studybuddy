import { setGroupNavigation } from '../utils/group-navigation.js';
import { mountQuestions } from '../components/discussion.jsx';
import { getCurrentUser } from '../api/groups-api.js';
import { isAuthenticated, requireAuth } from '../utils/auth.js';
import { createQuestion, deleteQuestion, getAllGroupQuestions, getGroup, getQuestionAnswers } from '../api/questions-api.js';
import { deleteMaterial, downloadMaterial, getGroupMaterials, uploadGroupMaterial } from '../api/materials-api.js';
import { createNote, deleteNote, getGroupNotes } from '../utils/notes-api.js';
import { getGroupMeetings } from '../utils/meetings-api.js';

document.addEventListener('DOMContentLoaded', () => {
  const isDemoMode =
    new URLSearchParams(window.location.search).get('demo') === '1';

  if (!isAuthenticated() && !isDemoMode) {
    requireAuth();
    return;
  }

  const groupId = Number(new URLSearchParams(window.location.search).get('id'));
  setGroupNavigation(groupId);
  const groupName = document.getElementById('group-name');
  const groupBreadcrumbName = document.getElementById('group-breadcrumb-name');
  const groupDescription = document.getElementById('group-description');
  const groupMembers = document.getElementById('group-members');
  const questionStatus = document.getElementById('question-status');
  const questionList = document.getElementById('question-list');
  const updateQuestions = mountQuestions(questionList);
  const filters = [...document.querySelectorAll('[data-question-status]')];
  const groupTabs = [...document.querySelectorAll('[data-group-tab]')];
  const questionsSection = document.getElementById('questions');
  const materialsSection = document.getElementById('materials');
  const notesSection = document.getElementById('notes');
  const meetingsSection = document.getElementById('meetings');
  const groupMeetingsStatus = document.getElementById('group-meetings-status');
  const groupMeetingsList = document.getElementById('group-meetings-list');
  const notesStatus = document.getElementById('notes-status');
  const notesList = document.getElementById('notes-list');
  const createNoteButton = document.getElementById('create-note-button');
  const materialDropzone = document.getElementById('material-dropzone');
  const materialChooseButton = document.getElementById('material-choose');
  const materialFileInput = document.getElementById('material-file-input');
  const materialProgress = document.getElementById('material-progress');
  const materialUploadStatus = document.getElementById('material-upload-status');
  const materialFeedback = document.getElementById('material-feedback');
  const materialStatus = document.getElementById('material-status');
  const materialList = document.getElementById('material-list');
  const dialog = document.getElementById('question-dialog');
  const form = document.getElementById('question-form');
  const bodyField = document.getElementById('question-body');
  const formError = document.getElementById('question-form-error');
  const submitButton = form.querySelector('[type="submit"]');

  let currentUser = null;
  let currentGroup = null;
  let currentStatus = 'all';
  let renderedQuestions = [];
  let questionLoadSequence = 0;
  let materialLoadSequence = 0;
  let noteLoadSequence = 0;
  let meetingLoadSequence = 0;
  const demoNotesStorageKey = `studybuddy-demo-notes:${groupId}`;

  const defaultDemoNotes = [
    {
      id: 101,
      title: 'Основы программирования',
      created_at: '2026-12-20T12:00:00Z',
    },
    {
      id: 102,
      title: 'Конспект по базам данных',
      created_at: '2026-12-21T14:30:00Z',
    },
    {
      id: 103,
      title: 'Подготовка к экзамену',
      created_at: '2026-12-22T16:00:00Z',
    },
  ];

  let demoNotes;

  try {
    const savedNotes = JSON.parse(
      localStorage.getItem(demoNotesStorageKey) || 'null',
    );

    demoNotes = Array.isArray(savedNotes)
      ? savedNotes
      : [...defaultDemoNotes];
  } catch {
    demoNotes = [...defaultDemoNotes];
  }

  function saveDemoNotes() {
    localStorage.setItem(
      demoNotesStorageKey,
      JSON.stringify(demoNotes),
    );
  }
  let materialUploadInProgress = false;

  const maxMaterialBytes = 10 * 1024 * 1024;
  const allowedMaterialTypes = new Set(['pdf', 'docx', 'pptx', 'png', 'jpg']);

  function materialExtension(name) {
    return name.split('.').pop()?.toLowerCase() || '';
  }

  function materialType(name) {
    const extension = materialExtension(name);
    if (extension === 'pdf') return { label: 'PDF', className: 'pdf' };
    if (extension === 'docx') return { label: 'DOCX', className: 'docx' };
    if (extension === 'pptx') return { label: 'PPTX', className: 'pptx' };
    if (extension === 'png' || extension === 'jpg') return { label: 'IMG', className: 'image' };
    return { label: 'FILE', className: 'file' };
  }

  function formatMaterialSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return 'Размер неизвестен';
    if (bytes < 1024) return `${bytes} Б`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} КБ`;
    return `${(bytes / (1024 * 1024)).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} МБ`;
  }

  function formatMaterialDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Дата не указана'
      : new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  }

  function showMaterialStatus(message, { error = false, retry = false } = {}) {
    materialStatus.replaceChildren();
    materialStatus.hidden = false;
    materialStatus.className = `material-status${error ? ' material-status--error' : ''}`;
    materialStatus.setAttribute('aria-busy', 'false');
    const text = document.createElement('p');
    text.textContent = message;
    materialStatus.append(text);
    if (retry) {
      const button = document.createElement('button');
      button.className = 'groups-secondary-button';
      button.type = 'button';
      button.textContent = 'Повторить';
      button.addEventListener('click', loadMaterials);
      materialStatus.append(button);
    }
  }

  function createMaterialCard(material) {
    const card = document.createElement('article');
    card.className = 'material-card';
    card.id = 'materials-' + material.id;

    const type = materialType(material.original_name);
    const icon = document.createElement('span');
    icon.className = `material-card__icon material-card__icon--${type.className}`;
    icon.setAttribute('aria-label', type.label);
    icon.textContent = type.label;

    const content = document.createElement('div');
    content.className = 'material-card__content';
    const name = document.createElement('h3');
    name.className = 'material-card__name';
    name.textContent = material.original_name;
    const meta = document.createElement('div');
    meta.className = 'material-card__meta';
    const size = document.createElement('span');
    size.textContent = formatMaterialSize(material.size_bytes);
    const author = document.createElement('span');
    author.textContent = material.author_name || `Автор #${material.author_id}`;
    const date = document.createElement('time');
    date.dateTime = material.created_at || '';
    date.textContent = formatMaterialDate(material.created_at);
    meta.append(size, author, date);
    content.append(name, meta);

    const actions = document.createElement('div');
    actions.className = 'material-card__actions';

    const downloadButton = document.createElement('button');
    downloadButton.className = 'groups-secondary-button material-card__download';
    downloadButton.type = 'button';
    downloadButton.textContent = 'Скачать';
    downloadButton.addEventListener('click', () => downloadFile(material, downloadButton));
    actions.append(downloadButton);

    const canDelete = material.author_id === currentUser?.id
      || currentGroup?.my_role === 'owner';

    if (canDelete) {
      const deleteButton = document.createElement('button');
      deleteButton.className = 'material-card__delete content-delete-button';
      deleteButton.type = 'button';
      deleteButton.textContent = 'Удалить';
      deleteButton.setAttribute('aria-label', `Удалить файл «${material.original_name}»`);
      deleteButton.addEventListener('click', () => removeMaterial(material, deleteButton));
      actions.append(deleteButton);
    }

    card.append(icon, content, actions);
    return card;
  }

  async function loadMaterials() {
    const sequence = ++materialLoadSequence;
    materialList.hidden = true;
    materialList.replaceChildren();
    materialStatus.hidden = false;
    materialStatus.className = 'material-status';
    materialStatus.setAttribute('aria-busy', 'true');
    materialStatus.textContent = 'Загружаем материалы…';
    try {
      const result = await getGroupMaterials(groupId);
      if (sequence !== materialLoadSequence) return false;
      if (!Array.isArray(result)) throw new Error('Сервер вернул некорректный список файлов.');
      if (result.length === 0) {
        showMaterialStatus('В этой группе пока нет материалов. Загрузите первый файл.');
      } else {
        result.forEach((material) => materialList.append(createMaterialCard(material)));
        materialStatus.hidden = true;
        materialList.hidden = false;
        if (/^#materials-\d+$/.test(location.hash)) {
          document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
        }
      }
      return true;
    } catch (error) {
      if (sequence !== materialLoadSequence) return false;
      showMaterialStatus(readableError(error, 'Не удалось загрузить список материалов.'), { error: true, retry: true });
      return false;
    }
  }


  function formatNoteDate(value) {
    const date = new Date(value);

    return Number.isNaN(date.getTime())
      ? 'Дата не указана'
      : new Intl.DateTimeFormat('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(date);
  }

  function showNotesStatus(message, { error = false, retry = false } = {}) {
    notesStatus.replaceChildren();
    notesStatus.hidden = false;
    notesStatus.className = `notes-status${error ? ' notes-status--error' : ''}`;
    notesStatus.setAttribute('aria-busy', 'false');

    const text = document.createElement('p');
    text.textContent = message;
    notesStatus.append(text);

    if (retry) {
      const button = document.createElement('button');
      button.className = 'groups-secondary-button';
      button.type = 'button';
      button.textContent = 'Повторить';
      button.addEventListener('click', loadNotes);
      notesStatus.append(button);
    }
  }


  function createNoteCard(note) {
    const card = document.createElement('article');
    card.className = 'note-card';

    const link = document.createElement('a');
    link.className = 'note-card__open';
    const demoParams = isDemoMode
      ? `&demo=1&title=${encodeURIComponent(note.title)}`
      : '';

    link.href = `/src/pages/note-editor.html?group=${encodeURIComponent(groupId)}&note=${encodeURIComponent(note.id)}${demoParams}`;
    link.setAttribute('aria-label', `Открыть конспект: ${note.title}`);

    const title = document.createElement('h3');
    title.className = 'note-card__title';
    title.textContent = note.title;

    const date = document.createElement('time');
    date.className = 'note-card__date';
    date.dateTime = note.created_at || '';
    date.textContent = formatNoteDate(note.created_at);

    link.append(title, date);
    card.append(link);

    const canDelete = isDemoMode
      || note.author_id === currentUser?.id
      || currentGroup?.my_role === 'owner';

    if (canDelete) {
      const deleteButton = document.createElement('button');
      deleteButton.className = 'note-card__delete content-delete-button';
      deleteButton.type = 'button';
      deleteButton.textContent = 'Удалить';
      deleteButton.setAttribute('aria-label', `Удалить конспект «${note.title}»`);
      deleteButton.addEventListener('click', () => removeNote(note, deleteButton));
      card.append(deleteButton);
    }

    return card;
  }


  async function removeNote(note, button) {
    if (!window.confirm(`Удалить конспект «${note.title}»? Все его записи будут удалены без возможности восстановления.`)) return;

    button.disabled = true;
    button.textContent = 'Удаляем…';
    try {
      if (isDemoMode) {
        demoNotes = demoNotes.filter((item) => item.id !== note.id);
        saveDemoNotes();
      } else {
        await deleteNote(note.id);
      }
      await loadNotes();
    } catch (error) {
      showNotesStatus(readableError(error, 'Не удалось удалить конспект.'), { error: true, retry: true });
    } finally {
      button.disabled = false;
      button.textContent = 'Удалить';
    }
  }

  async function loadNotes() {
    const sequence = ++noteLoadSequence;

    notesList.hidden = true;
    notesList.replaceChildren();

    notesStatus.hidden = false;
    notesStatus.className = 'notes-status';
    notesStatus.setAttribute('aria-busy', 'true');
    notesStatus.textContent = 'Загружаем конспекты…';

    try {
      if (isDemoMode) {
        if (demoNotes.length === 0) {
          showNotesStatus('Пока нет конспектов. Создайте первый!');
          return;
        }

        demoNotes.forEach((note) => {
          notesList.append(createNoteCard(note));
        });

        notesStatus.hidden = true;
        notesList.hidden = false;
        return;
      }

      const result = await getGroupNotes(groupId);

      if (sequence !== noteLoadSequence) return;

      if (!Array.isArray(result)) {
        throw new Error('Сервер вернул некорректный список конспектов.');
      }

      if (result.length === 0) {
        showNotesStatus('В этой группе пока нет конспектов. Создайте первый!');
        return;
      }

      result.forEach((note) => {
        notesList.append(createNoteCard(note));
      });

      notesStatus.hidden = true;
      notesList.hidden = false;
    } catch (error) {
      if (sequence !== noteLoadSequence) return;

      showNotesStatus(
        readableError(error, 'Не удалось загрузить список конспектов.'),
        { error: true, retry: true },
      );
    }
  }


  function setMaterialFeedback(message, { error = false } = {}) {
    materialFeedback.textContent = message;
    materialFeedback.classList.toggle('material-feedback--error', error);
    materialFeedback.hidden = !message;
  }

  async function uploadFile(file) {
    if (!file || materialUploadInProgress) return;
    const extension = materialExtension(file.name);
    if (!allowedMaterialTypes.has(extension)) {
      materialUploadStatus.textContent = 'Допустимы файлы PDF, DOCX, PPTX, PNG и JPG.';
      materialUploadStatus.hidden = false;
      return;
    }
    if (file.size > maxMaterialBytes) {
      materialUploadStatus.textContent = 'Размер файла не должен превышать 10 МиБ.';
      materialUploadStatus.hidden = false;
      return;
    }

    materialUploadInProgress = true;
    setMaterialFeedback('');
    materialProgress.value = 0;
    materialProgress.hidden = false;
    materialUploadStatus.textContent = 'Подготавливаем файл…';
    materialUploadStatus.hidden = false;
    materialDropzone.classList.add('material-dropzone--uploading');
    materialChooseButton.disabled = true;
    try {
      await uploadGroupMaterial(groupId, file, (percent) => {
        materialProgress.value = percent;
        materialUploadStatus.textContent = `Загружаем файл… ${percent}%`;
      });
      materialProgress.value = 100;
      materialUploadStatus.textContent = 'Файл загружен. Обновляем список…';
      const loaded = await loadMaterials();
      materialUploadStatus.textContent = loaded ? 'Файл загружен и добавлен в список.' : 'Файл загружен, но список не обновился. Попробуйте обновить список.';
      materialProgress.hidden = true;
    } catch (error) {
      materialUploadStatus.textContent = readableError(error, 'Не удалось загрузить файл. Попробуйте ещё раз.');
      materialProgress.hidden = true;
    } finally {
      materialFileInput.value = '';
      materialDropzone.classList.remove('material-dropzone--uploading');
      materialChooseButton.disabled = false;
      materialUploadInProgress = false;
    }
  }

  async function removeMaterial(material, button) {
    if (!window.confirm(`Удалить файл «${material.original_name}»? Это действие нельзя отменить.`)) return;

    button.disabled = true;
    button.textContent = 'Удаляем…';
    setMaterialFeedback('');

    try {
      await deleteMaterial(material.id);
      await loadMaterials();
    } catch (error) {
      setMaterialFeedback(readableError(error, 'Не удалось удалить файл.'), { error: true });
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = 'Удалить';
      }
    }
  }

  async function downloadFile(material, button) {
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'Скачиваем…';
    setMaterialFeedback('');
    try {
      const blob = await downloadMaterial(material.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = material.original_name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setMaterialFeedback(readableError(error, 'Не удалось скачать файл.'), { error: true });
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  }

  function showGroupMeetingsStatus(message, { error = false, retry = false, busy = false } = {}) {
    groupMeetingsStatus.replaceChildren();
    groupMeetingsStatus.hidden = false;
    groupMeetingsStatus.className = `meetings-status${error ? ' meetings-status--error' : ''}`;
    groupMeetingsStatus.setAttribute('aria-busy', String(busy));

    const text = document.createElement('p');
    text.textContent = message;
    groupMeetingsStatus.append(text);

    if (retry) {
      const button = document.createElement('button');
      button.className = 'groups-secondary-button';
      button.type = 'button';
      button.textContent = 'Повторить';
      button.addEventListener('click', loadGroupMeetings);
      groupMeetingsStatus.append(button);
    }
  }

  function createGroupMeetingCard(meeting) {
    const card = document.createElement('article');
    card.className = 'meeting-card';

    const top = document.createElement('div');
    top.className = 'meeting-card__topline';

    const content = document.createElement('div');
    const title = document.createElement('h3');
    title.className = 'meeting-card__title';
    title.textContent = meeting.title || 'Встреча без названия';

    const date = document.createElement('time');
    date.className = 'meeting-card__date';
    date.dateTime = meeting.starts_at || '';

    const startsAt = meeting.starts_at ? new Date(meeting.starts_at) : null;
    const validDate = startsAt && Number.isFinite(startsAt.getTime());
    date.textContent = validDate
      ? new Intl.DateTimeFormat('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(startsAt)
      : 'Дата и время не указаны';

    content.append(title, date);

    const status = document.createElement('span');
    status.className = 'meeting-card__status';
    status.textContent = !validDate
      ? 'Дата не указана'
      : startsAt.getTime() <= Date.now()
        ? 'Началась'
        : 'Запланирована';

    top.append(content, status);

    const attendees = document.createElement('p');
    attendees.className = 'meeting-card__attendees';
    attendees.textContent = `Участников: ${meeting.attendee_count ?? 0}`;

    card.append(top, attendees);
    return card;
  }

  async function loadGroupMeetings() {
    const sequence = ++meetingLoadSequence;
    groupMeetingsList.replaceChildren();
    groupMeetingsList.hidden = true;
    showGroupMeetingsStatus('Загружаем встречи…', { busy: true });

    try {
      const meetings = isDemoMode ? [] : await getGroupMeetings(groupId);
      if (sequence !== meetingLoadSequence) return;
      if (!Array.isArray(meetings)) {
        throw new Error('Сервер вернул некорректный список встреч.');
      }

      const sorted = [...meetings].sort((a, b) => {
        const aTime = new Date(a.starts_at).getTime();
        const bTime = new Date(b.starts_at).getTime();
        return (Number.isFinite(aTime) ? aTime : Infinity)
          - (Number.isFinite(bTime) ? bTime : Infinity);
      });

      if (sorted.length === 0) {
        showGroupMeetingsStatus('В этой группе пока нет запланированных встреч.');
        return;
      }

      groupMeetingsList.replaceChildren(
        ...sorted.map(createGroupMeetingCard),
      );
      groupMeetingsStatus.hidden = true;
      groupMeetingsList.hidden = false;
    } catch (error) {
      if (sequence !== meetingLoadSequence) return;
      showGroupMeetingsStatus(
        readableError(error, 'Не удалось загрузить встречи этой группы.'),
        { error: true, retry: true },
      );
    }
  }

  function activateGroupTab() {
    const requestedTab = window.location.hash.slice(1);
    const availableTabs = new Set(['questions', 'materials', 'meetings', 'notes']);

    const activeTab = availableTabs.has(requestedTab)
      ? requestedTab
      : 'questions';

    // The sidebar stays on «Мои группы» while switching tabs inside one group.

    questionsSection.hidden = activeTab !== 'questions';
    materialsSection.hidden = activeTab !== 'materials';
    notesSection.hidden = activeTab !== 'notes';
    meetingsSection.hidden = activeTab !== 'meetings';
    groupTabs.forEach((tab) => {
      if (tab.dataset.groupTab === activeTab) {
        tab.setAttribute('aria-current', 'page');
      } else {
        tab.removeAttribute('aria-current');
      }
    });

    if (activeTab === 'materials') {
      loadMaterials();
    } else if (activeTab === 'notes') {
      loadNotes();
    } else if (activeTab === 'meetings') {
      loadGroupMeetings();
    } else {
      loadQuestions();
    }
  }

  function readableError(error, fallback) {
    if (error instanceof TypeError || error?.message === 'Failed to fetch') {
      return 'Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз.';
    }
    return error?.message || fallback;
  }

  function formatMemberCount(count) {
    const lastTwo = count % 100;
    const last = count % 10;
    if (lastTwo >= 11 && lastTwo <= 14) return `${count} участников`;
    if (last === 1) return `${count} участник`;
    if (last >= 2 && last <= 4) return `${count} участника`;
    return `${count} участников`;
  }

  function showQuestionStatus(message, { error = false, retry = false, retryAction = loadQuestions, success = false } = {}) {
    questionStatus.replaceChildren();
    questionStatus.hidden = false;
    questionStatus.className = `question-status${error ? ' question-status--error' : ''}${success ? ' question-status--success' : ''}`;
    questionStatus.setAttribute('aria-busy', 'false');
    const text = document.createElement('p');
    text.textContent = message;
    questionStatus.append(text);
    if (retry) {
      const button = document.createElement('button');
      button.className = 'groups-secondary-button';
      button.type = 'button';
      button.textContent = 'Повторить';
      button.addEventListener('click', retryAction);
      questionStatus.append(button);
    }
  }

  function showQuestionLoading() {
    questionList.hidden = true;
    questionStatus.className = 'question-status';
    questionStatus.setAttribute('aria-busy', 'true');
    questionStatus.replaceChildren();
    const message = document.createElement('p');
    message.textContent = 'Загружаем вопросы…';
    questionStatus.append(message);
    questionStatus.hidden = false;
  }

  async function removeQuestion(question) {
    if (!window.confirm('Удалить этот вопрос вместе со всеми ответами? Это действие нельзя отменить.')) return;

    try {
      await deleteQuestion(question.id);
      await loadQuestions();
    } catch (error) {
      showQuestionStatus(readableError(error, 'Не удалось удалить вопрос.'), { error: true });
    }
  }

  function renderQuestionList() {
    updateQuestions(renderedQuestions, currentUser, {
      groupRole: currentGroup?.my_role,
      onDelete: removeQuestion,
    });
    questionList.hidden = false;
    questionStatus.hidden = true;
  }

  async function addAnswerCounts(questions) {
    return Promise.all(questions.map(async (question) => {
      if (question.is_resolved || currentStatus === 'unanswered') {
        return { question, answerCount: question.is_resolved ? null : 0 };
      }
      try {
        const answers = await getQuestionAnswers(question.id);
        return { question, answerCount: Array.isArray(answers) ? answers.length : null };
      } catch {
        return { question, answerCount: null };
      }
    }));
  }

  async function loadQuestions() {
    const sequence = ++questionLoadSequence;
    renderedQuestions = [];
    showQuestionLoading();

    try {
      const result = await getAllGroupQuestions(groupId, { status: currentStatus });
      if (sequence !== questionLoadSequence) return;
      if (!Array.isArray(result)) {
        throw new Error('Сервер вернул некорректный список вопросов.');
      }

      const rows = await addAnswerCounts(result);
      if (sequence !== questionLoadSequence) return;
      renderedQuestions = rows;

      if (renderedQuestions.length === 0) {
        questionList.hidden = true;
        const emptyMessages = {
          all: 'В этой группе пока нет вопросов. Задайте первый вопрос.',
          unanswered: 'Все вопросы уже получили ответы.',
          resolved: 'Решённых вопросов пока нет.',
        };
        showQuestionStatus(emptyMessages[currentStatus]);
      } else {
        renderQuestionList();
      }
    } catch (error) {
      if (sequence !== questionLoadSequence) return;
      questionList.hidden = true;
      showQuestionStatus(
        readableError(error, 'Не удалось загрузить вопросы. Проверьте соединение и повторите запрос.'),
        { error: true, retry: true },
      );
    }
  }

  async function loadGroup() {
    if (!Number.isSafeInteger(groupId) || groupId < 1) {
      groupName.textContent = 'Группа не найдена';
      groupBreadcrumbName.textContent = 'Группа не найдена';
      groupDescription.textContent = 'В адресе страницы отсутствует корректный идентификатор группы.';
      showQuestionStatus('Откройте страницу группы по ссылке из списка «Мои группы».', { error: true });
      return;
    }

    if (isDemoMode) {
      const demoGroup = {
        name: 'Демо-группа StudyBuddy',
        description: 'Пространство для совместной учёбы и создания конспектов.',
        member_count: 4,
        my_role: 'owner',
      };

      currentUser = {
        id: 1,
        name: 'Демо-пользователь',
      };
      currentGroup = demoGroup;

      groupName.textContent = demoGroup.name;
      groupBreadcrumbName.textContent = demoGroup.name;
      groupDescription.textContent = demoGroup.description;
      groupMembers.textContent = formatMemberCount(demoGroup.member_count);

      document.title = `${demoGroup.name} · StudyBuddy`;

      activateGroupTab();
      return;
    }

    try {
      const [group, user] = await Promise.all([
        getGroup(groupId),
        getCurrentUser().catch(() => null),
      ]);
      currentUser = user;
      currentGroup = group;
      groupName.textContent = group.name;
      groupBreadcrumbName.textContent = group.name;
      groupDescription.textContent = group.description || 'Описание для этой группы пока не добавлено.';
      groupMembers.textContent = formatMemberCount(group.member_count);
      document.title = `${group.name} · StudyBuddy`;
      activateGroupTab();
    } catch (error) {
      groupName.textContent = 'Не удалось открыть группу';
      groupBreadcrumbName.textContent = 'Ошибка загрузки';
      groupDescription.textContent = readableError(error, 'Проверьте соединение и попробуйте снова.');
      groupMembers.hidden = true;
      showQuestionStatus('Не удалось получить данные группы. Обновите страницу и попробуйте ещё раз.', {
        error: true,
        retry: true,
        retryAction: loadGroup,
      });
    }
  }

  filters.forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.questionStatus === currentStatus) return;
      currentStatus = button.dataset.questionStatus;
      filters.forEach((filter) => filter.setAttribute('aria-pressed', String(filter === button)));
      loadQuestions();
    });
  });


  createNoteButton.addEventListener('click', async () => {
    const title = window.prompt('Введите название конспекта:');

    if (title === null) return;

    const trimmedTitle = title.trim();

    if (!trimmedTitle) {
      showNotesStatus('Введите название конспекта.', { error: true });
      return;
    }

    createNoteButton.disabled = true;
    createNoteButton.textContent = 'Создаём…';

    try {
      if (isDemoMode) {
        const nextId =
          Math.max(100, ...demoNotes.map((note) => Number(note.id) || 0)) + 1;

        const newNote = {
          id: nextId,
          title: trimmedTitle,
          created_at: new Date().toISOString(),
        };

        demoNotes.unshift(newNote);
        saveDemoNotes();

        window.location.href =
          `/src/pages/note-editor.html?group=${encodeURIComponent(groupId)}&note=${encodeURIComponent(newNote.id)}&demo=1&title=${encodeURIComponent(newNote.title)}`;

        return;
      }

      const createdNote = await createNote(groupId, trimmedTitle);

      if (!createdNote?.id) {
        throw new Error('Сервер не вернул идентификатор созданного конспекта.');
      }

      window.location.href =
        `/src/pages/note-editor.html?group=${encodeURIComponent(groupId)}&note=${encodeURIComponent(createdNote.id)}`;
    } catch (error) {
      showNotesStatus(
        readableError(error, 'Не удалось создать конспект.'),
        { error: true, retry: true },
      );
    } finally {
      createNoteButton.disabled = false;
      createNoteButton.textContent = 'Создать конспект';
    }
  });

  window.addEventListener('hashchange', activateGroupTab);
  materialChooseButton.addEventListener('click', () => materialFileInput.click());
  materialFileInput.addEventListener('change', () => uploadFile(materialFileInput.files?.[0]));
  materialDropzone.addEventListener('dragenter', (event) => {
    event.preventDefault();
    if (!materialUploadInProgress) materialDropzone.classList.add('material-dropzone--active');
  });
  materialDropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (!materialUploadInProgress) event.dataTransfer.dropEffect = 'copy';
  });
  materialDropzone.addEventListener('dragleave', (event) => {
    if (!materialDropzone.contains(event.relatedTarget)) materialDropzone.classList.remove('material-dropzone--active');
  });
  materialDropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    materialDropzone.classList.remove('material-dropzone--active');
    uploadFile(event.dataTransfer.files?.[0]);
  });
  document.getElementById('ask-question').addEventListener('click', () => {
    form.reset();
    formError.hidden = true;
    formError.textContent = '';
    dialog.showModal();
    bodyField.focus();
  });
  document.getElementById('close-question-dialog').addEventListener('click', () => dialog.close());
  document.getElementById('cancel-question').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = bodyField.value.trim();
    if (!body) {
      formError.textContent = 'Введите текст вопроса.';
      formError.hidden = false;
      bodyField.focus();
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = 'Публикуем…';
    formError.hidden = true;
    try {
      const question = await createQuestion(groupId, body);
      if (currentStatus !== 'resolved') {
        renderedQuestions = [{ question, answerCount: 0 }, ...renderedQuestions];
        renderQuestionList();
      }
      dialog.close();
      form.reset();
      showQuestionStatus('Вопрос опубликован.', { success: true });
    } catch (error) {
      formError.textContent = readableError(error, 'Не удалось опубликовать вопрос. Попробуйте ещё раз.');
      formError.hidden = false;
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = 'Опубликовать вопрос';
    }
  });

  loadGroup();
});
