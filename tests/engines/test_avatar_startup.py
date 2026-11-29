import importlib.util
import json
from pathlib import Path
import pickle
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2] / 'deploy/huggingface/musetalk'
def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

class AvatarStartupTests(unittest.TestCase):
    def test_source_is_prepared_once_and_invalidated_when_portrait_changes(self):
        module = load('prepare_avatar')
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            data = root / 'data/academia'
            data.mkdir(parents=True)
            (data / 'source-input.mp4').write_bytes(b'portrait-v1')
            def ffmpeg(command, **kwargs):
                Path(command[-1]).write_bytes(b'converted-media')
            with patch.dict(sys.modules, {'imageio_ffmpeg': SimpleNamespace(get_ffmpeg_exe=lambda: 'ffmpeg')}), patch.object(module.subprocess, 'run', side_effect=ffmpeg) as run:
                module.prepare_source(root)
                self.assertEqual(run.call_count, 2)
                module.prepare_source(root)
                self.assertEqual(run.call_count, 2)
                (data / 'source-input.mp4').write_bytes(b'portrait-v2')
                module.prepare_source(root)
                self.assertEqual(run.call_count, 3)

    def test_cached_avatar_loads_on_cpu_without_face_detector_import(self):
        module = load('cached_avatar')
        with tempfile.TemporaryDirectory() as folder:
            cache = Path(folder)
            (cache / 'academia-ready.json').write_text(json.dumps({'version': 1, 'frames': 2}))
            for filename in ('coords.pkl', 'mask_coords.pkl'):
                (cache / filename).write_bytes(pickle.dumps([(1, 2, 3, 4)] * 2))
            for dirname in ('full_imgs', 'mask'):
                (cache / dirname).mkdir()
                for index in range(2): (cache / dirname / f'{index:08d}.png').write_bytes(b'image')
            calls = []
            def latents(path, **kwargs):
                calls.append(kwargs)
                return [object(), object()]
            modules = {'torch': SimpleNamespace(load=latents), 'cv2': SimpleNamespace(imread=lambda path: object())}
            with patch.dict(sys.modules, modules):
                avatar = module.load_avatar(cache)
                self.assertEqual(len(avatar.frame_list_cycle), 2)
                self.assertEqual(calls, [{'map_location': 'cpu', 'weights_only': True}])
                (cache / 'mask/00000001.png').unlink()
                with self.assertRaisesRegex(ValueError, 'Incomplete'): module.load_avatar(cache)

if __name__ == '__main__': unittest.main()
