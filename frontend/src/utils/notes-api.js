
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
        throw new Error(
            'Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз.',
        );
    }

    const data = response.status === 204
        ? null
        : await response.json().catch(() => null);

    if (!response.ok) {
        const message = typeof data?.detail === 'string'
            ? data.detail
            : response.status === 422
                ? 'Проверьте название конспекта и попробуйте ещё раз.'
                : 'Не удалось выполнить запрос. Попробуйте ещё раз.';

        const error = new Error(message);
        error.status = response.status;
        throw error;
    }

    return data;
}

export const getGroupNotes = (groupId) =>
    request(`/groups/${encodeURIComponent(groupId)}/notes`);

export const createNote = (groupId, title) =>
    request(`/groups/${encodeURIComponent(groupId)}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
    });

export const deleteNote = (noteId) =>
    request(`/notes/${encodeURIComponent(noteId)}`, {
        method: 'DELETE',
    });
