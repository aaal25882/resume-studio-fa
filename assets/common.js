import { handleApiRequest, sitePath } from './supabase-runtime.js';

export { sitePath };

export async function fetchJson(path, options = {}) {
  if (String(path).startsWith('/api/')) return handleApiRequest(path, options);
  const headers = new Headers(options.headers || {});
  if (options.body != null && !(options.body instanceof FormData)) headers.set('content-type', 'application/json');
  const response = await fetch(path, { ...options, headers });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || 'در ارتباط با سرویس مشکلی پیش آمد.');
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  return payload;
}

export function formatPrice(value) {
  return Number(value || 0).toLocaleString('fa-IR');
}

export function formatDate(value) {
  if (!value) return '—';
  try { return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(new Date(value)); }
  catch { return '—'; }
}

export async function requireUser() {
  const { user } = await fetchJson('/api/auth/me');
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    location.replace(sitePath(`auth.html?mode=login&next=${next}`));
    throw new Error('AUTH_REDIRECT');
  }
  return user;
}

export function showToast(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.classList.toggle('is-error', isError);
  element.classList.add('is-visible');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => element.classList.remove('is-visible'), 3200);
}
