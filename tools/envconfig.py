"""js/config.js made from .env, by the same rules as tools/build-site.mjs (used by serve.py and build.py)."""
import pathlib, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

def config_js():
    script = ("import('./tools/build-site.mjs').then(async m => { const {readFileSync, existsSync} = await import('node:fs'); const {parseEnv} = await import('node:util');"
              "process.stdout.write(m.configJs({...(existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {}), ...process.env})); }).catch(e => { console.error(e.message); process.exit(1); })")
    r = subprocess.run(['node', '-e', script], cwd=ROOT, capture_output=True, text=True, encoding='utf-8')
    if r.returncode:
        raise SystemExit('Cannot read the settings: ' + r.stderr.strip() + '\nCopy .env.example to .env and fill it in.')
    return r.stdout
