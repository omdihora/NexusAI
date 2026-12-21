import {useAgentPage,field,choice,toggle,button,text} from './features/voice-agent/registry';
import {VoiceAssistantProvider} from './VoiceAssistant';
import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { NexusLoadingScreen } from './components/Brand';
import LoginSplashScreen from './components/LoginSplashScreen';
import LoginLocationDialog from './components/LoginLocationDialog';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { getUiLanguageMode, setUiLanguagePreference } from './i18n';
import AuthPage from './pages/AuthPage';
import ChatWorkspace from './pages/ChatWorkspace';
import LandingPage from './pages/LandingPage';
import { api } from './services/api';
import { trackEvent } from './utils/telemetry';

const AdminPortal = lazy(() => import('./pages/AdminPortal'));
const AgentsWorkspace = lazy(() => import('./pages/AgentsWorkspace'));
const AssistantWorkspace = lazy(() => import('./pages/AssistantWorkspace'));
const KnowledgeBase = lazy(() => import('./pages/KnowledgeBase'));
const InterviewStudioRouter = lazy(() => import('./features/interview/InterviewStudioRouter'));
const LiveStudioRouter = lazy(() => import('./features/live/LiveStudioRouter'));
const ModelArena = lazy(() => import('./pages/ModelArena'));
const PromptLibrary = lazy(() => import('./pages/PromptLibrary'));
const ResearchWorkspace = lazy(() => import('./pages/ResearchWorkspace'));
const SavedResponses = lazy(() => import('./pages/SavedResponses'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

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

function WorkspaceShell({ initialView = 'app' }) {
  const { user, setUser, logout, prefetchedWorkspace } = useAuth();
  const navigate = useNavigate();

  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 1024);
  const [conversations, setConversations] = useState(() =>
    Array.isArray(prefetchedWorkspace?.conversations) ? prefetchedWorkspace.conversations : []
  );
  const [activeConvId, setActiveConvId] = useState(null);
  const location=useLocation();
  const [chatGeneration,newChat]=useState(0);
  const resetChat=useCallback(()=>{
    setActiveConvId(null);
    setPrefillPrompt('');
    newChat(n=>n+1);
  },[]);
  useEffect(()=>{
    if(location.pathname!=='/app/chat') return;
    const action=location.state?.voiceAction;
    if(action==='NEW_CHAT') resetChat();
    if(action==='OPEN_HISTORY'){
      setSidebarOpen(true);
      setShowArchived(false);
      setSearchQuery('');
    }
    if(action) navigate('/app/chat',{replace:true,state:null});
  },[location,resetChat,navigate]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [modelsCatalog, setModelsCatalog] = useState(() =>
    prefetchedWorkspace?.models || { providers: [], models: [] }
  );
  const [selectedProvider, setSelectedProvider] = useState('auto');
  const [selectedModel, setSelectedModel] = useState('');
  const [notifications, setNotifications] = useState(() =>
    Array.isArray(prefetchedWorkspace?.notifications) ? prefetchedWorkspace.notifications : []
  );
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

  const searchRequest=React.useRef(0);
  const [resultsFor,setResultsFor]=useState(null);
  const refreshConversations = useCallback(async () => {
    const token=++searchRequest.current;
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (showArchived) params.set('archived', 'true');
    const data = await api(`conversations/?${params.toString()}`);
    if(token!==searchRequest.current) return;
    setResultsFor(searchQuery);
    setConversations(data);
  }, [searchQuery, showArchived]);

  const refreshNotifications = useCallback(async () => {
    const data = await api('notifications/');
    setNotifications(data);
  }, []);

  useEffect(() => {
    if (Array.isArray(prefetchedWorkspace?.conversations) && !searchQuery.trim() && !showArchived) {
      setConversations(prefetchedWorkspace.conversations);
    }
    if (prefetchedWorkspace?.models?.providers) {
      setModelsCatalog(prefetchedWorkspace.models);
    }
    if (Array.isArray(prefetchedWorkspace?.notifications)) {
      setNotifications(prefetchedWorkspace.notifications);
    }
  }, [prefetchedWorkspace, searchQuery, showArchived]);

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

  useAgentPage('workspace',{resultsFor,
    options:(modelsCatalog.models||[]).filter(m=>m.available).map(m=>({value:m.provider+'::'+m.id,names:[m.name,m.id]})),
    fields:{
      search:field(searchQuery,v=>{setSidebarOpen(true);setSearchQuery(v)},text.catch('')),
      sidebar:toggle(sidebarOpen,setSidebarOpen),
      responseLanguage:choice(responseLanguage,handleChangeResponseLanguage,['en','hi','gu','fr','es','de','auto']),
      model:choice(selectedProvider+'::'+selectedModel,v=>{const [provider,id]=v.split('::');setSelectedProvider(provider);setSelectedModel(id)},
        (modelsCatalog.models||[]).filter(m=>m.available).map(m=>m.provider+'::'+m.id)),
    },
    actions:{first:button('Opened the first conversation',()=>{setActiveConvId(conversations[0].id);navigate('/app/chat');return true},{enabled:resultsFor===searchQuery&&!!conversations.length})}
  });

  return (
    <div className="h-[100dvh] flex overflow-hidden obsidian-canvas text-[#F4F4F8]">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        user={user}
        conversations={conversations}
        activeConvId={activeConvId}
        onNewChat={() => {
          resetChat();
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

      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-transparent">
        <TopBar
          title={activeConv?.title || 'NexusAI'}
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

        <Suspense fallback={<NexusLoadingScreen label="Loading workspace…" />}>
          {initialView === 'interview' ? (
            <InterviewStudioRouter />
          ) : initialView === 'live' ? (
            <LiveStudioRouter />
          ) : (
          <Routes>
            <Route
              path="chat"
              element={
                <ChatWorkspace key={chatGeneration}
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
            <Route path="assistant/*" element={<AssistantWorkspace onRefreshNotifications={refreshNotifications} />} />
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
          )}
        </Suspense>
        <RouteTracker />
      </div>
    </div>
  );
}

function AdminRoute({ children }) {
  const { t } = useTranslation();
  const { user, isAdmin, ready, logout } = useAuth();
  if (!ready) {
    return <NexusLoadingScreen label={t('common.verifyingAuth', 'Verifying authorization…')} />;
  }
  if (user && !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8F9FC] text-[#111827]">
        <div className="max-w-md w-full p-8 rounded-3xl bg-white border border-[#E5E7EB] shadow-nexus-md text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center">
            <ShieldAlert className="w-6 h-6 text-rose-600" />
          </div>
          <h1 className="text-lg font-bold text-[#111827]">{t('admin.restrictedTitle', '403 · Restricted Access')}</h1>
          <p className="text-xs text-[#6B7280] leading-relaxed">
            {t('admin.restrictedBody', 'Regular user accounts cannot access administrator dashboards, telemetry, or controls.')}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Link to="/app/chat" className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold transition">
              {t('admin.returnChat', 'Return to Chat')}
            </Link>
            <button
              type="button"
              onClick={() => logout()}
              className="px-4 py-2 rounded-xl border border-[#E5E7EB] hover:border-[#D1D5DB] hover:bg-[#F8F9FC] text-xs font-semibold text-[#111827] transition"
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
    return <NexusLoadingScreen label="Loading NexusAI…" />;
  }
  if (!user) return <Navigate to="/auth?mode=login" replace />;
  return children;
}

function AuthenticatedLocationGate() {
  const { user, setUser, showLoginSplash } = useAuth();
  const location = useLocation();
  if (!user?.id || showLoginSplash) return null;
  if (location.pathname.startsWith('/auth')) return null;
  return (
    <LoginLocationDialog
      user={user}
      onConsentSynced={(res) => {
        if (res?.location_consent_status) {
          setUser((prev) =>
            prev
              ? {
                  ...prev,
                  location_consent_status: res.location_consent_status,
                  retain_precise_coordinates:
                    res.retain_precise_coordinates ?? prev.retain_precise_coordinates,
                }
              : prev
          );
        }
      }}
    />
  );
}

function SplashScreenHost() {
  const { showLoginSplash, completeLoginSplash } = useAuth();
  return <LoginSplashScreen show={showLoginSplash} onComplete={completeLoginSplash} />;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <SplashScreenHost />
          <AuthenticatedLocationGate />
          <VoiceAssistantProvider>
          <Suspense fallback={<NexusLoadingScreen label="Loading NexusAI…" />}>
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
                path="/interview/*"
                element={
                  <ProtectedRoute>
                    <WorkspaceShell initialView="interview" />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/live/*"
                element={
                  <ProtectedRoute>
                    <WorkspaceShell initialView="live" />
                  </ProtectedRoute>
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
          </Suspense>
          </VoiceAssistantProvider>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
