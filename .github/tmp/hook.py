"""Webhook receiver (:9009), ntfy receiver (:9010) and toggleable monitor targets (:9100/<name>, down while /tmp/down-<name> exists). Received alerts go to hooks.jsonl and ntfy.jsonl."""
import http.server, json, os, threading, datetime, sys
OUT = sys.argv[1]
class Hook(http.server.BaseHTTPRequestHandler):
    file = OUT
    def do_POST(s):
        b = s.rfile.read(int(s.headers.get('Content-Length', 0)))
        with open(s.file, 'a') as f: f.write(json.dumps({'at': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'), 'body': json.loads(b)}, ensure_ascii=False) + '\n')
        s.send_response(200); s.end_headers()
    def log_message(s, *a): pass
class Ntfy(Hook): file = os.path.join(os.path.dirname(OUT), 'ntfy.jsonl')
class Target(Hook):
    def do_GET(s): s.send_response(500 if os.path.exists('/tmp/down-' + s.path.strip('/')) else 200); s.end_headers(); s.wfile.write(b'ok')
for port, h in ((9100, Target), (9010, Ntfy)): threading.Thread(target=http.server.ThreadingHTTPServer(('0.0.0.0', port), h).serve_forever, daemon=True).start()
http.server.ThreadingHTTPServer(('0.0.0.0', 9009), Hook).serve_forever()
