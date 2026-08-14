import { fetchJson, formatPrice, requireUser, sitePath } from './common.js';

const paymentId = new URLSearchParams(location.search).get('payment');
const confirmButton = document.querySelector('#confirmPayment');
const message = document.querySelector('#paymentMessage');

try {
  await requireUser();
  const config = await fetchJson('/api/config');
  document.querySelector('#paymentAmount').textContent = `${formatPrice(config.price_toman)} تومان`;
  if (config.payment_mode !== 'demo') {
    message.textContent = 'درگاه آزمایشی در این محیط فعال نیست.';
    confirmButton.disabled = true;
  }
  if (!paymentId) throw new Error('شناسه پرداخت در نشانی وجود ندارد.');
} catch (error) {
  if (error.message !== 'AUTH_REDIRECT') message.textContent = error.message;
  confirmButton.disabled = true;
}

confirmButton.addEventListener('click', async () => {
  confirmButton.disabled = true;
  confirmButton.textContent = 'در حال تأیید…';
  message.textContent = '';
  try {
    const result = await fetchJson(`/api/payments/demo/${encodeURIComponent(paymentId)}/confirm`, { method: 'POST' });
    location.replace(sitePath(`dashboard.html?payment=success&resume=${encodeURIComponent(result.resume_id)}`));
  } catch (error) {
    message.textContent = error.message;
    confirmButton.disabled = false;
    confirmButton.textContent = 'تأیید پرداخت آزمایشی';
  }
});
