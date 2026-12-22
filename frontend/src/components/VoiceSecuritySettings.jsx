import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock, Mic, RefreshCw, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import VoiceEnrollmentModal from './VoiceEnrollmentModal';
import { api } from '../services/api';

export default function VoiceSecuritySettings({ onNotice, onError }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enrollOpen, setEnrollOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api('voice/status/');
      setStatus(data);
    } catch (e) {
      onError?.(e?.message || 'Could not load Voice ID status.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleSetting = async (key) => {
    if (!status?.settings || saving) return;
    setSaving(true);
    try {
      const next = !status.settings[key];
      const updated = await api('voice/settings/', 'PATCH', { [key]: next });
      setStatus((prev) => ({ ...prev, settings: { ...prev.settings, ...updated } }));
      onNotice?.('Voice ID settings updated.');
    } catch (e) {
      onError?.(e?.message || 'Failed to update Voice ID setting.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete your enrolled Voice ID profile? You will no longer be able to sign in with your voice until you re-enroll.')) {
      return;
    }
    setSaving(true);
    try {
      await api('voice/profile/', 'DELETE');
      onNotice?.('Voice ID profile deleted.');
      await load();
    } catch (e) {
      onError?.(e?.message || 'Failed to delete Voice ID profile.');
    } finally {
      setSaving(false);
    }
  };

  const enrolled = Boolean(status?.enrolled);
  const s = status?.settings || {};

  return (
    <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold text-base flex items-center gap-2 text-[#111827]">
            <Mic className="w-5 h-5 text-[#7C3AED]" /> Voice Recognition &amp; Voice ID Login
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Register your voice here in internal Settings only. Once enrolled, you can sign in with your voice and lock the AI assistant to your voice so unrecognized speakers are blocked.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {enrolled ? (
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-medium inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Enrolled ({status.sample_count || 5} samples)
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-full bg-[#F8F9FC] border border-[#E5E7EB] text-[#6B7280] text-[11px] font-medium inline-flex items-center gap-1">
              <XCircle className="w-3.5 h-3.5" /> Not Enrolled
            </span>
          )}
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="p-1.5 rounded-lg border border-[#E5E7EB] hover:border-[#7C3AED] text-[#6B7280] hover:text-[#111827] transition"
            title="Refresh Voice ID status"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {status && !status.model_available && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
          Server speaker embedding model is currently unavailable. Enrollment and speaker verification cannot be simulated and will remain disabled until the model is available on the server.
        </div>
      )}

      {enrolled && (
        <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
            <div className="text-[11px] text-[#6B7280]">Enrollment Quality</div>
            <div className="font-semibold text-[#111827] mt-0.5">
              {status.enrollment_quality ? `${Math.round(status.enrollment_quality * 100)}%` : 'Verified'}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
            <div className="text-[11px] text-[#6B7280]">Last Verified</div>
            <div className="font-semibold text-[#111827] mt-0.5 truncate">
              {status.last_verified_at ? new Date(status.last_verified_at).toLocaleString() : 'Never yet'}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
            <div className="text-[11px] text-[#6B7280]">Model</div>
            <div className="font-semibold text-[#111827] mt-0.5 truncate">
              {status.model_version || 'Speaker Embedding'}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2 text-xs">
        <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
          <div>
            <div className="font-medium text-[#111827] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#7C3AED]" /> Allow Voice ID Login
            </div>
            <div className="text-[11px] text-[#6B7280]">
              When enabled, you can sign in using a random spoken challenge. Unmatched voices are rejected.
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => toggleSetting('voice_login_enabled')}
            className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${s.voice_login_enabled ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-[#E5E7EB] text-[#6B7280]'}`}
          >
            {s.voice_login_enabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
          <div>
            <div className="font-medium text-[#111827] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#7C3AED]" /> Owner-Only Voice Assistant
            </div>
            <div className="text-[11px] text-[#6B7280]">
              Blocks voice assistant commands from unrecognized speakers when speaker verification is active.
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => toggleSetting('owner_only_commands')}
            className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${s.owner_only_commands ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-[#E5E7EB] text-[#6B7280]'}`}
          >
            {s.owner_only_commands ? 'Locked' : 'Off'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => setEnrollOpen(true)}
          className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-2 transition"
        >
          <Mic className="w-4 h-4" />
          {enrolled ? 'Re-enroll Voice ID (5 samples)' : 'Register Voice ID (5 samples)'}
        </button>
        {enrolled && (
          <button
            type="button"
            disabled={saving}
            onClick={handleDelete}
            className="px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-2 transition"
          >
            <Trash2 className="w-4 h-4" /> Delete Voice Profile
          </button>
        )}
      </div>

      <p className="text-[11px] text-[#6B7280]">
        Only Fernet-encrypted speaker embeddings are stored in the database; raw voice recordings are discarded after enrollment. Administrators can view enrollment metadata and verification audit logs inside the Admin Panel (never raw audio or embeddings).
      </p>

      <VoiceEnrollmentModal
        open={enrollOpen}
        onClose={() => setEnrollOpen(false)}
        onComplete={() => {
          setEnrollOpen(false);
          onNotice?.('Voice ID registered! You can now sign in with your voice.');
          load();
        }}
      />
    </div>
  );
}
