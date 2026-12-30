import test from 'node:test';
import assert from 'node:assert/strict';
import {as, rpc, PW, rows, read, shop} from './db.mjs';

test('joining needs the owner’s approval', async () => {
  const {db, owner, other, cashier} = await shop();
  await rpc(db, other, 'join_business', {p_username: 'nena-store'});
  assert.deepEqual(await rows(db, other), []);
  assert.equal((await as(db, other, 'select * from businesses')).length, 0);
  assert.equal((await read(db, 'notifs')).value[0].title, 'New cashier request');
  assert.equal((await as(db, owner, 'select id from profiles where pending_biz is not null')).length, 1);
  await assert.rejects(rpc(db, cashier, 'answer_join', {p_user: other, p_ok: true}), /no longer open/);
  await assert.rejects(rpc(db, other, 'answer_join', {p_user: other, p_ok: true}), /no longer open/);
  await rpc(db, owner, 'answer_join', {p_user: other, p_ok: false});
  assert.deepEqual(await rows(db, other), []);
});

test('a cashier cannot give themselves a role or a business', async () => {
  const {db, other, biz} = await shop();
  for (const set of [`biz_id = '${biz}'`, `role = 'owner'`, `pending_biz = '${biz}'`]) await assert.rejects(as(db, other, `update profiles set ${set}`), /permission denied/);
});

test('cashiers outside business mode do not see sales, stock moves or notifications', async () => {
  const {db, cashier, owner} = await shop();
  assert.deepEqual(await rows(db, cashier), ['meta', 'products', 'register', 'settings']);
  assert.equal((await as(db, cashier, 'select * from profiles')).length, 1);
  assert.ok((await rows(db, owner)).includes('txns:2026-01'));
});

test('business mode opens with the password, closes again, and guesses are limited', async () => {
  const {db, cashier, put} = await shop();
  await assert.rejects(put('settings', {name: 'x'}, cashier, 1), /business mode/);
  assert.equal(await rpc(db, cashier, 'check_business_password', {p_password: PW}), true);
  assert.ok((await rows(db, cashier)).includes('txns:2026-01'));
  assert.equal(await put('settings', {name: 'x'}, cashier, 1), 2);
  await rpc(db, cashier, 'lock_business');
  assert.ok(!(await rows(db, cashier)).includes('txns:2026-01'));
  for (let i = 0; i < 5; i++) assert.equal(await rpc(db, cashier, 'check_business_password', {p_password: 'wrong'}), false);
  await assert.rejects(rpc(db, cashier, 'check_business_password', {p_password: PW}), /Too many/);
});

test('changing the business password or removing a cashier closes business mode', async () => {
  const {db, owner, cashier} = await shop();
  await rpc(db, cashier, 'check_business_password', {p_password: PW});
  await rpc(db, owner, 'set_business_password', {p_password: 'another-pass-2'});
  assert.equal(await rpc(db, cashier, 'is_full'), false);
  await rpc(db, cashier, 'check_business_password', {p_password: 'another-pass-2'});
  await rpc(db, owner, 'remove_staff', {p_user: cashier});
  assert.deepEqual(await rows(db, cashier), []);
});

test('nobody can write the table directly', async () => {
  const {db, owner, biz} = await shop();
  await assert.rejects(as(db, owner, `update business_data set value = '{}'`), /permission denied/);
  await assert.rejects(as(db, owner, `insert into business_data (biz_id, key, value) values ('${biz}', 'held', '[]')`), /permission denied/);
});
