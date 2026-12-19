export function getWarningMessage(warningNumber, reason) {
  const messages = {
    1: {
      title: 'Security Warning 1 of 3',
      message: `${reason} Correct this immediately. You have two warnings remaining.`,
    },
    2: {
      title: 'FINAL SECURITY WARNING',
      message: `${reason} This is your final opportunity. One more confirmed security violation will terminate your interview.`,
    },
    3: {
      title: 'INTERVIEW TERMINATED',
      message:
        'The maximum security warning limit has been reached. Your interview has been terminated under the strict monitoring rules.',
    },
  };
  return messages[warningNumber] || messages[3];
}

export function speakSecurityWarning(text, lang = 'en-IN') {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.92;
    utterance.pitch = 0.85;
    utterance.volume = 1;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export class InterviewSecurityEngine {
  constructor({
    onWarning,
    onTerminate,
    persistIncident,
    onError,
    maximumWarnings = 3,
  }) {
    this.onWarning = onWarning;
    this.onTerminate = onTerminate;
    this.persistIncident = persistIncident;
    this.onError = onError;

    this.maximumWarnings = maximumWarnings;
    this.warningCount = 0;
    this.terminated = false;

    this.processedIncidents = new Set();
    this.pending = Promise.resolve();
  }

  hydrate({ warningCount = 0, terminated = false }) {
    this.warningCount = warningCount;
    this.terminated = Boolean(terminated);
  }

  registerIncident(incident) {
    const operation = this.pending.then(() => this.processIncident(incident));
    this.pending = operation.catch(() => {});
    return operation;
  }

  async processIncident(incident) {
    if (
      this.terminated ||
      !incident?.id ||
      !incident.confirmed ||
      this.processedIncidents.has(incident.id)
    ) {
      return null;
    }

    let result;
    try {
      result = await this.persistIncident(incident);
    } catch (err) {
      this.onError?.(err);
      return null;
    }

    if (
      !result ||
      !Number.isInteger(result.warningCount) ||
      result.warningCount < 0 ||
      result.warningCount > this.maximumWarnings
    ) {
      throw new Error('Invalid security state returned by backend');
    }

    this.processedIncidents.add(incident.id);
    this.warningCount = result.warningCount;

    if (result.counted === false && !result.terminated) {
      return null;
    }

    const msg = getWarningMessage(this.warningCount, incident.description || 'Security policy violation.');
    const warning = {
      ...incident,
      warningNumber: this.warningCount,
      remainingWarnings: Math.max(0, this.maximumWarnings - this.warningCount),
      title: result.warningTitle || msg.title,
      message: result.warningMessage || msg.message,
    };

    if (result.terminated || this.warningCount >= this.maximumWarnings) {
      this.terminated = true;
      await this.onTerminate?.(warning);
    } else {
      await this.onWarning?.(warning);
    }
    return warning;
  }
}

export async function terminateInterview({
  stopTimer,
  stopRecognition,
  stopVision,
  stopAudio,
  stopRecording,
  stopCamera,
  abortController,
  navigate,
  sessionId,
}) {
  abortController?.abort?.();
  stopTimer?.();
  stopRecognition?.();
  stopVision?.();
  stopAudio?.();
  try {
    await stopRecording?.();
  } finally {
    stopCamera?.();
  }
  navigate(`/interview/terminated/${sessionId}`, { replace: true });
}
