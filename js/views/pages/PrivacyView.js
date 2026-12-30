/* KitaKo — VIEW · Privacy: HTML templates only. */
'use strict';

const PrivacyView = {
  tab({owner, u, biz}) {
    return `<div class="card" data-stab="privacy"><h3>Privacy &amp; data</h3><div class="form">
      <p class="hint">You accepted the Terms of Service and Privacy Policy on ${fmtDate(u.consentAt)} (version ${TERMS_VERSION}).</p>
      <p class="doc-links"><a href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a><a href="terms.html" target="_blank" rel="noopener">Terms of Service</a><a href="notices.html" target="_blank" rel="noopener">Third-party notices</a><a href="contact.html" target="_blank" rel="noopener">Contact us</a></p>
      <div class="section-title">Download your data</div>
      <p class="hint">${owner ? `Your account and all of ${esc(biz.name)}’s records in one file.` : 'Your account details in one file. Sales belong to the business; ask the owner for those.'}</p>
      <div><button class="btn" type="button" id="pvDownload">${icon('download')}Download my data</button></div>
      <div class="section-title">Delete your account</div>
      <p class="hint">${owner ? `This also deletes ${esc(biz.name)}: products, sales, shifts and reports, for you and your cashiers. Tax rules may require you to keep sales records for years, so download them first.` : 'Your login is erased. Sales you rang up stay with the business, with your name on them.'}</p>
      <div><button class="btn danger" type="button" id="pvDelete">${icon('trash')}Delete my account</button></div></div></div>`;
  },

  deleteModal({owner, biz}) {
    return `<form class="form" id="delForm"><p style="margin:0">${owner && biz ? `This permanently deletes your account and <b>${esc(biz.name)}</b> with all its records.` : 'This permanently deletes your account.'} It can’t be undone.</p>
      <label>Type DELETE to confirm<input id="delWord" autocomplete="off" spellcheck="false"></label><p class="form-error" id="delErr" role="alert"></p></form>`;
  }
};
