import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from voice_worker import VoiceClient

class VoiceClientTest(unittest.TestCase):
    def test_one_cpu_process_reused_for_all_languages_and_restarted_after_exit(self):
        started=[];requests=[]
        class Process:
            code=None
            def poll(self):return self.code
            def terminate(self):self.code=-15
            def kill(self):self.code=-9
            def wait(self,timeout):return self.code
        class Response:
            def __init__(self,data):self.data=json.dumps(data).encode()
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self,*args):return self.data
        def spawn(args,**kwargs):
            self.assertEqual(kwargs['env']['ACADEMIA_FFMPEG'],'ffmpeg')
            self.assertEqual(kwargs['env']['NATIONAL_DEVICE'],'cuda:0')
            process=Process();started.append(process);return process
        def request(req,timeout):
            self.assertGreater(timeout,0);self.assertLessEqual(timeout,60)
            if isinstance(req,str):return Response({'ready':True})
            body=json.loads(req.data);requests.append(body)
            return Response({'audioData':'sample','language':body['language']})
        with tempfile.TemporaryDirectory() as folder, patch('voice_worker.subprocess.Popen',side_effect=spawn), patch('voice_worker.urllib.request.urlopen',side_effect=request):
            client=VoiceClient(Path(folder),Path(folder),'ffmpeg')
            for language in ['ln','sw','kg','lua']:
                result=client.request({'text':'Bonjour.','language':language})
                self.assertEqual(result['language'],language)
                self.assertEqual(result['audioData'],'sample')
            self.assertEqual(len(started),1);self.assertEqual(len(requests),4)
            started[0].code=1
            client.request({'text':'Bonjour.','language':'ln'})
            self.assertEqual(len(started),2)
            client.close();self.assertIsNone(client.process)


class TimeoutTest(unittest.TestCase):
    def test_failed_request_kills_cuda_process_before_returning(self):
        class Process:
            code=None
            def poll(self):return self.code
            def terminate(self):self.code=-15
            def wait(self,timeout):return self.code
        client=VoiceClient('/tmp','/tmp','ffmpeg')
        process=Process();client.process=process;client.ready=True
        with patch('voice_worker.urllib.request.urlopen',side_effect=TimeoutError):
            with self.assertRaises(TimeoutError):client.request({'text':'Mbote.','language':'ln'})
        self.assertEqual(process.code,-15)
        self.assertIsNone(client.process)
