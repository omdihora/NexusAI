import React, { useEffect, useState } from 'react';
import { api } from '../../../services/api';
import { sample } from '../../../voice';
import { useNavigate } from 'react-router-dom';
import { FileUp, Loader2, Play, ShieldCheck } from 'lucide-react';
import { interviewApi } from '../services/interviewApi';
import { DIFFICULTIES, DURATIONS, INTERVIEW_LANGUAGES, PRACTICE_MODES, QUESTION_COUNTS } from '../utils/interviewConfig';
import { SECURITY_MODES } from '../security/config/securityConfig';
import SecurityConsent from '../security/SecurityConsent';
import '../styles/interview.css';

export default function InterviewSetup() {
  const navigate = useNavigate();
  const [categories, setCategories] = useState([]);
  const [interviewType, setInterviewType] = useState('python');
  const [targetRole, setTargetRole] = useState('');
  const [targetCompany, setTargetCompany] = useState('');
  const [experienceLevel, setExperienceLevel] = useState('fresher');
  const [difficulty, setDifficulty] = useState('intermediate');
  const [practiceMode, setPracticeMode] = useState('guided');
  const [securityMode, setSecurityMode] = useState('practice');
  const [securityConsent, setSecurityConsent] = useState(false);
  const [accommodations, setAccommodations] = useState({
    allowHeadMovement: false,
    disableLipSyncCheck: false,
    noFullscreen: false,
  });
  const [language, setLanguage] = useState('en-IN');
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [questionCount, setQuestionCount] = useState(5);
  const [resumeText, setResumeText] = useState('');
  const [resumeFilename, setResumeFilename] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [consents, setConsents] = useState({
    camera: true,
    microphone: true,
    video_analysis: true,
    recording: false,
  });
  const [busy, setBusy] = useState(false);
  const [parsingResume, setParsingResume] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    interviewApi
      .getCategories()
      .then((res) => setCategories(res.categories || []))
      .catch(() => setCategories([{ id: 'hr', label: 'HR Interview' }, { id: 'python', label: 'Python Developer' }]));
  }, []);

  const handleResumeUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsingResume(true);
    setError('');
    try {
      const res = await interviewApi.parseResume(file);
      setResumeText(res.text || '');
      setResumeFilename(res.filename || file.name);
      if (practiceMode !== 'resume') setPracticeMode('resume');
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || 'Failed to parse resume file.');
    } finally {
      setParsingResume(false);
    }
  };

  const [phrase, setPhrase] = useState('');
  const capture = React.useRef();
  useEffect(()=>()=>capture.current?.abort(), []);
  const handleStart = async (e) => {
    e.preventDefault();
    if (securityMode === 'strict' && !securityConsent) {
      setError('Please read and accept the Strict Proctored Interview consent before starting.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (accommodations.verifyVoice) {
        capture.current = new AbortController();
        setError('Recording for six seconds. Read the phrase now.');
        const pcm = await sample(capture.current.signal);
        const check = await api('voice/verify/', 'POST', {pcm});
        setError('');
        if (check.status !== 'match' && (securityMode === 'strict' ||
            !window.confirm('Speaker uncertain. Continue unverified?'))) {
          setError('Voice uncertain. Check your microphone and retry or update your profile.');
          return;
        }
      }
      const isText = practiceMode === 'text';
      const isAudio = practiceMode === 'audio_only';
      const res = await interviewApi.create({
        interview_type: interviewType,
        target_role: targetRole.trim(),
        target_company: targetCompany.trim(),
        experience_level: experienceLevel,
        difficulty,
        practice_mode: practiceMode,
        security_mode: securityMode,
        accommodations,
        language,
        duration_minutes: durationMinutes,
        question_count: questionCount,
        resume_text: resumeText.trim(),
        job_description: jobDescription.trim(),
        recording_enabled: !isText && consents.recording,
        consents: {
          ...consents,
          security_consent: securityMode === 'strict' ? securityConsent : true,
          camera: !isText && !isAudio && consents.camera,
          microphone: !isText && consents.microphone,
        },
      });
      navigate(`/interview/practice/${res.session_id}`);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || 'Could not create interview session.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="interview-workspace flex-1 overflow-y-auto">
      <form onSubmit={handleStart} className="max-w-4xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-semibold text-[#F4F4F8]">Configure Your Mock Interview</h1>
          <p className="text-xs text-[#9393A8] mt-1">Select a category, mode, role, and privacy preferences before entering the live studio.</p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200">{error}</div>
        )}

        <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-medium text-[#C8C8D8]">Interview Category (25 available)</span>
              <select
                value={interviewType}
                onChange={(e) => setInterviewType(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#17171F] border border-white/10 text-[#F4F4F8]"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#C8C8D8]">Target Job Role</span>
              <input
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g., Python Backend Developer, Data Scientist"
                className="w-full h-10 px-3 rounded-xl bg-[#17171F] border border-white/10 text-[#F4F4F8]"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#C8C8D8]">Target Company (optional)</span>
              <input
                value={targetCompany}
                onChange={(e) => setTargetCompany(e.target.value)}
                placeholder="e.g., Product startup, TCS, Google"
                className="w-full h-10 px-3 rounded-xl bg-[#17171F] border border-white/10 text-[#F4F4F8]"
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#C8C8D8]">Experience Level</span>
              <select
                value={experienceLevel}
                onChange={(e) => setExperienceLevel(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#17171F] border border-white/10 text-[#F4F4F8]"
              >
                <option value="student">Student / Campus</option>
                <option value="fresher">Fresher (0–1 yrs)</option>
                <option value="mid">Mid-level (1–4 yrs)</option>
                <option value="senior">Senior (4+ yrs)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#C8C8D8]">Difficulty</span>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#17171F] border border-white/10 text-[#F4F4F8]"
              >
                {DIFFICULTIES.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#C8C8D8]">Language</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#17171F] border border-white/10 text-[#F4F4F8]"
              >
                {INTERVIEW_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#C8C8D8]">Duration</span>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-[#17171F] border border-white/10 text-[#F4F4F8]"
              >
                {DURATIONS.map((m) => <option key={m} value={m}>{m} minutes</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium text-[#C8C8D8]">Number of Questions</span>
              <select
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-[#17171F] border border-white/10 text-[#F4F4F8]"
              >
                {QUESTION_COUNTS.map((n) => <option key={n} value={n}>{n} questions</option>)}
              </select>
            </label>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-3">
          <h2 className="text-sm font-semibold text-[#F4F4F8]">Practice Mode</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {PRACTICE_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPracticeMode(m.id)}
                className={`p-3.5 rounded-xl border text-left transition ${
                  practiceMode === m.id
                    ? 'bg-[#8B5CF6]/18 border-[#8B5CF6]/60 text-[#F4F4F8]'
                    : 'bg-[#17171F] border-white/[0.08] text-[#C8C8D8] hover:border-white/20'
                }`}
              >
                <div className="text-xs font-semibold">{m.label}</div>
                <div className="text-[11px] text-[#9393A8] mt-1">{m.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F4F4F8]">Resume &amp; Job Description (Optional)</h2>
              <p className="text-[11px] text-[#9393A8]">Upload PDF/DOCX/TXT resume for tailored questions. Treated as untrusted data.</p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#17171F] border border-white/15 hover:border-[#8B5CF6] text-xs font-medium text-[#F4F4F8] cursor-pointer">
              {parsingResume ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
              {resumeFilename || 'Upload Resume'}
              <input type="file" accept=".pdf,.docx,.txt,.md" onChange={handleResumeUpload} className="hidden" />
            </label>
          </div>
          <textarea
            rows={3}
            value={resumeText}
            onChange={(e) => setResumeText(e.target.value)}
            placeholder="Paste resume text or upload a file above…"
            className="w-full p-3 rounded-xl bg-[#17171F] border border-white/10 text-xs text-[#F4F4F8]"
          />
          <textarea
            rows={2}
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
            placeholder="Optional: paste job description…"
            className="w-full p-3 rounded-xl bg-[#17171F] border border-white/10 text-xs text-[#F4F4F8]"
          />
        </div>

        <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-2.5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-[#F4F4F8]">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Privacy &amp; Consent
          </div>
          {[
            ['camera', 'Allow camera preview for this session'],
            ['microphone', 'Allow microphone for live voice transcription'],
            ['video_analysis', 'Enable local MediaPipe face/orientation coaching (never leaves your browser)'],
            ['recording', 'Save optional private recording locally on this device (IndexedDB)'],
          ].map(([k, lbl]) => (
            <label key={k} className="flex items-center gap-2.5 text-[#C8C8D8] cursor-pointer">
              <input
                type="checkbox"
                checked={consents[k]}
                onChange={(e) => setConsents((prev) => ({ ...prev, [k]: e.target.checked }))}
                className="accent-[#8B5CF6]"
              />
              <span>{lbl}</span>
            </label>
          ))}
        </div>

        <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-3">
          <div className="flex items-center gap-2 font-semibold text-sm text-[#F4F4F8]">
            <ShieldCheck className="w-4 h-4 text-[#9D5CFF]" /> Security &amp; Proctoring Mode
          </div>
          <div className="grid sm:grid-cols-3 gap-2.5">
            {Object.values(SECURITY_MODES).map((sm) => (
              <button
                key={sm.id}
                type="button"
                onClick={() => setSecurityMode(sm.id)}
                className={`p-3 rounded-xl border text-left transition ${
                  securityMode === sm.id
                    ? sm.id === 'strict'
                      ? 'bg-amber-500/12 border-amber-500/60 text-[#F4F4F8]'
                      : 'bg-[#8B5CF6]/18 border-[#8B5CF6]/60 text-[#F4F4F8]'
                    : 'bg-[#17171F] border-white/[0.08] text-[#C8C8D8] hover:border-white/20'
                }`}
              >
                <div className="text-xs font-semibold">{sm.label}</div>
                <div className="text-[11px] text-[#9393A8] mt-1">{sm.description}</div>
              </button>
            ))}
          </div>
           {securityMode === 'standard' && <label><input type="checkbox" checked={!!accommodations.autoTerminate}
            onChange={e => setAccommodations({...accommodations, autoTerminate:e.target.checked})}/> End after three confirmed warnings</label>}
          <label className="block"><input type="checkbox" checked={!!accommodations.verifyVoice}
              onChange={e=>{
                setPhrase('Today I am ready for my interview. My number is '+Math.floor(1000+Math.random()*9000));
                setAccommodations({...accommodations,verifyVoice:e.target.checked});
              }}/> Compare my enrolled voice before starting (uploads six seconds of audio)</label>
          {accommodations.verifyVoice && <p>After pressing Start, read aloud: {phrase}</p>}
          <SecurityConsent
            mode={securityMode}
            consentAccepted={securityConsent}
            onChangeConsent={setSecurityConsent}
            accommodations={accommodations}
            onChangeAccommodations={setAccommodations}
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-white text-sm font-semibold shadow-aurora-sm disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #8B5CF6, #2C64ED)' }}
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            Enter Interview Studio
          </button>
        </div>
      </form>
    </div>
  );
}
