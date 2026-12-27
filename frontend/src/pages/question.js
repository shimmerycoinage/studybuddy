import { setGroupNavigation } from '../utils/group-navigation.js';
import { mountAnswers } from '../components/discussion.jsx';
import { getCurrentUser } from '../api/groups-api.js';
import { isAuthenticated, requireAuth } from '../utils/auth.js';
import { createAnswer, deleteQuestion, getGroup, getQuestionAnswers, getQuestions, resolveQuestion } from '../api/questions-api.js';

document.addEventListener('DOMContentLoaded', () => {
  if (!isAuthenticated()) {
    requireAuth();
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const groupId = Number(params.get('group_id'));
  setGroupNavigation(groupId);
  const questionId = Number(params.get('id'));
  const status = document.getElementById('question-page-status');
  const detail = document.getElementById('question-detail');
  const answersSection = document.getElementById('answers-section');
  const updateAnswers = mountAnswers(document.getElementById('answers-list'));
  const answerCount = document.getElementById('answer-count');
  const answerForm = document.getElementById('answer-form');
  const answerBody = document.getElementById('answer-body');
  const answerError = document.getElementById('answer-error');
  const answerSubmit = document.getElementById('answer-submit');
  const resolveButton = document.getElementById('resolve-question');
  const deleteButton = document.getElementById('delete-question');
  let question;
  let currentGroup;
  let answers = [];

  function showError(message, retry = true) {
    status.replaceChildren();
    status.className = 'question-page__status question-page__status--error';
    status.setAttribute('aria-busy', 'false');
    const text = document.createElement('p');
    text.textContent = message;
    status.append(text);
    if (retry) {
      const button = document.createElement('button');
      button.className = 'groups-secondary-button';
      button.type = 'button';
      button.textContent = 'Повторить';
      button.addEventListener('click', loadPage);
      status.append(button);
    }
    status.hidden = false;
    detail.hidden = true;
    answersSection.hidden = true;
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Дата не указана' : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' }).format(date);
  }

  function renderAnswers() {
    answerCount.textContent = String(answers.length);
    updateAnswers(answers);
  }

  function renderQuestion(user, group) {
    currentGroup = group;
    document.title = `Вопрос — ${question.body.slice(0, 60)} · StudyBuddy`;
    document.querySelector('.question-detail__title').textContent = question.is_resolved ? 'Решённый вопрос' : 'Вопрос';
    document.getElementById('question-author').textContent = user?.id === question.author_id && user?.name ? user.name : `Автор #${question.author_id}`;
    const date = document.getElementById('question-date');
    date.dateTime = question.created_at;
    date.textContent = formatDate(question.created_at);
    document.getElementById('question-body').textContent = question.body;
    const state = document.getElementById('question-state');
    state.textContent = question.is_resolved ? 'Решён' : 'Открыт';
    state.classList.toggle('question-detail__badge--resolved', question.is_resolved);
    resolveButton.hidden = !user || user.id !== question.author_id || question.is_resolved;
    deleteButton.hidden = !user || (user.id !== question.author_id && group?.my_role !== 'owner');
  }

  async function findQuestion() {
    const pageSize = 100;
    for (let page = 1; page <= 100; page += 1) {
      const batch = await getQuestions(groupId, { status: 'all', page, pageSize });
      if (!Array.isArray(batch)) throw new Error('Сервер вернул некорректный список вопросов.');
      const match = batch.find((item) => item.id === questionId);
      if (match) return match;
      if (batch.length < pageSize) return null;
    }
    return null;
  }

  async function loadPage() {
    if (!Number.isSafeInteger(groupId) || groupId < 1 || !Number.isSafeInteger(questionId) || questionId < 1) {
      showError('В ссылке отсутствует корректный идентификатор вопроса или группы.', false);
      return;
    }
    status.hidden = false;
    status.className = 'question-page__status question-page__status--loading';
    status.setAttribute('aria-busy', 'true');
    status.textContent = 'Загружаем вопрос…';
    detail.hidden = true;
    answersSection.hidden = true;
    try {
      const [group, user] = await Promise.all([getGroup(groupId), getCurrentUser().catch(() => null)]);
      question = await findQuestion();
      if (!question) throw new Error('Вопрос не найден или у вас нет доступа к группе.');
      answers = await getQuestionAnswers(questionId);
      if (!Array.isArray(answers)) throw new Error('Сервер вернул некорректный список ответов.');
      const groupHref = `/src/pages/group.html?id=${encodeURIComponent(groupId)}`;
      document.getElementById('question-group-link').href = groupHref;
      document.getElementById('question-group-link').textContent = group.name;
      document.getElementById('question-back').href = `${groupHref}#questions`;
      renderQuestion(user, group);
      renderAnswers();
      status.hidden = true;
      detail.hidden = false;
      answersSection.hidden = false;
    } catch (error) {
      showError(error?.message || 'Не удалось загрузить вопрос. Проверьте соединение и повторите попытку.');
    }
  }

  answerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = answerBody.value.trim();
    if (!body) {
      answerError.textContent = 'Введите текст ответа.';
      answerError.hidden = false;
      answerBody.focus();
      return;
    }
    answerSubmit.disabled = true;
    answerSubmit.textContent = 'Отправляем…';
    answerError.hidden = true;
    try {
      const created = await createAnswer(questionId, body);
      answers = [...answers, created];
      renderAnswers();
      answerForm.reset();
    } catch (error) {
      answerError.textContent = error?.message || 'Не удалось отправить ответ. Попробуйте ещё раз.';
      answerError.hidden = false;
    } finally {
      answerSubmit.disabled = false;
      answerSubmit.textContent = 'Отправить ответ';
    }
  });

  deleteButton.addEventListener('click', async () => {
    if (!question || !window.confirm('Удалить вопрос вместе со всеми ответами? Это действие нельзя отменить.')) return;

    deleteButton.disabled = true;
    deleteButton.textContent = 'Удаляем…';
    answerError.hidden = true;
    try {
      await deleteQuestion(questionId);
      window.location.replace(`/src/pages/group.html?id=${encodeURIComponent(groupId)}#questions`);
    } catch (error) {
      answerError.textContent = error?.message || 'Не удалось удалить вопрос.';
      answerError.hidden = false;
      deleteButton.disabled = false;
      deleteButton.textContent = 'Удалить вопрос';
    }
  });

  resolveButton.addEventListener('click', async () => {
    resolveButton.disabled = true;
    resolveButton.textContent = 'Сохраняем…';
    answerError.hidden = true;
    try {
      question = await resolveQuestion(questionId);
      renderQuestion(await getCurrentUser().catch(() => null), currentGroup);
    } catch (error) {
      answerError.textContent = error?.message || 'Не удалось изменить статус вопроса.';
      answerError.hidden = false;
    } finally {
      resolveButton.disabled = false;
      resolveButton.textContent = 'Отметить решённым';
    }
  });

  loadPage();
});
