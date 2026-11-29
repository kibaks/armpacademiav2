import json
from pathlib import Path
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from national_engine import TranslationEngine, LANGUAGES, translation_segments, french_copy
from translation_worker import TranslationClient

class SegmentsTest(unittest.TestCase):
    def test_french_prose_is_not_mistaken_for_a_national_translation(self):
        self.assertTrue(french_copy('Le soumissionnaire est en train de préparer son offre.'))
        self.assertFalse(french_copy('Mtoaji anatayarisha zabuni yake.'))
        self.assertFalse(french_copy('Muntu yina ke pesa makabu ke yidika dikabu na yandi.'))
        self.assertFalse(french_copy('ARMP ; DAO ; soumissionnaire.'))
        self.assertFalse(french_copy('Article 7 de la Loi n°10/010 du 27 avril 2010.'))

    def test_long_paragraph_keeps_every_character_and_accents(self):
        text=('L’ARMP précise le marché public. Mbɔ́tɛ ɛ́. ')*40
        chunks=translation_segments(text,len,80)
        self.assertEqual(''.join(chunks),text)
        self.assertTrue(all(len(value)<=80 for value in chunks))
        self.assertEqual(translation_segments('Mbɔ́tɛ.',len,80),['Mbɔ́tɛ.'])
        with self.assertRaises(ValueError):translation_segments('a'*81,len,80)

    def test_source_language_changes_per_request_without_reloading_model(self):
        engine=TranslationEngine.__new__(TranslationEngine)
        engine.lock=threading.Lock();engine.tokenizer=SimpleNamespace(src_lang=None)
        seen=[]
        def translate(body,text,deadline):
            seen.append(engine.tokenizer.src_lang)
            return {'text':text,'language':body['language']}
        engine._translate=translate
        for language in ['ln','sw','kg','lua','fr']:
            target='fr' if language!='fr' else 'ln'
            engine.translate({'sourceLanguage':language,'language':target},'Mbɔ́tɛ.')
        self.assertEqual(seen,[LANGUAGES[code] for code in ['ln','sw','kg','lua','fr']])

class ClientTest(unittest.TestCase):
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
            self.assertEqual(kwargs['env']['CUDA_VISIBLE_DEVICES'],'')
            self.assertEqual(kwargs['env']['NATIONAL_DEVICE'],'cpu')
            process=Process();started.append(process);return process
        def request(req,timeout):
            self.assertGreater(timeout,0);self.assertLessEqual(timeout,60)
            if isinstance(req,str):return Response({'ready':True})
            body=json.loads(req.data);requests.append(body)
            return Response({'text':'Mbɔ́tɛ.','language':body['language']})
        with tempfile.TemporaryDirectory() as folder, patch('translation_worker.subprocess.Popen',side_effect=spawn), patch('translation_worker.urllib.request.urlopen',side_effect=request):
            client=TranslationClient(Path(folder),Path(folder))
            for language in ['ln','sw','kg','lua']:
                result=client.request({'text':'Bonjour.','language':language})
                self.assertEqual(result['language'],language)
                self.assertEqual(result['text'],'Mbɔ́tɛ.')
            self.assertEqual(len(started),1);self.assertEqual(len(requests),4)
            started[0].code=1
            client.request({'text':'Bonjour.','language':'ln'})
            self.assertEqual(len(started),2)
            client.close();self.assertIsNone(client.process)

if __name__=='__main__':unittest.main()
