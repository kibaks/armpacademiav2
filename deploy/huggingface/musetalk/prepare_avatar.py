"""Bake the fixed tutor materials on the CPU image builder, not on a paid GPU."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace


def prepare_source(root):
    import imageio_ffmpeg
    source = root / 'data/academia/source.mp4'
    marker = source.with_suffix('.sha256')
    digest = hashlib.sha256((source.parent / 'source-input.mp4').read_bytes()).hexdigest()
    if not source.is_file() or not marker.is_file() or marker.read_text() != digest:
        temporary = source.with_name('source.preparing.mp4')
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-y',
            '-i', str(source.parent / 'source-input.mp4'), '-an', '-vf',
            'fps=25,scale=-2:480,setpts=PTS-STARTPTS', '-c:v', 'libx264',
            '-preset', 'fast', str(temporary)], check=True, timeout=60)
        temporary.replace(source)
        marker.write_text(digest)
    reply = source.parent / 'reply.wav'
    if not reply.is_file():
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-y',
            '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '2', str(reply)],
            check=True, timeout=30)
    return source


def main():
    root = Path(sys.argv[1]).resolve() / 'MuseTalk'
    os.chdir(root)
    sys.path.insert(0, str(root))
    import torch
    torch.set_num_threads(4)
    if torch.cuda.is_available():
        raise RuntimeError('Avatar baking belongs on the CPU builder')
    source = prepare_source(root)
    import scripts.realtime_inference as rt
    from musetalk.models.vae import VAE
    from musetalk.utils.face_parsing import FaceParsing
    rt.args = SimpleNamespace(version='v15', extra_margin=10, parsing_mode='jaw')
    rt.vae = VAE(model_path='models/sd-vae', use_float16=False)
    rt.fp = FaceParsing(left_cheek_width=90, right_cheek_width=90)
    avatar_id = 'academia-' + hashlib.sha256(source.read_bytes()).hexdigest()[:16]
    cache = Path('results/v15/avatars') / avatar_id
    # The image build is atomic: an interrupted build cannot publish partial data.
    with torch.inference_mode():
        avatar = rt.Avatar(avatar_id, str(source), 0, 20, True)
    count = len(avatar.frame_list_cycle)
    if count == 0 or any(len(getattr(avatar, attr)) != count for attr in (
        'coord_list_cycle', 'input_latent_list_cycle', 'mask_coords_list_cycle', 'mask_list_cycle')):
        raise RuntimeError('Incomplete tutor materials')
    torch.save([latent.cpu().half() for latent in avatar.input_latent_list_cycle], cache / 'latents.pt')
    (cache / 'academia-ready.json').write_text(json.dumps({'version': 1, 'frames': count}))
    print('ACADEMIA_AVATAR_BAKED frames=' + str(count), flush=True)


if __name__ == '__main__':
    main()
