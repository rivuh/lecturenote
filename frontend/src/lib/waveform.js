// There's no real audio yet, so bar heights come from repeatable noise: tall while
// someone is talking, almost flat in the pauses.

const noise = (n) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

function level(k, speaking) {
  const slow = noise(Math.floor(k / 5) + 7);
  return speaking ? 0.22 + 0.5 * noise(k) + 0.28 * slow : 0.04 + 0.06 * noise(k);
}

const isSpeaking = (segments, t) => segments.some((s) => t >= s.t && t < s.end);

/**
 * Bar heights (0–1) for a whole lecture squeezed into `count` bars. `measured` is how loud each second
 * really was, as digits. Lectures without it get bars that show where there are words.
 */
export function overviewLevels(segments, duration, count, measured = '') {
  if (/[1-9]/.test(measured)) {
    return Array.from({ length: count }, (_, i) => {
      const from = Math.floor((i / count) * duration);
      const seconds = measured.slice(from, Math.max(from + 1, Math.floor(((i + 1) / count) * duration)));
      return [...seconds].reduce((most, d) => Math.max(most, Number(d)), 0) / 9;
    });
  }
  return Array.from({ length: count }, (_, i) => level(i + segments.length, isSpeaking(segments, ((i + 0.5) / count) * duration)));
}

/** One bar of the live view. `k` counts bars from the start of the lecture, so a bar keeps its height as it scrolls. */
export const liveLevel = (segments, k, barsPerSecond) => level(k, isSpeaking(segments, k / barsPerSecond));

/** SVG path for vertical bars centred in `height`. `xs` gives each bar's position. */
export function barsPath(levels, xs, height) {
  let d = '';
  for (let i = 0; i < levels.length; i++) {
    const half = Math.max(1, (levels[i] * (height - 4)) / 2);
    d += `M${xs(i).toFixed(1)} ${(height / 2 - half).toFixed(1)}v${(half * 2).toFixed(1)}`;
  }
  return d;
}
