"""Keep Piper on bounded CPU threads, leaving capacity for chat and encoding."""
import json
from pathlib import Path


def load_voice(model_path):
    import onnxruntime as ort
    from piper import PiperVoice
    from piper.config import PiperConfig
    path=Path(model_path)
    options=ort.SessionOptions()
    options.intra_op_num_threads=2
    options.inter_op_num_threads=1
    options.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL
    options.add_session_config_entry('session.intra_op.allow_spinning','0')
    options.add_session_config_entry('session.inter_op.allow_spinning','0')
    return PiperVoice(config=PiperConfig.from_dict(json.loads(Path(str(path)+'.json').read_text())),
        session=ort.InferenceSession(str(path),sess_options=options,providers=['CPUExecutionProvider']))
