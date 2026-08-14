import { createClient } from '@supabase/supabase-js';
import { SUPABASE_CONFIG } from './supabase-config.js';

export const supabase = createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.publishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});

const assetCache = new Map();
const safeResumeColumns = 'id,title,slug,state,status,is_paid,created_at,updated_at,published_at';
const forbiddenMarkup = /<\s*(script|iframe|object|embed|style|link|meta)\b|\bon\w+\s*=|javascript\s*:/i;

export function siteBasePath() {
  if (location.hostname.toLowerCase().endsWith('.github.io')) {
    return `/${SUPABASE_CONFIG.githubPagesRepository}`;
  }
  return '';
}

export function sitePath(path = '') {
  const clean = String(path).replace(/^\/+/, '');
  return `${siteBasePath()}/${clean}`;
}

function appError(message, status = 400, code = '') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function translateError(error, fallback = 'در ارتباط با سرویس ذخیره‌سازی مشکلی پیش آمد.') {
  if (!error) return appError(fallback, 500);
  const authCode = String(error.code || '').toLowerCase();
  const authMessage = String(error.message || '').toLowerCase();
  if (authCode === 'email_address_invalid' || authMessage.includes('invalid email')) {
    return appError('نشانی ایمیل معتبر نیست.', 422, error.code);
  }
  if (authCode === 'user_already_exists' || authMessage.includes('already registered')) {
    return appError('این ایمیل قبلاً ثبت شده است؛ وارد حساب خود شوید.', 409, error.code);
  }
  if (authCode === 'weak_password' || authMessage.includes('password should be')) {
    return appError('رمز عبور باید دست‌کم ۸ نویسه داشته باشد.', 422, error.code);
  }
  if (authCode === 'over_email_send_rate_limit' || authCode === 'over_request_rate_limit') {
    return appError('تعداد درخواست‌ها زیاد است؛ چند دقیقه دیگر دوباره تلاش کنید.', 429, error.code);
  }
  if (error.code === '23505') return appError('این شناسه قبلاً استفاده شده است؛ دوباره تلاش کنید.', 409, error.code);
  if (error.code === '23514') return appError('این عملیات با وضعیت فعلی رزومه مجاز نیست.', 402, error.code);
  if (error.code === 'PGRST116') return appError('رزومه پیدا نشد یا به آن دسترسی ندارید.', 404, error.code);
  return appError(error.message || fallback, Number(error.status || 400), error.code || '');
}

async function currentUser(required = false) {
  const { data, error } = await supabase.auth.getUser();
  if (error && required) throw appError('نشست شما منقضی شده است؛ دوباره وارد شوید.', 401, error.code);
  const user = data?.user || null;
  if (!user && required) throw appError('برای ادامه وارد حساب خود شوید.', 401, 'AUTH_REQUIRED');
  return user;
}

function randomSlug() {
  return `cv-${crypto.randomUUID().replaceAll('-', '')}`;
}

function publicResumeUrl(slug) {
  const url = new URL(sitePath('builder.html'), location.origin);
  url.searchParams.set('public', slug);
  return url.href;
}

function formatResume(row, includeState = false) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    status: row.status,
    is_paid: Boolean(row.is_paid),
    created_at: row.created_at,
    updated_at: row.updated_at,
    published_at: row.published_at,
    public_url: row.status === 'published' && row.is_paid ? publicResumeUrl(row.slug) : null,
    ...(includeState ? { state: row.state || null } : {})
  };
}

function dataUrlToBlob(value) {
  const match = String(value || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=]+)$/i);
  if (!match) throw appError('فرمت تصویر پروفایل مجاز نیست.', 400, 'INVALID_IMAGE');
  const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
  if (bytes.byteLength > 6 * 1024 * 1024) throw appError('حجم تصویر بیشتر از ۶ مگابایت است.', 413, 'IMAGE_TOO_LARGE');
  return new Blob([bytes], { type: match[1].toLowerCase() });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result || '')));
    reader.addEventListener('error', () => reject(appError('خواندن تصویر ذخیره‌شده ممکن نبود.', 500)));
    reader.readAsDataURL(blob);
  });
}

function validateState(state) {
  if (state == null) return null;
  if (typeof state !== 'object' || Array.isArray(state)) throw appError('ساختار رزومه معتبر نیست.', 400);
  for (const key of ['header', 'body']) {
    if (typeof state[key] !== 'string' || forbiddenMarkup.test(state[key])) {
      throw appError('محتوای رزومه شامل دادهٔ غیرمجاز است.', 400);
    }
  }
  return JSON.parse(JSON.stringify(state));
}

async function saveAsset(userId, resumeId, kind, value, existingPath = '') {
  const cacheKey = `${resumeId}:${kind}`;
  const cached = assetCache.get(cacheKey);
  if (!value) {
    const removePath = existingPath || cached?.path;
    if (removePath) await supabase.storage.from(SUPABASE_CONFIG.storageBucket).remove([removePath]);
    assetCache.delete(cacheKey);
    return '';
  }
  if (cached?.path && cached.dataUrl === value) return cached.path;
  const path = `${userId}/${resumeId}/${kind}`;
  const blob = dataUrlToBlob(value);
  const { error } = await supabase.storage.from(SUPABASE_CONFIG.storageBucket).upload(path, blob, {
    upsert: true,
    contentType: blob.type,
    cacheControl: '3600'
  });
  if (error) throw translateError(error, 'ذخیره تصویر پروفایل ممکن نبود.');
  assetCache.set(cacheKey, { path, dataUrl: value });
  return path;
}

async function prepareStateForStorage(state, userId, resumeId, previousState = null) {
  const stored = validateState(state);
  if (!stored) return null;
  const [profilePath, profileSourcePath] = await Promise.all([
    saveAsset(userId, resumeId, 'profile', stored.profile || '', previousState?.profileStoragePath || ''),
    saveAsset(userId, resumeId, 'profile-source', stored.profileSource || '', previousState?.profileSourceStoragePath || '')
  ]);
  stored.profile = '';
  stored.profileSource = '';
  if (profilePath) stored.profileStoragePath = profilePath; else delete stored.profileStoragePath;
  if (profileSourcePath) stored.profileSourceStoragePath = profileSourcePath; else delete stored.profileSourceStoragePath;
  if (new TextEncoder().encode(JSON.stringify(stored)).byteLength > 2 * 1024 * 1024) {
    throw appError('حجم اطلاعات رزومه بیشتر از حد مجاز است.', 413, 'STATE_TOO_LARGE');
  }
  return stored;
}

async function loadAsset(resumeId, kind, path) {
  if (!path) return '';
  const { data, error } = await supabase.storage.from(SUPABASE_CONFIG.storageBucket).download(path);
  if (error) throw translateError(error, 'دریافت تصویر پروفایل ممکن نبود.');
  const dataUrl = await blobToDataUrl(data);
  assetCache.set(`${resumeId}:${kind}`, { path, dataUrl });
  return dataUrl;
}

async function hydrateState(row) {
  if (!row.state) return row;
  const state = JSON.parse(JSON.stringify(row.state));
  const [profile, profileSource] = await Promise.all([
    loadAsset(row.id, 'profile', state.profileStoragePath),
    loadAsset(row.id, 'profile-source', state.profileSourceStoragePath)
  ]);
  state.profile = profile;
  state.profileSource = profileSource || profile;
  return { ...row, state };
}

async function configResponse() {
  const { data, error } = await supabase.from('site_settings').select('price_toman,payment_mode,can_publish,currency').eq('id', 1).single();
  if (error) throw translateError(error, 'دریافت تنظیمات سایت ممکن نبود.');
  return {
    price_toman: data.price_toman,
    payment_mode: data.payment_mode,
    can_publish: data.can_publish,
    currency: data.currency
  };
}

async function authResponse(action, input = {}) {
  if (action === 'register') {
    const password = String(input.password || '');
    if (password.length < 8) throw appError('رمز عبور باید دست‌کم ۸ نویسه داشته باشد.', 422, 'WEAK_PASSWORD');
    const { data, error } = await supabase.auth.signUp({
      email: String(input.email || '').trim().toLowerCase(),
      password,
      options: { data: { app: 'resume-studio' } }
    });
    if (error) throw translateError(error, 'ساخت حساب ممکن نبود.');
    return {
      user: data.user ? { id: data.user.id, email: data.user.email } : null,
      requires_email_confirmation: Boolean(data.user && !data.session)
    };
  }
  if (action === 'login') {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(input.email || '').trim().toLowerCase(),
      password: String(input.password || '')
    });
    if (error) throw appError('ایمیل یا رمز عبور نادرست است.', 401, error.code);
    return { user: { id: data.user.id, email: data.user.email } };
  }
  if (action === 'logout') {
    const { error } = await supabase.auth.signOut();
    if (error) throw translateError(error, 'خروج از حساب ممکن نبود.');
    return { ok: true };
  }
  if (action === 'me') {
    const user = await currentUser(false);
    return { user: user ? { id: user.id, email: user.email } : null };
  }
  throw appError('عملیات ورود شناخته‌شده نیست.', 404);
}

async function listResumes() {
  const user = await currentUser(true);
  const { data, error } = await supabase.from('resumes')
    .select('id,title,slug,status,is_paid,created_at,updated_at,published_at')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });
  if (error) throw translateError(error);
  return { resumes: data.map((row) => formatResume(row)) };
}

async function createResume(input) {
  const user = await currentUser(true);
  const title = String(input.title || 'رزومه جدید').trim().slice(0, 120) || 'رزومه جدید';
  const id = crypto.randomUUID();
  const { data, error } = await supabase.from('resumes')
    .insert({ id, user_id: user.id, title, slug: randomSlug(), state: null })
    .select('*')
    .single();
  if (error) throw translateError(error, 'ساخت رزومه ممکن نبود.');
  return { resume: formatResume(data, true) };
}

async function ownedResume(id, includeState = true) {
  const user = await currentUser(true);
  const columns = includeState ? '*' : 'id,title,slug,status,is_paid,created_at,updated_at,published_at';
  const { data, error } = await supabase.from('resumes').select(columns).eq('id', id).eq('user_id', user.id).single();
  if (error) throw translateError(error);
  return { user, row: includeState ? await hydrateState(data) : data };
}

async function updateResume(id, input) {
  const { user, row } = await ownedResume(id, true);
  const update = {};
  if (Object.hasOwn(input, 'title')) update.title = String(input.title || '').trim().slice(0, 120) || row.title;
  if (Object.hasOwn(input, 'state')) update.state = await prepareStateForStorage(input.state, user.id, id, row.state);
  const { data, error } = await supabase.from('resumes').update(update).eq('id', id).eq('user_id', user.id).select('*').single();
  if (error) throw translateError(error, 'ذخیره رزومه ممکن نبود.');
  const hydrated = await hydrateState(data);
  return { resume: formatResume(hydrated, true) };
}

async function deleteResume(id) {
  const { user } = await ownedResume(id, false);
  await supabase.storage.from(SUPABASE_CONFIG.storageBucket).remove([
    `${user.id}/${id}/profile`,
    `${user.id}/${id}/profile-source`
  ]);
  const { error } = await supabase.from('resumes').delete().eq('id', id).eq('user_id', user.id);
  if (error) throw translateError(error, 'حذف رزومه ممکن نبود.');
  assetCache.delete(`${id}:profile`);
  assetCache.delete(`${id}:profile-source`);
  return { ok: true };
}

async function changeResumeStatus(id, action) {
  const { user } = await ownedResume(id, false);
  const status = action === 'publish' ? 'published' : 'draft';
  const { data, error } = await supabase.from('resumes').update({ status }).eq('id', id).eq('user_id', user.id).select('*').single();
  if (error) {
    if (action === 'publish' && error.code === '23514') throw appError('برای انتشار عمومی، ابتدا رزومه را فعال کنید.', 402, 'PAYMENT_REQUIRED');
    throw translateError(error, 'تغییر وضعیت انتشار ممکن نبود.');
  }
  return { resume: formatResume(data, true) };
}

async function checkoutResume(id) {
  const config = await configResponse();
  if (config.payment_mode !== 'sep') {
    throw appError('درگاه پرداخت هنوز فعال نشده است؛ پیش‌نویس و PDF نشان‌دار همچنان رایگان است.', 503, 'PAYMENT_DISABLED');
  }
  const { row } = await ownedResume(id, false);
  if (row.is_paid) return { paid: true, resume: formatResume(row, true) };
  const { data, error } = await supabase.functions.invoke('create-payment', { body: { resume_id: id } });
  if (error) {
    let message = 'ایجاد درخواست پرداخت ممکن نبود.';
    try { message = (await error.context?.json())?.error || message; } catch (_) {}
    throw appError(message, Number(error.context?.status || 502), 'PAYMENT_REQUEST_FAILED');
  }
  return data;
}

async function publicResume(slug) {
  const { data, error } = await supabase.from('resumes')
    .select(safeResumeColumns)
    .eq('slug', slug)
    .eq('status', 'published')
    .eq('is_paid', true)
    .single();
  if (error) throw appError('این رزومه منتشر نشده یا در دسترس نیست.', 404);
  const hydrated = await hydrateState(data);
  return { resume: formatResume(hydrated, true) };
}

export async function handleApiRequest(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const url = new URL(path, location.origin);
  const pathname = url.pathname.replace(siteBasePath(), '') || '/';
  let input = {};
  if (options.body) {
    try { input = typeof options.body === 'string' ? JSON.parse(options.body) : options.body; }
    catch { throw appError('دادهٔ ارسال‌شده معتبر نیست.', 400); }
  }

  if (method === 'GET' && pathname === '/api/config') return configResponse();
  if (method === 'GET' && pathname === '/api/auth/me') return authResponse('me');
  if (method === 'POST' && pathname === '/api/auth/register') return authResponse('register', input);
  if (method === 'POST' && pathname === '/api/auth/login') return authResponse('login', input);
  if (method === 'POST' && pathname === '/api/auth/logout') return authResponse('logout');
  if (method === 'GET' && pathname === '/api/resumes') return listResumes();
  if (method === 'POST' && pathname === '/api/resumes') return createResume(input);

  const resumeMatch = pathname.match(/^\/api\/resumes\/([0-9a-f-]+)$/i);
  if (resumeMatch && method === 'GET') {
    const { row } = await ownedResume(resumeMatch[1], true);
    return { resume: formatResume(row, true) };
  }
  if (resumeMatch && method === 'PUT') return updateResume(resumeMatch[1], input);
  if (resumeMatch && method === 'DELETE') return deleteResume(resumeMatch[1]);

  const actionMatch = pathname.match(/^\/api\/resumes\/([0-9a-f-]+)\/(checkout|publish|unpublish)$/i);
  if (actionMatch && method === 'POST') {
    if (actionMatch[2] === 'checkout') return checkoutResume(actionMatch[1]);
    return changeResumeStatus(actionMatch[1], actionMatch[2]);
  }

  const publicMatch = pathname.match(/^\/api\/public\/([a-z0-9-]+)$/i);
  if (publicMatch && method === 'GET') return publicResume(publicMatch[1]);
  if (/^\/api\/payments\/demo\//i.test(pathname)) throw appError('پرداخت آزمایشی در نسخه عمومی غیرفعال است.', 404);
  throw appError('مسیر درخواست پیدا نشد.', 404);
}
