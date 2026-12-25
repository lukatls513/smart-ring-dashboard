/**
 * Live heart-rate outlier handling.
 *
 * A jump greater than 20 bpm from the recent accepted median is marked as
 * provisional. If three similar readings arrive within 20 seconds, the change
 * is treated as sustained and the provisional points are accepted retroactively.
 * Raw values are never changed or removed.
 */
export interface LiveHrPoint {
  ts: number;
  raw: number;
  filtered: number | null;
  flagged: boolean;
}

const JUMP_THRESHOLD_BPM = 20;
const SUSTAINED_WINDOW_MS = 20_000;
const CANDIDATE_TOLERANCE_BPM = 8;
const SUSTAINED_SAMPLES = 3;
const HISTORY_LIMIT = 120;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

export function addHeartRateReading(
  history: LiveHrPoint[],
  raw: number,
  ts: number,
): LiveHrPoint[] {
  const acceptedHistory = history.filter(
    (point) => !point.flagged && point.filtered !== null,
  );
  const recentAccepted = acceptedHistory.slice(-5).map((point) => point.raw);
  const baseline = recentAccepted.length ? median(recentAccepted) : null;
  const lastAccepted = acceptedHistory[acceptedHistory.length - 1];
  const hasRecentBaseline =
    lastAccepted !== undefined && ts - lastAccepted.ts <= SUSTAINED_WINDOW_MS;

  // A stale reading is not a useful comparison point. After a gap longer than
  // the window, treat the next sample as a fresh starting point.
  if (
    baseline === null ||
    !hasRecentBaseline ||
    Math.abs(raw - baseline) <= JUMP_THRESHOLD_BPM
  ) {
    const accepted = [...recentAccepted.slice(-2), raw];
    const filtered = median(accepted);
    return [...history, { ts, raw, filtered, flagged: false }].slice(-HISTORY_LIMIT);
  }

  const candidates = history.slice(-SUSTAINED_SAMPLES + 1);
  const isSameSustainedChange =
    candidates.length === SUSTAINED_SAMPLES - 1 &&
    candidates.every(
      (point) =>
        point.flagged &&
        ts - point.ts <= SUSTAINED_WINDOW_MS &&
        Math.abs(point.raw - raw) <= CANDIDATE_TOLERANCE_BPM,
    );

  if (isSameSustainedChange) {
    const acceptedLevel = median([...candidates.map((point) => point.raw), raw]);
    const candidateTimestamps = new Set(candidates.map((point) => point.ts));
    const revised = history.map((point) =>
      candidateTimestamps.has(point.ts)
        ? { ...point, filtered: acceptedLevel, flagged: false }
        : point,
    );
    return [
      ...revised,
      { ts, raw, filtered: acceptedLevel, flagged: false },
    ].slice(-HISTORY_LIMIT);
  }

  // Keep the estimate at its last accepted level while this possible outlier
  // is waiting for confirmation. The original raw value remains visible.
  return [
    ...history,
    { ts, raw, filtered: baseline, flagged: true },
  ].slice(-HISTORY_LIMIT);
}
