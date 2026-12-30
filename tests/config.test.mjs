import test from 'node:test';
import assert from 'node:assert/strict';
import {configJs} from '../tools/build-site.mjs';

const ok = {SUPABASE_URL: 'https://x.supabase.co/', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_1'};
const jwt = role => 'e30.' + Buffer.from(JSON.stringify({role})).toString('base64url') + '.s';

test('config is made from the settings', () => {
  const js = configJs({...ok, LEGAL_NAME: '</script>"'});
  assert.match(js, /SUPABASE_URL = "https:\/\/x\.supabase\.co"/); assert.ok(!js.includes('</script'));
  assert.ok(configJs({...ok, SUPABASE_PUBLISHABLE_KEY: jwt('anon')}));
});
test('missing settings and secret keys stop the build', () => {
  assert.throws(() => configJs({}), /SUPABASE_URL/);
  assert.throws(() => configJs({...ok, SUPABASE_PUBLISHABLE_KEY: ''}), /missing/);
  assert.throws(() => configJs({...ok, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_1'}), /SECRET/);
  assert.throws(() => configJs({...ok, SUPABASE_PUBLISHABLE_KEY: jwt('service_role')}), /SECRET/);
});
