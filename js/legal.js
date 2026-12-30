/* KitaKo — legal pages: fill in who runs KitaKo, from LEGAL_NAME and CONTACT_EMAIL in .env (both optional). */
'use strict';

if (LEGAL_NAME) document.querySelectorAll('[data-owner]').forEach(el => { el.textContent = LEGAL_NAME; });
if (CONTACT_EMAIL) document.querySelectorAll('[data-email], [data-email-line]').forEach(el => {
  const a = document.createElement('a'); a.href = 'mailto:' + CONTACT_EMAIL; a.textContent = CONTACT_EMAIL;
  el.append('emailLine' in el.dataset ? ' You can also write to ' : ' or ', a); if ('emailLine' in el.dataset) el.append('.');
});
