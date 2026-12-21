"""Download a fixed revision of the optional CPU speaker model."""
import os
from pathlib import Path
import requests

REVISION = '0f99f2d0ebe89ac095bcc5903c4dd8f72b367286'
MODEL = 'speechbrain/spkrec-ecapa-voxceleb'
DIRECTORY = Path(os.environ.get('VOICE_MODEL_DIR', '.venv/voice-model')).resolve()


def download():
    DIRECTORY.mkdir(parents=True, exist_ok=True)
    for filename in ('label_encoder.txt', 'hyperparams.yaml', 'embedding_model.ckpt', 'classifier.ckpt', 'mean_var_norm_emb.ckpt'):
        target = DIRECTORY / filename
        temp = target.with_suffix('.partial')
        with requests.get(f'https://huggingface.co/{MODEL}/resolve/{REVISION}/{filename}',
                          timeout=90, stream=True) as response:
            response.raise_for_status()
            with temp.open('wb') as output:
                for chunk in response.iter_content(1024 * 128):
                    output.write(chunk)
        temp.replace(target)
        print(filename, target.stat().st_size, flush=True)
    print('VOICE_MODEL_DIR=', DIRECTORY)
    print('VOICE_MODEL_REVISION=', REVISION)


if __name__ == '__main__':
    download()
