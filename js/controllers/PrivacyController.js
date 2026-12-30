/* KitaKo — CONTROLLER · Privacy: download my data, delete my account. */
'use strict';

function bindPrivacy() {
  $('#pvDownload').onclick = () => busy($('#pvDownload'), downloadMyData);
  $('#pvDelete').onclick = () => {
    if (myOpenShift()) return toast('Close your open shift first.', 'warn');
    deleteAccount();
  };
}

async function downloadMyData() {
  const u = user(), {data: consents, error} = await sb.from('consents').select('version,age_confirmed,accepted_at').eq('user_id', u.id);
  if (error) return toast(authMsg(error), 'error');
  const out = {exportedAt: new Date().toISOString(), account: {fullname: u.fullname, username: u.username, email: u.email, role: u.role, created: u.created}, consents};
  if (isOwner()) {
    out.business = {...business(), staff: S.users.map(x => ({fullname: x.fullname, username: x.username, email: x.email, role: x.role}))};
    KEYS.filter(k => !LOCAL_KEYS.includes(k)).forEach(k => { out.business[k] = S[k]; });
    out.note = 'Senior Citizen and PWD ID numbers are masked in this file. Open a transaction in KitaKo to see a full number.';
  }
  await saveFile('kitako-data-' + dayKey(new Date()) + '.json', JSON.stringify(out, null, 2), 'application/json');
}

function deleteAccount() {
  const b = business();
  openModal('Delete account', PrivacyView.deleteModal({owner: isOwner(), biz: b}),
    '<button class="btn ghost" data-close>Cancel</button><button class="btn danger" id="delGo">Delete forever</button>', {small: true});
  $('#delForm').onsubmit = e => { e.preventDefault(); $('#delGo').click(); };
  $('#delGo').onclick = () => busy($('#delGo'), async () => {
    const word = $('#delWord').value.trim();
    if (word !== 'DELETE') { $('#delErr').textContent = 'Type DELETE in capital letters.'; return; }
    const mine = localKey('cart'), {error} = await sb.rpc('delete_my_account', {p_confirm: word});
    if (error) { $('#delErr').textContent = authMsg(error); return; }
    try { localStorage.removeItem(mine); } catch {}
    cloud.reset(null); closeModal();
    try { await sb.auth.signOut({scope: 'local'}); } catch {}
    await signOutCloud(); leaveApp(); showAuth(); toast('Your account was deleted.', 'success');
  });
}
