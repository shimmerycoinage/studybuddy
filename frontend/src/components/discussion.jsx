import { createRoot } from 'react-dom/client';

const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' });

function PublishedAt({ value, className }) {
  const date = new Date(value);
  return <time className={className} dateTime={value}>
    {Number.isNaN(date.getTime()) ? 'Дата не указана' : dateFormat.format(date)}
  </time>;
}

function QuestionItem({ question, answerCount, currentUser, groupRole, onDelete }) {
  const variant = question.is_resolved ? 'resolved' :
    answerCount === 0 ? 'unanswered' : answerCount > 0 ? 'answered' : 'standard';
  const labels = {
    resolved: 'Решён', unanswered: 'Без ответа', answered: 'Ответов: ' + answerCount, standard: 'Открыт',
  };
  const author = currentUser?.id === question.author_id && currentUser?.name;
  const params = new URLSearchParams({ group_id: question.group_id, id: question.id });

  return <article className={'question-item question-item--' + variant}>
    <div className="question-item__meta">
      <span className="question-item__author">{author || 'Автор #' + question.author_id}</span>
      <PublishedAt className="question-item__date" value={question.created_at} />
    </div>
    <h3 className="question-item__title">
      <a className="question-item__link" href={'/src/pages/question.html?' + params}>{question.body}</a>
    </h3>
    <div className="question-item__footer">
      <span className="question-item__badge">{labels[variant]}</span>
      {(currentUser?.id === question.author_id || groupRole === 'owner') && onDelete && (
        <button
          className="question-item__delete content-delete-button"
          type="button"
          onClick={() => onDelete(question)}
          aria-label="Удалить вопрос"
        >
          Удалить
        </button>
      )}
    </div>
  </article>;
}

export function mountQuestions(container) {
  const root = createRoot(container);
  return (items, currentUser, { groupRole, onDelete } = {}) => root.render(items.map(({ question, answerCount }) =>
    <QuestionItem
      key={question.id}
      question={question}
      answerCount={answerCount}
      currentUser={currentUser}
      groupRole={groupRole}
      onDelete={onDelete}
    />
  ));
}

export function mountAnswers(container) {
  const root = createRoot(container);
  return (answers) => root.render(answers.length ? answers.map(answer =>
    <article key={answer.id} className="answer-card">
      <div className="answer-card__meta">
        <span>{answer.author_name || 'Автор #' + answer.author_id}</span>
        <PublishedAt value={answer.created_at} />
      </div>
      <p className="answer-card__body">{answer.body}</p>
    </article>
  ) : <p className="question-answers__empty">Пока нет ответов. Будьте первым, кто ответит.</p>);
}
