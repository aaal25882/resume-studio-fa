import { fetchJson, formatPrice, sitePath } from './common.js';

const api = window.ResumeBuilderAPI;
if (!api) throw new Error('ویرایشگر رزومه آماده نشد.');

const urlParams = new URLSearchParams(location.search);
const legacyPublicMatch = location.pathname.match(/\/r\/([a-z0-9-]+)$/i);
const publicSlug = urlParams.get('public') || legacyPublicMatch?.[1] || '';
const publicMatch = publicSlug ? [null, publicSlug] : null;
const resumeId = urlParams.get('id');
let resume = null;
let config = null;
let saveTimer = 0;
let saving = false;
let saveAgain = false;
let hydrated = false;

const style = document.createElement('style');
style.textContent = `
  .cloudbar {
    position: fixed; z-index: 90; top: 82px; left: 50%; width: min(1040px, calc(100% - 28px));
    min-height: 52px; display: flex; align-items: center; gap: 9px; padding: 7px 9px;
    border: 1px solid rgba(255,255,255,.12); border-radius: 15px; background: rgba(7,17,31,.92);
    box-shadow: 0 18px 50px rgba(0,0,0,.28); color: #eef6ff; direction: rtl;
    font-family: "Vazirmatn Local", Tahoma, sans-serif; backdrop-filter: blur(18px); transform: translateX(-50%);
  }
  .cloudbar__back, .cloudbar button { min-height: 36px; display: inline-flex; align-items: center; justify-content: center; padding: 6px 11px; border: 1px solid rgba(255,255,255,.13); border-radius: 10px; background: rgba(255,255,255,.055); color: #f4f8fc; font: inherit; font-size: 12px; cursor: pointer; text-decoration: none; }
  .cloudbar button:hover, .cloudbar__back:hover { border-color: rgba(110,231,216,.4); }
  .cloudbar button:disabled { opacity: .55; cursor: wait; }
  .cloudbar [hidden] { display: none !important; }
  .cloudbar__title { min-width: 150px; flex: 1; height: 36px; padding: 5px 11px; border: 1px solid rgba(255,255,255,.11); border-radius: 10px; outline: 0; background: rgba(255,255,255,.035); color: white; font: inherit; font-size: 12px; }
  .cloudbar__title:focus { border-color: rgba(110,231,216,.48); }
  .cloudbar__status { min-width: 90px; color: #a8b8cb; font-size: 11px; text-align: center; }
  .cloudbar__pay { border-color: transparent !important; background: linear-gradient(135deg, #6ee7d8, #8cf2ca) !important; color: #06201d !important; font-weight: 800 !important; }
  .cloudbar__publish { border-color: rgba(101,168,255,.32) !important; color: #b9d6ff !important; }
  body.online-builder { padding-top: 150px; }
  body.online-builder .toolbar { top: 12px; }
  .public-resume .toolbar, .public-resume .cloudbar { display: none !important; }
  body.public-resume { padding-top: 24px; }
  .public-resume #profilePreviewButton { pointer-events: none; }
  .public-badge { position: fixed; z-index: 80; top: 15px; right: 15px; padding: 7px 12px; border: 1px solid rgba(255,255,255,.15); border-radius: 999px; background: rgba(7,17,31,.82); color: #bdeee8; font-family: "Vazirmatn Local", Tahoma, sans-serif; font-size: 11px; backdrop-filter: blur(12px); }
  .bridge-error { position: fixed; z-index: 200; inset: 0; display: grid; place-items: center; padding: 24px; background: #07111f; color: white; direction: rtl; font-family: "Vazirmatn Local", Tahoma, sans-serif; text-align: center; }
  .bridge-error a { display: inline-flex; margin-top: 15px; padding: 8px 15px; border-radius: 10px; background: #6ee7d8; color: #06201d; text-decoration: none; }
  @media (max-width: 900px) {
    .cloudbar { top: auto; bottom: 10px; flex-wrap: wrap; }
    .cloudbar__title { order: -1; flex-basis: calc(100% - 105px); }
    .cloudbar__status { order: -1; }
    body.online-builder { padding-top: 104px; padding-bottom: 115px; }
  }
  @media print {
    .cloudbar, .public-badge { display: none !important; }
    body.online-builder, body.public-resume { padding-top: 0 !important; }
    body.free-resume .resume-sheet::after {
      content: "نسخه رایگان • ساخته‌شده با رزومه‌استودیو";
      position: absolute; z-index: 80; right: 50%; bottom: 4mm; width: max-content;
      padding: 1.2mm 3mm; border: .2mm solid rgba(24,75,116,.28); border-radius: 2mm;
      background: rgba(255,255,255,.84); color: rgba(24,75,116,.62);
      font-family: "Vazirmatn Local", Tahoma, sans-serif; font-size: 8pt; font-weight: 700;
      transform: translateX(50%);
    }
  }
`;
document.head.append(style);

function showFatal(message) {
  const overlay = document.createElement('div');
  overlay.className = 'bridge-error';
  const box = document.createElement('div');
  const heading = document.createElement('h1');
  heading.textContent = 'رزومه در دسترس نیست';
  const text = document.createElement('p');
  text.textContent = message;
  const link = document.createElement('a');
  link.href = sitePath(publicMatch ? '' : 'dashboard.html');
  link.textContent = publicMatch ? 'صفحه اصلی' : 'بازگشت به داشبورد';
  box.append(heading, text, link);
  overlay.append(box);
  document.body.append(overlay);
}

function makeButton(label, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.className = className;
  return button;
}

function updateCloudbar() {
  if (!resume || !window.cloudControls) return;
  const { status, pay, publish } = window.cloudControls;
  pay.hidden = resume.is_paid;
  pay.disabled = !resume.is_paid && config.payment_mode !== 'sep';
  pay.textContent = config.payment_mode === 'sep'
    ? `حذف نشان • ${formatPrice(config.price_toman)}`
    : 'فعال‌سازی به‌زودی';
  pay.title = config.payment_mode === 'sep'
    ? ''
    : 'درگاه پرداخت در حال راه‌اندازی است؛ ذخیره و PDF نشان‌دار رایگان‌اند.';
  publish.hidden = !resume.is_paid;
  document.body.classList.toggle('free-resume', !resume.is_paid);
  publish.textContent = resume.status === 'published' ? 'توقف انتشار' : 'انتشار آنلاین';
  status.textContent = resume.is_paid
    ? (resume.status === 'published' ? 'فعال و منتشرشده' : 'فعال‌شده')
    : 'PDF رایگان با نشان';
}

function createCloudbar() {
  const bar = document.createElement('div');
  bar.className = 'cloudbar';
  bar.setAttribute('aria-label', 'ذخیره و انتشار رزومه');
  const back = document.createElement('a');
  back.className = 'cloudbar__back'; back.href = sitePath('dashboard.html'); back.textContent = 'داشبورد';
  const title = document.createElement('input');
  title.className = 'cloudbar__title'; title.maxLength = 120; title.value = resume.title; title.setAttribute('aria-label', 'عنوان رزومه');
  const status = document.createElement('span'); status.className = 'cloudbar__status';
  const save = makeButton('ذخیره حالا');
  const pay = makeButton('فعال‌سازی نسخه حرفه‌ای', 'cloudbar__pay');
  const publish = makeButton('انتشار آنلاین', 'cloudbar__publish');
  bar.append(back, title, status, save, pay, publish);
  document.body.prepend(bar);
  window.cloudControls = { bar, back, title, status, save, pay, publish };

  title.addEventListener('input', queueOnlineSave);
  save.addEventListener('click', () => saveOnline(true));
  pay.addEventListener('click', beginCheckout);
  publish.addEventListener('click', togglePublish);
  updateCloudbar();
}

function queueOnlineSave() {
  if (!hydrated || publicMatch) return;
  clearTimeout(saveTimer);
  if (window.cloudControls) window.cloudControls.status.textContent = 'تغییر ذخیره‌نشده';
  saveTimer = setTimeout(() => saveOnline(false), 900);
}

async function saveOnline(showFeedback = false) {
  if (!resume || publicMatch) return;
  if (saving) { saveAgain = true; return; }
  saving = true;
  clearTimeout(saveTimer);
  const controls = window.cloudControls;
  controls.save.disabled = true;
  controls.status.textContent = 'در حال ذخیره…';
  try {
    const result = await fetchJson(`/api/resumes/${resume.id}`, {
      method: 'PUT',
      body: JSON.stringify({ title: controls.title.value.trim() || 'رزومه بدون عنوان', state: api.exportState() })
    });
    resume = result.resume;
    controls.title.value = resume.title;
    controls.status.textContent = showFeedback ? 'ذخیره شد ✓' : (resume.status === 'published' ? 'فعال و منتشرشده' : resume.is_paid ? 'فعال‌شده' : 'ذخیره شد');
    document.title = `${resume.title} | رزومه‌استودیو`;
    setTimeout(updateCloudbar, 1300);
  } catch (error) {
    if (error.status === 401) return void (location.href = sitePath(`auth.html?mode=login&next=${encodeURIComponent(location.pathname + location.search)}`));
    controls.status.textContent = 'خطا در ذخیره';
    if (showFeedback) alert(error.message);
  } finally {
    saving = false;
    controls.save.disabled = false;
    if (saveAgain) { saveAgain = false; saveOnline(false); }
  }
}

async function beginCheckout() {
  await saveOnline(false);
  const button = window.cloudControls.pay;
  button.disabled = true;
  try {
    const result = await fetchJson(`/api/resumes/${resume.id}/checkout`, { method: 'POST' });
    if (result.paid) {
      resume = result.resume;
      updateCloudbar();
      return;
    }
    location.href = result.redirect_url;
  } catch (error) {
    alert(error.message);
    button.disabled = false;
  }
}

async function togglePublish() {
  await saveOnline(false);
  const button = window.cloudControls.publish;
  button.disabled = true;
  const action = resume.status === 'published' ? 'unpublish' : 'publish';
  try {
    const result = await fetchJson(`/api/resumes/${resume.id}/${action}`, { method: 'POST' });
    resume = result.resume;
    updateCloudbar();
    if (resume.public_url) {
      const shouldCopy = confirm(`رزومه منتشر شد.\n${resume.public_url}\n\nلینک در کلیپ‌بورد کپی شود؟`);
      if (shouldCopy) await navigator.clipboard.writeText(resume.public_url).catch(() => {});
    }
  } catch (error) {
    alert(error.message);
  } finally {
    button.disabled = false;
  }
}

async function loadPublic() {
  document.body.classList.add('public-resume');
  const profileButton = document.querySelector('#profilePreviewButton');
  if (profileButton) {
    profileButton.disabled = true;
    profileButton.tabIndex = -1;
  }
  const badge = document.createElement('a');
  badge.className = 'public-badge'; badge.href = sitePath(''); badge.textContent = 'ساخته‌شده با رزومه‌استودیو';
  document.body.append(badge);
  try {
    const result = await fetchJson(`/api/public/${encodeURIComponent(publicMatch[1])}`);
    resume = result.resume;
    api.setEditing(false);
    api.importState(resume.state || {}, { persist: false });
    document.title = `${resume.title} | رزومه آنلاین`;
    hydrated = true;
  } catch (error) {
    showFatal(error.message);
  }
}

async function loadEditor() {
  if (!resumeId || !/^[0-9a-f-]+$/i.test(resumeId)) {
    showFatal('شناسه رزومه در نشانی وجود ندارد.');
    return;
  }
  document.body.classList.add('online-builder');
  try {
    const [resumeResult, loadedConfig] = await Promise.all([
      fetchJson(`/api/resumes/${encodeURIComponent(resumeId)}`),
      fetchJson('/api/config')
    ]);
    resume = resumeResult.resume;
    config = loadedConfig;
    if (resume.state) {
      api.importState(resume.state, { persist: true });
    } else {
      // A brand-new resume must never inherit another resume from this browser.
      api.reset();
      const intakeKey = `resume-intake:${resume.id}`;
      let intake = null;
      try {
        intake = JSON.parse(sessionStorage.getItem(intakeKey) || 'null');
      } catch (_) {
        intake = null;
      }
      if (intake && typeof api.prefill === 'function') api.prefill(intake);
      const resetResult = await fetchJson(`/api/resumes/${resume.id}`, {
        method: 'PUT',
        body: JSON.stringify({ state: api.exportState() })
      });
      resume = resetResult.resume;
      try { sessionStorage.removeItem(intakeKey); } catch (_) {}
    }
    document.title = `${resume.title} | رزومه‌استودیو`;
    createCloudbar();
    hydrated = true;
  } catch (error) {
    if (error.status === 401) {
      location.replace(sitePath(`auth.html?mode=login&next=${encodeURIComponent(location.pathname + location.search)}`));
      return;
    }
    showFatal(error.message);
  }
}

window.addEventListener('resume:change', queueOnlineSave);
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !publicMatch) {
    event.preventDefault();
    api.save();
    saveOnline(true);
  }
});

if (publicMatch) await loadPublic(); else await loadEditor();
