// NexusAI Wispr Flow-Inspired Smart Speech Correction Engine
// Handles fillers, repeated words, self-corrections, phonetic tech terms,
// user dictionary aliases, Hinglish/Gujarati commands, and incomplete pauses.

import { getVoiceDictionary } from './voiceDictionary.js';

const PHONETIC_FIXES = [
  [/\byou\s+tube\b/gi, 'YouTube'],
  [/\bget\s+hub\b/gi, 'GitHub'],
  [/\bgit\s+hub\b/gi, 'GitHub'],
  [/\blinked\s+in\b/gi, 'LinkedIn'],
  [/\bchat\s+g\s*p\s*t\b/gi, 'ChatGPT'],
  [/\bsupa\s+base\b/gi, 'Supabase'],
  [/\bsuper\s+base\b/gi, 'Supabase'],
  [/\bmedia\s+pipe\b/gi, 'MediaPipe'],
  [/\binsight\s+face\b/gi, 'InsightFace'],
  [/\bopen\s+c\s*v\b/gi, 'OpenCV'],
  [/\btensor\s+flow\b/gi, 'TensorFlow'],
  [/\bpy\s+torch\b/gi, 'PyTorch'],
  [/\bnexus\s+a\s*i\b/gi, 'NexusAI'],
  [/\banti\s+gravity\b/gi, 'Antigravity'],
  [/\binterview\s+studios\b/gi, 'Interview Studio'],
  [/\bwhats\s+app\b/gi, 'WhatsApp'],
  [/\bstack\s+over\s+flow\b/gi, 'Stack Overflow'],
  [/\bleet\s+code\b/gi, 'LeetCode'],
  [/\bhacker\s+rank\b/gi, 'HackerRank'],
  [/\bartificial\s+intelligence\s+and\s+machine\s+learning\b/gi, 'AI/ML'],
  [/\bai\s+and\s+ml\b/gi, 'AI/ML'],
  [/\ba\s*i\s+m\s*l\b/gi, 'AI/ML'],
  [/\btop\s+listening\b/gi, 'stop listening'],
  [/\bver\s+sell\b/gi, 'Vercel'],
  [/\bren\s+der\b/gi, 'Render'],
  [/\bg\s+mail\b/gi, 'Gmail'],
  [/\binsta\s+gram\b/gi, 'Instagram'],
];

const NUMBER_WORDS = {
  one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  ek: '1', do: '2', teen: '3', char: '4', paanch: '5', panch: '5',
};

const FILLER_RE = /\b(?:um+|uh+|er+|ah+|hmm+|like\s+uh|you\s+know)\b/gi;

// Hinglish & Gujarati direct command translations
const MULTILINGUAL_REWRITES = [
  [/^(.+?)\s+par\s+(.+?)\s+search\s+karo$/i, 'search $1 for $2'],
  [/^(.+?)\s+pe\s+(.+?)\s+search\s+karo$/i, 'search $1 for $2'],
  [/^(.+?)\s+ma\s+(.+?)\s+search\s+karo$/i, 'search $1 for $2'],
  [/^(.+?)\s+ma\s+(.+?)\s+shodho$/i, 'search $1 for $2'],
  [/^(?:nexus\s+)?settings?\s+(?:kholo|ma\s+jao|khol|open\s+karo)$/i, 'open settings'],
  [/^(?:nexus\s+)?interview\s+studio\s+(?:chalu\s+karo|kholo|ma\s+jao|start\s+karo)$/i, 'open interview studio'],
  [/^(?:nexus\s+)?(?:nayi|navi|new)\s+chat\s+(?:kholo|shuru\s+karo|chalu\s+karo|start\s+karo)$/i, 'new chat'],
  [/^(?:nexus\s+)?(?:mane\s+maro\s+dashboard\s+batavo|mera\s+dashboard\s+dikhao|dashboard\s+kholo|dashboard\s+batavo)$/i, 'open chat'],
  [/^(?:nexus\s+)?(?:aaj\s+no\s+schedule\s+batavo|aaj\s+ka\s+schedule\s+dikhao|schedule\s+batavo)$/i, 'show my schedule'],
  [/^(?:nexus\s+)?(?:history\s+kholo|history\s+batavo|history\s+dikhao)$/i, 'open history'],
  [/^(?:nexus\s+)?(?:research\s+kholo|research\s+ma\s+jao)$/i, 'open research'],
  [/^(?:nexus\s+)?(?:live\s+chalu\s+karo|nexus\s+live\s+kholo)$/i, 'open live'],
  [/^(?:nexus\s+)?(?:ruk|ruko|band\s+karo|bas\s+karo|chup\s+raho)$/i, 'stop listening'],
  [/^(?:nexus\s+)?([a-z0-9\s]+?)\s+(?:kholo|khol|chalu\s+karo|open\s+karo|ma\s+jao)$/i, 'open $1'],
];

const INCOMPLETE_ENDINGS = /\b(?:and|or|then|with|for|on|in|to|of|a|the|search|open|start|show|create|play|find|about)\s*$/i;

export function isIncompleteUtterance(raw) {
  const s = String(raw || '').trim().replace(/[.,]+$/, '');
  if (!s) return false;
  if (s.endsWith('...') || s.endsWith('…')) return true;
  return INCOMPLETE_ENDINGS.test(s);
}

export function collapseRepeatedWords(text) {
  // Collapse immediate accidental repeats: "open open the" -> "open the"
  return text.replace(/\b(\p{L}+)(?:\s+\1\b)+/giu, '$1');
}

export function resolveSelfCorrection(text) {
  let out = String(text || '');
  // Numeric self-correction: "ten questions sorry five questions" -> "five questions"
  out = out.replace(
    /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\s+(?:sorry|no\s+wait|i\s+mean|actually)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\b/gi,
    '$1'
  );
  // Clause self-correction: "start ten questions sorry five questions" -> "start five questions"
  out = out.replace(
    /\b(start|open|search|make\s+it|set)\s+.+?\s+(?:sorry|no\s+wait|i\s+mean|actually\s+make\s+it)\s+(.+)$/i,
    (_m, verb, rest) => `${verb} ${rest}`
  );
  return out;
}

export function applyCustomDictionary(text, userId) {
  const dict = getVoiceDictionary(userId);
  let out = text;
  for (const [alias, term] of Object.entries(dict)) {
    if (!alias || !term) continue;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), term);
  }
  return out;
}

export function rewriteMultilingualCommand(text) {
  const clean = String(text || '').trim().replace(/[.?!]+$/, '').trim();
  for (const [re, repl] of MULTILINGUAL_REWRITES) {
    if (re.test(clean)) {
      return clean.replace(re, repl).trim();
    }
  }
  // Mixed interview phrasing: "AI ML ka five question ka interview start karo"
  const intMatch = clean.match(/^(.+?)\s+(?:ka|no|ni)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen|char|paanch|panch)\s+questions?\s+(?:ka|nu|no)\s+interview\s+(?:start|chalu|shuru)\s+karo$/i);
  if (intMatch) {
    const domain = intMatch[1].trim();
    const rawNum = intMatch[2].toLowerCase();
    const count = NUMBER_WORDS[rawNum] || rawNum;
    return `start ${domain} interview with ${count} questions`;
  }
  return text;
}

export function correctTranscript(raw, userId) {
  const original = String(raw || '').trim();
  if (!original) return { original: '', corrected: '', changed: false, incomplete: false };

  let out = original.normalize('NFKC').replace(/\s+/g, ' ').trim();
  // Strip polite wake-word prefix if still attached
  out = out.replace(/^(?:hey|hi|hello|ok|okay)\s+nexus(?:ai)?[,\s]+/i, '');
  // Fillers & stutters
  out = out.replace(FILLER_RE, ' ').replace(/\s+/g, ' ').trim();
  // Repeated words
  out = collapseRepeatedWords(out);
  // Self-corrections
  out = resolveSelfCorrection(out);
  // Phonetic brand/tech fixes
  for (const [re, repl] of PHONETIC_FIXES) {
    out = out.replace(re, repl);
  }
  // User-specific personal vocabulary dictionary
  out = applyCustomDictionary(out, userId);
  // Hinglish / Gujarati command translation
  out = rewriteMultilingualCommand(out);
  // Normalize final whitespace
  out = out.replace(/\s+/g, ' ').trim();

  return {
    original,
    corrected: out || original,
    changed: (out || original).toLowerCase() !== original.toLowerCase(),
    incomplete: isIncompleteUtterance(out || original),
  };
}
