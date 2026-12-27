const API_BASE_URL = 'http://localhost:8000';

async function request(path, options = {}) {
  const token = localStorage.getItem('access_token');
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (response.status === 401) {
    localStorage.removeItem('access_token');
    window.location.replace('/src/pages/login.html');
  }
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data?.detail === 'string' ? data.detail : 'Не удалось выполнить запрос. Попробуйте ещё раз.';
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}

export const getMyGroups = () => request('/groups');
export const getCurrentUser = () => request('/me');

export const createGroup = ({ name, description }) => request('/groups', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name, description: description || null }),
});

export const joinGroup = (inviteCode) => request('/groups/join', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ invite_code: inviteCode }),
});

export const leaveGroup = (groupId, newOwnerId = null) => {
  const query = newOwnerId === null
    ? ''
    : `?new_owner_id=${encodeURIComponent(newOwnerId)}`;
  return request(`/groups/${encodeURIComponent(groupId)}/membership${query}`, {
    method: 'DELETE',
  });
};

export const deleteGroup = (groupId) => request(
  `/groups/${encodeURIComponent(groupId)}`,
  { method: 'DELETE' },
);

export const getUpcomingMeetings = (signal) => request('/me/meetings/upcoming', { signal });

export const createMeeting = (groupId, title, startsAt) => request('/groups/' + groupId + '/meetings', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ title, starts_at: startsAt }),
});
