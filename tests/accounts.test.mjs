import test from 'node:test';
import assert from 'node:assert/strict';
import {openDb, addUser, as, rpc, SCHEMA, V, PW, read, shop} from './db.mjs';

test('logging in with a username never leaks the email', async () => {
  const {db} = await shop();
  assert.equal(await rpc(db, null, 'login_email', {p_username: 'NENA', p_password: 'password-123'}), 'nena@example.com');
  for (let i = 0; i < 10; i++) assert.equal(await rpc(db, null, 'login_email', {p_username: 'nena', p_password: 'nope'}), null);
  await assert.rejects(rpc(db, null, 'login_email', {p_username: 'nena', p_password: 'password-123'}), /Too many/);
  await assert.rejects(rpc(db, null, 'email_for_login', {p_login: 'nena'}), /does not exist/);
});

test('18+ and consent come before anything else', async () => {
  const db = await openDb(), u = await addUser(db, 'kid', 'owner');
  await assert.rejects(rpc(db, u, 'create_business', {p_username: 'kid-store', p_name: 'K', p_password: PW}), /Accept the Terms/);
  const y = new Date(Date.now() + 8 * 36e5), iso = n => `${y.getUTCFullYear() - 18}-${String(y.getUTCMonth() + 1).padStart(2, '0')}-${String(y.getUTCDate()).padStart(2, '0')}`;
  const today = new Date(iso() + 'T00:00:00Z'), tomorrow = new Date(+today + 864e5).toISOString().slice(0, 10);
  await assert.rejects(rpc(db, u, 'accept_terms', {p_version: V, p_birthdate: tomorrow}), /18 and older/);
  await assert.rejects(rpc(db, u, 'accept_terms', {p_version: V, p_birthdate: '1800-01-01'}), /real date/);
  await rpc(db, u, 'accept_terms', {p_version: V, p_birthdate: iso()});
  const c = await as(db, u, 'select * from consents'); assert.equal(c.length, 1); assert.deepEqual(Object.keys(c[0]).sort(), ['accepted_at', 'age_confirmed', 'user_id', 'version']);
});

test('deleting an account erases it; the owner’s takes the business along', async () => {
  const {db, owner, cashier} = await shop();
  await assert.rejects(rpc(db, owner, 'delete_my_account', {p_confirm: 'yes'}), /DELETE/);
  await rpc(db, cashier, 'delete_my_account', {p_confirm: 'DELETE'});
  assert.equal((await db.query('select * from businesses')).rows.length, 1);
  await rpc(db, owner, 'delete_my_account', {p_confirm: 'DELETE'});
  for (const t of ['businesses', 'business_data', 'business_secrets', 'private.id_numbers']) assert.equal((await db.query('select * from ' + t)).rows.length, 0, t);
});

test('contact messages: anyone can send, nobody can read them through the app', async () => {
  const {db, owner} = await shop(), msg = {p_topic: 'Other', p_email: 'a@b.co', p_message: 'Hello, I have a question.'};
  await rpc(db, null, 'send_contact_message', msg);
  await assert.rejects(as(db, owner, 'select * from contact_messages'), /permission denied/);
  await assert.rejects(rpc(db, null, 'send_contact_message', {...msg, p_email: 'nope'}), /valid email/);
  for (let i = 0; i < 4; i++) await rpc(db, null, 'send_contact_message', msg);
  await assert.rejects(rpc(db, null, 'send_contact_message', msg), /Too many/);
});

test('people who are not logged in can call only three functions', async () => {
  const db = await openDb();
  const r = await db.query(`select proname from pg_proc p join pg_namespace n on n.oid = pronamespace where nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute') and has_schema_privilege('anon', n.oid, 'usage') order by 1`);
  assert.deepEqual(r.rows.map(x => x.proname), ['login_email', 'send_contact_message', 'username_available']);
});

test('running it again, and upgrading an older database, keeps data and hides old ID numbers', async () => {
  const {execFileSync} = await import('node:child_process');
  const old = execFileSync('git', ['show', 'a30f16a:supabase/schema.sql'], {encoding: 'utf8', cwd: new URL('..', import.meta.url)});
  const db = await openDb(old), o = await addUser(db, 'olda', 'owner'), c = await addUser(db, 'oldc', 'cashier');
  const biz = await rpc(db, o, 'create_business', {p_username: 'old-store', p_name: 'Old', p_password: 'sixsix'});
  await rpc(db, c, 'join_business', {p_username: 'old-store'});
  await rpc(db, o, 'put_data', {p_biz: biz, p_key: 'txns:2026-11', p_value: JSON.stringify([{id: 'A', discount: {idNo: 'PWD-998877'}}, {id: 'B', discount: null}]), p_version: 0});
  await rpc(db, o, 'put_data', {p_biz: biz, p_key: 'held', p_value: JSON.stringify([{id: 'h', cart: {idNo: 'PWD-998877', items: []}}]), p_version: 0});
  await db.exec(SCHEMA); await db.exec(SCHEMA);
  assert.ok(!JSON.stringify((await db.query('select value from business_data')).rows).includes('998877'));
  assert.equal(await rpc(db, o, 'reveal_id_number', {p_txn: 'A'}), 'PWD-998877');
  assert.deepEqual([(await read(db, 'txns:2026-11')).version, (await read(db, 'held')).version], [2, 2]);
  assert.equal(await rpc(db, c, 'my_biz'), biz);
  assert.equal(await rpc(db, c, 'check_business_password', {p_password: 'sixsix'}), true);
});
