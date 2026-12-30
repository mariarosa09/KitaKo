/* KitaKo — VIEW · Welcome: the counter visitors can try before signing up. HTML templates only. */
'use strict';

const WelcomeView = {
  demo({items, cart, total, paid, sales, count}) {
    const lines = items.filter(i => cart[i.id]);
    return `<div class="w-counter"><h3>Sample store</h3>
      <div class="w-tiles">${items.map(i => { const left = i.stock - (paid ? 0 : cart[i.id] || 0);
        return `<button class="w-tile" type="button" data-tap="${i.id}" ${left <= 0 ? 'disabled' : ''}><b>${i.name}</b><span class="p">₱${i.price}</span><span class="s ${left <= 3 ? 'low' : ''}">${left <= 0 ? 'Sold out' : left <= 3 ? `Only ${left} left` : `${left} in stock`}</span></button>`; }).join('')}</div>
      <button class="btn primary block" type="button" id="demoCharge" ${lines.length && !paid ? '' : 'disabled'}>${paid ? 'Paid. Tap a product for a new order' : lines.length ? `Charge ₱${fmtNum(total)}` : 'Tap a product to start'}</button></div>
    <div class="w-result">
      <div class="w-paper"><h3>The receipt</h3>${paid ? '<span class="w-paid">Paid</span>' : ''}
        <div class="w-slip">${lines.length ? lines.map(i => `<div><span>${cart[i.id]} × ${i.name}</span><span>${fmtNum(cart[i.id] * i.price)}</span></div>`).join('') + `<div class="t"><span>Total</span><span>₱${fmtNum(total)}</span></div><div><span>VAT included</span><span>${fmtNum(total - total / 1.12)}</span></div>` : '<p>Items appear here as you tap them.</p>'}</div></div>
      <div class="w-day" aria-live="polite"><h3>Today’s sales</h3><b>₱${fmtNum(sales)}</b><span>from ${count} sales</span></div></div>`;
  }
};
