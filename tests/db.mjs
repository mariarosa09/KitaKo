/* A throwaway Postgres (PGlite) with small stand-ins for the parts Supabase provides: auth.users, auth.uid(), Vault and the API roles. */
import {readFileSync} from 'node:fs';
import {after} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

export const SCHEMA = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');

const SUPABASE = `
create role anon; create role authenticated;
create schema extensions; create extension pgcrypto with schema extensions;
create schema auth; create schema vault;
grant usage on schema public, auth, extensions to anon, authenticated;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, encrypted_password text, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table vault.secrets (name text unique, secret text);
create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(s text, n text, d text) returns void language sql as $$ insert into vault.secrets values (n, s) $$;
-- Supabase gives the API roles broad rights on new public tables and functions; the schema has to take them away
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;`;

/* the ready-made database is built once per test file; every test gets its own copy */
let ready;
const opened = [];
after(() => Promise.all(opened.map(d => d.close())));
export async function openDb(schema = SCHEMA) {
  if (schema !== SCHEMA) return build(schema);
  const db = await (await (ready ??= build(SCHEMA))).clone();
  opened.push(db);
  return db;
}

async function build(schema) {
  const db = new PGlite({extensions: {pgcrypto}});
  await db.exec(SUPABASE);
  if (schema) await db.exec(schema);
  opened.push(db);
  return db;
}

export async function addUser(db, username, role, password = 'password-123') {
  const r = await db.query(`insert into auth.users (email, encrypted_password, raw_user_meta_data) values ($1, extensions.crypt($2, extensions.gen_salt('bf', 4)), $3) returning id`,
    [username + '@example.com', password, {username, role, fullname: username.toUpperCase()}]);
  return r.rows[0].id;
}

/* run one statement as the API would for this login (null = not logged in) */
export async function as(db, uid, sql, args = []) {
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.uid', $1, true)`, [uid || '']);
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
    return (await tx.query(sql, args)).rows;
  });
}

export async function rpc(db, uid, fn, args = {}) {
  const names = Object.keys(args);
  const rows = await as(db, uid, `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as v`, Object.values(args));
  return rows[0]?.v;
}

export const V = '2026-12-30', ADULT = '1990-05-01', PW = 'business-pass-1';
export const month = new Date().toISOString().slice(0, 7);
export const rows = async (db, uid) => (await as(db, uid, 'select key from business_data order by key')).map(r => r.key);
export const read = async (db, key) => (await db.query('select value, version from business_data where key = $1', [key])).rows[0];
export const sale = (n, extra = {}) => ({id: 'TXN-TEST-' + n, receipt: 'OR-' + String(1000 + n).padStart(6, '0'), date: new Date().toISOString(), cashier: 'Somebody else', total: 100,
  method: 'Cash', items: [{pid: 'p1', name: 'Pandesal', price: 50, qty: 2}], discount: null, ...extra});

/* one shop: owner, approved cashier, data */
export async function shop() {
  const db = await openDb(), owner = await addUser(db, 'nena', 'owner'), cashier = await addUser(db, 'juan', 'cashier'), other = await addUser(db, 'mallory', 'cashier');
  for (const u of [owner, cashier, other]) await rpc(db, u, 'accept_terms', {p_version: V, p_birthdate: ADULT});
  const biz = await rpc(db, owner, 'create_business', {p_username: 'nena-store', p_name: 'Nena', p_password: PW});
  const put = (key, value, uid = owner, version = 0) => rpc(db, uid, 'put_data', {p_biz: biz, p_key: key, p_value: JSON.stringify(value), p_version: version});
  await put('settings', {name: 'Nena'}); await put('meta', {receiptCounter: 1000}); await put('notifs', []);
  await put('products', [{id: 'p1', name: 'Pandesal', sku: 'A', stock: 10}, {id: 'p2', name: 'Kape', sku: 'B', stock: 5}]);
  await put('register', {current: {id: 's1', openedAt: new Date(Date.now() - 36e5).toISOString(), opening: 500, byId: cashier, moves: [{id: 'm1', amount: 5}]}, history: [{id: 's0', actual: 100, byId: owner, openedAt: '2026-01-01T00:00:00Z', closedAt: '2026-01-02T00:00:00Z'}]});
  await put('txns:2026-01', [{id: 'OLD', date: '2026-01-01T05:00:00Z', total: 9}]);
  await rpc(db, cashier, 'join_business', {p_username: 'nena-store'});
  await rpc(db, owner, 'answer_join', {p_user: cashier, p_ok: true});
  return {db, owner, cashier, other, biz, put};
}
