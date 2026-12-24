import { useState } from 'react';
import { createMeeting } from '../api/groups-api.js';

const day = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

export function MeetingList({ groups, schedule, compact = false }) {
  if (schedule.loading) return <p role="status">Загружаем встречи…</p>;
  if (schedule.failed) return <p role="alert">Не удалось загрузить встречи. <button className="groups-secondary-button" onClick={schedule.reload}>Повторить</button></p>;
  if (!schedule.items.length) return <div className="meetings-empty">
    <p className="meetings-empty__title">Ближайших встреч нет</p>
    {compact && groups.length > 0 && <a href="#meetings">Запланировать встречу</a>}
  </div>;
  const names = new Map(groups.map(g => [g.id, g.name]));
  const rows = compact ? schedule.items.slice(0, 3) : schedule.items;
  return <>
    <ul className="meeting-slots">
      {rows.map(item => {
        const date = new Date(item.starts_at);
        return <li key={item.id}>
          <time dateTime={item.starts_at}>{day.format(date)}<strong>{clock.format(date)}</strong></time>
          <div>
            <a href={compact ? '#meetings?group=' + item.group_id : '/src/pages/group.html?id=' + item.group_id}>
              {item.title}
            </a>
            <p>{names.get(item.group_id)} · Участников {item.attendee_count}</p>
          </div>
        </li>;
      })}
    </ul>
    {compact && <a className="all-meetings" href="#meetings">Все встречи →</a>}
  </>;
}

export function Meetings({ groups, schedule, selected }) {
  const group = groups.find(g => String(g.id) === selected);
  const [expanded, setExpanded] = useState(false);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const items = schedule.items.filter(row => !group || row.group_id === group.id);

  async function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = data.get('title').trim();
    const when = new Date(data.get('starts_at'));
    if (!title || !(when.getTime() > Date.now())) {
      setMessage('Укажите название и время в будущем.');
      return;
    }
    setSaving(true);
    try {
      const result = await createMeeting(Number(data.get('group')), title, when.toISOString());
      if (group && result.group_id !== group.id) location.hash = 'meetings?group=' + result.group_id;
      setMessage('Встреча запланирована.');
      setExpanded(false);
      schedule.reload();
    } catch {
      setMessage('Не удалось создать встречу. Проверьте данные и повторите попытку.');
    } finally {
      setSaving(false);
    }
  }

  return <section className="workspace">
    <div className="workspace-tools">
      <label>Расписание
        <select value={group?.id ?? ''} onChange={e => {
          location.hash = e.target.value ? 'meetings?group=' + e.target.value : 'meetings';
          setMessage('');
        }}>
          <option value="">Все группы</option>
          {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </label>
      <button type="button" className="btn btn-primary" aria-expanded={expanded} disabled={saving}
        onClick={() => { setExpanded(!expanded); setMessage(''); }}>
        {expanded ? 'Отмена' : 'Запланировать встречу'}
      </button>
    </div>
    {expanded && <form className="workspace-tools" onSubmit={submit}>
      <label>Группа<select name="group" defaultValue={group?.id || groups[0].id}>
        {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select></label>
      <label>Название<input name="title" required /></label>
      <label>Начало по местному времени<input name="starts_at" type="datetime-local" required /></label>
      <button className="btn btn-primary" disabled={saving}>{saving ? 'Сохраняем…' : 'Создать'}</button>
    </form>}
    <p role="status">{message}</p>
    <h2>Ближайшие встречи</h2>
    <MeetingList groups={groups} schedule={{ ...schedule, items }} />
  </section>;
}
