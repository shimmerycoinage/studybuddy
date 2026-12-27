const API_BASE_URL = 'http://localhost:8000';

async function request(path, options = {}) {
  const token = localStorage.getItem('access_token');
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new Error('Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз.');
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data?.detail === 'string'
      ? data.detail
      : response.status === 422
        ? 'Проверьте текст вопроса и попробуйте ещё раз.'
        : 'Не удалось выполнить запрос. Попробуйте ещё раз.';
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}

export const getGroup = (groupId) => request(`/groups/${encodeURIComponent(groupId)}`);

export const getQuestions = (groupId, { status = 'all', page = 1, pageSize = 20 } = {}) => {
  const query = new URLSearchParams({ status, page: String(page), page_size: String(pageSize) });
  return request(`/groups/${encodeURIComponent(groupId)}/questions?${query}`);
};

export const getQuestionAnswers = (questionId) => request(`/questions/${encodeURIComponent(questionId)}/answers`);

export const createAnswer = (questionId, body) => request(`/questions/${encodeURIComponent(questionId)}/answers`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ body }),
});

export const resolveQuestion = (questionId) => request(`/questions/${encodeURIComponent(questionId)}/resolve`, {
  method: 'PATCH',
});

export const deleteQuestion = (questionId) => request(
  `/questions/${encodeURIComponent(questionId)}`,
  { method: 'DELETE' },
);

export const createQuestion = (groupId, body) => request(`/groups/${encodeURIComponent(groupId)}/questions`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ body }),
});


const QUESTIONS_PAGE_SIZE = 100;

export async function getAllGroupQuestions(groupId, { status = 'all' } = {}) {
  const questions = [];
  let page = 1;

  while (true) {
    const batch = await getQuestions(groupId, {
      status,
      page,
      pageSize: QUESTIONS_PAGE_SIZE,
    });

    if (!Array.isArray(batch)) {
      throw new Error('Сервер вернул некорректный список вопросов.');
    }

    questions.push(...batch);

    if (batch.length < QUESTIONS_PAGE_SIZE) {
      return questions;
    }

    page += 1;
  }
}
