import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { deleteQuestion, getAllGroupQuestions } from '../api/questions-api.js';
import { getCurrentUser } from '../api/groups-api.js';
import { getGroupMaterials } from '../api/materials-api.js';
import { useUpcoming } from '../hooks/use-upcoming.js';
import { MeetingList, Meetings } from './meetings.jsx';

export function mountDashboard(container) {
  const root = createRoot(container);
  return props => root.render(<Dashboard {...props} />);
}

function Dashboard({ section, selected, groups, failed, retry }) {
  const needsMeetings = section === 'groups' || section === 'meetings';
  const schedule = useUpcoming(needsMeetings ? groups : null);
  const isHome = section === 'groups';
  let content;
  if (failed) {
    content = <div role="alert">Не удалось загрузить группы. <button className="groups-secondary-button" onClick={retry}>Повторить</button></div>;
  } else if (!groups) {
    content = <p role="status">Загружаем данные…</p>;
  } else if (isHome) {
    const next = new Map();
    for (const meeting of schedule.items) {
      if (!next.has(meeting.group_id)) next.set(meeting.group_id, meeting);
    }
    content = <>
      <MeetingList groups={groups} schedule={schedule} compact />
      {Array.from(document.querySelectorAll('[data-meeting-group]'), slot => {
        const id = Number(slot.dataset.meetingGroup);
        const meeting = next.get(id);
        const text = schedule.loading ? 'Загружаем…' : schedule.failed ? 'Не удалось загрузить расписание' : 'Ближайших встреч нет';
        return createPortal(meeting
          ? <a href={'#meetings?group=' + id}>{meeting.title} · {new Date(meeting.starts_at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</a>
          : text, slot, id);
      })}
    </>;
  } else if (!groups.length) {
    content = <p>Пока нет доступных групп. <a href="#groups">Создать группу или вступить по коду</a></p>;
  } else if (section === 'meetings') {
    content = <Meetings groups={groups} schedule={schedule} selected={selected} />;
  } else {
    content = <GroupContent key={section} groups={groups} section={section} selected={selected} />;
  }

  return isHome ? createPortal(content, document.getElementById('next-meetings')) : content;
}

function GroupContent({ groups, section, selected }) {
  const group = groups.find(g => String(g.id) === selected) || groups[0];
  const questions = section === 'questions';
  const href = '/src/pages/group.html?id=' + group.id + '#' + section;
  return <section className="workspace">
    <div className="workspace-tools">
      <label>Учебная группа
        <select value={group.id} onChange={event => { location.hash = section + '?group=' + event.target.value; }}>
          {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </label>
      <a className="groups-secondary-button" href={href}>{questions ? 'Все вопросы и публикация' : 'Все материалы и загрузка'} ↗</a>
    </div>
    <h2>{questions ? 'Вопросы группы' : 'Файлы группы'}</h2>
    <GroupItems key={group.id} groupId={group.id} questions={questions} href={href} groupRole={group.my_role} />
  </section>;
}

const QUESTION_FILTERS = [
  { value: 'all', label: 'Все' },
  { value: 'unanswered', label: 'Без ответа' },
  { value: 'resolved', label: 'Решённые' },
];

function GroupItems({ groupId, questions, href, groupRole }) {
  const [attempt, setAttempt] = useState(0);
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [actionError, setActionError] = useState('');
  const [questionStatus, setQuestionStatus] = useState('all');

  useEffect(() => {
    let current = true;
    setItems(null);
    setFailed(false);
    setActionError('');
    if (questions) getCurrentUser().then(user => { if (current) setCurrentUser(user); }).catch(() => {});
    const request = questions
      ? getAllGroupQuestions(groupId, { status: questionStatus })
      : getGroupMaterials(groupId);
    request.then(rows => {
      if (!Array.isArray(rows)) throw new Error();
      if (current) setItems(rows);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [attempt, groupId, questions, questionStatus]);

  const filters = questions && (
    <div className="workspace-question-filters" role="group" aria-label="Фильтр вопросов">
      {QUESTION_FILTERS.map(filter => (
        <button
          key={filter.value}
          className="workspace-question-filter"
          type="button"
          aria-pressed={questionStatus === filter.value}
          onClick={() => setQuestionStatus(filter.value)}
        >
          {filter.label}
        </button>
      ))}
    </div>
  );

  if (failed) return <>{filters}<p role="alert">Не удалось загрузить список. <button className="groups-secondary-button" onClick={() => setAttempt(n => n + 1)}>Повторить</button></p></>;
  if (!items) return <>{filters}<p role="status">Загружаем…</p></>;
  if (!items.length) {
    const message = !questions || questionStatus === 'all'
      ? (questions ? 'В группе ещё нет вопросов.' : 'В группе пока нет файлов.')
      : questionStatus === 'unanswered'
        ? 'Все вопросы уже получили ответы.'
        : 'Решённых вопросов пока нет.';
    return <>{filters}<p>{message}</p></>;
  }

  async function removeQuestion(row) {
    if (!window.confirm('Удалить этот вопрос вместе со всеми ответами?')) return;
    setActionError('');
    try {
      await deleteQuestion(row.id);
      setAttempt(value => value + 1);
    } catch (error) {
      setActionError(error?.message || 'Не удалось удалить вопрос.');
    }
  }

  return <>
    {filters}
    {actionError && <p role="alert">{actionError}</p>}
    <ul className="workspace-list">{items.map(row =>
      <li key={row.id}>
        <a href={questions ? '/src/pages/question.html?group_id=' + groupId + '&id=' + row.id : href + '-' + row.id}>
          {questions ? row.body : row.original_name}
        </a>
        <span>{questions ? (row.is_resolved ? 'Решён' : 'Открыт') : row.author_name}</span>
        {questions && (currentUser?.id === row.author_id || groupRole === 'owner') &&
          <button className="content-delete-button" type="button" onClick={() => removeQuestion(row)}>Удалить</button>}
      </li>
    )}</ul>
  </>;
}
