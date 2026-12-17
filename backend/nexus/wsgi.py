import os
import threading

os.environ.setdefault('OMP_NUM_THREADS', '1')
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
os.environ.setdefault('MKL_NUM_THREADS', '1')
os.environ.setdefault('NUMEXPR_NUM_THREADS', '1')
os.environ.setdefault('ORT_INTRA_OP_NUM_THREADS', '1')

from django.core.wsgi import get_wsgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'nexus.settings')
application = get_wsgi_application()


def _bg_warm_face_engine():
    try:
        from services.face_engine.face import warm_active_engine
        warm_active_engine()
    except Exception:
        pass


if os.getenv('PREWARM_FACE_ON_BOOT', 'false').lower() == 'true':
    # Optional opt-in warm-up (disabled by default on 512MB Render free tier; /api/auth/face/challenge/ warms on demand)
    t = threading.Timer(4.0, _bg_warm_face_engine)
    t.daemon = True
    t.start()
