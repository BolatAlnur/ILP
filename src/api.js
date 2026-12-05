// Centralized API helper for LexiLearn React frontend
// Supports VITE_API_URL for cloud deployment and defaults to local Express backend.

function resolveApiBaseUrl() {
  const raw = (import.meta.env.VITE_API_URL || '').trim();
  if (!raw) {
    // In production single-service deployments (Express serving /dist), use same-origin /api
    if (import.meta.env.PROD && typeof window !== 'undefined') {
      return `${window.location.origin}/api`;
    }
    return 'http://localhost:3000/api';
  }
  const cleaned = raw.replace(/\/+$/, '');
  if (cleaned.startsWith('/') || /^https?:\/\//i.test(cleaned)) {
    return cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
  }
  // Handles Render Blueprint `fromService` host values:
  // Render returns a bare internal slug like "lexilearn-api-h5vq" without ".onrender.com".
  const host = cleaned.includes('.') ? cleaned : `${cleaned}.onrender.com`;
  return `https://${host}/api`;
}

export const API_BASE_URL = resolveApiBaseUrl();

export const TOKEN_STORAGE_KEY = 'lexilearn_auth_token';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch (err) {
    console.warn('Could not persist auth token in localStorage:', err);
  }
}

export function clearStoredToken() {
  setStoredToken('');
}

export async function apiFetch(path, options = {}) {
  const { auth = true, headers = {}, body, ...rest } = options;
  const finalHeaders = { ...headers };

  if (auth) {
    const token = getStoredToken();
    if (token) {
      finalHeaders.Authorization = `Bearer ${token}`;
    }
  }

  let finalBody = body;
  if (body && typeof body === 'object' && !(body instanceof FormData)) {
    finalHeaders['Content-Type'] = finalHeaders['Content-Type'] || 'application/json';
    finalBody = JSON.stringify(body);
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    ...rest,
    headers: finalHeaders,
    body: finalBody
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || `Request failed with status ${response.status}`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}
