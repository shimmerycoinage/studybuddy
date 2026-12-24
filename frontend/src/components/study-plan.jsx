import { useState } from 'react';

const activities = [
  'Запиши, что ты уже знаешь о теме, и сформулируй один вопрос.',
  'Найди ответ в материалах группы. Выпиши основные понятия и пример.',
  'Разбери похожий пример самостоятельно, затем сверь результат.',
  'Объясни тему своими словами. Задай оставшиеся вопросы в группе.',
];

export function StudyPlan() {
  const [plan, setPlan] = useState(null);
  function generate(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const minutes = Number(data.get('minutes'));
    setPlan({ title: data.get('topic').trim(), minutes });
  }

  return <section className="workspace">
    <h2>План занятия</h2>
    <form className="workspace-tools" onSubmit={generate}>
      <label>Тема<input name="topic" required pattern=".*\S.*" maxLength={120} placeholder="Например, производные" /></label>
      <label>Сколько есть времени?
        <select name="minutes" defaultValue="30">
          {[20, 30, 45, 60, 90].map(n => <option key={n} value={n}>{n} мин</option>)}
        </select>
      </label>
      <button className="btn btn-primary">Составить план</button>
    </form>
    {plan && <div aria-live="polite">
      <h2>{plan.title} · {plan.minutes} мин</h2>
      <ol className="workspace-list">{activities.map((text, i) => {
        const points = [0, 0.15, 0.5, 0.85, 1];
        const minutes = Math.round(points[i + 1] * plan.minutes) - Math.round(points[i] * plan.minutes);
        return <li key={text}><strong>{minutes} мин</strong><p>{text}</p></li>;
      })}</ol>
    </div>}
    <div className="workspace-tools">
      <a href="#materials">Перейти к материалам →</a>
      <a href="#questions">Открыть вопросы →</a>
    </div>
  </section>;
}
