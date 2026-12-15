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
    threading.Thread(target=_bg_warm_face_engine, daemon=True).start()
