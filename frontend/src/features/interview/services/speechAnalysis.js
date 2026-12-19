export function analyzeTranscript(transcript, speakingSeconds = 0) {
  const text = String(transcript || '').trim();
  const words = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}]+)*/gu) || [];
  const fillerMatches = text.match(/\b(?:um+|uh+|erm+|hmm+)\b/gi) || [];
  const wordCount = words.length;
  const wordsPerMinute = speakingSeconds > 0 ? Math.round((wordCount * 60) / speakingSeconds) : null;
  return {
    wordCount,
    wordsPerMinute,
    detectedFillerWords: fillerMatches.length,
    fillerRate: wordCount > 0 ? Number(((fillerMatches.length / wordCount) * 100).toFixed(2)) : null,
    speakingSeconds: Number(Math.max(0, speakingSeconds).toFixed(1)),
  };
}
