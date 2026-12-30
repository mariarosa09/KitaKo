#!/usr/bin/env python3
"""Serve KitaKo locally at http://localhost:5500 without browser caching,
so edits show up on a normal reload. Settings come from .env, and the security
headers from vercel.json, so it behaves like the live site.

Usage:  python tools/serve.py [port]     (needs Node.js 22 or newer too)
"""
import http.server, json, os, posixpath, sys, urllib.parse
from envconfig import ROOT, config_js

HEADERS = [(h['key'], h['value']) for r in json.loads((ROOT / 'vercel.json').read_text(encoding='utf-8'))['headers'] for h in r['headers']
           if h['key'] != 'Strict-Transport-Security']

class Site(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        for k, v in HEADERS:
            self.send_header(k, v)
        super().end_headers()

    def send_head(self):
        path = posixpath.normpath(urllib.parse.unquote(self.path.split('?')[0].split('#')[0])).replace('\\', '/')
        if path == '/js/config.js':
            body = config_js().encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/javascript; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            import io
            return io.BytesIO(body)
        # only what the live site has: pages at the top, assets/ and js/. Never .env or .git
        parts = [p for p in path.split('/') if p]
        ok = not parts or parts[0] in ('assets', 'js') or (len(parts) == 1 and parts[0].endswith('.html'))
        if not ok or any(p.startswith('.') or ':' in p for p in parts):
            self.send_error(404)
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)

config_js()   # stop early with a clear message if .env is missing
os.chdir(ROOT)
port = int(sys.argv[1]) if len(sys.argv) > 1 else 5500
print(f'Serving HTTP on http://localhost:{port} (press Ctrl+C to stop)', flush=True)
http.server.ThreadingHTTPServer.request_queue_size = 128   # a page loads about 50 files at once
http.server.ThreadingHTTPServer(('127.0.0.1', port), Site).serve_forever()
