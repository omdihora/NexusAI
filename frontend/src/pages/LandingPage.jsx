import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bot,
  Check,
  ChevronDown,
  Cpu,
  Database,
  Fingerprint,
  Globe,
  Layers,
  Lock,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Swords,
  Zap,
} from 'lucide-react';
import { AIOrb, NexusLogo, ParticleField } from '../components/Brand';
import LanguageSelector from '../components/LanguageSelector';
import { useTheme } from '../context/ThemeContext';
import { getUiLanguageMode, setUiLanguagePreference } from '../i18n';

const DEMO_TABS = [
  {
    id: 'chat',
    label: 'Multi-Model Chat',
    prompt: 'Write a secure Django endpoint for user-isolated document retrieval.',
    response:
      'Auto Select routed this coding query to a verified free model. Enforcing `filter(user=request.user)` at the ORM layer guarantees strict tenant isolation across SQLite and PostgreSQL.',
  },
  {
    id: 'arena',
    label: 'Model Arena',
    prompt: 'Compare time complexity of binary search vs hash table lookup.',
    response:
      'Run 2–3 free models side by side in parallel, inspect response duration in milliseconds, and vote on the clearest technical explanation.',
  },
  {
    id: 'agents',
    label: 'Autonomous Agents',
    prompt: 'Analyze my uploaded architecture spec and build a phased migration checklist.',
    response:
      'Agent Execution Plan: [1] Analyze Objective → [2] Retrieve Knowledge Base Excerpts → [3] Confirmation Gate → [4] Synthesize Verified Roadmap.',
  },
];

const FAQS = [
  {
    q: 'Does Nexus AI ever charge or switch to paid AI models automatically?',
    a: 'No. Nexus AI enforces a strict zero-cost policy. OpenRouter uses verified zero-cost routing, Groq and Gemini require explicit free-tier confirmation flags in backend/.env, Ollama runs locally at zero cost, and paid fallback is permanently disabled.',
  },
  {
    q: 'How does biometric sign-in work?',
    a: 'Nexus AI uses standard WebAuthn / FIDO2 passkeys. After signing in with your password, you can enroll your device passkey (Windows Hello, Touch ID, Face ID, fingerprint, or PIN). Raw biometric images are never stored.',
  },
  {
    q: 'Can I use SQLite locally and Supabase PostgreSQL in production?',
    a: 'Yes. By default, Django runs on local SQLite with zero external database setup. Adding DATABASE_URL in backend/.env switches Django ORM seamlessly to Supabase PostgreSQL.',
  },
  {
    q: 'Are uploaded documents protected from prompt injection?',
    a: 'Documents stay strictly isolated per user account, are wrapped as untrusted data excerpts during retrieval, and require your explicit external AI consent toggle before any excerpt is sent to an external provider.',
  },
];

export default function LandingPage() {
  const { t } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const [activeDemo, setActiveDemo] = useState(DEMO_TABS[0]);
  const [openFaq, setOpenFaq] = useState(0);
  const [uiLang, setUiLang] = useState(() => getUiLanguageMode());

  return (
    <div className="min-h-screen flex flex-col">
      {/* Navigation */}
      <header className="sticky top-0 z-40 backdrop-blur-xl nexus-surface/85 border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a href="#home">
            <NexusLogo />
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm nexus-muted">
            <a href="#home" className="hover:text-violet-400 transition">{t('nav.home', 'Home')}</a>
            <a href="#features" className="hover:text-violet-400 transition">{t('nav.features', 'Features')}</a>
            <a href="#models" className="hover:text-violet-400 transition">{t('nav.aiModels', 'AI Models')}</a>
            <a href="#agents" className="hover:text-violet-400 transition">{t('nav.aiAgents', 'AI Agents')}</a>
            <a href="#security" className="hover:text-violet-400 transition">{t('nav.about', 'About')}</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <LanguageSelector
              compact
              variant="ui"
              align="right"
              value={uiLang}
              onChange={(code) => {
                setUiLang(code);
                setUiLanguagePreference(code);
              }}
              label={t('language.uiLanguageLabel', 'Website interface language')}
            />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={t('topbar.switchTheme', 'Toggle theme')}
              className="p-2 rounded-xl border border-[var(--border-color)] hover:border-violet-500 transition"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-violet-600" />}
            </button>
            <Link
              to="/auth?mode=login"
              className="px-4 py-2 rounded-xl text-sm font-medium border border-[var(--border-color)] hover:border-violet-500 transition"
            >
              {t('nav.login', 'Login')}
            </Link>
            <Link
              to="/auth?mode=register"
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white shadow-lg shadow-violet-600/25 transition"
            >
              {t('nav.getStarted', 'Get Started')}
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section id="home" className="relative overflow-hidden nexus-grid-bg py-20 sm:py-28">
        <ParticleField />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10 grid lg:grid-cols-2 gap-12 items-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55 }}
            className="space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-violet-500/10 text-violet-400 border border-violet-500/25">
              <Sparkles className="w-3.5 h-3.5" />
              {t('landing.badge', 'Zero-Cost Multi-Model AI Workspace')}
            </div>
            <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.05]">
              {t('landing.heroTitle1', 'One Intelligence.')}{' '}
              <span className="bg-gradient-to-r from-violet-400 via-indigo-400 to-cyan-400 bg-clip-text text-transparent">
                {t('landing.heroTitle2', 'Infinite Possibilities.')}
              </span>
            </h1>
            <p className="text-base sm:text-lg nexus-muted max-w-xl leading-relaxed">
              {t('landing.heroSubtitle', 'Experience the power of multiple AI models, intelligent agents and seamless productivity — all in one unified workspace.')}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/auth?mode=register"
                className="px-6 py-3 rounded-xl font-semibold bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white inline-flex items-center gap-2 shadow-xl shadow-violet-600/25 transition"
              >
                {t('landing.startChatting', 'Start Chatting')} <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#models"
                className="px-6 py-3 rounded-xl font-semibold border border-[var(--border-color)] nexus-card hover:border-violet-500 transition"
              >
                {t('landing.exploreModels', 'Explore Models')}
              </a>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6 }}
            className="flex flex-col items-center gap-6"
          >
            <div className="relative flex items-center justify-center">
              <AIOrb size={250} />
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full nexus-card border text-xs shadow-lg absolute -left-8 top-8">
                <Cpu className="w-3.5 h-3.5 text-violet-400" /> OpenRouter Free
              </div>
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full nexus-card border text-xs shadow-lg absolute -right-10 top-16">
                <Zap className="w-3.5 h-3.5 text-cyan-400" /> Groq LPU
              </div>
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full nexus-card border text-xs shadow-lg absolute -left-4 bottom-8">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" /> Gemini Flash Lite
              </div>
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full nexus-card border text-xs shadow-lg absolute -right-6 bottom-6">
                <Lock className="w-3.5 h-3.5 text-emerald-400" /> Local Ollama
              </div>
            </div>

            {/* Interactive chat interface preview */}
            <div className="w-full max-w-md rounded-2xl nexus-card border p-4 shadow-2xl space-y-3">
              <div className="flex items-center justify-between text-xs nexus-muted">
                <span className="font-medium text-violet-400">{t('landing.previewTitle', 'Live Workspace Preview')}</span>
                <span>{t('landing.previewMode', 'Auto Select · Free Mode')}</span>
              </div>
              <div className="flex gap-1.5">
                {DEMO_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveDemo(t)}
                    className={`px-2.5 py-1 rounded-lg text-xs transition ${
                      activeDemo.id === t.id
                        ? 'bg-violet-500/20 text-violet-300 font-medium'
                        : 'nexus-muted hover:text-inherit'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="rounded-xl p-3 bg-violet-500/10 text-xs">{activeDemo.prompt}</div>
              <div className="rounded-xl p-3 nexus-surface border text-xs nexus-muted leading-relaxed">
                {activeDemo.response}
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Supported Providers */}
      <section id="models" className="py-16 border-y border-[var(--border-color)] nexus-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold">{t('landing.providersHeading', 'Supported Free-Tier AI Providers')}</h2>
            <p className="text-sm nexus-muted">
              {t('landing.providersSub', 'Unified provider abstraction with automatic task-based routing and zero paid fallback.')}
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { name: 'OpenRouter', tag: 'openrouter/free', desc: 'Zero-cost model routing across verified free open models.' },
              { name: 'Google Gemini', tag: 'gemini-2.5-flash-lite', desc: 'Enabled with explicit CONFIRM_GEMINI_FREE=true attestation.' },
              { name: 'Groq LPU', tag: 'openai/gpt-oss-20b', desc: 'High-speed inference gated by CONFIRM_GROQ_FREE=true.' },
              { name: 'Ollama Local', tag: 'Localhost:11434', desc: 'Auto-discovers models installed locally on your machine.' },
            ].map((p) => (
              <div key={p.name} className="p-5 rounded-2xl nexus-card border hover:border-violet-500/50 transition space-y-2">
                <div className="text-xs font-mono text-cyan-400">{p.tag}</div>
                <h3 className="font-semibold text-base">{p.name}</h3>
                <p className="text-xs nexus-muted leading-relaxed">{p.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Platform Features & Agents */}
      <section id="features" className="py-20 max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-3xl font-bold">{t('landing.featuresHeading', 'Everything Built Into One Platform')}</h2>
          <p className="text-sm nexus-muted">
            {t('landing.featuresSub', 'Every workspace module is backed by real Django ORM persistence, CSRF protection, and strict ownership isolation.')}
          </p>
        </div>

        <div id="agents" className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            { icon: Sparkles, title: 'Streaming AI Chat', desc: 'SSE real-time streaming, Markdown, KaTeX equations, syntax-highlighted code blocks, prompt editing, and TTS/STT voice.' },
            { icon: Bot, title: '10 Predefined & Custom Agents', desc: 'Controlled multi-step agent execution with task plans, step validation, and user confirmation gates.' },
            { icon: Swords, title: 'Model Arena', desc: 'Run 2–3 free models in parallel on the same prompt, measure latency, and vote for the best output.' },
            { icon: Database, title: 'Knowledge Base & RAG', desc: 'Upload PDF, DOCX, TXT, CSV, JSON, or Markdown with local chunking, vector retrieval, citations, and external-AI consent.' },
            { icon: Globe, title: 'Research & Prompt Library', desc: 'Structured research synthesis from your sources plus an 11-category searchable prompt library with favorites.' },
            { icon: Fingerprint, title: 'WebAuthn & Google OAuth', desc: 'Password hashing, 6-digit email OTP verification, Google Identity Services, and FIDO2 device passkeys.' },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="p-6 rounded-2xl nexus-card border hover:border-violet-500/40 transition space-y-3">
                <div className="w-10 h-10 rounded-xl bg-violet-500/15 text-violet-400 flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-semibold text-lg">{f.title}</h3>
                <p className="text-sm nexus-muted leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Multi-model comparison + How it works */}
      <section className="py-16 nexus-surface border-y border-[var(--border-color)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-2 gap-10 items-start">
          <div className="space-y-4">
            <h2 className="text-2xl font-bold">{t('landing.howItWorks', 'How Nexus AI Works')}</h2>
            <div className="space-y-3">
              {[
                ['1. Verify & Authenticate', 'Create an account with 6-digit email OTP, Google Sign-In, or enroll a hardware passkey.'],
                ['2. Route or Compare Models', 'Let Auto Select classify your prompt or compare free providers side-by-side in Model Arena.'],
                ['3. Ground in Your Knowledge', 'Upload documents into your isolated Knowledge Base and run agents with transparent step plans.'],
              ].map(([t, d]) => (
                <div key={t} className="p-4 rounded-2xl nexus-card border flex gap-3">
                  <Check className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-sm">{t}</div>
                    <p className="text-xs nexus-muted mt-1">{d}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div id="security" className="space-y-4">
            <h2 className="text-2xl font-bold flex items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-emerald-400" /> {t('landing.securityHeading', 'Security & Privacy Architecture')}
            </h2>
            <div className="p-6 rounded-2xl nexus-card border space-y-3 text-sm nexus-muted">
              <p className="flex items-start gap-2"><Layers className="w-4 h-4 text-violet-400 shrink-0 mt-1" /> Django HTTP-only session cookies, CSRF token enforcement, and CORS origin restriction.</p>
              <p className="flex items-start gap-2"><Lock className="w-4 h-4 text-violet-400 shrink-0 mt-1" /> Salted HMAC-SHA256 OTP digests with 5-minute expiry, attempt caps, and resend cooldowns.</p>
              <p className="flex items-start gap-2"><ShieldCheck className="w-4 h-4 text-violet-400 shrink-0 mt-1" /> Zero API keys exposed to the browser; SQLite locally and Supabase PostgreSQL ready via DATABASE_URL.</p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-16 max-w-3xl mx-auto px-4 sm:px-6 w-full space-y-6">
        <h2 className="text-2xl sm:text-3xl font-bold text-center">{t('landing.faqHeading', 'Frequently Asked Questions')}</h2>
        <div className="space-y-3">
          {FAQS.map((item, idx) => (
            <div key={item.q} className="rounded-2xl nexus-card border overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
                className="w-full p-4 text-left flex items-center justify-between gap-4 font-medium text-sm"
              >
                <span>{item.q}</span>
                <ChevronDown className={`w-4 h-4 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
              </button>
              {openFaq === idx && (
                <div className="px-4 pb-4 text-xs nexus-muted leading-relaxed border-t border-[var(--border-color)] pt-3">
                  {item.a}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto rounded-3xl p-8 sm:p-12 bg-gradient-to-r from-violet-600/20 via-indigo-600/20 to-cyan-500/20 border border-violet-500/30 text-center space-y-5">
          <h2 className="text-3xl font-bold">{t('landing.ctaTitle', 'Ready to launch your Nexus AI workspace?')}</h2>
          <p className="text-sm nexus-muted max-w-xl mx-auto">
            {t('landing.ctaSub', 'Register locally, verify via the Django console or email OTP, and explore every AI capability in one place.')}
          </p>
          <div className="flex justify-center gap-3">
            <Link
              to="/auth?mode=register"
              className="px-6 py-3 rounded-xl font-semibold bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-lg shadow-violet-600/25"
            >
              {t('landing.createFreeAccount', 'Create Free Account')}
            </Link>
            <Link
              to="/auth?mode=login"
              className="px-6 py-3 rounded-xl font-semibold nexus-card border hover:border-violet-500"
            >
              {t('landing.signIn', 'Sign In')}
            </Link>
          </div>
        </div>
      </section>

      <footer className="mt-auto py-8 border-t border-[var(--border-color)] nexus-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs nexus-muted">
          <NexusLogo />
          <p>{t('landing.footerText', 'Nexus AI — Built with React, Vite, Tailwind CSS, Django REST Framework, and SQLite / Supabase PostgreSQL.')}</p>
        </div>
      </footer>
    </div>
  );
}
