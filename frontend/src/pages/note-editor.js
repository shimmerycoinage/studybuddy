
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';

import { deleteNote, getGroupNotes } from '../utils/notes-api.js';
import { getCurrentUser } from '../api/groups-api.js';
import { getGroup } from '../api/questions-api.js';
import { isAuthenticated, requireAuth } from '../utils/auth.js';

document.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(window.location.search);
    const isDemoMode = params.get('demo') === '1';

    if (!isAuthenticated() && !isDemoMode) {
        requireAuth();
        return;
    }

    const groupId = Number(params.get('group'));
    const noteId = Number(params.get('note'));

    const backLink = document.getElementById('back-to-group');
    const noteTitle = document.getElementById('note-title');
    const breadcrumbTitle = document.getElementById('note-breadcrumb-title');
    const connectionStatus = document.getElementById('connection-status');
    const saveStatus = document.getElementById('save-status');
    const editorLoading = document.getElementById('editor-loading');
    const editorContent = document.getElementById('note-editor-content');
    const editorError = document.getElementById('editor-error');
    const toolbar = document.getElementById('note-toolbar');
    const deleteNoteButton = document.getElementById('delete-note-button');

    const toolbarButtons = [
        ...toolbar.querySelectorAll('[data-editor-command]'),
    ];

    let editor = null;
    let ydoc = null;
    let socket = null;
    let pendingUpdates = 0;
    let pageIsClosing = false;
    let editorInitialized = false;

    const demoStorageKey = `studybuddy-demo-note:${groupId}:${noteId}`;

    function setConnectionStatus(message) {
        connectionStatus.textContent = message;
    }

    function setSaveStatus(message) {
        saveStatus.textContent = message;
    }

    function showEditorError(message) {
        editorError.textContent = message;
        editorError.hidden = false;
        editorLoading.hidden = true;
        setSaveStatus('Не удалось открыть конспект');
    }

    function getDemoContent() {
        const emptyDocument = {
            type: 'doc',
            content: [{ type: 'paragraph' }],
        };

        const saved = localStorage.getItem(demoStorageKey);

        if (!saved) return emptyDocument;

        try {
            const parsed = JSON.parse(saved);
            return parsed?.type === 'doc' ? parsed : emptyDocument;
        } catch {
            return emptyDocument;
        }
    }

    function updateToolbar() {
        if (!editor) return;

        const activeCommands = {
            bold: editor.isActive('bold'),
            italic: editor.isActive('italic'),
            'heading-2': editor.isActive('heading', { level: 2 }),
            'heading-3': editor.isActive('heading', { level: 3 }),
            'bullet-list': editor.isActive('bulletList'),
            'ordered-list': editor.isActive('orderedList'),
            blockquote: editor.isActive('blockquote'),
        };

        toolbarButtons.forEach((button) => {
            const command = button.dataset.editorCommand;

            if (Object.hasOwn(activeCommands, command)) {
                const active = activeCommands[command];

                button.classList.toggle('is-active', active);
                button.setAttribute('aria-pressed', String(active));
            }

            if (command === 'undo') {
                button.disabled = !editor.can().undo();
            } else if (command === 'redo') {
                button.disabled = !editor.can().redo();
            }
        });
    }

    function runToolbarCommand(command) {
        if (!editor) return;

        const commands = {
            bold: () => editor.chain().focus().toggleBold().run(),
            italic: () => editor.chain().focus().toggleItalic().run(),
            'heading-2': () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
            'heading-3': () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
            'bullet-list': () => editor.chain().focus().toggleBulletList().run(),
            'ordered-list': () => editor.chain().focus().toggleOrderedList().run(),
            blockquote: () => editor.chain().focus().toggleBlockquote().run(),
            undo: () => editor.commands.undo(),
            redo: () => editor.commands.redo(),
        };

        commands[command]?.();
        updateToolbar();
    }

    function initializeEditor() {
        if (editorInitialized || (!isDemoMode && !ydoc)) return;

        editorInitialized = true;

        try {
            const extensions = isDemoMode
                ? [StarterKit]
                : [
                    StarterKit.configure({
                        undoRedo: false,
                    }),
                    Collaboration.configure({
                        document: ydoc,
                        field: 'content',
                    }),
                ];

            editor = new Editor({
                element: editorContent,
                extensions,
                content: isDemoMode ? getDemoContent() : undefined,
                editorProps: {
                    attributes: {
                        'aria-label': 'Текст конспекта',
                        spellcheck: 'true',
                    },
                },

                onCreate: () => {
                    editorLoading.hidden = true;

                    toolbarButtons.forEach((button) => {
                        button.disabled = false;
                    });

                    updateToolbar();

                    setConnectionStatus(
                        isDemoMode
                            ? 'Демо-режим. Можно редактировать конспект.'
                            : 'Подключено. Можно редактировать конспект.',
                    );

                    setSaveStatus(
                        isDemoMode
                            ? 'Локальное сохранение включено'
                            : pendingUpdates > 0
                                ? 'Сохраняем изменения…'
                                : 'Все изменения сохранены',
                    );
                },

                onUpdate: ({ editor: currentEditor }) => {
                    if (!isDemoMode) return;

                    try {
                        localStorage.setItem(
                            demoStorageKey,
                            JSON.stringify(currentEditor.getJSON()),
                        );

                        setSaveStatus('Сохранено в этом браузере');
                    } catch {
                        setSaveStatus('Не удалось сохранить изменения в браузере');
                    }
                },

                onSelectionUpdate: updateToolbar,
                onTransaction: updateToolbar,
            });

            toolbarButtons.forEach((button) => {
                button.addEventListener('click', () => {
                    runToolbarCommand(button.dataset.editorCommand);
                });
            });
        } catch (error) {
            editorInitialized = false;

            showEditorError(
                error.message || 'Не удалось запустить редактор.',
            );
        }
    }

    function handleSocketFailure(message) {
        setConnectionStatus(message);

        editorLoading.hidden = true;
        editorError.textContent =
            'Не удалось подключиться к серверу. Обновите страницу, чтобы попробовать снова.';
        editorError.hidden = false;

        setSaveStatus(
            pendingUpdates > 0
                ? 'Последние изменения не подтверждены сервером.'
                : 'Соединение с сервером потеряно.',
        );

        toolbarButtons.forEach((button) => {
            button.disabled = true;
        });

        if (editor) {
            editor.setEditable(false);
        }
    }

    function connectWebSocket() {
        const token = localStorage.getItem('access_token');

        if (!token) {
            requireAuth();
            return;
        }

        ydoc = new Y.Doc();

        socket = new WebSocket(
            `ws://localhost:8000/ws/notes/${encodeURIComponent(noteId)}`,
            ['studybuddy-notes-v1', token],
        );

        socket.binaryType = 'arraybuffer';

        ydoc.on('update', (update, origin) => {
            if (origin === socket) return;

            if (socket.readyState !== WebSocket.OPEN) {
                setSaveStatus('Нет соединения. Изменение не отправлено.');
                return;
            }

            pendingUpdates += 1;
            setSaveStatus('Сохраняем…');

            socket.send(update);
        });

        socket.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) {
                Y.applyUpdate(
                    ydoc,
                    new Uint8Array(event.data),
                    socket,
                );
                return;
            }

            if (event.data === 'pong') return;

            let message;

            try {
                message = JSON.parse(event.data);
            } catch {
                showEditorError(
                    'Сервер отправил сообщение в неизвестном формате.',
                );
                return;
            }

            if (message.type === 'ready') {
                setConnectionStatus('Подключено. Загружаем документ…');
                socket.send('sync');
            } else if (message.type === 'synced') {
                initializeEditor();
            } else if (message.type === 'saved') {
                pendingUpdates = Math.max(0, pendingUpdates - 1);

                if (pendingUpdates === 0) {
                    setSaveStatus('Все изменения сохранены');
                } else {
                    setSaveStatus('Сохраняем оставшиеся изменения…');
                }
            }
        };

        socket.onerror = () => {
            handleSocketFailure('Ошибка соединения с сервером.');
        };

        socket.onclose = (event) => {
            if (pageIsClosing) return;

            handleSocketFailure(
                `Соединение с сервером закрыто. Код ${event.code}.`,
            );
        };
    }

    async function loadNote() {
        if (
            !Number.isSafeInteger(groupId) ||
            groupId < 1 ||
            !Number.isSafeInteger(noteId) ||
            noteId < 1
        ) {
            showEditorError(
                'В ссылке отсутствует корректный идентификатор группы или конспекта.',
            );

            setConnectionStatus('Некорректная ссылка.');
            return;
        }

        backLink.href = isDemoMode
            ? `/src/pages/group.html?id=${encodeURIComponent(groupId)}&demo=1#notes`
            : `/src/pages/group.html?id=${encodeURIComponent(groupId)}#notes`;

        if (isDemoMode) {
            const title =
                params.get('title')?.trim() || `Демо-конспект ${noteId}`;

            noteTitle.textContent = title;
            breadcrumbTitle.textContent = title;
            document.title = `${title} · StudyBuddy`;
            deleteNoteButton.hidden = false;

            setConnectionStatus('Демо-режим — без подключения к серверу.');

            initializeEditor();
            return;
        }

        try {
            const [notes, group, user] = await Promise.all([
                getGroupNotes(groupId),
                getGroup(groupId),
                getCurrentUser().catch(() => null),
            ]);

            if (!Array.isArray(notes)) {
                throw new Error(
                    'Сервер вернул некорректный список конспектов.',
                );
            }

            const note = notes.find(
                (item) => Number(item.id) === noteId,
            );

            if (!note) {
                throw new Error(
                    'Конспект не найден или у вас нет доступа к нему.',
                );
            }

            noteTitle.textContent = note.title;
            breadcrumbTitle.textContent = note.title;
            document.title = `${note.title} · StudyBuddy`;
            deleteNoteButton.hidden = !user
                || (user.id !== note.author_id && group.my_role !== 'owner');

            connectWebSocket();
        } catch (error) {
            showEditorError(
                error.message || 'Не удалось загрузить конспект.',
            );

            setConnectionStatus('Не удалось открыть документ.');
        }
    }

    deleteNoteButton.addEventListener('click', async () => {
        if (!window.confirm('Удалить конспект вместе со всем его содержимым? Это действие нельзя отменить.')) return;

        deleteNoteButton.disabled = true;
        deleteNoteButton.textContent = 'Удаляем…';
        try {
            if (isDemoMode) {
                localStorage.removeItem(demoStorageKey);
                const listKey = `studybuddy-demo-notes:${groupId}`;
                try {
                    const stored = JSON.parse(localStorage.getItem(listKey) || 'null');
                    const initialNotes = [
                        { id: 101, title: 'Основы программирования', created_at: '2026-12-20T12:00:00Z' },
                        { id: 102, title: 'Конспект по базам данных', created_at: '2026-12-21T14:30:00Z' },
                        { id: 103, title: 'Подготовка к экзамену', created_at: '2026-12-22T16:00:00Z' },
                    ];
                    const notes = Array.isArray(stored) ? stored : initialNotes;
                    localStorage.setItem(
                        listKey,
                        JSON.stringify(notes.filter((item) => Number(item.id) !== noteId)),
                    );
                } catch {
                    // Invalid demo list data is ignored; the editor content is still removed.
                }
            } else {
                await deleteNote(noteId);
            }
            window.location.replace(backLink.href);
        } catch (error) {
            showEditorError(error?.message || 'Не удалось удалить конспект.');
            deleteNoteButton.disabled = false;
            deleteNoteButton.textContent = 'Удалить конспект';
        }
    });

    window.addEventListener('pagehide', () => {
        pageIsClosing = true;

        if (editor) editor.destroy();

        if (socket && socket.readyState < WebSocket.CLOSING) {
            socket.close();
        }

        if (ydoc) ydoc.destroy();
    });

    loadNote();
});
