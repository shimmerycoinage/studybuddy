const API_BASE_URL = 'http://localhost:8000';

function authorizationHeaders() {
  const token = localStorage.getItem('access_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: { ...authorizationHeaders(), ...(options.headers || {}) },
    });
  } catch {
    throw new Error('Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз.');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof data?.detail === 'string' ? data.detail : 'Не удалось выполнить запрос. Попробуйте ещё раз.');
  }
  return data;
}

function responseError(xhr) {
  let data;
  try {
    data = JSON.parse(xhr.responseText);
  } catch {
    data = null;
  }
  return new Error(typeof data?.detail === 'string' ? data.detail : 'Не удалось загрузить файл. Попробуйте ещё раз.');
}

export const getGroupMaterials = (groupId) => request(`/groups/${encodeURIComponent(groupId)}/materials`);

export const deleteMaterial = (materialId) => request(`/materials/${encodeURIComponent(materialId)}`, { method: 'DELETE' });

export function uploadGroupMaterial(groupId, file, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('file', file);

    xhr.open('POST', `${API_BASE_URL}/groups/${encodeURIComponent(groupId)}/materials`);
    Object.entries(authorizationHeaders()).forEach(([name, value]) => xhr.setRequestHeader(name, value));
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error('Сервер вернул некорректный ответ после загрузки файла.'));
        }
      } else {
        reject(responseError(xhr));
      }
    });
    xhr.addEventListener('error', () => reject(new Error('Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз.')));
    xhr.addEventListener('abort', () => reject(new Error('Загрузка файла отменена.')));
    xhr.send(formData);
  });
}

export async function downloadMaterial(materialId) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/materials/${encodeURIComponent(materialId)}/download`, {
      headers: authorizationHeaders(),
    });
  } catch {
    throw new Error('Не удалось связаться с сервером. Проверьте соединение и попробуйте ещё раз.');
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(typeof data?.detail === 'string' ? data.detail : 'Не удалось скачать файл. Попробуйте ещё раз.');
  }
  return response.blob();
}
