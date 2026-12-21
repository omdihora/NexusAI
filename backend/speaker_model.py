"""Pinned Apache-2.0 3D-Speaker CAM++ model for CPU-only deployments."""
import hashlib
import os
import tempfile
from pathlib import Path

import requests

NAME = '3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx'
DIGEST = '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5'
URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/' + NAME
MODEL_PATH = Path(__file__).resolve().parent / '.speaker_models' / NAME


def valid(path):
    if not path.is_file():
        return False
    with path.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest() == DIGEST


def prepare():
    if valid(MODEL_PATH):
        return MODEL_PATH
    MODEL_PATH.parent.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=MODEL_PATH.parent, delete=False) as output:
        temp = Path(output.name)
    try:
        with requests.get(URL, stream=True, timeout=(10, 60)) as response:
            response.raise_for_status()
            with temp.open('wb') as dest:
                for block in response.iter_content(131072):
                    dest.write(block)
        if not valid(temp):
            raise RuntimeError('Speaker model checksum mismatch')
        os.replace(temp, MODEL_PATH)
        return MODEL_PATH
    finally:
        temp.unlink(missing_ok=True)


def load():
    import sherpa_onnx
    config = sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=str(prepare()), num_threads=1)
    return sherpa_onnx.SpeakerEmbeddingExtractor(config)


if __name__ == '__main__':
    print('Speaker model ready:', load().dim)
