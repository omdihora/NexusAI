export const SECURITY_MODES = {
  practice: {
    id: 'practice',
    label: 'Guided Practice',
    description: 'Constructive real-time coaching without automatic termination.',
    autoTerminate: false,
  },
  standard: {
    id: 'standard',
    label: 'Standard Interview',
    description: 'Camera, gaze, objects, people, audio, lip sync and tab changes are monitored. Warnings are recorded.',
    autoTerminate: false,
  },
  strict: {
    id: 'strict',
    label: 'Strict Proctored Interview',
    description: 'Full authorized monitoring with the 3-warning automatic termination policy.',
    autoTerminate: true,
  },
};

export const SECURITY_CONFIG = {
  maxWarnings: 3,

  vision: {
    faceFPS: 15,
    objectDetectionFPS: 2.5,
    yawThreshold: 30,
    pitchThreshold: 25,
    lookAwayDurationMs: 4000,
    faceMissingDurationMs: 3000,
    objectConfidence: 0.58,
    objectConfirmationFrames: 3,
    additionalPersonDurationMs: 3000,
    maximumObservationGapMs: 700,
  },

  lipAudio: {
    analysisWindowMs: 5000,
    maximumLagMs: 400,
    minimumSpeechDurationMs: 1800,
    mismatchConfirmationWindows: 3,
    minimumValidSamples: 25,
  },

  warnings: {
    cooldownMs: 15000,
    correctionGracePeriodMs: 8000,
    incidentResetDurationMs: 3000,
  },

  browser: {
    monitorVisibility: true,
    requireFullscreen: true,
    monitorFullscreenExit: true,
  },

  privacy: {
    saveRawVideo: false,
    saveIncidentSnapshots: false,
    uploadContinuousVideo: false,
  },
};

export const SECURITY_EVENTS = {
  FACE_MISSING: 'FACE_MISSING',
  MULTIPLE_PEOPLE: 'MULTIPLE_PEOPLE',
  HEAD_ORIENTATION: 'HEAD_ORIENTATION',
  PHONE_DETECTED: 'PHONE_DETECTED',
  PROHIBITED_OBJECT: 'PROHIBITED_OBJECT',
  AUDIO_VIDEO_MISMATCH: 'AUDIO_VIDEO_MISMATCH',
  CAMERA_OBSTRUCTED: 'CAMERA_OBSTRUCTED',
  CAMERA_DISCONNECTED: 'CAMERA_DISCONNECTED',
  MICROPHONE_DISCONNECTED: 'MICROPHONE_DISCONNECTED',
  VIDEO_INTERRUPTED: 'VIDEO_INTERRUPTED',
  TAB_SWITCH: 'TAB_SWITCH',
  FULLSCREEN_EXIT: 'FULLSCREEN_EXIT',
};

export const TECHNICAL_EVENTS = new Set([
  SECURITY_EVENTS.CAMERA_OBSTRUCTED,
  SECURITY_EVENTS.CAMERA_DISCONNECTED,
  SECURITY_EVENTS.MICROPHONE_DISCONNECTED,
  SECURITY_EVENTS.VIDEO_INTERRUPTED,
]);

export const MONITOR_STATUS = {
  NORMAL: 'NORMAL',
  MONITORING: 'MONITORING',
  UNCERTAIN: 'UNCERTAIN',
  CORRECTION_REQUIRED: 'CORRECTION REQUIRED',
  WARNING_ISSUED: 'WARNING ISSUED',
  UNAVAILABLE: 'UNAVAILABLE',
  TERMINATED: 'TERMINATED',
};
