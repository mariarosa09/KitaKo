/* Build the website into public/ (Vercel runs this on every deploy): copies the pages and writes js/config.js from the
   environment variables, or from .env on your own computer. Usage: node tools/build-site.mjs */
import {cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';

export function configJs(env) {
  const v = k => (env[k] || '').trim(), url = v('SUPABASE_URL').replace(/\/+$/, ''), key = v('SUPABASE_PUBLISHABLE_KEY');
  if (!/^https:\/\/[^\s/]+$/.test(url)) throw new Error('SUPABASE_URL is missing or is not an https:// address. Set it in .env, or in Vercel under Environment Variables.');
  if (!key) throw new Error('SUPABASE_PUBLISHABLE_KEY is missing. Set it in .env, or in Vercel under Environment Variables.');
  let role = ''; try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role; } catch {}
  if (key.startsWith('sb_secret_') || role === 'service_role') throw new Error('That is the SECRET key. It would be public on the website. Use the publishable (or anon) key, and replace the secret key in Supabase if it was shared.');
  const out = {SUPABASE_URL: url, SUPABASE_KEY: key, LEGAL_NAME: v('LEGAL_NAME'), CONTACT_EMAIL: v('CONTACT_EMAIL')};
  return "/* Made from .env. Do not edit or commit. */\n'use strict';\n" + Object.entries(out).map(([k, x]) => `const ${k} = ${JSON.stringify(x).replace(/</g, '\\u003c')};`).join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.chdir(fileURLToPath(new URL('..', import.meta.url)));
  let config;
  try { config = configJs({...(existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {}), ...process.env}); }
  catch (e) { console.error('Build stopped: ' + e.message); process.exit(1); }
  rmSync('public', {recursive: true, force: true}); mkdirSync('public');
  for (const f of readdirSync('.').filter(x => x.endsWith('.html'))) cpSync(f, 'public/' + f);
  for (const d of ['assets', 'js']) cpSync(d, 'public/' + d, {recursive: true});
  writeFileSync('public/js/config.js', config);
  console.log('Built public/');
}
