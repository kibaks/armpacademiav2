import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from piper_voice import load_voice

class VoiceTest(unittest.TestCase):
    def test_bounded_cpu_session_preserves_model_configuration(self):
        class Options:
            def __init__(self):self.entries={}
            def add_session_config_entry(self,key,value):self.entries[key]=value
        seen={}
        def session(path,**kwargs):seen.update(path=path,**kwargs);return 'session'
        def voice(**kwargs):return kwargs
        ort=SimpleNamespace(SessionOptions=Options,ExecutionMode=SimpleNamespace(ORT_SEQUENTIAL='sequential'),InferenceSession=session)
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'same-voice.onnx';config={'speaker':'same','sample_rate':22050}
            Path(str(path)+'.json').write_text(json.dumps(config))
            with patch.dict(sys.modules,{'onnxruntime':ort,'piper':SimpleNamespace(PiperVoice=voice),'piper.config':SimpleNamespace(PiperConfig=SimpleNamespace(from_dict=lambda value:value))}):
                result=load_voice(path)
        self.assertEqual(result,{'config':config,'session':'session'})
        self.assertEqual(seen['providers'],['CPUExecutionProvider'])
        options=seen['sess_options']
        self.assertEqual((options.intra_op_num_threads,options.inter_op_num_threads),(2,1))
        self.assertEqual(options.entries['session.intra_op.allow_spinning'],'0')
