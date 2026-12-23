function formatQuestionDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Дата не указана';
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

export function createQuestionItem(question, { answerCount = null, currentUser = null } = {}) {
  const variant = question.is_resolved ? 'resolved' : answerCount === 0 ? 'unanswered' : answerCount > 0 ? 'answered' : 'standard';
  const card = document.createElement('article');
  card.className = `question-item question-item--${variant}`;

  const meta = document.createElement('div');
  meta.className = 'question-item__meta';
  const author = document.createElement('span');
  author.className = 'question-item__author';
  author.textContent = currentUser?.id === question.author_id && currentUser?.name
    ? currentUser.name
    : `Автор #${question.author_id}`;
  const date = document.createElement('time');
  date.className = 'question-item__date';
  date.dateTime = question.created_at;
  date.textContent = formatQuestionDate(question.created_at);
  meta.append(author, date);

  const body = document.createElement('h3');
  body.className = 'question-item__title';
  const link = document.createElement('a');
  link.className = 'question-item__link';
  link.href = `/src/pages/question.html?group_id=${encodeURIComponent(question.group_id)}&id=${encodeURIComponent(question.id)}`;
  link.textContent = question.body;
  body.append(link);

  const footer = document.createElement('div');
  footer.className = 'question-item__footer';
  const badge = document.createElement('span');
  badge.className = 'question-item__badge';
  if (variant === 'resolved') badge.textContent = 'Решён';
  else if (variant === 'unanswered') badge.textContent = 'Без ответа';
  else if (variant === 'answered') badge.textContent = `Ответов: ${answerCount}`;
  else badge.textContent = 'Открыт';
  footer.append(badge);

  card.append(meta, body, footer);
  return card;
}
