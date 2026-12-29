"""The door of the Hermes container. The keeper hands in one job, this starts worker.py for it, ends it at the deadline and hands back what it wrote down.

It is the same as server/src/keeper/hermes.ts does on a Mac, only that here the container is the fence: no internet, no key, not root, and the way to the model goes through the keeper.
Only the keeper can reach this door, because both are alone in one inner network."""
import json, os, re, signal, subprocess, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.realpath(__file__))
PORT, HOST, HOMES = int(os.environ.get('PORT', '4733')), os.environ.get('HOST', '127.0.0.1'), os.path.realpath(os.environ.get('HOMES', './minds'))
PYTHON, WORKER = os.environ.get('WORKER_PYTHON', sys.executable), os.environ.get('WORKER', os.path.join(HERE, 'worker.py'))
MODEL_URL = os.environ['MODEL_URL']  # the forwarder of the keeper. A job can't name another one
AT_ONCE, GRACE, MOST_SECONDS, MOST_JOB, MOST_ANSWER = int(os.environ.get('AT_ONCE', '1')), float(os.environ.get('GRACE', '15')), 300, 400_000, 80_000
free = threading.BoundedSemaphore(AT_ONCE)
COIN = re.compile(r'[1-9A-HJ-NP-Za-km-z]{20,60}')


class No(Exception):
    def __init__(self, status, text): super().__init__(text); self.status = status


def checked(body):
    """One job, exactly in the shape the keeper sends. Anything else is no job."""
    try: ask = json.loads(body)
    except ValueError: raise No(400, 'That is not a job.')
    coin, job = (ask.get('coin'), ask.get('job')) if isinstance(ask, dict) else (None, None)
    if not isinstance(coin, str) or not COIN.fullmatch(coin): raise No(400, 'That is not a coin.')
    if not isinstance(job, dict) or not isinstance(job.get('facts'), dict) or not isinstance(job.get('tools'), list) or not isinstance(job.get('truth'), dict) or not isinstance(job.get('model'), str): raise No(400, 'That is not a job.')
    if job.get('key'): raise No(400, 'No key may come in here.')
    seconds = job.get('seconds')
    if isinstance(seconds, bool) or not isinstance(seconds, (int, float)) or not 0 < seconds <= MOST_SECONDS: raise No(400, 'That is not a time.')
    return coin, {**{k: job.get(k) for k in ('facts', 'tools', 'truth', 'model', 'seconds', 'think')}, 'url': MODEL_URL}


def think(coin, job):
    home = os.path.join(HOMES, coin); os.makedirs(home, mode=0o700, exist_ok=True)
    env = {'PATH': '/usr/bin:/bin', 'HOME': home, 'HERMES_HOME': home, 'TMPDIR': home, 'LANG': 'C.UTF-8', 'OTEL_SDK_DISABLED': 'true', 'PYTHONDONTWRITEBYTECODE': '1', 'PYTHONSAFEPATH': '1'}
    p = subprocess.Popen([PYTHON, WORKER], cwd=home, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    late, long, out, said = threading.Event(), threading.Event(), bytearray(), bytearray()
    def kill(why=None):
        if why: why.set()
        try: os.killpg(p.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError): pass
    def listen():
        for part in iter(lambda: p.stderr.read1(4096), b''): said.extend(part); del said[:-600]
    bell = threading.Timer(job['seconds'] + GRACE, kill, [late]); bell.daemon = True; bell.start(); ear = threading.Thread(target=listen, daemon=True); ear.start()
    try:
        try: p.stdin.write(json.dumps(job).encode() + b'\n'); p.stdin.close()
        except BrokenPipeError: pass
        for part in iter(lambda: p.stdout.read1(4096), b''):
            out.extend(part)
            if len(out) > MOST_ANSWER: kill(long); break
        code = p.wait()
    finally:
        # whatever the thought has started goes with it
        bell.cancel(); kill(); p.wait(); ear.join(1)
    if late.is_set(): raise No(504, 'The thought took too long.')
    if long.is_set(): raise No(502, 'The answer is too long.')
    last = next((l for l in reversed(out.decode('utf8', 'replace').split('\n')) if l.startswith('@@')), None)
    if code != 0 or last is None: print(f'{coin}: stopped ({code}):', ' '.join(said.decode('utf8', 'replace').split()), file=sys.stderr, flush=True); raise No(502, f'Hermes stopped without an answer ({code}).')
    try: calls = json.loads(last[2:])
    except ValueError: raise No(502, 'Hermes gave a broken answer.')
    if not calls: print(f'{coin}: nothing to use:', ' '.join(said.decode('utf8', 'replace').split()), file=sys.stderr, flush=True)
    return calls


class Door(BaseHTTPRequestHandler):
    protocol_version, server_version, sys_version, timeout = 'HTTP/1.1', 'door', '', 30
    def log_message(self, *_): pass
    def say(self, status, value):
        body = json.dumps(value).encode(); self.close_connection = True
        try: self.send_response(status); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.send_header('Connection', 'close'); self.end_headers(); self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError): pass
    def do_GET(self): self.say(200, {'ok': True}) if self.path == '/health' else self.say(404, {'error': 'There is nothing here.'})
    def do_POST(self):
        try:
            if self.path != '/think': raise No(404, 'There is nothing here.')
            size = self.headers.get('Content-Length') or ''
            if not size.isdecimal() or int(size) > MOST_JOB: raise No(413, 'That job is too long.')
            coin, job = checked(self.rfile.read(int(size)))
            if not free.acquire(timeout=1): raise No(503, 'Another thought is running.')
            try: calls = think(coin, job)
            finally: free.release()
            self.say(200, {'calls': calls})
        except No as x: self.say(x.status, {'error': str(x)})
        except Exception as x: print('door:', repr(x), file=sys.stderr, flush=True); self.say(500, {'error': 'Something went wrong.'})


if __name__ == '__main__':
    if hasattr(os, 'getuid') and os.getuid() == 0: raise SystemExit('The door does not run as root.')
    if any((k.endswith('KEY') and k != 'GPG_KEY') or k.startswith('RPC') for k in os.environ): raise SystemExit('There is a key in here. It does not belong into this container.')
    os.makedirs(HOMES, mode=0o700, exist_ok=True); server = ThreadingHTTPServer((HOST, PORT), Door); server.daemon_threads = True
    signal.signal(signal.SIGTERM, lambda *_: os._exit(0)); print(f'The door is open on port {server.server_address[1]}', flush=True); server.serve_forever()
