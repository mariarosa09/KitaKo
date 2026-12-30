#!/usr/bin/env python3
"""Bundle KitaKo into one self-contained HTML file: dist/KitaKo.html

The MVC source (index.html + assets/ + js/) already runs as-is in a browser.
This script inlines the stylesheet, every local <script>, and the images so the
whole app can be shared or opened as a single file.

The legal pages stay separate files: put them (and assets/) next to it when you host it.
Settings come from .env.

Usage:  python3 tools/build.py
"""
import base64, mimetypes, re
from envconfig import ROOT, config_js

html = (ROOT / 'index.html').read_text(encoding='utf-8')

def data_uri(p):
    kind = 'font/woff2' if p.endswith('.woff2') else mimetypes.guess_type(p)[0]
    return f'data:{kind};base64,' + base64.b64encode((ROOT / p).read_bytes()).decode()

def inline_css(m):
    css = (ROOT / m.group(1)).read_text(encoding='utf-8')
    css = re.sub(r'url\(\.\./([^)]+)\)', lambda u: 'url(' + data_uri('assets/' + u.group(1)) + ')', css)
    return '<style>\n' + css + '\n</style>'

def inline_js(m):
    code = config_js() if m.group(1) == 'js/config.js' else (ROOT / m.group(1)).read_text(encoding='utf-8')
    if '</script' in code:
        code = code.replace('</script', '<\\/script')
    return f'<script>/* {m.group(1)} */\n' + code + '\n</script>'

def inline_img(m):
    return data_uri(m.group(1))

html = re.sub(r'<link rel="stylesheet" href="(assets/[^"]+\.css)">', inline_css, html)
html = re.sub(r'<script src="((?:js|assets/vendor)/[^"]+\.js)"></script>', inline_js, html)
html = re.sub(r'(assets/img/[^"]+\.png)', inline_img, html)

out = ROOT / 'dist' / 'KitaKo.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html, encoding='utf-8')
print(f'Built {out.relative_to(ROOT)} ({out.stat().st_size // 1024} KB)')
