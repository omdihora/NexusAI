import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert, Sparkles } from 'lucide-react';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { getUiLanguageMode, setUiLanguagePreference } from './i18n';
import AdminPortal from './pages/AdminPortal';
import AgentsWorkspace from './pages/AgentsWorkspace';
import AuthPage from './pages/AuthPage';
import ChatWorkspace from './pages/ChatWorkspace';
import KnowledgeBase from './pages/KnowledgeBase';
import LandingPage from './pages/LandingPage';
import ModelArena from './pages/ModelArena';
import PromptLibrary from './pages/PromptLibrary';
import ResearchWorkspace from './pages/ResearchWorkspace';
import SavedResponses from './pages/SavedResponses';
import SettingsPage from './pages/SettingsPage';
import { api } from './services/api';
import { trackEvent } from './utils/telemetry';

function RouteTracker() {
  const { user } = useAuth();
  const location = useLocation();
  useEffect(() => {
    if (user && user.analytics_consent !== false) {
      trackEvent({ user, category: 'navigation', action: 'page.view', path: location.pathname });
    }
  }, [location.pathname, user]);
  return null;
}

function WorkspaceShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 1024);
  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [modelsCatalog, setModelsCatalog] = useState({ providers: [], models: [] });
  const [selectedProvider, setSelectedProvider] = useState('auto');
  const [selectedModel, setSelectedModel] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [prefillPrompt, setPrefillPrompt] = useState('');
  const [uiLanguage, setUiLanguage] = useState(() => getUiLanguageMode());
  const [responseLanguage, setResponseLanguage] = useState(
    () => localStorage.getItem('nexus_response_language') || 'auto'
  );

  const handleChangeUiLanguage = useCallback((code) => {
    const next = code || 'auto';
    setUiLanguage(next);
    setUiLanguagePreference(next).catch(() => {});
  }, []);

  const handleChangeResponseLanguage = useCallback((code) => {
    setResponseLanguage(code || 'auto');
    localStorage.setItem('nexus_response_language', code || 'auto');
  }, []);

  const refreshConversations = useCallback(async () => {
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (showArchived) params.set('archived', 'true');
    const data = await api(`conversations/?${params.toString()}`);
    setConversations(data);
  }, [searchQuery, showArchived]);

  const refreshNotifications = useCallback(async () => {
    const data = await api('notifications/');
    setNotifications(data);
  }, []);

  useEffect(() => {
    refreshConversations().catch(() => {});
  }, [refreshConversations]);

  useEffect(() => {
    api('models/')
      .then(setModelsCatalog)
      .catch(() => {});
    refreshNotifications().catch(() => {});
  }, [refreshNotifications]);

  const handlePatchConv = async (id, patch) => {
    await api(`conversations/${id}/`, 'PATCH', patch);
    await refreshConversations();
  };

  const handleDeleteConv = async (id) => {
    await api(`conversations/${id}/`, 'DELETE');
    if (activeConvId === id) setActiveConvId(null);
    await refreshConversations();
  };

  const activeConv = conversations.find((c) => c.id === activeConvId);

  return (
    <div className="h-[100dvh] flex overflow-hidden">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        user={user}
        conversations={conversations}
        activeConvId={activeConvId}
        onNewChat={() => {
          setActiveConvId(null);
          navigate('/app/chat');
        }}
        onSelectConv={(id) => {
          setActiveConvId(id);
          navigate('/app/chat');
        }}
        onDeleteConv={handleDeleteConv}
        onPatchConv={handlePatchConv}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        showArchived={showArchived}
        onToggleArchived={() => setShowArchived((v) => !v)}
        onLogout={logout}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          title={activeConv?.title || 'Nexus AI'}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          modelsCatalog={modelsCatalog}
          selectedProvider={selectedProvider}
          selectedModel={selectedModel}
          onChangeSelection={(p, m) => {
            setSelectedProvider(p);
            setSelectedModel(m);
          }}
          responseLanguage={responseLanguage}
          onChangeResponseLanguage={handleChangeResponseLanguage}
          uiLanguage={uiLanguage}
          onChangeUiLanguage={handleChangeUiLanguage}
          notifications={notifications}
          onRefreshNotifications={refreshNotifications}
          user={user}
        />

        <Routes>
          <Route
            path="chat"
            element={
              <ChatWorkspace
                activeConvId={activeConvId}
                onConversationCreated={setActiveConvId}
                onConversationsRefresh={refreshConversations}
                selectedProvider={selectedProvider}
                selectedModel={selectedModel}
                responseLanguage={responseLanguage}
                onChangeResponseLanguage={handleChangeResponseLanguage}
                prefillPrompt={prefillPrompt}
                onClearPrefill={() => setPrefillPrompt('')}
              />
            }
          />
          <Route
            path="agents"
            element={
              <AgentsWorkspace
                selectedProvider={selectedProvider}
                selectedModel={selectedModel}
                responseLanguage={responseLanguage}
              />
            }
          />
          <Route
            path="arena"
            element={<ModelArena modelsCatalog={modelsCatalog} responseLanguage={responseLanguage} />}
          />
          <Route
            path="research"
            element={
              <ResearchWorkspace
                selectedProvider={selectedProvider}
                selectedModel={selectedModel}
                responseLanguage={responseLanguage}
              />
            }
          />
          <Route
            path="knowledge"
            element={
              <KnowledgeBase
                selectedProvider={selectedProvider}
                selectedModel={selectedModel}
                responseLanguage={responseLanguage}
              />
            }
          />
          <Route path="prompts" element={<PromptLibrary onUsePrompt={setPrefillPrompt} />} />
          <Route path="saved" element={<SavedResponses />} />
          <Route path="settings" element={<SettingsPage onConversationsRefresh={refreshConversations} />} />
          <Route
            path="admin"
            element={
              <AdminRoute>
                <Navigate to="/admin" replace />
              </AdminRoute>
            }
          />
          <Route path="*" element={<Navigate to="/app/chat" replace />} />
        </Routes>
        <RouteTracker />
      </div>
    </div>
  );
}

function AdminRoute({ children }) {
  const { t } = useTranslation();
  const { user, isAdmin, ready, logout } = useAuth();
  if (!ready) {
    return (
      <div className="h-screen flex items-center justify-center gap-2 text-sm nexus-muted">
        <Sparkles className="w-5 h-5 text-violet-400 animate-spin" /> {t('common.verifyingAuth', 'Verifying authorization…')}
      </div>
    );
  }
  if (user && !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#08090D] text-slate-100">
        <div className="max-w-md w-full p-8 rounded-3xl nexus-card border border-rose-500/30 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center">
            <ShieldAlert className="w-6 h-6 text-rose-400" />
          </div>
          <h1 className="text-lg font-bold">{t('admin.restrictedTitle', '403 · Restricted Access')}</h1>
          <p className="text-xs nexus-muted">
            {t('admin.restrictedBody', 'Regular user accounts cannot access administrator dashboards, telemetry, or controls.')}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Link to="/app/chat" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
              {t('admin.returnChat', 'Return to Chat')}
            </Link>
            <button
              type="button"
              onClick={() => logout()}
              className="px-4 py-2 rounded-xl border border-[var(--border-color)] hover:border-cyan-400 text-xs font-semibold text-cyan-300"
            >
              {t('admin.signOutSwitch', 'Sign Out & Switch Account')}
            </button>
          </div>
        </div>
      </div>
    );
  }
  return children;
}

function ProtectedRoute({ children }) {
  const { user, ready } = useAuth();
  if (!ready) {
    return (
      <div className="h-screen flex items-center justify-center gap-2 text-sm nexus-muted">
        <Sparkles className="w-5 h-5 text-violet-400 animate-spin" /> Loading Nexus AI…
      </div>
    );
  }
  if (!user) return <Navigate to="/auth?mode=login" replace />;
  return children;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/dashboard" element={<Navigate to="/app/chat" replace />} />
            <Route
              path="/admin"
              element={
                <AdminRoute>
                  <AdminPortal />
                </AdminRoute>
              }
            />
            <Route
              path="/app/*"
              element={
                <ProtectedRoute>
                  <WorkspaceShell />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
