/* KitaKo — CONTROLLER · Welcome: section links and the sample counter. Nothing here is saved. */
'use strict';

const demo = {cart: {}, paid: false, sales: 2340, count: 31, items: [
  {id: 'pandesal', name: 'Pandesal', price: 5, stock: 48}, {id: 'coffee', name: 'Iced coffee', price: 65, stock: 12},
  {id: 'lumpia', name: 'Lumpia, 6 pcs', price: 90, stock: 5}, {id: 'egg', name: 'Itlog na maalat', price: 18, stock: 20}]};

const demoTotal = () => sum(demo.items, i => i.price * (demo.cart[i.id] || 0));

function drawDemo(focus) {
  $('#demo').innerHTML = WelcomeView.demo({...demo, total: demoTotal()});
  if (focus) $(focus)?.focus({preventScroll: true});      // the buttons are redrawn: keep the keyboard where it was
}

$('#demo').addEventListener('click', e => {
  const t = e.target.closest('[data-tap]');
  if (t) {
    if (demo.paid) { demo.cart = {}; demo.paid = false; }
    demo.cart[t.dataset.tap] = (demo.cart[t.dataset.tap] || 0) + 1;
    return drawDemo(`[data-tap=${t.dataset.tap}]:not(:disabled), #demoCharge`);
  }
  if (e.target.closest('#demoCharge')) {
    demo.sales += demoTotal(); demo.count++; demo.paid = true;
    demo.items.forEach(i => { i.stock -= demo.cart[i.id] || 0; });
    drawDemo('[data-tap]:not(:disabled)');
  }
});

const glide = el => el.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
$$('[data-to]').forEach(b => b.addEventListener('click', () => glide($('#' + b.dataset.to))));
$('#footLogin').addEventListener('click', () => { authTab('login'); glide($('#auth')); $('#loginUser').focus({preventScroll: true}); });

drawDemo();
