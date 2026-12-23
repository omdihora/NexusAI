// NexusAI Personalized Voice Dictionary
// Built-in technical & brand vocabulary + per-user custom pronunciation aliases.

export const DEFAULT_VOICE_TERMS = [
  'NexusAI',
  'Om Dihora',
  'Interview Studio',
  'Artificial Intelligence',
  'Machine Learning',
  'AI/ML',
  'Python',
  'Django',
  'React',
  'GitHub',
  'Supabase',
  'Vercel',
  'Render',
  'OpenCV',
  'MediaPipe',
  'InsightFace',
  'TensorFlow',
  'PyTorch',
  'Gemini',
  'ChatGPT',
  'Antigravity',
  'YouTube',
  'LinkedIn',
  'WhatsApp',
];

function dictKey(userId) {
  return `nexus.voice.dictionary.${userId || 'anon'}`;
}

export function getVoiceDictionary(userId) {
  try {
    const raw = JSON.parse(localStorage.getItem(dictKey(userId)) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

export function saveVoiceAlias(userId, spokenAlias, correctedTerm) {
  const alias = String(spokenAlias || '').trim().toLowerCase();
  const term = String(correctedTerm || '').trim();
  if (!alias || !term) {
    throw new Error('Provide both the spoken alias and the corrected term.');
  }
  const next = { ...getVoiceDictionary(userId), [alias]: term };
  try {
    localStorage.setItem(dictKey(userId), JSON.stringify(next));
  } catch {}
  return next;
}

export function deleteVoiceAlias(userId, spokenAlias) {
  const next = { ...getVoiceDictionary(userId) };
  delete next[String(spokenAlias || '').trim().toLowerCase()];
  try {
    localStorage.setItem(dictKey(userId), JSON.stringify(next));
  } catch {}
  return next;
}
