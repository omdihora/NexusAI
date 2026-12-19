function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function transcriptAgreement(first, second) {
  const a = normalize(first).split(' ').filter(Boolean);
  const b = normalize(second).split(' ').filter(Boolean);
  if (!a.length || !b.length) return null;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  const distance = previous[b.length];
  return Math.max(0, 1 - distance / Math.max(a.length, b.length));
}
