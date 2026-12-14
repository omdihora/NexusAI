from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view
from rest_framework.response import Response
from apps.notifications.models import Notification


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def notifications_list(r):
    items = Notification.objects.filter(user=r.user)[:30]
    return Response([
        {
            'id': n.id,
            'title': n.title,
            'message': n.message,
            'kind': n.kind,
            'is_read': n.is_read,
            'created_at': n.created_at,
        }
        for n in items
    ])


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def notifications_mark_read(r):
    nid = r.data.get('id')
    qs = Notification.objects.filter(user=r.user)
    if nid:
        qs = qs.filter(id=nid)
    qs.update(is_read=True)
    return Response({'status': 'ok'})
