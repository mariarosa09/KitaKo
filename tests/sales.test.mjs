import test from 'node:test';
import assert from 'node:assert/strict';
import {as, rpc, month, read, sale, shop} from './db.mjs';

test('outsiders and other shops are refused', async () => {
  const {db, other, biz, put} = await shop();
  await assert.rejects(put('held', [], other), /not a member/);
  await assert.rejects(rpc(db, other, 'record_sale', {p_txn: JSON.stringify(sale(1))}), /not a member/);
  assert.deepEqual(await rpc(db, other, 'shift_sales'), []);
  assert.ok(biz);
});

test('a cashier’s sale changes stock, counter and log once, even when sent twice', async () => {
  const {db, cashier} = await shop();
  const t = JSON.stringify(sale(1)), n = JSON.stringify([{id: 'n1', type: 'sale', title: 'Done', msg: 'ok', at: 'x'}, {id: 'n2', type: 'evil', title: 'no', msg: ''}]);
  await rpc(db, cashier, 'record_sale', {p_txn: t, p_notifs: n}); await rpc(db, cashier, 'record_sale', {p_txn: t, p_notifs: n});
  const tx = (await read(db, 'txns:' + month)).value;
  assert.equal(tx.length, 1); assert.equal(tx[0].cashier, 'JUAN'); assert.equal(tx[0].cashierId, cashier);
  const p = (await read(db, 'products')).value; assert.deepEqual(p.map(x => [x.id, x.stock]), [['p1', 8], ['p2', 5]]);
  const m = (await read(db, 'stockMoves:' + month)).value; assert.equal(m.length, 1); assert.deepEqual([m[0].prev, m[0].change, m[0].next], [10, -2, 8]);
  assert.equal((await read(db, 'meta')).value.receiptCounter, 1001);
  assert.deepEqual((await read(db, 'notifs')).value.filter(x => x.type !== 'info').map(x => x.id), ['n1']);
  assert.equal((await rpc(db, cashier, 'shift_sales')).length, 1);
});

test('bad sales are refused', async () => {
  const {db, cashier} = await shop();
  for (const bad of [{items: []}, {total: -5}, {id: '<img>'}, {date: '2020-01-01T00:00:00Z'}, {items: [{pid: 'p1', qty: -3}]}, {receipt: 'x'}])
    await assert.rejects(rpc(db, cashier, 'record_sale', {p_txn: JSON.stringify(sale(2, bad))}), /not valid|date and time/, JSON.stringify(bad));
});

test('a cashier sees only the sales of their own shifts', async () => {
  const {db, cashier, owner} = await shop();
  assert.deepEqual(await rpc(db, cashier, 'shift_sales', {p_shift: 's0'}), []);
  assert.equal((await rpc(db, owner, 'shift_sales', {p_shift: 's0'})).length, 1);
});

test('a cashier can use the register but not rewrite it', async () => {
  const {db, cashier, put} = await shop();
  const {value: reg, version} = await read(db, 'register');
  const c = f => { const r = structuredClone(reg); f(r); return r; };
  for (const [why, r] of [['delete history', c(r => { r.history = []; })], ['edit history', c(r => { r.history[0].actual = 1; })], ['edit opening', c(r => { r.current.opening = 1; })],
    ['drop a movement', c(r => { r.current.moves = []; })], ['drop the shift', c(r => { r.current = null; })], ['close with other numbers', c(r => { r.history.push({...r.current, opening: 1}); r.current = null; })]])
    await assert.rejects(put('register', r, cashier, version), /cannot be changed/, why);
  assert.equal(await put('register', c(r => { r.current.moves.push({id: 'm2', amount: 9}); }), cashier, version), version + 1);
  const now = (await read(db, 'register')).value;
  assert.equal(await put('register', {current: null, history: [...now.history, {...now.current, closedAt: 'now', actual: 500}]}, cashier, version + 1), version + 2);
});

test('ID numbers are stored encrypted and shown only in business mode', async () => {
  const {db, owner, cashier, put} = await shop();
  const d = {type: 'senior', idNo: 'SC-12345678'};
  await rpc(db, cashier, 'record_sale', {p_txn: JSON.stringify(sale(3, {discount: d}))});
  await put('txns:2026-02', [{id: 'OWN', date: '2026-02-01T00:00:00Z', discount: {type: 'pwd', idNo: '123456'}}]);
  assert.equal((await read(db, 'txns:' + month)).value[0].discount.idNo, '••••5678');
  assert.equal((await read(db, 'txns:2026-02')).value[0].discount.idNo, '••••56');
  assert.ok(!JSON.stringify((await db.query('select * from business_data')).rows).includes('12345678'));
  assert.ok(!Buffer.from((await db.query('select enc from private.id_numbers')).rows[0].enc).toString('latin1').includes('12345678'));
  assert.equal(await rpc(db, owner, 'reveal_id_number', {p_txn: 'TXN-TEST-3'}), 'SC-12345678');
  await assert.rejects(rpc(db, cashier, 'reveal_id_number', {p_txn: 'TXN-TEST-3'}), /business mode/);
  await put('txns:2026-02', (await read(db, 'txns:2026-02')).value, owner, 1);   // saving the masked number again keeps the real one
  assert.equal(await rpc(db, owner, 'reveal_id_number', {p_txn: 'OWN'}), '123456');
  await assert.rejects(as(db, owner, 'select * from private.id_numbers'), /permission denied/);
});
