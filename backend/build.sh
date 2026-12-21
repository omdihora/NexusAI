#!/usr/bin/env bash
set -o errexit

pip install -r requirements.txt
pip uninstall -y opencv-python opencv-contrib-python || true
pip install --no-cache-dir --force-reinstall "opencv-contrib-python-headless>=4.10,<6"
python -c "import os, django; os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'nexus.settings'); django.setup(); from services.face_engine.face import warm_active_engine; warm_active_engine()"
python speaker_model.py
python manage.py collectstatic --no-input
python manage.py migrate