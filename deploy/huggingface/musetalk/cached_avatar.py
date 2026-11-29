"""Load trusted, image-baked avatar data without importing face detectors."""
import json
import pickle
from types import SimpleNamespace


def load_avatar(cache):
    import cv2
    import torch
    manifest = json.loads((cache / 'academia-ready.json').read_text())
    count = manifest['frames']
    if manifest.get('version') != 1 or not isinstance(count, int) or count < 1:
        raise ValueError('Invalid baked avatar manifest')
    def coordinates(name):
        with (cache / name).open('rb') as file:
            return pickle.load(file)
    def images(name):
        paths = sorted((cache / name).glob('*.png'), key=lambda p: int(p.stem))
        values = [cv2.imread(str(path)) for path in paths]
        if len(values) != count or any(image is None for image in values):
            raise ValueError('Incomplete baked avatar images')
        return values
    avatar = SimpleNamespace(
        input_latent_list_cycle=torch.load(cache / 'latents.pt', map_location='cpu', weights_only=True),
        coord_list_cycle=coordinates('coords.pkl'),
        mask_coords_list_cycle=coordinates('mask_coords.pkl'),
        frame_list_cycle=images('full_imgs'), mask_list_cycle=images('mask'))
    if any(len(value) != count for value in vars(avatar).values()):
        raise ValueError('Incomplete baked avatar data')
    return avatar
