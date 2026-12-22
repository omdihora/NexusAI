"""Authenticated API endpoints for generating downloadable PDF, Word, Excel, PowerPoint, and text documents."""
import logging

from django.http import HttpResponse
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from services.document_generator import SUPPORTED_FORMATS, generate_document

logger = logging.getLogger(__name__)


class DocumentExportThrottle(ScopedRateThrottle):
    scope = 'upload'


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_document_formats(_request):
    return Response({
        'formats': [
            {'id': key, 'ext': meta['ext'], 'label': meta['label'], 'mime': meta['mime']}
            for key, meta in SUPPORTED_FORMATS.items()
        ]
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@throttle_classes([DocumentExportThrottle])
def generate_document_view(request):
    data = request.data or {}
    content = data.get('content', '')
    fmt = data.get('format', 'pdf')
    title = data.get('title')
    filename = data.get('filename')

    try:
        file_bytes, mime, out_name = generate_document(content=content, fmt=fmt, title=title, filename=filename)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=400)
    except Exception as exc:
        logger.exception('document_generation_failed format=%s: %s', fmt, exc)
        return Response({'error': f'Failed to generate document ({type(exc).__name__}).'}, status=500)

    response = HttpResponse(file_bytes, content_type=mime)
    response['Content-Disposition'] = f'attachment; filename="{out_name}"'
    response['X-Content-Type-Options'] = 'nosniff'
    response['Cache-Control'] = 'no-store'
    return response
