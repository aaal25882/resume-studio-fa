import { fetchJson, formatDate, formatPrice, requireUser, showToast, sitePath } from './common.js';

const grid = document.querySelector('#resumeGrid');
const toast = document.querySelector('#toast');
const notice = document.querySelector('#paymentNotice');
const wizard = document.querySelector('#resumeWizard');
const wizardForm = document.querySelector('#wizardForm');
const wizardSteps = [...document.querySelectorAll('[data-wizard-step]')];
const progressSteps = [...document.querySelectorAll('[data-progress-step]')];
const progressBar = document.querySelector('#wizardProgressBar');
const wizardBackButton = document.querySelector('#wizardBackButton');
const wizardNextButton = document.querySelector('#wizardNextButton');
const wizardCreateButton = document.querySelector('#wizardCreateButton');
const wizardCounter = document.querySelector('#wizardCounter');
const wizardReview = document.querySelector('#wizardReview');
const wizardResumeTitle = document.querySelector('#wizardResumeTitle');
const WIZARD_STEP_COUNT = wizardSteps.length;
let config = null;
let resumes = [];
let wizardStep = 0;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function actionButton(label, action, id, variant = '') {
  const button = element('button', `button button--small${variant ? ` ${variant}` : ''}`, label);
  button.type = 'button';
  button.dataset.action = action;
  button.dataset.id = id;
  return button;
}

function updateSummary() {
  document.querySelector('#totalCount').textContent = resumes.length.toLocaleString('fa-IR');
  document.querySelector('#paidCount').textContent = resumes.filter((item) => item.is_paid).length.toLocaleString('fa-IR');
  document.querySelector('#publishedCount').textContent = resumes.filter((item) => item.status === 'published').length.toLocaleString('fa-IR');
}

function resumeCard(resume) {
  const card = element('article', 'resume-card');
  const preview = element('div', 'resume-card__preview');
  const page = element('div', 'resume-card__page');
  page.innerHTML = '<div class="mini-head"></div><div class="mini-line"></div><div class="mini-line"></div><div class="mini-line"></div><div class="mini-line"></div><div class="mini-line"></div>';
  const badge = element('span', `status-badge${resume.status === 'published' ? ' status-badge--live' : ''}`, resume.status === 'published' ? 'منتشرشده' : 'پیش‌نویس');
  preview.append(page, badge);

  const body = element('div', 'resume-card__body');
  body.append(element('h2', '', resume.title));
  body.append(element('p', 'resume-card__meta', `آخرین ویرایش: ${formatDate(resume.updated_at)}`));
  const actions = element('div', 'resume-card__actions');
  actions.append(actionButton('ویرایش رزومه', 'edit', resume.id, 'button--secondary'));
  if (!resume.is_paid) {
    const checkout = actionButton(
      config.payment_mode === 'sep' ? `PDF بدون نشان ${formatPrice(config.price_toman)}` : 'فعال‌سازی به‌زودی',
      'checkout',
      resume.id,
      'button--primary'
    );
    if (config.payment_mode !== 'sep') {
      checkout.disabled = true;
      checkout.title = 'درگاه پرداخت در حال راه‌اندازی است؛ امکانات رایگان فعال هستند.';
    }
    actions.append(checkout);
  }
  if (resume.is_paid && resume.status !== 'published') actions.append(actionButton('انتشار آنلاین', 'publish', resume.id, 'button--primary'));
  if (resume.status === 'published') actions.append(actionButton('توقف انتشار', 'unpublish', resume.id));
  body.append(actions);

  const footer = element('div', 'resume-card__footer');
  footer.append(element('span', resume.is_paid ? 'paid-label' : 'unpaid-label', resume.is_paid ? '✓ فعال‌شده' : '○ نیازمند فعال‌سازی'));
  if (resume.public_url) {
    const copy = element('button', 'link-button', 'کپی لینک عمومی');
    copy.type = 'button'; copy.dataset.action = 'copy'; copy.dataset.id = resume.id;
    footer.append(copy);
  } else {
    const remove = element('button', 'link-button', 'حذف');
    remove.type = 'button'; remove.dataset.action = 'delete'; remove.dataset.id = resume.id;
    footer.append(remove);
  }
  body.append(footer);
  card.append(preview, body);
  return card;
}

function render() {
  grid.replaceChildren();
  if (!resumes.length) {
    const empty = element('div', 'empty-state');
    empty.innerHTML = '<div class="empty-state__icon">✦</div><h2>هنوز رزومه‌ای نساختی</h2><p>با راهنمای مرحله‌ای شروع کن؛ پیش‌نویس اولیه را برایت می‌سازیم.</p>';
    grid.append(empty);
  } else {
    resumes.forEach((resume) => grid.append(resumeCard(resume)));
  }
  updateSummary();
}

async function loadResumes() {
  const payload = await fetchJson('/api/resumes');
  resumes = payload.resumes;
  render();
}

function paymentNotice() {
  const value = new URLSearchParams(location.search).get('payment');
  const messages = {
    success: 'پرداخت با موفقیت تأیید شد؛ رزومه آماده انتشار و دریافت PDF است.',
    cancelled: 'پرداخت لغو شد؛ هر زمان آماده بودی می‌توانی دوباره امتحان کنی.',
    failed: 'تأیید پرداخت انجام نشد. اگر مبلغی کسر شده با پشتیبانی درگاه بررسی کن.',
    'not-found': 'اطلاعات پرداخت پیدا نشد.'
  };
  if (!messages[value]) return;
  notice.textContent = messages[value];
  notice.classList.add('is-visible');
}

function fieldValue(id) {
  return document.querySelector(`#${id}`)?.value.trim() || '';
}

function splitList(value, limit = 8) {
  return [...new Set(String(value || '').split(/[،,\n]+/).map((item) => item.trim()).filter(Boolean))].slice(0, limit);
}

function splitLines(value, limit = 5) {
  return [...new Set(String(value || '').split(/\r?\n|[•؛]+/).map((item) => item.trim()).filter(Boolean))].slice(0, limit);
}

function collectWizardData() {
  const firstName = fieldValue('firstName');
  const lastName = fieldValue('lastName');
  const name = [firstName, lastName].filter(Boolean).join(' ');
  const role = fieldValue('jobTitle');
  const skills = splitList(fieldValue('skills'));
  const skillPhrase = skills.slice(0, 3).join('، ');
  const generatedSummary = `${name}، فعال در حوزه ${role}${skillPhrase ? ` با تمرکز بر ${skillPhrase}` : ''}. آماده توسعه مسیر حرفه‌ای و ایجاد نتایج قابل اندازه‌گیری در این حوزه.`;
  const summary = fieldValue('summary') || generatedSummary;
  return {
    version: 1,
    name,
    role,
    tagline: `${role}${skillPhrase ? ` با تمرکز بر ${skillPhrase}` : ''}`,
    summary,
    city: fieldValue('city'),
    email: fieldValue('resumeEmail'),
    phone: fieldValue('phone'),
    portfolio: fieldValue('portfolio'),
    skills,
    languages: splitList(fieldValue('languages'), 4),
    experience: {
      role: fieldValue('experienceRole'),
      company: fieldValue('company'),
      period: fieldValue('experiencePeriod'),
      achievements: splitLines(fieldValue('achievements'))
    },
    project: {
      title: fieldValue('projectTitle'),
      description: fieldValue('projectDescription')
    },
    education: {
      field: fieldValue('fieldOfStudy'),
      institute: fieldValue('institute'),
      period: fieldValue('educationPeriod')
    },
    honor: fieldValue('honor')
  };
}

function reviewItem(label, value, wide = false) {
  const item = element('div', `wizard-review__item${wide ? ' wizard-review__item--wide' : ''}`);
  item.append(element('span', '', label), element('strong', '', value || 'وارد نشده؛ بعداً قابل افزودن است'));
  return item;
}

function renderWizardReview() {
  const data = collectWizardData();
  const experience = [data.experience.role, data.experience.company].filter(Boolean).join(' | ');
  const education = [data.education.field, data.education.institute].filter(Boolean).join(' | ');
  wizardReview.replaceChildren(
    reviewItem('نام و عنوان', `${data.name} — ${data.role}`),
    reviewItem('اطلاعات تماس', [data.email, data.phone, data.city].filter(Boolean).join(' • ')),
    reviewItem('مهارت‌های اصلی', data.skills.join('، '), true),
    reviewItem('تجربه منتخب', experience),
    reviewItem('تحصیلات', education),
    reviewItem('خلاصه حرفه‌ای', data.summary, true)
  );
  if (!wizardResumeTitle.dataset.edited) wizardResumeTitle.value = `رزومه ${data.role || data.name}`.slice(0, 120);
}

function updateWizard() {
  wizardSteps.forEach((step, index) => { step.hidden = index !== wizardStep; });
  progressSteps.forEach((step, index) => {
    step.classList.toggle('is-current', index === wizardStep);
    step.classList.toggle('is-complete', index < wizardStep);
    const marker = step.querySelector('span');
    if (marker) marker.textContent = index < wizardStep ? '✓' : String(index + 1).toLocaleString('fa-IR');
  });
  progressBar.style.width = `${(wizardStep / (WIZARD_STEP_COUNT - 1)) * 100}%`;
  wizardCounter.textContent = `مرحله ${(wizardStep + 1).toLocaleString('fa-IR')} از ${WIZARD_STEP_COUNT.toLocaleString('fa-IR')}`;
  wizardBackButton.hidden = wizardStep === 0;
  wizardNextButton.hidden = wizardStep === WIZARD_STEP_COUNT - 1;
  wizardCreateButton.hidden = wizardStep !== WIZARD_STEP_COUNT - 1;
  if (wizardStep === WIZARD_STEP_COUNT - 1) renderWizardReview();
  document.querySelector('.wizard__body').scrollTop = 0;
  window.setTimeout(() => wizardSteps[wizardStep].querySelector('input, textarea, button')?.focus(), 40);
}

function validateWizardStep() {
  for (const control of wizardSteps[wizardStep].querySelectorAll('input, textarea')) {
    if (!control.checkValidity()) {
      control.reportValidity();
      control.focus();
      return false;
    }
  }
  return true;
}

function openWizard() {
  wizardStep = 0;
  updateWizard();
  if (!wizard.open) wizard.showModal();
}

async function createBlankResume() {
  const button = document.querySelector('#quickCreateButton');
  button.disabled = true;
  try {
    const { resume } = await fetchJson('/api/resumes', { method: 'POST', body: JSON.stringify({ title: 'رزومه جدید' }) });
    location.href = sitePath(`builder.html?id=${encodeURIComponent(resume.id)}`);
  } catch (error) {
    showToast(toast, error.message, true);
    button.disabled = false;
  }
}

document.querySelector('#openWizardButton').addEventListener('click', openWizard);
document.querySelector('#quickCreateButton').addEventListener('click', createBlankResume);
document.querySelector('#wizardCloseButton').addEventListener('click', () => wizard.close());
wizard.addEventListener('click', (event) => { if (event.target === wizard) wizard.close(); });
wizardBackButton.addEventListener('click', () => { wizardStep = Math.max(0, wizardStep - 1); updateWizard(); });
wizardNextButton.addEventListener('click', () => {
  if (!validateWizardStep()) return;
  wizardStep = Math.min(WIZARD_STEP_COUNT - 1, wizardStep + 1);
  updateWizard();
});
wizardResumeTitle.addEventListener('input', () => { wizardResumeTitle.dataset.edited = 'true'; });

wizardForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (wizardStep < WIZARD_STEP_COUNT - 1) {
    if (validateWizardStep()) { wizardStep += 1; updateWizard(); }
    return;
  }
  wizardCreateButton.disabled = true;
  wizardCreateButton.textContent = 'در حال ساخت پیش‌نویس…';
  try {
    const intake = collectWizardData();
    const title = wizardResumeTitle.value.trim() || `رزومه ${intake.role || intake.name}`;
    const { resume } = await fetchJson('/api/resumes', { method: 'POST', body: JSON.stringify({ title }) });
    try {
      sessionStorage.setItem(`resume-intake:${resume.id}`, JSON.stringify(intake));
    } catch {
      await fetchJson(`/api/resumes/${resume.id}`, { method: 'DELETE' }).catch(() => {});
      throw new Error('ذخیره موقت پاسخ‌ها ممکن نبود؛ فضای مرورگر را بررسی و دوباره تلاش کن.');
    }
    location.href = sitePath(`builder.html?id=${encodeURIComponent(resume.id)}`);
  } catch (error) {
    showToast(toast, error.message, true);
    wizardCreateButton.disabled = false;
    wizardCreateButton.textContent = 'ساخت پیش‌نویس رزومه';
  }
});

grid.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const resume = resumes.find((item) => item.id === button.dataset.id);
  if (!resume) return;
  const action = button.dataset.action;
  if (action === 'edit') return void (location.href = sitePath(`builder.html?id=${encodeURIComponent(resume.id)}`));
  if (action === 'copy') {
    try { await navigator.clipboard.writeText(resume.public_url); showToast(toast, 'لینک عمومی کپی شد.'); }
    catch { showToast(toast, 'کپی خودکار ممکن نبود؛ لینک را از صفحه رزومه بردار.', true); }
    return;
  }
  if (action === 'delete' && !confirm(`رزومه «${resume.title}» حذف شود؟ این کار برگشت‌پذیر نیست.`)) return;

  button.disabled = true;
  try {
    if (action === 'delete') {
      await fetchJson(`/api/resumes/${resume.id}`, { method: 'DELETE' });
      resumes = resumes.filter((item) => item.id !== resume.id);
      render();
      return showToast(toast, 'رزومه حذف شد.');
    }
    if (action === 'checkout') {
      const result = await fetchJson(`/api/resumes/${resume.id}/checkout`, { method: 'POST' });
      if (result.paid) return loadResumes();
      return void (location.href = result.redirect_url);
    }
    const { resume: updated } = await fetchJson(`/api/resumes/${resume.id}/${action}`, { method: 'POST' });
    resumes = resumes.map((item) => item.id === updated.id ? updated : item);
    render();
    showToast(toast, action === 'publish' ? 'رزومه منتشر شد.' : 'رزومه از انتشار خارج شد.');
  } catch (error) {
    showToast(toast, error.message, true);
    button.disabled = false;
  }
});

document.querySelector('#logoutButton').addEventListener('click', async () => {
  await fetchJson('/api/auth/logout', { method: 'POST' }).catch(() => {});
  location.replace(sitePath(''));
});

try {
  const [user, loadedConfig] = await Promise.all([requireUser(), fetchJson('/api/config')]);
  config = loadedConfig;
  document.querySelector('#accountEmail').textContent = user.email;
  if (config.payment_mode !== 'sep') {
    notice.textContent = 'نسخه رایگان فعال است؛ درگاه پرداخت نسخه حرفه‌ای به‌زودی راه‌اندازی می‌شود.';
    notice.classList.add('is-visible');
  }
  paymentNotice();
  await loadResumes();
} catch (error) {
  if (error.message !== 'AUTH_REDIRECT') showToast(toast, error.message, true);
}
