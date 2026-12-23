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
      : 'Не удалось выполнить запрос. Попробуйте ещё раз.';
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}

export const getGroupDetails = (groupId) => request(`/groups/${encodeURIComponent(groupId)}`);

export const getGroupMembers = (groupId) => request(`/groups/${encodeURIComponent(groupId)}/members`);

export const removeGroupMember = (groupId, userId) => request(
  `/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
  { method: 'DELETE' },
);
