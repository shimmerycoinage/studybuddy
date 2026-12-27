import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';

function NoteDemo({ endpoint }) {
  const [status, setStatus] = useState('Подключаемся…');
  const [saveStatus, setSaveStatus] = useState('');
  const [synced, setSynced] = useState(false);
  const [content, setContent] = useState('');
  const session = useRef(null);

  useEffect(() => {
    const token = localStorage.getItem('access_token');
    if (!token) {
      setStatus('Сначала войдите в StudyBuddy через страницу входа.');
      return;
    }
    const noteId = new URLSearchParams(location.search).get('note') || '1';
    const doc = new Y.Doc();
    const body = doc.getText('body');
    const socket = new WebSocket(endpoint + '/ws/notes/' + encodeURIComponent(noteId),
      ['studybuddy-notes-v1', token]);
    socket.binaryType = 'arraybuffer';
    session.current = { socket, body };
    let pending = 0;
    body.observe(() => setContent(body.toString()));
    doc.on('update', (update, origin) => {
      if (origin === socket || socket.readyState !== WebSocket.OPEN) return;
      pending += 1;
      setSaveStatus('Сохраняем…');
      socket.send(update);
    });
    socket.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer) {
        Y.applyUpdate(doc, new Uint8Array(data), socket);
        return;
      }
      if (data === 'pong') return;
      const message = JSON.parse(data);
      if (message.type === 'ready') {
        setStatus('Подключено. Конспект №' + message.note_id + ', пользователь №' + message.user_id);
        socket.send('sync');
      } else if (message.type === 'synced') {
        setSynced(true);
        setSaveStatus('Конспект загружен из базы.');
      } else if (message.type === 'saved' && pending > 0) {
        pending -= 1;
        if (!pending) setSaveStatus('Сохранено в PostgreSQL.');
      }
    };
    socket.onclose = ({ code }) => {
      setSynced(false);
      setStatus('Соединение закрыто. Код ' + code);
      if (pending) setSaveStatus('Сохранение последних правок не подтверждено.');
    };
    return () => {
      session.current = null;
      socket.onmessage = socket.onclose = null;
      socket.close();
      doc.destroy();
    };
  }, [endpoint]);

  function append(event) {
    event.preventDefault();
    const entry = event.currentTarget.elements.entry;
    const line = entry.value.trim();
    if (!line || !synced || session.current?.socket.readyState !== WebSocket.OPEN) return;
    const { body } = session.current;
    body.insert(body.length, line + '\n');
    entry.value = '';
    entry.focus();
  }

  return <>
    <h1>Совместный конспект</h1>
    <p id="status">{status}</p>
    <p id="save-status" role="status">{saveStatus}</p>
    <form id="entry-form" onSubmit={append}>
      <label htmlFor="entry">Новая строка</label>
      <input id="entry" name="entry" autoComplete="off" disabled={!synced} />
      <button className="btn btn-primary" id="add" type="submit" disabled={!synced}>Добавить строку</button>
    </form>
    <h2>Текст конспекта</h2>
    <pre id="content">{content}</pre>
  </>;
}

export function mountNote(endpoint) {
  createRoot(document.querySelector('.notes-demo-shell')).render(<NoteDemo endpoint={endpoint} />);
}
