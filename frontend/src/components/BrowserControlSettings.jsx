import React, { useState } from 'react';
import { CheckCircle2, Globe, Link2, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react';
import {
  deleteCustomShortcut,
  getBrowserPrefs,
  getCustomShortcuts,
  getExtensionId,
  pingBrowserExtension,
  saveCustomShortcut,
  setBrowserPrefs,
  setExtensionId,
} from '../services/browserBridge';

export default function BrowserControlSettings({ user }) {
  const [extId, setExtIdState] = useState(() => getExtensionId());
  const [prefs, setPrefsState] = useState(() => getBrowserPrefs());
  const [shortcuts, setShortcuts] = useState(() => getCustomShortcuts(user?.id));
  const [shortcutName, setShortcutName] = useState('');
  const [shortcutUrl, setShortcutUrl] = useState('');
  const [status, setStatus] = useState({ state: 'idle', message: '' });
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  const handleSaveExtId = (e) => {
    e.preventDefault();
    setError('');
    setExtensionId(extId.trim());
    setSavedNotice('Extension ID saved.');
    setTimeout(() => setSavedNotice(''), 2500);
  };

  const handleTest = async () => {
    setError('');
    setSavedNotice('');
    setExtensionId(extId.trim());
    if (!extId.trim()) {
      setStatus({ state: 'disconnected', message: 'Enter your NexusAI Extension ID first.' });
      return;
    }
    setStatus({ state: 'checking', message: 'Checking connection...' });
    const res = await pingBrowserExtension();
    if (res.ok) {
      setStatus({
        state: 'connected',
        message: `Connected${res.version ? ` (v${res.version})` : ''}${res.browser ? ` · ${res.browser}` : ''}`,
      });
    } else {
      setStatus({
        state: 'disconnected',
        message: res.error || 'Extension not detected in this browser.',
      });
    }
  };

  const togglePref = (key) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefsState(next);
    setBrowserPrefs(next);
  };

  const handleAddShortcut = (e) => {
    e.preventDefault();
    setError('');
    try {
      const updated = saveCustomShortcut(user?.id, shortcutName, shortcutUrl);
      setShortcuts(updated);
      setShortcutName('');
      setShortcutUrl('');
      setSavedNotice('Shortcut saved.');
      setTimeout(() => setSavedNotice(''), 2500);
    } catch (err) {
      setError(err?.message || 'Unable to save shortcut.');
    }
  };

  const handleDeleteShortcut = (trigger) => {
    const updated = deleteCustomShortcut(user?.id, trigger);
    setShortcuts(updated);
  };

  const shortcutEntries = Object.entries(shortcuts);

  return (
    <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold text-base flex items-center gap-2 text-[#111827]">
            <Globe className="w-4 h-4 text-[#7C3AED]" /> Browser Voice Control (Extension)
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Connect the NexusAI Manifest V3 Chrome/Edge extension to execute allowlisted voice commands (open tabs, search YouTube/Google/GitHub/Maps, scroll, zoom, media controls). Arbitrary code execution is never permitted.
          </p>
        </div>
        {status.state === 'connected' && (
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-medium inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" /> Connected
          </span>
        )}
        {status.state === 'disconnected' && (
          <span className="px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-medium inline-flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5" /> Not detected
          </span>
        )}
      </div>

      <form onSubmit={handleSaveExtId} className="space-y-2">
        <label className="block text-xs font-medium text-[#111827]">
          Chrome / Edge Extension ID
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={extId}
            onChange={(e) => setExtIdState(e.target.value)}
            placeholder="e.g. abcdefghijklmnopqrstuvwxyzabcdef"
            className="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-xs font-mono text-[#111827]"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold transition"
          >
            Save ID
          </button>
          <button
            type="button"
            onClick={handleTest}
            disabled={status.state === 'checking'}
            className="px-3.5 py-2 rounded-xl border border-[#E5E7EB] hover:border-[#7C3AED] bg-white text-xs font-medium text-[#111827] inline-flex items-center gap-1.5 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${status.state === 'checking' ? 'animate-spin' : ''}`} />
            Test Connection
          </button>
        </div>
        {status.message && (
          <div className={`text-[11px] ${status.state === 'connected' ? 'text-emerald-700' : 'text-[#6B7280]'}`}>
            {status.message}
          </div>
        )}
        {savedNotice && <div className="text-[11px] text-emerald-700">{savedNotice}</div>}
        {error && <div className="text-[11px] text-rose-600">{error}</div>}
      </form>

      <div className="space-y-2 text-xs">
        <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
          <div>
            <div className="font-medium text-[#111827]">External Browser Automation</div>
            <div className="text-[11px] text-[#6B7280]">Allow voice commands to open tabs, switch tabs, scroll, zoom, and search the web.</div>
          </div>
          <button
            type="button"
            onClick={() => togglePref('externalEnabled')}
            className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${prefs.externalEnabled ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-[#E5E7EB] text-[#6B7280]'}`}
          >
            {prefs.externalEnabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
          <div>
            <div className="font-medium text-[#111827]">YouTube Media Controls</div>
            <div className="text-[11px] text-[#6B7280]">Allow play/pause, mute/unmute, volume, skip 10s, and first-video playback commands on YouTube.</div>
          </div>
          <button
            type="button"
            onClick={() => togglePref('mediaEnabled')}
            className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${prefs.mediaEnabled ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-[#E5E7EB] text-[#6B7280]'}`}
          >
            {prefs.mediaEnabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
          <div>
            <div className="font-medium text-[#111827]">Background Listening Preference</div>
            <div className="text-[11px] text-[#6B7280]">Chrome MV3 limits cross-tab background microphone capture for security; keep NexusAI open in a tab for continuous voice commands.</div>
          </div>
          <button
            type="button"
            onClick={() => togglePref('backgroundListening')}
            className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${prefs.backgroundListening ? 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]' : 'bg-white border-[#E5E7EB] text-[#6B7280]'}`}
          >
            {prefs.backgroundListening ? 'Preferred' : 'Off'}
          </button>
        </div>
      </div>

      <div className="pt-2 border-t border-[#E5E7EB] space-y-2.5">
        <div className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
          <Link2 className="w-3.5 h-3.5 text-[#7C3AED]" /> Custom Website Shortcuts
        </div>
        <p className="text-[11px] text-[#6B7280]">
          Say &ldquo;open [shortcut]&rdquo; to launch your custom HTTPS website (e.g., <span className="font-mono">college</span> → <span className="font-mono">https://portal.college.edu</span>).
        </p>
        <form onSubmit={handleAddShortcut} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={shortcutName}
            onChange={(e) => setShortcutName(e.target.value)}
            placeholder="Trigger (e.g. college)"
            className="w-40 px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-xs text-[#111827]"
          />
          <input
            type="url"
            value={shortcutUrl}
            onChange={(e) => setShortcutUrl(e.target.value)}
            placeholder="https://example.com"
            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-xs text-[#111827]"
          />
          <button
            type="submit"
            className="px-3.5 py-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-1 transition"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </form>
        {shortcutEntries.length > 0 && (
          <div className="space-y-1.5">
            {shortcutEntries.map(([trigger, url]) => (
              <div
                key={trigger}
                className="px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs flex items-center justify-between gap-3"
              >
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-[#111827]">{trigger}</span>
                  <span className="text-[#6B7280] ml-2 font-mono text-[11px]">{url}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteShortcut(trigger)}
                  className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 transition shrink-0"
                  title="Delete shortcut"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-3.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-[11px] text-[#4B5563] space-y-1">
        <div className="font-semibold text-[#111827]">Quick Unpacked Install (Chrome / Edge)</div>
        <div>1. Open <span className="font-mono">chrome://extensions/</span> or <span className="font-mono">edge://extensions/</span> and enable <strong>Developer mode</strong>.</div>
        <div>2. Click <strong>Load unpacked</strong> and select the <span className="font-mono">browser-extension/</span> folder from this repository.</div>
        <div>3. Click the NexusAI extension icon, copy its <strong>Extension ID</strong>, paste it above, and press <strong>Test Connection</strong>.</div>
      </div>
    </div>
  );
}
