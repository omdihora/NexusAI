import React, { useEffect, useState } from 'react';
import { rootHttp } from '../services/api';

export default function ProtectedImage({
  src,
  alt = 'Protected image',
  className = '',
  fallback = null,
  refreshKey = 0,
}) {
  const [objectUrl, setObjectUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src) {
      setObjectUrl('');
      setFailed(false);
      return;
    }
    let active = true;
    let createdUrl = '';
    setFailed(false);

    const sep = src.includes('?') ? '&' : '?';
    const url = refreshKey ? `${src}${sep}_v=${refreshKey}` : src;

    rootHttp
      .get(url, { responseType: 'blob' })
      .then((res) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(res.data);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (!active) return;
        setFailed(true);
        setObjectUrl('');
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src, refreshKey]);

  if (!src || failed || !objectUrl) {
    return fallback;
  }

  return <img src={objectUrl} alt={alt} className={className} />;
}
