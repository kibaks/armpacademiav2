"""Resident voice model and references, parked on CPU before releasing the video gate."""
import atexit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import urllib.request
import urllib.error

HOST = 'http://127.0.0.1:18064'

class VoiceClient:
    def __init__(self, package, work, ffmpeg):
        self.ffmpeg = str(ffmpeg)
        self.package, self.work = Path(package), Path(work)
        self.process = None
        self.ready = False
        atexit.register(self.close)

    def close(self):
        if self.process is not None and self.process.poll() is None:
            self.process.terminate()
            try: self.process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.process.kill(); self.process.wait(timeout=3)
        self.process = None
        self.ready = False

    def request(self, body, timeout=60):
        deadline = time.monotonic() + timeout
        if self.process is None or self.process.poll() is not None:
            env = {**os.environ, 'NATIONAL_DEVICE':'cuda:0', 'ACADEMIA_FFMPEG':self.ffmpeg,
                   'OMP_NUM_THREADS':'2', 'OPENBLAS_NUM_THREADS':'1', 'TOKENIZERS_PARALLELISM':'false',
                   'HF_HUB_OFFLINE':'1', 'TRANSFORMERS_OFFLINE':'1'}
            self.process = subprocess.Popen([str(self.work/'venv-national/bin/python'),
                str(self.package/'voice_worker.py'), 'serve'], env=env, stderr=subprocess.STDOUT)
            self.ready = False
        while not self.ready:
            if self.process.poll() is not None: raise RuntimeError('Voice engine process exited')
            remaining = deadline - time.monotonic()
            if remaining <= 0: raise TimeoutError('Voice engine startup deadline')
            try:
                with urllib.request.urlopen(HOST+'/health',timeout=min(1,remaining)) as response:
                    self.ready = bool(json.load(response).get('ready'))
            except OSError: pass
            if not self.ready: time.sleep(min(.1,remaining))
        remaining = deadline - time.monotonic()
        if remaining <= 0: raise TimeoutError('Voice engine request deadline')
        request = urllib.request.Request(HOST+'/speech',data=json.dumps(body).encode(),
            headers={'Content-Type':'application/json'})
        try:
            with urllib.request.urlopen(request,timeout=remaining) as response:
                raw = response.read(5500001)
            if len(raw)>5500000: raise ValueError('Voice output too large')
            return json.loads(raw)
        except Exception:
            self.close()
            raise



def serve():
    import torch
    from national_engine import speech, validate
    torch.set_num_threads(2)
    started = time.monotonic()
    resident = {}
    print('ACADEMIA_VOICE_READY loadSeconds='+str(round(time.monotonic()-started,2)),flush=True)
    gate = threading.BoundedSemaphore(1)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def reply(self,code,value):
            raw=json.dumps(value,ensure_ascii=False).encode()
            self.send_response(code);self.send_header('Content-Type','application/json')
            self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
        def do_GET(self): self.reply(200 if self.path=='/health' else 404,{'ready':True})
        def do_POST(self):
            if self.path!='/speech':return self.reply(404,{'error':'Not found'})
            if not gate.acquire(blocking=False):return self.reply(429,{'error':'Voice engine busy'})
            try:
                length=int(self.headers.get('Content-Length','0'))
                if not 0<length<=64000:return self.reply(413,{'error':'Invalid request size'})
                body=json.loads(self.rfile.read(length));text=validate('speech',body)
                try:
                    result=speech(body,text,resident)
                finally:
                    model=resident.get('model')
                    if model is not None:model.to('cpu')
                    torch.cuda.empty_cache()
                result['device']='cuda:0'
                self.reply(200,result)
            except (ValueError,TypeError): self.reply(422,{'error':'Invalid speech input or length'})
            except Exception: self.reply(503,{'error':'Speech unavailable'})
            finally: gate.release()
    ThreadingHTTPServer(('127.0.0.1',18064),Handler).serve_forever()

if __name__=='__main__':serve()
