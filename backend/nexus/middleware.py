from collections import defaultdict, deque
import threading
import time

_PERF_LOCK = threading.Lock()
_PERF_SAMPLES = deque(maxlen=400)  # (path_template, method, status, duration_ms)
_PERF_BY_PATH = defaultdict(lambda: deque(maxlen=60))
_PERF_ERRORS = 0


def get_performance_snapshot():
    """Return zero-PII rolling API latency metrics (avg, P50, P95, P99, slowest paths)."""
    with _PERF_LOCK:
        samples = list(_PERF_SAMPLES)
        by_path = {k: list(v) for k, v in _PERF_BY_PATH.items()}
        errors = _PERF_ERRORS

    if not samples:
        return {
            'total_samples': 0,
            'error_count': errors,
            'avg_ms': 0.0,
            'p50_ms': 0.0,
            'p95_ms': 0.0,
            'p99_ms': 0.0,
            'slowest_endpoints': [],
        }

    durs = sorted(s[3] for s in samples)
    n = len(durs)

    def _pct(p):
        idx = min(n - 1, max(0, int(round((p / 100.0) * (n - 1)))))
        return round(durs[idx], 2)

    endpoint_rows = []
    for path_key, vals in by_path.items():
        if not vals:
            continue
        sv = sorted(vals)
        endpoint_rows.append({
            'endpoint': path_key,
            'count': len(sv),
            'avg_ms': round(sum(sv) / len(sv), 2),
            'p95_ms': round(sv[min(len(sv) - 1, int(len(sv) * 0.95))], 2),
            'max_ms': round(sv[-1], 2),
        })
    endpoint_rows.sort(key=lambda r: r['p95_ms'], reverse=True)

    return {
        'total_samples': n,
        'error_count': errors,
        'avg_ms': round(sum(durs) / n, 2),
        'p50_ms': _pct(50),
        'p95_ms': _pct(95),
        'p99_ms': _pct(99),
        'slowest_endpoints': endpoint_rows[:12],
    }


def _normalize_path(path):
    """Collapse numeric/UUID segments so metrics stay grouped with zero PII."""
    parts = [p for p in str(path or '/').split('/') if p]
    out = []
    for p in parts:
        if p.isdigit() or (len(p) >= 24 and '-' in p):
            out.append('{id}')
        else:
            out.append(p)
    return '/' + '/'.join(out) + ('/' if str(path).endswith('/') and out else '')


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


class NexusPerformanceMiddleware:
    """
    Lightweight rolling latency recorder & Server-Timing header emitter.
    Never logs query strings, request bodies, headers, IPs, or user identifiers.
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        t0 = time.perf_counter()
        response = self.get_response(request)
        dur_ms = (time.perf_counter() - t0) * 1000.0
        path = request.path or '/'

        if path.startswith('/api/'):
            norm_path = _normalize_path(path)
            status = int(getattr(response, 'status_code', 200))
            response['Server-Timing'] = f'app;dur={dur_ms:.1f}'
            global _PERF_ERRORS
            with _PERF_LOCK:
                _PERF_SAMPLES.append((norm_path, request.method, status, dur_ms))
                _PERF_BY_PATH[f'{request.method} {norm_path}'].append(dur_ms)
                if status >= 500:
                    _PERF_ERRORS += 1
        return response
