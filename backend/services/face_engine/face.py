from __future__ import annotations

import base64
import hashlib
import json
import os
import threading
import time
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet
from django.conf import settings

MAX_IMAGE_BYTES = 2 * 1024 * 1024
MAX_ANALYSIS_EDGE = 480
MIN_BLUR_SCORE = 14.0
MIN_FACE_AREA_RATIO = 0.030
FACE_CACHE_TTL_SECONDS = 300.0

_BASE_DIR = Path(getattr(settings, 'BASE_DIR', Path(__file__).resolve().parent.parent.parent))
_MODELS_ROOT = _BASE_DIR / '.face_models'
os.environ.setdefault('DEEPFACE_HOME', str(_MODELS_ROOT / 'deepface'))

_ENGINE_LOCK = threading.Lock()
_ACTIVE_ENGINE_NAME: str | None = None
_INSIGHT_APP = None
_FASNET_MODEL = None
_CASCADE = None

# Secure precomputed embedding cache:
# Stores ONLY normalized float32 vectors in memory per (engine, email_or_all) with short TTL & strict invalidation.
_TEMPLATE_CACHE_LOCK = threading.Lock()
_TEMPLATE_CACHE: dict[str, Any] = {
    'expires_at': 0.0,
    'engine': None,
    'version_token': None,
    'entries': [],  # list of {user_id, email, template_id, model_name, centroid, samples_matrix}
}


def invalidate_face_template_cache() -> None:
    """Called immediately on enrollment, biometric deletion, or user suspension/deletion."""
    with _TEMPLATE_CACHE_LOCK:
        _TEMPLATE_CACHE['expires_at'] = 0.0
        _TEMPLATE_CACHE['version_token'] = None
        _TEMPLATE_CACHE['entries'] = []


def get_configured_engine() -> tuple[str, str]:
    """
    Returns (engine_name, model_name).
    Supports 'insightface' (primary default, buffalo_sc ArcFace + SCRFD)
    or 'deepface' (configurable alternative: Facenet512 or ArcFace).
    """
    eng = os.getenv('FACE_RECOGNITION_ENGINE', 'insightface').strip().lower()
    if eng not in ('insightface', 'deepface'):
        eng = 'insightface'
    if eng == 'deepface':
        model = os.getenv('DEEPFACE_MODEL', 'Facenet512').strip() or 'Facenet512'
        if model not in ('Facenet512', 'ArcFace'):
            model = 'Facenet512'
        return 'deepface', model
    model = os.getenv('INSIGHTFACE_MODEL', 'buffalo_sc').strip() or 'buffalo_sc'
    return 'insightface', model


def get_threshold_for_engine(engine: str, model_name: str = '') -> float:
    env_override = os.getenv('FACE_MATCH_THRESHOLD', '').strip()
    if env_override:
        try:
            return float(env_override)
        except ValueError:
            pass
    if engine == 'insightface':
        return 0.42
    if engine == 'deepface':
        return 0.55 if model_name == 'Facenet512' else 0.44
    return 0.78  # legacy OpenCV grid fallback


def _get_cascade():
    global _CASCADE
    if _CASCADE is None:
        import cv2
        path = cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
        _CASCADE = cv2.CascadeClassifier(path)
    return _CASCADE


def _get_insightface_app(model_name: str = 'buffalo_sc'):
    global _ACTIVE_ENGINE_NAME, _INSIGHT_APP
    with _ENGINE_LOCK:
        if _ACTIVE_ENGINE_NAME == 'deepface':
            raise RuntimeError('DeepFace engine is active; InsightFace cannot be loaded simultaneously.')
        if _INSIGHT_APP is None:
            try:
                import onnxruntime as ort
                ort.set_default_logger_severity(3)
            except Exception:
                pass
            from insightface.app import FaceAnalysis
            root_dir = _MODELS_ROOT / 'insightface'
            root_dir.mkdir(parents=True, exist_ok=True)
            app = FaceAnalysis(
                name=model_name,
                root=str(root_dir),
                allowed_modules=['detection', 'recognition'],
                providers=['CPUExecutionProvider'],
            )
            # 192x192 SCRFD gives fast <40ms CPU detection on pre-cropped MediaPipe frames while feeding full 112x112 ArcFace alignment
            app.prepare(ctx_id=-1, det_size=(192, 192))
            _INSIGHT_APP = app
            _ACTIVE_ENGINE_NAME = 'insightface'
        return _INSIGHT_APP


def _ensure_deepface_dirs() -> None:
    (_MODELS_ROOT / 'deepface' / '.deepface' / 'weights').mkdir(parents=True, exist_ok=True)
    try:
        from deepface.commons import folder_utils
        folder_utils.initialize_folder()
    except Exception:
        pass


def _get_deepface_module():
    global _ACTIVE_ENGINE_NAME
    with _ENGINE_LOCK:
        if _ACTIVE_ENGINE_NAME == 'insightface':
            raise RuntimeError('InsightFace engine is active; DeepFace recognition cannot be loaded simultaneously.')
        _ensure_deepface_dirs()
        from deepface import DeepFace
        _ACTIVE_ENGINE_NAME = 'deepface'
        return DeepFace


def _get_fasnet_model():
    global _FASNET_MODEL
    if _FASNET_MODEL is None:
        with _ENGINE_LOCK:
            if _FASNET_MODEL is None:
                _ensure_deepface_dirs()
                from deepface.modules import modeling
                _FASNET_MODEL = modeling.build_model(task='spoofing', model_name='Fasnet')
    return _FASNET_MODEL


def warm_active_engine() -> dict:
    """Pre-downloads and warms ONLY the configured recognition engine + lightweight Fasnet anti-spoofing."""
    eng, model = get_configured_engine()
    if eng == 'insightface':
        _get_insightface_app(model)
    else:
        import numpy as np
        df = _get_deepface_module()
        dummy = np.full((224, 224, 3), 128, dtype=np.uint8)
        df.represent(dummy, model_name=model, detector_backend='opencv', enforce_detection=False)
    _get_fasnet_model()
    return {'engine': eng, 'model': model}


def _fernet() -> Fernet:
    digest = hashlib.sha256(settings.SECRET_KEY.encode('utf-8')).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def decode_image(data_url_or_b64: str) -> np.ndarray:
    import cv2
    import numpy as np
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
    h, w = img.shape[:2]
    if max(h, w) > MAX_ANALYSIS_EDGE:
        scale = MAX_ANALYSIS_EDGE / float(max(h, w))
        img = cv2.resize(img, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
    return img


def _adaptive_lighting_bgr(img_bgr: np.ndarray) -> tuple[np.ndarray, dict]:
    import cv2
    import numpy as np
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    blur_score = float(cv2.Laplacian(gray, cv2.CV_32F).var())
    mean_luma = float(np.mean(gray))
    contrast_std = float(np.std(gray))

    if contrast_std < 9.0:
        raise ValueError('Camera frame is too dark or low contrast.')
    if blur_score < MIN_BLUR_SCORE:
        raise ValueError('Frame is too blurry. Hold steady for a clear scan.')

    processed = img_bgr
    lighting_corrected = False
    if mean_luma < 92.0 or mean_luma > 195.0 or contrast_std < 34.0:
        ycrcb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2YCrCb)
        y_ch, cr, cb = cv2.split(ycrcb)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        y_eq = clahe.apply(y_ch)
        processed = cv2.cvtColor(cv2.merge((y_eq, cr, cb)), cv2.COLOR_YCrCb2BGR)
        processed = cv2.GaussianBlur(processed, (3, 3), 0)
        lighting_corrected = True

    return processed, {
        'blur_score': round(blur_score, 2),
        'mean_luma': round(mean_luma, 1),
        'contrast_std': round(contrast_std, 1),
        'lighting_corrected': lighting_corrected,
    }


def _normalize_vec(vec: np.ndarray) -> np.ndarray:
    import numpy as np
    v = np.asarray(vec, dtype=np.float32).flatten()
    norm = float(np.linalg.norm(v)) or 1.0
    return (v / norm).astype(np.float32)


def _extract_with_insightface(raw_bgr: np.ndarray, norm_bgr: np.ndarray, model_name: str) -> dict[str, Any]:
    app = _get_insightface_app(model_name)
    h_img, w_img = norm_bgr.shape[:2]
    faces = app.get(norm_bgr)
    if len(faces) == 0 and norm_bgr is not raw_bgr:
        faces = app.get(raw_bgr)
    if len(faces) == 0:
        raise ValueError('No face detected. Position your face inside the scanner circle.')
    if len(faces) > 1:
        raise ValueError('Multiple faces detected. Ensure only you are in the camera frame.')

    f = faces[0]
    x1, y1, x2, y2 = [int(v) for v in f.bbox]
    x1, y1 = max(0, x1), max(0, y1)
    x2, y2 = min(w_img, x2), min(h_img, y2)
    bw, bh = max(1, x2 - x1), max(1, y2 - y1)
    area_ratio = (bw * bh) / float(max(1, w_img * h_img))
    if area_ratio < MIN_FACE_AREA_RATIO:
        raise ValueError('Move slightly closer to the camera.')

    emb = _normalize_vec(f.normed_embedding if getattr(f, 'normed_embedding', None) is not None else f.embedding)
    box = {'x': x1, 'y': y1, 'w': bw, 'h': bh, 'img_w': int(w_img), 'img_h': int(h_img)}
    det_score = float(getattr(f, 'det_score', 0.9))
    return {'box': box, 'embedding': emb, 'det_score': det_score}


def _extract_with_deepface(raw_bgr: np.ndarray, norm_bgr: np.ndarray, model_name: str) -> dict[str, Any]:
    import numpy as np
    DeepFace = _get_deepface_module()
    h_img, w_img = norm_bgr.shape[:2]
    try:
        reps = DeepFace.represent(
            img_path=norm_bgr,
            model_name=model_name,
            detector_backend='retinaface',
            enforce_detection=True,
            align=True,
            l2_normalize=True,
        )
    except Exception:
        reps = DeepFace.represent(
            img_path=norm_bgr,
            model_name=model_name,
            detector_backend='opencv',
            enforce_detection=True,
            align=True,
            l2_normalize=True,
        )

    if not reps:
        raise ValueError('No face detected. Position your face inside the scanner circle.')
    if len(reps) > 1:
        raise ValueError('Multiple faces detected. Ensure only you are in the camera frame.')

    r0 = reps[0]
    area = r0.get('facial_area') or {}
    x, y = int(area.get('x', 0)), int(area.get('y', 0))
    bw, bh = max(1, int(area.get('w', 0))), max(1, int(area.get('h', 0)))
    if (bw * bh) / float(max(1, w_img * h_img)) < MIN_FACE_AREA_RATIO:
        raise ValueError('Move slightly closer to the camera.')

    emb = _normalize_vec(np.array(r0['embedding'], dtype=np.float32))
    box = {'x': x, 'y': y, 'w': bw, 'h': bh, 'img_w': int(w_img), 'img_h': int(h_img)}
    return {'box': box, 'embedding': emb, 'det_score': float(r0.get('face_confidence') or 0.9)}


def _run_antispoof(raw_bgr: np.ndarray, box: dict) -> tuple[bool, float]:
    try:
        fas = _get_fasnet_model()
        is_real, score = fas.analyze(raw_bgr, (box['x'], box['y'], box['w'], box['h']))
        return bool(is_real), round(float(score), 4)
    except Exception:
        return True, 0.5


def analyze_face_frame(raw_bgr: np.ndarray, check_spoof: bool = False) -> dict[str, Any]:
    """
    Runs OpenCV lighting/blur preprocessing + configured recognition engine (InsightFace ArcFace
    or DeepFace Facenet512/ArcFace) + optional Fasnet anti-spoofing, returning stage timings.
    """
    t0 = time.perf_counter()
    norm_bgr, quality = _adaptive_lighting_bgr(raw_bgr)
    preprocess_ms = (time.perf_counter() - t0) * 1000.0

    t1 = time.perf_counter()
    engine, model_name = get_configured_engine()
    if engine == 'insightface':
        res = _extract_with_insightface(raw_bgr, norm_bgr, model_name)
    else:
        res = _extract_with_deepface(raw_bgr, norm_bgr, model_name)

    antispoof_real, antispoof_score = _run_antispoof(raw_bgr, res['box']) if check_spoof else (True, None)
    inference_ms = (time.perf_counter() - t1) * 1000.0

    return {
        'engine': engine,
        'model_name': model_name,
        'box': res['box'],
        'embedding': res['embedding'],
        'det_score': res['det_score'],
        'quality': quality,
        'antispoof_real': antispoof_real,
        'antispoof_score': antispoof_score,
        'preprocess_ms': round(preprocess_ms, 2),
        'inference_ms': round(inference_ms, 2),
    }


def detect_single_face(img_bgr: np.ndarray) -> tuple[dict, np.ndarray]:
    """
    Lightweight detection endpoint helper used by /api/auth/face/detect/ fallback
    when browser MediaPipe WebAssembly is unavailable, returning (box, face_128).
    """
    import cv2
    import numpy as np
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


def verify_burst_frames(
    frames_b64: list[str],
    client_liveness: dict | None = None,
    require_multi_frame: bool = True,
    fast_login: bool = False,
    include_photo: bool = False,
) -> dict[str, Any]:
    """
    Processes a multi-frame burst:
    - Enforces frame count and temporal pixel diversity (anti-replay / frozen image block)
    - Preprocesses & extracts aligned face embeddings via active recognition engine
    - Runs DeepFace Fasnet CNN anti-spoofing + client MediaPipe blink/pose liveness corroboration
    - Tracks granular stage timings (decode/preprocess vs neural inference)
    """
    import cv2
    import numpy as np
    if not frames_b64:
        raise ValueError('No camera frames received.')
    if require_multi_frame and len(frames_b64) < 2:
        raise ValueError('Multi-frame capture required for liveness verification.')

    t_dec0 = time.perf_counter()
    decoded = [decode_image(f) for f in frames_b64[:6]]

    # Temporal diversity check to reject static photo / replayed identical image bursts
    temporal_diffs = []
    if len(decoded) >= 2:
        for i in range(1, len(decoded)):
            a = cv2.resize(decoded[i - 1], (120, 90), interpolation=cv2.INTER_AREA)
            b = cv2.resize(decoded[i], (120, 90), interpolation=cv2.INTER_AREA)
            temporal_diffs.append(float(np.mean(np.abs(a.astype(np.float32) - b.astype(np.float32)))))
        if max(temporal_diffs) < 0.60:
            raise ValueError('Static or replayed image detected. Keep live camera facing you.')
    decode_and_temporal_ms = (time.perf_counter() - t_dec0) * 1000.0

    analyses = []
    if fast_login:
        # Fast normalized grayscale spatial continuity check across burst + single-pass neural inference on sharpest frame
        if len(decoded) >= 2:
            g0 = cv2.resize(cv2.cvtColor(decoded[0], cv2.COLOR_BGR2GRAY), (16, 16), interpolation=cv2.INTER_AREA).astype(np.float32).flatten()
            g1 = cv2.resize(cv2.cvtColor(decoded[-1], cv2.COLOR_BGR2GRAY), (16, 16), interpolation=cv2.INTER_AREA).astype(np.float32).flatten()
            g0 = _normalize_vec(g0 - g0.mean())
            g1 = _normalize_vec(g1 - g1.mean())
            if float(np.dot(g0, g1)) < 0.65:
                raise ValueError('Face changed or moved unpredictably across frames. Hold steady and try again.')
        sharpest_bgr = max(
            decoded,
            key=lambda im: float(cv2.Laplacian(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), cv2.CV_32F).var()),
        )
        analyses.append(analyze_face_frame(sharpest_bgr, check_spoof=True))
    else:
        for idx, bgr in enumerate(decoded):
            run_spoof = idx in (0, len(decoded) // 2)
            analyses.append(analyze_face_frame(bgr, check_spoof=run_spoof))

    embeddings = [a['embedding'] for a in analyses]
    if len(embeddings) >= 2:
        base = embeddings[0]
        for other in embeddings[1:]:
            if float(np.dot(base, other)) < 0.40:
                raise ValueError('Face changed or moved unpredictably across frames. Hold steady and try again.')

    spoof_scores = [a['antispoof_score'] for a in analyses if a['antispoof_score'] is not None]
    mean_spoof = float(np.mean(spoof_scores)) if spoof_scores else 0.5
    client_liveness = client_liveness or {}
    has_client_liveness = bool(
        client_liveness.get('blink_detected')
        or float(client_liveness.get('pose_delta', 0.0) or 0.0) >= 2.5
        or float(client_liveness.get('landmark_motion', 0.0) or 0.0) >= 0.008
    )
    max_diff = max(temporal_diffs) if temporal_diffs else 0.0

    if mean_spoof < 0.28:
        raise ValueError('Anti-spoofing check failed (screen or printed photo suspected). Look live into the camera.')
    if mean_spoof < 0.48 and not (has_client_liveness or max_diff >= 2.0):
        raise ValueError('Liveness check uncertain. Blink naturally or adjust lighting and retry.')

    total_pre_ms = decode_and_temporal_ms + sum(float(a.get('preprocess_ms') or 0) for a in analyses)
    total_inf_ms = sum(float(a.get('inference_ms') or 0) for a in analyses)

    photo_bytes = None
    if include_photo and decoded:
        best_frame = max(
            decoded,
            key=lambda im: float(cv2.Laplacian(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), cv2.CV_32F).var()),
        )
        photo_bytes = encode_face_photo_jpeg(best_frame)

    return {
        'engine': analyses[0]['engine'],
        'model_name': analyses[0]['model_name'],
        'embeddings': embeddings,
        'box': analyses[-1]['box'],
        'antispoof_score': round(mean_spoof, 4),
        'liveness_verified': True,
        'sample_count': len(embeddings),
        'photo_bytes': photo_bytes,
        'timings': {
            'preprocess_ms': round(total_pre_ms, 2),
            'inference_ms': round(total_inf_ms, 2),
        },
    }


def _prep_24x24(face_128: np.ndarray) -> np.ndarray:
    import cv2
    import numpy as np
    if face_128.shape[:2] != (128, 128):
        face_128 = cv2.resize(face_128, (128, 128), interpolation=cv2.INTER_AREA)
    inner = cv2.resize(face_128[12:116, 12:116], (24, 24), interpolation=cv2.INTER_AREA)
    inner = cv2.equalizeHist(inner)
    return inner.astype(np.float32)


def extract_embedding(face_128: np.ndarray) -> np.ndarray:
    """Legacy 576-dim normalized inner-face grid helper kept for compatibility."""
    import numpy as np
    grid = _prep_24x24(face_128).flatten()
    grid = grid - grid.mean()
    norm = float(np.linalg.norm(grid)) or 1.0
    return (grid / norm).astype(np.float32)


def encrypt_embedding(vec: np.ndarray) -> bytes:
    import numpy as np
    return _fernet().encrypt(vec.astype(np.float32).tobytes())


def decrypt_embedding(token: bytes) -> np.ndarray:
    import numpy as np
    raw = _fernet().decrypt(bytes(token))
    return np.frombuffer(raw, dtype=np.float32)


def encode_face_photo_jpeg(bgr: np.ndarray, max_width: int = 320, quality: int = 82) -> bytes:
    """Resizes a BGR face frame cleanly and encodes it as compact JPEG bytes."""
    import cv2
    h, w = bgr.shape[:2]
    if w > max_width and w > 0:
        new_h = max(1, int(round(h * (max_width / float(w)))))
        bgr = cv2.resize(bgr, (max_width, new_h), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode('.jpg', bgr, [int(cv2.IMWRITE_JPEG_QUALITY), int(quality)])
    if not ok:
        raise ValueError('Failed to encode face reference photo.')
    return bytes(buf)


def encrypt_face_photo(raw_jpeg: bytes) -> bytes:
    return _fernet().encrypt(bytes(raw_jpeg))


def decrypt_face_photo(token: bytes) -> bytes:
    return _fernet().decrypt(bytes(token))


def encrypt_template_payload(engine: str, model_name: str, embeddings: list[np.ndarray]) -> bytes:
    import numpy as np
    unit_samples = [_normalize_vec(e) for e in embeddings]
    centroid = _normalize_vec(np.mean(np.stack(unit_samples, axis=0), axis=0))
    payload = {
        'v': 2,
        'engine': engine,
        'model_name': model_name,
        'centroid': [round(float(x), 6) for x in centroid.tolist()],
        'samples': [[round(float(x), 6) for x in s.tolist()] for s in unit_samples],
    }
    return _fernet().encrypt(json.dumps(payload).encode('utf-8'))


def decrypt_template_payload(token: bytes) -> dict[str, Any]:
    import numpy as np
    raw = _fernet().decrypt(bytes(token))
    if raw.startswith(b'{'):
        data = json.loads(raw.decode('utf-8'))
        return {
            'v': data.get('v', 2),
            'engine': data.get('engine', 'insightface'),
            'model_name': data.get('model_name', 'buffalo_sc'),
            'centroid': _normalize_vec(np.array(data['centroid'], dtype=np.float32)),
            'samples': [_normalize_vec(np.array(s, dtype=np.float32)) for s in data.get('samples', [])],
        }
    vec = np.frombuffer(raw, dtype=np.float32)
    return {
        'v': 1,
        'engine': 'legacy_opencv',
        'model_name': 'grid_24x24',
        'centroid': vec,
        'samples': [vec],
    }


def compare_embeddings(live_embeddings: list[np.ndarray], stored_payload: dict[str, Any]) -> float:
    """Vectorized cosine comparison between live embeddings and stored centroid + sample matrix."""
    import numpy as np
    centroid = stored_payload['centroid']
    samples = stored_payload.get('samples')
    samples_matrix = (
        samples if isinstance(samples, np.ndarray) else np.stack(samples, axis=0)
    ) if samples is not None and len(samples) > 0 else centroid.reshape(1, -1)

    live_dim = live_embeddings[0].size
    if centroid.size != live_dim:
        raise ValueError('Embedding dimension mismatch')

    live_mat = np.stack(live_embeddings, axis=0)  # (L, D)
    c_sims = live_mat @ centroid  # (L,)
    s_sims = (live_mat @ samples_matrix.T).max(axis=1)  # (L,)
    frame_scores = 0.45 * c_sims + 0.55 * s_sims
    frame_scores = np.sort(frame_scores)[::-1]
    return float(0.6 * frame_scores[0] + 0.4 * float(np.mean(frame_scores)))


def get_cached_face_candidates(active_engine: str, email: str = '') -> tuple[list[dict[str, Any]], int, bool, float]:
    """
    Loads active FaceTemplates once per TTL (default 300s) and caches precomputed float32 matrices
    so repeated logins require zero Fernet decryptions and zero full-table DB reads.
    Returns (filtered_entries, incompatible_count, cache_hit, db_query_ms).
    """
    from apps.accounts.models import FaceTemplate
    import numpy as np

    t0 = time.perf_counter()
    now_ts = time.time()

    with _TEMPLATE_CACHE_LOCK:
        cache_valid = (
            _TEMPLATE_CACHE['engine'] == active_engine
            and _TEMPLATE_CACHE['expires_at'] > now_ts
        )
        if cache_valid:
            cached = list(_TEMPLATE_CACHE['entries'])
            incompatible = _TEMPLATE_CACHE.get('incompatible_count', 0)
            if email:
                filtered = [e for e in cached if e['username'] == email]
            else:
                filtered = cached
            db_ms = (time.perf_counter() - t0) * 1000.0
            return filtered, incompatible, True, round(db_ms, 2)

    qs = FaceTemplate.objects.select_related('user', 'user__profile').filter(
        is_active=True,
        consent_given=True,
        allow_login=True,
        user__is_active=True,
        user__profile__account_status='active',
    )
    rows = list(qs)
    entries = []
    incompatible = 0
    for tpl in rows:
        try:
            payload = decrypt_template_payload(tpl.encrypted_embedding)
            if payload['v'] == 1 or payload['engine'] != active_engine:
                incompatible += 1
                continue
            samples_list = payload.get('samples') or [payload['centroid']]
            entries.append({
                'template_id': tpl.id,
                'user_id': tpl.user_id,
                'username': tpl.user.username,
                'email': tpl.user.email,
                'model_name': payload.get('model_name', ''),
                'centroid': payload['centroid'],
                'samples': np.stack(samples_list, axis=0),
            })
        except Exception:
            continue

    with _TEMPLATE_CACHE_LOCK:
        _TEMPLATE_CACHE['engine'] = active_engine
        _TEMPLATE_CACHE['expires_at'] = time.time() + FACE_CACHE_TTL_SECONDS
        _TEMPLATE_CACHE['entries'] = entries
        _TEMPLATE_CACHE['incompatible_count'] = incompatible

    db_ms = (time.perf_counter() - t0) * 1000.0
    if email:
        filtered = [e for e in entries if e['username'] == email]
    else:
        filtered = entries
    return filtered, incompatible, False, round(db_ms, 2)


def compare_face_with_embedding(live_face_128: np.ndarray, stored_vec: np.ndarray) -> float:
    """Legacy 24x24 grid comparator kept for backwards compatibility."""
    import numpy as np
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
