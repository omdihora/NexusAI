import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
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
  MessageSquare,
  ShieldCheck,
  Swords,
  Zap,
} from 'lucide-react';
import { AIOrb, NexusLogo } from '../components/Brand';
import LanguageSelector from '../components/LanguageSelector';
import { getUiLanguageMode, setUiLanguagePreference } from '../i18n';
import { NEXUS_TOKENS } from '../styles/tokens';

const DEMO_TABS = [
  {
    id: 'chat',
    label: 'Multi-Model Chat',
    prompt: 'Write a secure Django endpoint for user-isolated document retrieval.',
    response:
      'Auto Select routed this coding query to a verified free model. Enforcing filter(user=request.user) at the ORM layer guarantees strict tenant isolation across SQLite and PostgreSQL.',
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
      'Agent Execution Plan: [1] Analyze Objective -> [2] Retrieve Knowledge Base Excerpts -> [3] Confirmation Gate -> [4] Synthesize Verified Roadmap.',
  },
];

const FAQS = [
  {
    q: 'Does NexusAI ever charge or switch to paid AI models automatically?',
    a: 'No. NexusAI enforces a strict zero-cost policy. OpenRouter uses verified zero-cost routing, Groq and Gemini require explicit free-tier confirmation flags in backend/.env, Ollama runs locally at zero cost, and paid fallback is permanently disabled.',
  },
  {
    q: 'How does biometric sign-in work?',
    a: 'NexusAI combines instant hands-free MediaPipe + InsightFace Face ID with standard WebAuthn / FIDO2 passkeys (Windows Hello, Touch ID, Face ID, fingerprint, or PIN). Encrypted facial embeddings stay secure inside your database.',
  },
  {
    q: 'Can I use SQLite locally and Supabase PostgreSQL in production?',
    a: 'Yes. Locally Django can run on SQLite with zero external setup, and setting DATABASE_URL switches Django ORM seamlessly to Supabase PostgreSQL with Row-Level Security.',
  },
  {
    q: 'Are uploaded documents protected from prompt injection?',
    a: 'Documents stay strictly isolated per user account, are treated as untrusted data excerpts during retrieval, and honor your explicit privacy & analytics consent controls.',
  },
];

export default function LandingPage() {
  const { t } = useTranslation();
  const [activeDemo, setActiveDemo] = useState(DEMO_TABS[0]);
  const [openFaq, setOpenFaq] = useState(0);
  const [uiLang, setUiLang] = useState(() => getUiLanguageMode());

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#111827]">
      {/* Sticky Minimal Navigation */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-[#E5E7EB]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <a href="#home" aria-label="NexusAI Home">
            <NexusLogo size={28} />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#6B7280]" aria-label="Primary navigation">
            <a href="#home" className="hover:text-[#111827] transition">{t('nav.home', 'Home')}</a>
            <a href="#features" className="hover:text-[#111827] transition">{t('nav.features', 'Features')}</a>
            <a href="#models" className="hover:text-[#111827] transition">{t('nav.aiModels', 'AI Models')}</a>
            <a href="#agents" className="hover:text-[#111827] transition">{t('nav.aiAgents', 'AI Agents')}</a>
            <a href="#security" className="hover:text-[#111827] transition">{t('nav.about', 'Security')}</a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <div className="hidden sm:block">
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
            </div>
            <Link
              to="/auth?mode=login"
              className="px-3.5 py-2 rounded-xl text-sm font-medium text-[#374151] border border-[#E5E7EB] hover:border-[#D1D5DB] hover:bg-[#F8F9FC] transition"
            >
              {t('nav.login', 'Login')}
            </Link>
            <Link
              to="/auth?mode=register"
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-[#7C3AED] hover:bg-[#6D28D9] text-white shadow-nexus-xs transition"
            >
              {t('nav.getStarted', 'Get Started')}
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section id="home" className="relative overflow-hidden nexus-grid-bg py-16 sm:py-24 lg:py-28">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 relative z-10 grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: NEXUS_TOKENS.motion.easeOut }}
            className="space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#7C3AED]" />
              {t('landing.badge', 'Unified Multi-Model AI Workspace')}
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-[#111827] leading-[1.08]">
              {t('landing.heroTitle1', 'One Intelligence.')}{' '}
              <span className="text-[#7C3AED]">
                {t('landing.heroTitle2', 'Infinite Possibilities.')}
              </span>
            </h1>

            <p className="text-base sm:text-lg text-[#6B7280] max-w-xl leading-relaxed">
              {t('landing.heroSubtitle', 'Experience multiple AI models, autonomous agents, multimodal document analysis, and live web research — designed for clarity, speed, and control.')}
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                to="/auth?mode=register"
                className="px-6 py-3 rounded-xl font-semibold text-sm bg-[#7C3AED] hover:bg-[#6D28D9] text-white inline-flex items-center gap-2 shadow-nexus-sm transition"
              >
                {t('landing.startChatting', 'Start Chatting')} <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#models"
                className="px-6 py-3 rounded-xl font-semibold text-sm border border-[#E5E7EB] bg-white hover:bg-[#F8F9FC] hover:border-[#D1D5DB] text-[#111827] transition"
              >
                {t('landing.exploreModels', 'Explore Models')}
              </a>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.48, delay: 0.08, ease: NEXUS_TOKENS.motion.easeOut }}
            className="flex flex-col items-center gap-7"
          >
            <div className="relative flex items-center justify-center">
              <AIOrb size={215} />
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E5E7EB] text-xs font-medium text-[#111827] shadow-nexus-sm absolute -left-10 top-6">
                <Cpu className="w-3.5 h-3.5 text-[#7C3AED]" /> OpenRouter
              </div>
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E5E7EB] text-xs font-medium text-[#111827] shadow-nexus-sm absolute -right-10 top-12">
                <Zap className="w-3.5 h-3.5 text-emerald-600" /> Groq LPU
              </div>
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E5E7EB] text-xs font-medium text-[#111827] shadow-nexus-sm absolute -left-6 bottom-6">
                <Globe className="w-3.5 h-3.5 text-[#6D28D9]" /> Gemini Vision
              </div>
              <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E5E7EB] text-xs font-medium text-[#111827] shadow-nexus-sm absolute -right-8 bottom-4">
                <Lock className="w-3.5 h-3.5 text-[#374151]" /> Local Ollama
              </div>
            </div>

            {/* Clean Interactive Preview Card */}
            <div className="w-full max-w-md rounded-2xl bg-white border border-[#E5E7EB] p-4 shadow-nexus-md space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#7C3AED]">{t('landing.previewTitle', 'Workspace Preview')}</span>
                <span className="text-[#6B7280]">{t('landing.previewMode', 'Auto Select · Free Mode')}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DEMO_TABS.map((tabItem) => (
                  <button
                    key={tabItem.id}
                    type="button"
                    onClick={() => setActiveDemo(tabItem)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                      activeDemo.id === tabItem.id
                        ? 'bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE]'
                        : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#F8F9FC]'
                    }`}
                  >
                    {tabItem.label}
                  </button>
                ))}
              </div>
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeDemo.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-2"
                >
                  <div className="rounded-xl p-3 bg-[#F5F3FF] border border-[#DDD6FE]/60 text-xs text-[#111827] font-medium">
                    {activeDemo.prompt}
                  </div>
                  <div className="rounded-xl p-3 bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#4B5563] leading-relaxed">
                    {activeDemo.response}
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Supported Providers */}
      <section id="models" className="py-16 border-y border-[#E5E7EB] bg-[#F8F9FC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] tracking-tight">
              {t('landing.providersHeading', 'Supported AI Providers')}
            </h2>
            <p className="text-sm text-[#6B7280]">
              {t('landing.providersSub', 'Unified provider abstraction with intelligent task-based routing and zero unexpected paid fallback.')}
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { name: 'OpenRouter', tag: 'openrouter/free', desc: 'Zero-cost model routing across verified open models.' },
              { name: 'Google Gemini', tag: 'gemini-2.5-flash', desc: 'Multimodal vision, OCR, and Google Search grounding.' },
              { name: 'Groq LPU', tag: 'openai/gpt-oss-20b', desc: 'Ultra-low latency inference gated by free confirmation.' },
              { name: 'Ollama Local', tag: 'localhost:11434', desc: 'Auto-discovers models running locally on your machine.' },
            ].map((p) => (
              <motion.div
                key={p.name}
                whileHover={{ y: -2 }}
                transition={{ duration: 0.16 }}
                className="p-5 rounded-2xl bg-white border border-[#E5E7EB] hover:border-[#D1D5DB] shadow-nexus-xs transition space-y-2"
              >
                <div className="text-[11px] font-mono font-medium text-[#7C3AED]">{p.tag}</div>
                <h3 className="font-semibold text-base text-[#111827]">{p.name}</h3>
                <p className="text-xs text-[#6B7280] leading-relaxed">{p.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Platform Features */}
      <section id="features" className="py-20 max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] tracking-tight">
            {t('landing.featuresHeading', 'Everything Built Into One Platform')}
          </h2>
          <p className="text-sm text-[#6B7280]">
            {t('landing.featuresSub', 'Backed by persistent Django ORM storage, CSRF protection, and strict per-user isolation.')}
          </p>
        </div>

        <div id="agents" className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            { icon: MessageSquare, title: 'Streaming Multimodal Chat', desc: 'SSE real-time streaming, Markdown, KaTeX math, syntax-highlighted code blocks, charts, file vision, and multilingual support.' },
            { icon: Bot, title: 'Predefined & Custom Agents', desc: 'Controlled multi-step agent execution with task plans, step validation, RAG grounding, and confirmation gates.' },
            { icon: Swords, title: 'Model Arena', desc: 'Benchmark 2–3 configured models side-by-side on the same prompt, compare latency and token usage, and vote.' },
            { icon: Database, title: 'Knowledge Base & RAG', desc: 'Upload PDF, DOCX, TXT, CSV, JSON, or Markdown with local chunking, semantic retrieval, and source citations.' },
            { icon: Globe, title: 'Live Research & News', desc: 'Structured research synthesis with real-time internet verification, RSS aggregation, and compact clickable citations.' },
            { icon: Fingerprint, title: 'Face ID, Passkeys & OTP', desc: 'Instant hands-free Face ID camera login, WebAuthn FIDO2 passkeys, Google Sign-In, and 6-digit email OTP.' },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <motion.div
                key={f.title}
                whileHover={{ y: -2 }}
                transition={{ duration: 0.16 }}
                className="p-6 rounded-2xl bg-white border border-[#E5E7EB] hover:border-[#D1D5DB] shadow-nexus-xs transition space-y-3"
              >
                <div className="w-10 h-10 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] text-[#7C3AED] flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-semibold text-base text-[#111827]">{f.title}</h3>
                <p className="text-sm text-[#6B7280] leading-relaxed">{f.desc}</p>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* How it works & Security */}
      <section className="py-16 bg-[#F8F9FC] border-y border-[#E5E7EB]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-2 gap-10 items-start">
          <div className="space-y-4">
            <h2 className="text-2xl font-bold text-[#111827] tracking-tight">{t('landing.howItWorks', 'How NexusAI Works')}</h2>
            <div className="space-y-3">
              {[
                ['1. Verify & Authenticate', 'Create an account with 6-digit email OTP, Google Sign-In, and enroll Face ID or device passkeys.'],
                ['2. Route or Compare Models', 'Let Auto Select classify your prompt or benchmark providers side-by-side inside Model Arena.'],
                ['3. Ground in Your Knowledge', 'Upload images and documents into isolated storage for vision, OCR, charts, and cited answers.'],
              ].map(([title, desc]) => (
                <div key={title} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs flex gap-3">
                  <Check className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-sm text-[#111827]">{title}</div>
                    <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div id="security" className="space-y-4">
            <h2 className="text-2xl font-bold text-[#111827] tracking-tight flex items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-emerald-600" /> {t('landing.securityHeading', 'Security & Privacy Architecture')}
            </h2>
            <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3.5 text-sm text-[#4B5563]">
              <p className="flex items-start gap-2.5"><Layers className="w-4 h-4 text-[#7C3AED] shrink-0 mt-1" /> Django HTTP-only session cookies, CSRF enforcement, device monitoring, and strict RBAC admin separation.</p>
              <p className="flex items-start gap-2.5"><Lock className="w-4 h-4 text-[#7C3AED] shrink-0 mt-1" /> Salted HMAC-SHA256 OTP digests with 5-minute expiry, attempt caps, and encrypted biometric embeddings.</p>
              <p className="flex items-start gap-2.5"><ShieldCheck className="w-4 h-4 text-[#7C3AED] shrink-0 mt-1" /> Zero API keys exposed to the browser; SQLite locally and Supabase PostgreSQL with RLS in production.</p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-16 max-w-3xl mx-auto px-4 sm:px-6 w-full space-y-6">
        <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] text-center tracking-tight">
          {t('landing.faqHeading', 'Frequently Asked Questions')}
        </h2>
        <div className="space-y-2.5">
          {FAQS.map((item, idx) => (
            <div key={item.q} className="rounded-2xl bg-white border border-[#E5E7EB] overflow-hidden shadow-nexus-xs">
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
                className="w-full p-4 text-left flex items-center justify-between gap-4 font-semibold text-sm text-[#111827] hover:bg-[#F8F9FC] transition"
              >
                <span>{item.q}</span>
                <ChevronDown className={`w-4 h-4 text-[#6B7280] shrink-0 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
              </button>
              <AnimatePresence initial={false}>
                {openFaq === idx && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18 }}
                    className="overflow-hidden"
                  >
                    <div className="px-4 pb-4 text-xs text-[#6B7280] leading-relaxed border-t border-[#E5E7EB] pt-3">
                      {item.a}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto rounded-3xl p-8 sm:p-12 bg-[#F8F9FC] border border-[#E5E7EB] text-center space-y-5 shadow-nexus-sm">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] tracking-tight">
            {t('landing.ctaTitle', 'Ready to launch your NexusAI workspace?')}
          </h2>
          <p className="text-sm text-[#6B7280] max-w-xl mx-auto">
            {t('landing.ctaSub', 'Register with email OTP or Google Sign-In, set up Face ID, and access every AI model and agent from one clean workspace.')}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link
              to="/auth?mode=register"
              className="px-6 py-3 rounded-xl font-semibold text-sm bg-[#7C3AED] hover:bg-[#6D28D9] text-white shadow-nexus-xs transition"
            >
              {t('landing.createFreeAccount', 'Create Free Account')}
            </Link>
            <Link
              to="/auth?mode=login"
              className="px-6 py-3 rounded-xl font-semibold text-sm bg-white border border-[#E5E7EB] hover:border-[#D1D5DB] text-[#111827] transition"
            >
              {t('landing.signIn', 'Sign In')}
            </Link>
          </div>
        </div>
      </section>

      <footer className="mt-auto py-8 border-t border-[#E5E7EB] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6B7280]">
          <NexusLogo size={24} />
          <p>{t('landing.footerText', 'NexusAI — Multi-Model AI Workspace & Knowledge Platform.')}</p>
        </div>
      </footer>
    </div>
  );
}
