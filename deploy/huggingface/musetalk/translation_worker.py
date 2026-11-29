"""Persistent CPU translator; no CUDA allocation and no repeated model loading."""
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

HOST = 'http://127.0.0.1:18063'

class TranslationClient:
    def __init__(self, package, work):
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
            env = {**os.environ, 'CUDA_VISIBLE_DEVICES':'', 'NATIONAL_DEVICE':'cpu',
                   'OMP_NUM_THREADS':'2', 'OPENBLAS_NUM_THREADS':'1', 'TOKENIZERS_PARALLELISM':'false',
                   'HF_HUB_OFFLINE':'1', 'TRANSFORMERS_OFFLINE':'1'}
            self.process = subprocess.Popen([str(self.work/'venv-national/bin/python'),
                str(self.package/'translation_worker.py'), 'serve'], env=env, stderr=subprocess.STDOUT)
            self.ready = False
        while not self.ready:
            if self.process.poll() is not None: raise RuntimeError('Translator process exited')
            remaining = deadline - time.monotonic()
            if remaining <= 0: raise TimeoutError('Translator startup deadline')
            try:
                with urllib.request.urlopen(HOST+'/health',timeout=min(1,remaining)) as response:
                    self.ready = bool(json.load(response).get('ready'))
            except OSError: pass
            if not self.ready: time.sleep(min(.1,remaining))
        remaining = deadline - time.monotonic()
        if remaining <= 0: raise TimeoutError('Translator request deadline')
        request = urllib.request.Request(HOST+'/translate',data=json.dumps(body).encode(),
            headers={'Content-Type':'application/json','X-Translation-Timeout':str(max(.1,remaining-1))})
        try:
            with urllib.request.urlopen(request,timeout=remaining) as response:
                raw = response.read(180001)
        except urllib.error.HTTPError as error:
            if error.code==422:
                from national_engine import TranslationReviewRequired
                raise TranslationReviewRequired('Translation requires review') from None
            raise
        if len(raw)>180000: raise ValueError('Translation output too large')
        return json.loads(raw)


def serve():
    import torch
    from national_engine import TranslationEngine, TranslationReviewRequired, validate
    torch.set_num_threads(2)
    started = time.monotonic()
    engine = TranslationEngine()
    print('ACADEMIA_TRANSLATION_READY loadSeconds='+str(round(time.monotonic()-started,2)),flush=True)
    gate = threading.BoundedSemaphore(1)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def reply(self,code,value):
            raw=json.dumps(value,ensure_ascii=False).encode()
            self.send_response(code);self.send_header('Content-Type','application/json')
            self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
        def do_GET(self): self.reply(200 if self.path=='/health' else 404,{'ready':True})
        def do_POST(self):
            if self.path!='/translate':return self.reply(404,{'error':'Not found'})
            if not gate.acquire(blocking=False):return self.reply(429,{'error':'Translator busy'})
            try:
                length=int(self.headers.get('Content-Length','0'))
                if not 0<length<=64000:return self.reply(413,{'error':'Invalid request size'})
                body=json.loads(self.rfile.read(length));text=validate('translate',body)
                budget=min(50,max(.1,float(self.headers.get('X-Translation-Timeout','50'))))
                result=engine.translate(body,text,deadline=time.monotonic()+budget)
                if len(result.get('text',''))>18000:raise ValueError('Translation output too large')
                self.reply(200,result)
            except TranslationReviewRequired: self.reply(422,{'error':'Translation requires review'})
            except (ValueError,TypeError): self.reply(422,{'error':'Invalid translation input or length'})
            except Exception: self.reply(503,{'error':'Translation unavailable'})
            finally: gate.release()
    ThreadingHTTPServer(('127.0.0.1',18063),Handler).serve_forever()

if __name__=='__main__':serve()
