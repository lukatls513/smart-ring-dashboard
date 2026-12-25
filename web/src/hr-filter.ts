/**
 * Live heart-rate outlier handling.
 *
 * Ordinary sudden changes are provisional. Three similar readings within
 * 20 seconds confirm a sustained change. Sudden drops below 80 bpm that are
 * at least 20 bpm below the recent accepted baseline use a more cautious
 * confirmation rule: four similar readings within 30 seconds.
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
const LOW_HR_THRESHOLD_BPM = 80;
const LOW_DROP_CONFIRMATION_BPM = 20;
const LOW_DROP_WINDOW_MS = 30_000;
const LOW_DROP_SAMPLES = 4;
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
  // the ordinary window, treat the next sample as a fresh starting point.
  if (
    baseline === null ||
    !hasRecentBaseline ||
    Math.abs(raw - baseline) <= JUMP_THRESHOLD_BPM
  ) {
    const accepted = [...recentAccepted.slice(-2), raw];
    const filtered = median(accepted);
    return [...history, { ts, raw, filtered, flagged: false }].slice(-HISTORY_LIMIT);
  }

  const isLargeLowDrop =
    raw < LOW_HR_THRESHOLD_BPM &&
    baseline - raw >= LOW_DROP_CONFIRMATION_BPM;
  const requiredSamples = isLargeLowDrop ? LOW_DROP_SAMPLES : SUSTAINED_SAMPLES;
  const confirmationWindow = isLargeLowDrop
    ? LOW_DROP_WINDOW_MS
    : SUSTAINED_WINDOW_MS;
  const precedingCandidates = history.slice(-(requiredSamples - 1));
  const isSameSustainedChange =
    precedingCandidates.length === requiredSamples - 1 &&
    precedingCandidates.every(
      (point) =>
        point.flagged &&
        ts - point.ts <= confirmationWindow &&
        Math.abs(point.raw - raw) <= CANDIDATE_TOLERANCE_BPM &&
        (!isLargeLowDrop ||
          (point.raw < LOW_HR_THRESHOLD_BPM &&
            point.filtered !== null &&
            point.filtered - point.raw >= LOW_DROP_CONFIRMATION_BPM)),
    );

  if (isSameSustainedChange) {
    const acceptedLevel = median([...precedingCandidates.map((point) => point.raw), raw]);
    const candidateTimestamps = new Set(precedingCandidates.map((point) => point.ts));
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
