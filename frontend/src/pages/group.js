import { setGroupNavigation } from '../utils/group-navigation.js';
import { mountQuestions } from '../components/discussion.jsx';
import { getCurrentUser } from '../api/groups-api.js';
import { isAuthenticated, requireAuth } from '../utils/auth.js';
import { createQuestion, getGroup, getQuestionAnswers, getQuestions } from '../api/questions-api.js';
import { downloadMaterial, getGroupMaterials, uploadGroupMaterial } from '../api/materials-api.js';

document.addEventListener('DOMContentLoaded', () => {
  if (!isAuthenticated()) {
    requireAuth();
    return;
  }

  const groupId = Number(new URLSearchParams(window.location.search).get('id'));
  setGroupNavigation(groupId);
  document.getElementById('group-meetings').href = '/src/pages/groups.html#meetings?group=' + groupId;
  const groupName = document.getElementById('group-name');
  const groupBreadcrumbName = document.getElementById('group-breadcrumb-name');
  const groupDescription = document.getElementById('group-description');
  const groupMembers = document.getElementById('group-members');
  const questionStatus = document.getElementById('question-status');
  const questionList = document.getElementById('question-list');
  const updateQuestions = mountQuestions(questionList);
  const loadMoreButton = document.getElementById('question-load-more');
  const filters = [...document.querySelectorAll('[data-question-status]')];
  const groupTabs = [...document.querySelectorAll('[data-group-tab]')];
  const questionsSection = document.getElementById('questions');
  const materialsSection = document.getElementById('materials');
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

  const pageSize = 20;
  let currentUser = null;
  let currentStatus = 'all';
  let currentPage = 1;
  let hasMore = false;
  let renderedQuestions = [];
  let questionLoadSequence = 0;
  let materialLoadSequence = 0;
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

    const downloadButton = document.createElement('button');
    downloadButton.className = 'groups-secondary-button material-card__download';
    downloadButton.type = 'button';
    downloadButton.textContent = 'Скачать';
    downloadButton.addEventListener('click', () => downloadFile(material, downloadButton));

    card.append(icon, content, downloadButton);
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

  function activateGroupTab() {
    const activeTab = /^#materials(?:-\d+)?$/.test(location.hash) ? 'materials' : 'questions';
    const showMaterials = activeTab === 'materials';
    document.querySelectorAll('.sidebar__item').forEach(item => {
      if (item.hash.split('?')[0] === '#' + activeTab) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    questionsSection.hidden = showMaterials;
    materialsSection.hidden = !showMaterials;
    groupTabs.forEach((tab) => {
      if (tab.dataset.groupTab === activeTab) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    if (showMaterials) loadMaterials();
    else loadQuestions();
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
    loadMoreButton.hidden = true;
    questionStatus.className = 'question-status';
    questionStatus.setAttribute('aria-busy', 'true');
    questionStatus.replaceChildren();
    const message = document.createElement('p');
    message.textContent = 'Загружаем вопросы…';
    questionStatus.append(message);
    questionStatus.hidden = false;
  }

  function renderQuestionList() {
    updateQuestions(renderedQuestions, currentUser);
    questionList.hidden = false;
    questionStatus.hidden = true;
    loadMoreButton.hidden = !hasMore;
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

  async function loadQuestions({ append = false } = {}) {
    const sequence = ++questionLoadSequence;
    const nextPage = append ? currentPage + 1 : 1;
    if (!append) {
      currentPage = 1;
      hasMore = false;
      renderedQuestions = [];
      showQuestionLoading();
    } else {
      loadMoreButton.disabled = true;
      loadMoreButton.textContent = 'Загружаем…';
    }

    try {
      const result = await getQuestions(groupId, { status: currentStatus, page: nextPage, pageSize });
      if (sequence !== questionLoadSequence) return;
      if (!Array.isArray(result)) throw new Error('Сервер вернул некорректный список вопросов.');
      const rows = await addAnswerCounts(result);
      if (sequence !== questionLoadSequence) return;
      const knownIds = new Set(renderedQuestions.map(row => row.question.id));
      renderedQuestions = append ? [...renderedQuestions, ...rows.filter(row => !knownIds.has(row.question.id))] : rows;
      currentPage = nextPage;
      hasMore = result.length === pageSize;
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
      if (append) {
        showQuestionStatus(readableError(error, 'Не удалось загрузить вопросы.'), { error: true, retry: true });
      } else {
        questionList.hidden = true;
        showQuestionStatus(readableError(error, 'Не удалось загрузить вопросы. Проверьте соединение и повторите запрос.'), {
          error: true,
          retry: true,
        });
      }
    } finally {
      if (sequence === questionLoadSequence) {
        loadMoreButton.disabled = false;
        loadMoreButton.textContent = 'Показать ещё';
      }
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

    try {
      const [group, user] = await Promise.all([
        getGroup(groupId),
        getCurrentUser().catch(() => null),
      ]);
      currentUser = user;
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

  loadMoreButton.addEventListener('click', () => loadQuestions({ append: true }));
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
