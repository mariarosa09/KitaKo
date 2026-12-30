/* KitaKo — contact page: saves the message in Supabase (table contact_messages, readable only in the dashboard). */
'use strict';

document.getElementById('contactForm').addEventListener('submit', async e => {
  e.preventDefault();
  const el = id => document.getElementById(id), btn = e.target.querySelector('[type=submit]'), err = el('ctError');
  const email = el('ctEmail').value.trim(), message = el('ctMessage').value.trim();
  err.textContent = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = 'Enter a valid email address.'; return el('ctEmail').focus(); }
  if (message.length < 10) { err.textContent = 'Write a few more words so we can help.'; return el('ctMessage').focus(); }
  btn.disabled = true;
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/send_contact_message', {method: 'POST', headers: {apikey: SUPABASE_KEY, 'Content-Type': 'application/json'},
      body: JSON.stringify({p_topic: el('ctTopic').value, p_email: email, p_message: message})});
    if (!r.ok) { const b = await r.json().catch(() => ({})); err.textContent = b.code === 'P0001' ? b.message : 'The message could not be sent. Please try again later.'; return; }
    e.target.hidden = true; el('ctDone').hidden = false;
  } catch { err.textContent = 'Cannot reach the server. Check your internet connection and try again.'; }
  finally { btn.disabled = false; }
});
