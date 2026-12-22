import { createQuestionItem } from '../components/question-item.js';
import { getCurrentUser } from '../utils/groups-api.js';
import { isAuthenticated, requireAuth } from '../utils/auth.js';
import { createQuestion, getGroup, getQuestionAnswers, getQuestions } from '../utils/questions-api.js';

document.addEventListener('DOMContentLoaded', () => {
  if (!isAuthenticated()) {
    requireAuth();
    return;
  }

  const groupId = Number(new URLSearchParams(window.location.search).get('id'));
  const groupName = document.getElementById('group-name');
  const groupBreadcrumbName = document.getElementById('group-breadcrumb-name');
  const groupDescription = document.getElementById('group-description');
  const groupMembers = document.getElementById('group-members');
  const questionStatus = document.getElementById('question-status');
  const questionList = document.getElementById('question-list');
  const loadMoreButton = document.getElementById('question-load-more');
  const filters = [...document.querySelectorAll('[data-question-status]')];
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
    questionList.replaceChildren();
    renderedQuestions.forEach(({ question, answerCount }) => {
      questionList.append(createQuestionItem(question, { answerCount, currentUser }));
    });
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
      renderedQuestions = append ? [...renderedQuestions, ...rows] : rows;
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
      await loadQuestions();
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
