import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, rootHttp, setCsrfToken } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [platformFeatures, setPlatformFeatures] = useState({
    chat: true,
    agents: true,
    arena: true,
    research: true,
    knowledge: true,
    prompts: true,
    voice: true,
    face_auth: true,
    passkeys: true,
    registration: true,
    maintenance_mode: false,
  });
  const [ready, setReady] = useState(false);

  const bootstrap = useCallback(async () => {
    try {
      const res = await api('auth/bootstrap/');
      if (res.csrf) setCsrfToken(res.csrf);
      if (res.platform_features) setPlatformFeatures(res.platform_features);
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    const { data } = await rootHttp.get('/api/auth/me/');
    if (data?.csrf) setCsrfToken(data.csrf);
    setUser(data?.user || null);
    return data?.user || null;
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const logout = useCallback(async () => {
    try {
      sessionStorage.setItem('nexus_just_logged_out', '1');
      const { data } = await rootHttp.post('/api/auth/logout/', {});
      if (data?.csrf) setCsrfToken(data.csrf);
    } finally {
      setUser(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const data = await api('auth/profile/');
    setUser(data);
    return data;
  }, []);

  const isAdmin = Boolean(
    user && (user.is_admin || user.is_staff || ['moderator', 'admin', 'superadmin'].includes(user.role))
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        isAdmin,
        platformFeatures,
        setPlatformFeatures,
        ready,
        bootstrap,
        refreshMe,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
