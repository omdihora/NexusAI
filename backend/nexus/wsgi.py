import os
import threading
from django.core.wsgi import get_wsgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'nexus.settings')
application = get_wsgi_application()


def _bg_warm_face_engine():
    try:
        from services.face_engine.face import warm_active_engine
        warm_active_engine()
    except Exception:
        pass


if os.getenv('PREWARM_FACE_ON_BOOT', 'true').lower() == 'true':
    # Delay warm-up slightly so Gunicorn binds 0.0.0.0:$PORT and passes /health/ immediately on Render
    t = threading.Timer(4.0, _bg_warm_face_engine)
    t.daemon = True
    t.start()
