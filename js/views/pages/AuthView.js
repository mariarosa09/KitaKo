/* KitaKo — VIEW · Auth: HTML templates only. Reads data passed in by its controller (and the model for display). */
'use strict';

const AuthView = {
  needs(role) {
    const list = role === 'owner'
      ? ['An email address you can open now', 'Your business name and address', 'Your TIN, if you want it on receipts', 'A business password to share with trusted cashiers']
      : ['An email address you can open now', 'The business username, from your owner', 'Your owner’s approval before your first shift'];
    return `<b>What you’ll need</b><ul>${list.map(x => `<li>${x}</li>`).join('')}</ul>`;
  },

  verifyEmailModal({email, intro}) {
    return `<form class="form" id="otpForm" novalidate>${intro ? `<p style="margin:0">${intro}</p>` : ''}
      <p class="hint">We sent a code to <b>${esc(email)}</b>. Enter it below.</p>
      <label>Verification code<input id="otpCode" class="otp-input" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="000000"></label>
      <p class="form-error" id="otpErr" role="alert"></p>
      <div class="row-between"><span class="hint" id="otpTimer"></span><button type="button" class="link" id="otpResend">Resend code</button></div></form>`;
  },

  gBanner({email}) {
    return `Signed in with Google as <b>${esc(email)}</b>. Choose how you'll use KitaKo and pick a username to finish. <button type="button" class="link" id="gCancel">Sign out</button>`;
  },


  forgotPasswordModal() {
    return `<form class="form" id="fpForm"><p class="hint" style="margin:0">Enter the email address of your account. We'll send a code to it.</p>
    <label>Email<input id="fpId" type="email" autocomplete="email"></label><p class="form-error" id="fpErr"></p></form>`;
  },

  newPasswordModal({email}) {
    return `<form class="form" id="npForm"><p class="hint" style="margin:0">Email verified for <b>${esc(email)}</b>.</p>
    <label>New password${pwField('np1')}</label><label>Confirm new password${pwField('np2')}</label><p class="form-error" id="npErr"></p></form>`;
  }
};
