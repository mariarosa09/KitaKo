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

/* The top bar bends the photo at its rim like thick glass. Only Chrome and Edge can do this; other browsers keep the plain frost. */
function glassBar(bar) {
  if (!navigator.userAgentData) return;
  const rim = 20, push = 44;      // how wide the bent rim is, and how far it bends, in px
  let last = '';
  new ResizeObserver(() => {
    const w = bar.offsetWidth, h = bar.offsetHeight; if (!w || !h || last === w + 'x' + h) return;
    last = w + 'x' + h;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), map = g.createImageData(w, h), r = h / 2;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      const dx = x + .5 - Math.min(Math.max(x + .5, r), w - r), dy = y + .5 - r, d = Math.hypot(dx, dy) || 1;
      const bend = Math.max(0, 1 - (r - d) / rim) ** 2;      // 0 in the middle, 1 at the rim, pointing inwards
      map.data[i] = 128 - 127 * Math.min(1, bend) * dx / d; map.data[i + 1] = 128 - 127 * Math.min(1, bend) * dy / d;
      map.data[i + 2] = 128; map.data[i + 3] = 255;
    }
    g.putImageData(map, 0, 0);
    $('#glassSvg')?.remove();
    document.body.insertAdjacentHTML('beforeend', `<svg id="glassSvg" width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="glassLens" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feImage href="${c.toDataURL()}" x="0" y="0" width="${w}" height="${h}" result="map"/><feDisplacementMap in="SourceGraphic" in2="map" scale="${push}" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`);
    bar.classList.add('lens');
  }).observe(bar);
}
glassBar($('.w-top'));
const tintBar = () => $('.w-top').classList.toggle('scrolled', scrollY > 16);
addEventListener('scroll', tintBar, {passive: true}); tintBar();

drawDemo();
