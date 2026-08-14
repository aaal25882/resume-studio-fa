import { fetchJson, sitePath } from './common.js';

const params = new URLSearchParams(location.search);
let mode = params.get('mode') === 'login' ? 'login' : 'register';
const form = document.querySelector('#authForm');
const title = document.querySelector('#authTitle');
const subtitle = document.querySelector('#authSubtitle');
const registerTab = document.querySelector('#registerTab');
const loginTab = document.querySelector('#loginTab');
const password = document.querySelector('#password');
const passwordHint = document.querySelector('#passwordHint');
const message = document.querySelector('#formMessage');
const submit = document.querySelector('#submitButton');

function setMode(nextMode) {
  mode = nextMode;
  const registering = mode === 'register';
  registerTab.classList.toggle('is-active', registering);
  loginTab.classList.toggle('is-active', !registering);
  registerTab.setAttribute('aria-selected', String(registering));
  loginTab.setAttribute('aria-selected', String(!registering));
  title.textContent = registering ? 'ساخت حساب کاربری' : 'خوش برگشتی';
  subtitle.textContent = registering ? 'اولین رزومه‌ات را رایگان شروع کن.' : 'برای ادامه وارد حساب خودت شو.';
  submit.textContent = registering ? 'ساخت حساب و ادامه' : 'ورود به داشبورد';
  password.autocomplete = registering ? 'new-password' : 'current-password';
  passwordHint.hidden = !registering;
  message.textContent = '';
  history.replaceState(null, '', sitePath(`auth.html?mode=${mode}${params.get('next') ? `&next=${encodeURIComponent(params.get('next'))}` : ''}`));
}

registerTab.addEventListener('click', () => setMode('register'));
loginTab.addEventListener('click', () => setMode('login'));

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  message.textContent = '';
  submit.disabled = true;
  submit.textContent = mode === 'register' ? 'در حال ساخت حساب…' : 'در حال ورود…';
  try {
    const result = await fetchJson(`/api/auth/${mode}`, {
      method: 'POST',
      body: JSON.stringify({ email: form.email.value, password: form.password.value })
    });
    if (result.requires_email_confirmation) {
      message.textContent = 'لینک تأیید به ایمیل شما ارسال شد. پس از تأیید، وارد حساب شوید.';
      submit.disabled = false;
      submit.textContent = 'ورود به حساب';
      setTimeout(() => setMode('login'), 2200);
      return;
    }
    const next = params.get('next');
    location.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : sitePath('dashboard.html'));
  } catch (error) {
    message.textContent = error.message;
    submit.disabled = false;
    submit.textContent = mode === 'register' ? 'ساخت حساب و ادامه' : 'ورود به داشبورد';
  }
});

fetchJson('/api/auth/me').then(({ user }) => { if (user) location.replace(sitePath('dashboard.html')); }).catch(() => {});
setMode(mode);
