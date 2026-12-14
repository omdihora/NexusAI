import base64
import hashlib
import cv2
import numpy as np
from cryptography.fernet import Fernet
from django.conf import settings

MAX_IMAGE_BYTES = 2 * 1024 * 1024
_CASCADE = None


def _get_cascade():
    global _CASCADE
    if _CASCADE is None:
        path = cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
        _CASCADE = cv2.CascadeClassifier(path)
    return _CASCADE


def _fernet() -> Fernet:
    digest = hashlib.sha256(settings.SECRET_KEY.encode('utf-8')).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def decode_image(data_url_or_b64: str) -> np.ndarray:
    if not data_url_or_b64 or not isinstance(data_url_or_b64, str):
        raise ValueError('No camera frame received.')
    raw_b64 = data_url_or_b64.split(',', 1)[1] if ',' in data_url_or_b64 else data_url_or_b64
    try:
        raw_bytes = base64.b64decode(raw_b64, validate=True)
    except Exception:
        raise ValueError('Invalid camera image encoding.')
    if not raw_bytes or len(raw_bytes) > MAX_IMAGE_BYTES:
        raise ValueError('Camera frame is empty or exceeds 2 MB.')
    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError('Could not decode camera frame.')
    return img


def detect_single_face(img_bgr: np.ndarray) -> tuple[dict, np.ndarray]:
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    gray_eq = cv2.equalizeHist(gray)
    h_img, w_img = gray.shape[:2]
    cascade = _get_cascade()
    faces = cascade.detectMultiScale(
        gray_eq,
        scaleFactor=1.1,
        minNeighbors=4,
        minSize=(max(48, w_img // 10), max(48, h_img // 10)),
    )
    if len(faces) == 0:
        raise ValueError('No face detected. Look directly at the camera in good lighting.')
    if len(faces) > 1:
        raise ValueError('Multiple faces detected. Ensure only you are in the frame.')
    x, y, w, h = [int(v) for v in faces[0]]
    roi = gray[y:y + h, x:x + w]
    if roi.size == 0 or float(np.std(roi)) < 10.0:
        raise ValueError('Camera frame is too dark or low contrast.')
    face_128 = cv2.resize(roi, (128, 128), interpolation=cv2.INTER_AREA)
    face_128 = cv2.equalizeHist(face_128)
    box = {'x': x, 'y': y, 'w': w, 'h': h, 'img_w': int(w_img), 'img_h': int(h_img)}
    return box, face_128


def _prep_24x24(face_128: np.ndarray) -> np.ndarray:
    if face_128.shape[:2] != (128, 128):
        face_128 = cv2.resize(face_128, (128, 128), interpolation=cv2.INTER_AREA)
    inner = cv2.resize(face_128[12:116, 12:116], (24, 24), interpolation=cv2.INTER_AREA)
    inner = cv2.equalizeHist(inner)
    return inner.astype(np.float32)


def extract_embedding(face_128: np.ndarray) -> np.ndarray:
    """Compute a compact, lighting-normalized 24x24 inner-face vector (576 dims)."""
    grid = _prep_24x24(face_128).flatten()
    grid = grid - grid.mean()
    norm = float(np.linalg.norm(grid)) or 1.0
    return (grid / norm).astype(np.float32)


def encrypt_embedding(vec: np.ndarray) -> bytes:
    return _fernet().encrypt(vec.astype(np.float32).tobytes())


def decrypt_embedding(token: bytes) -> np.ndarray:
    raw = _fernet().decrypt(bytes(token))
    return np.frombuffer(raw, dtype=np.float32)


def compare_face_with_embedding(live_face_128: np.ndarray, stored_vec: np.ndarray) -> float:
    """Shift-aligned cosine similarity across +/-2 cells on the 24x24 inner-face grid."""
    if stored_vec.size != 576:
        live_vec = extract_embedding(live_face_128)
        na = float(np.linalg.norm(live_vec)) or 1.0
        nb = float(np.linalg.norm(stored_vec)) or 1.0
        return float(np.dot(live_vec / na, stored_vec / nb))

    stored_24 = stored_vec.reshape(24, 24)
    s_crop = stored_24[2:22, 2:22].flatten()
    s_crop = s_crop - s_crop.mean()
    s_norm = float(np.linalg.norm(s_crop)) or 1.0
    s_unit = s_crop / s_norm

    live_24 = _prep_24x24(live_face_128)
    best = -1.0
    for dy in (-2, -1, 0, 1, 2):
        for dx in (-2, -1, 0, 1, 2):
            l_crop = live_24[2 + dy:22 + dy, 2 + dx:22 + dx].flatten()
            l_crop = l_crop - l_crop.mean()
            l_norm = float(np.linalg.norm(l_crop)) or 1.0
            sim = float(np.dot(s_unit, l_crop / l_norm))
            if sim > best:
                best = sim
    return best
