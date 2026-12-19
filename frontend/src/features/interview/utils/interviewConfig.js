export const INTERVIEW_CONFIG = {
  camera: {
    width: 640,
    height: 480,
    frameRate: 24,
  },
  vision: {
    faceFPS: 12,
    poseFPS: 5,
    minimumConfidence: 0.6,
    yawThreshold: 25,
    pitchThreshold: 20,
    rollThreshold: 25,
    lookAwayDurationMs: 3000,
    faceMissingDurationMs: 2500,
    warningCooldownMs: 12000,
    calibrationDurationMs: 2500,
  },
  audio: {
    sampleRate: 16000,
    silenceThresholdMs: 3500,
    minimumAnswerDurationMs: 1500,
    longPauseThresholdMs: 2500,
  },
  speech: {
    defaultLanguage: 'en-IN',
    interviewerRate: 0.95,
    interviewerPitch: 1,
    interviewerVolume: 1,
  },
  recording: {
    videoBitsPerSecond: 700000,
    audioBitsPerSecond: 64000,
    chunkIntervalMs: 1000,
  },
};

export const INTERVIEW_STATES = {
  SETUP: 'SETUP',
  DEVICE_CHECK: 'DEVICE_CHECK',
  LOADING_MODELS: 'LOADING_MODELS',
  READY: 'READY',
  AI_SPEAKING: 'AI_SPEAKING',
  LISTENING: 'LISTENING',
  FINALIZING_TRANSCRIPT: 'FINALIZING_TRANSCRIPT',
  EVALUATING: 'EVALUATING',
  FOLLOW_UP: 'FOLLOW_UP',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  GENERATING_REPORT: 'GENERATING_REPORT',
  REPORT_READY: 'REPORT_READY',
  ERROR: 'ERROR',
};

export const PRACTICE_MODES = [
  { id: 'guided', label: 'Guided Practice', desc: 'Live camera coaching, hints, and real-time feedback.' },
  { id: 'exam', label: 'Exam Simulation', desc: 'Hide hints and defer feedback until final report.' },
  { id: 'audio_only', label: 'Audio-Only', desc: 'Disable camera analysis and evaluate spoken answers.' },
  { id: 'text', label: 'Text Interview', desc: 'Type answers without camera or microphone.' },
  { id: 'resume', label: 'Resume-Based', desc: 'Questions tailored to your uploaded resume & JD.' },
  { id: 'rapid', label: 'Rapid Fire', desc: 'Short, focused questions with concise answers.' },
];

export const DIFFICULTIES = [
  { id: 'beginner', label: 'Beginner' },
  { id: 'intermediate', label: 'Intermediate' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'adaptive', label: 'Adaptive' },
];

export const DURATIONS = [5, 10, 15, 20, 30, 45, 60];
export const QUESTION_COUNTS = [5, 10, 15, 20];

export const INTERVIEW_LANGUAGES = [
  { code: 'en-IN', label: 'English (India)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'gu-IN', label: 'Gujarati' },
  { code: 'mr-IN', label: 'Marathi' },
  { code: 'ta-IN', label: 'Tamil' },
  { code: 'te-IN', label: 'Telugu' },
  { code: 'bn-IN', label: 'Bengali' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
  { code: 'es-ES', label: 'Spanish' },
];
