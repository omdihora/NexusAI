import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';

let gsiScriptPromise = null;

function loadGoogleGsiScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!gsiScriptPromise) {
    gsiScriptPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script.')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Failed to load Google Identity Services script.'));
      document.head.appendChild(script);
    });
  }
  return gsiScriptPromise;
}

export default function GoogleSignInButton({ mode = 'login', disabled = false, enableOneTap = false, onCredential, onError }) {
  const { platformFeatures } = useAuth();
  const btnRef = useRef(null);
  const onCredRef = useRef(onCredential);
  const onErrRef = useRef(onError);
  const [status, setStatus] = useState('loading');

  onCredRef.current = onCredential;
  onErrRef.current = onError;

  const clientId = (
    import.meta.env.VITE_GOOGLE_CLIENT_ID ||
    platformFeatures?.google_client_id ||
    ''
  ).trim();

  useEffect(() => {
    if (!clientId) {
      setStatus('unconfigured');
      return;
    }
    let cancelled = false;
    setStatus('loading');

    const renderBtn = () => {
      if (cancelled || !btnRef.current || !window.google?.accounts?.id) return;
      btnRef.current.innerHTML = '';
      const containerWidth = Math.min(384, Math.max(260, btnRef.current.offsetWidth || 320));
      window.google.accounts.id.renderButton(btnRef.current, {
        type: 'standard',
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        text: mode === 'register' ? 'signup_with' : 'continue_with',
        width: containerWidth,
        logo_alignment: 'left',
      });
    };

    loadGoogleGsiScript()
      .then(() => {
        if (cancelled || !btnRef.current || !window.google?.accounts?.id) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (resp) => {
            if (resp?.credential) {
              onCredRef.current?.(resp.credential);
            } else {
              onErrRef.current?.('Google did not return an identity credential.');
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
          use_fedcm_for_prompt: true,
        });
        renderBtn();
        setStatus('ready');

        if (
          enableOneTap &&
          typeof sessionStorage !== 'undefined' &&
          sessionStorage.getItem('nexus_just_logged_out') !== '1'
        ) {
          try {
            window.google.accounts.id.prompt();
          } catch {
            // One Tap silently falls back to standard button if browser suppresses prompt
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus('error');
          onErrRef.current?.(err?.message || 'Could not initialize Google Sign-In.');
        }
      });

    let ro;
    if (typeof ResizeObserver !== 'undefined' && btnRef.current) {
      ro = new ResizeObserver(() => {
        if (window.google?.accounts?.id) renderBtn();
      });
      ro.observe(btnRef.current);
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
      if (window.google?.accounts?.id) {
        try {
          window.google.accounts.id.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [clientId, mode, enableOneTap]);

  if (!clientId) {
    return (
      <div className="p-2.5 rounded-xl bg-[#171922] border border-[#252833] text-[11px] text-slate-400 text-center">
        Google {mode === 'register' ? 'registration' : 'sign-in'} requires <code className="text-slate-200">GOOGLE_CLIENT_ID</code> in backend environment variables.
      </div>
    );
  }

  return (
    <div className={`w-full flex flex-col items-center ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
      <div ref={btnRef} className="w-full flex justify-center min-h-[44px]" />
      {status === 'loading' && (
        <div className="text-[11px] text-slate-500 mt-1">Connecting Google Sign-In…</div>
      )}
    </div>
  );
}
