class NexusPermissionsHeaderMiddleware:
    """
    Sets explicit Permissions-Policy & browser security headers required for first-party
    geolocation, camera (Face ID), and microphone while blocking third-party embedding.
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if 'Permissions-Policy' not in response:
            response['Permissions-Policy'] = 'geolocation=(self), camera=(self), microphone=(self)'
        if 'Referrer-Policy' not in response:
            response['Referrer-Policy'] = 'strict-origin-when-cross-origin'
        if 'X-Content-Type-Options' not in response:
            response['X-Content-Type-Options'] = 'nosniff'
        if 'X-XSS-Protection' not in response:
            response['X-XSS-Protection'] = '0'
        return response
