/**
 * Live heart-rate outlier handling.
 *
 * Ordinary sudden changes are provisional. Three similar readings within
 * 20 seconds confirm a sustained change. A sudden drop below 80 bpm that is
 * at least 20 bpm below baseline is held until low readings have persisted
 * continuously for 60 seconds. Raw values are never changed or removed.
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
const LOW_DROP_HOLD_MS = 60_000;
const MAX_LOW_SAMPLE_GAP_MS = 10_000;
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
  const isPotentialLongLowDrop =
    baseline !== null &&
    raw < LOW_HR_THRESHOLD_BPM &&
    baseline - raw >= LOW_DROP_CONFIRMATION_BPM;
  const baselineWindow = isPotentialLongLowDrop
    ? LOW_DROP_HOLD_MS + MAX_LOW_SAMPLE_GAP_MS
    : SUSTAINED_WINDOW_MS;
  const hasRecentBaseline =
    lastAccepted !== undefined && ts - lastAccepted.ts <= baselineWindow;

  if (
    baseline === null ||
    !hasRecentBaseline ||
    Math.abs(raw - baseline) <= JUMP_THRESHOLD_BPM
  ) {
    const accepted = [...recentAccepted.slice(-2), raw];
    return [
      ...history,
      { ts, raw, filtered: median(accepted), flagged: false },
    ].slice(-HISTORY_LIMIT);
  }

  const isLargeLowDrop =
    raw < LOW_HR_THRESHOLD_BPM &&
    baseline - raw >= LOW_DROP_CONFIRMATION_BPM;

  if (isLargeLowDrop) {
    // Only a continuous run of low, suspicious readings can confirm this
    // change. A gap over 10 seconds or a reading back above the threshold
    // breaks the run. Keep the raw samples visible while holding the estimate.
    const priorLowCandidates: LiveHrPoint[] = [];
    for (let i = history.length - 1; i >= 0; i--) {
      const point = history[i];
      if (
        !point.flagged ||
        point.raw >= LOW_HR_THRESHOLD_BPM ||
        point.filtered === null ||
        point.filtered - point.raw < LOW_DROP_CONFIRMATION_BPM
      ) break;
      if (
        priorLowCandidates.length > 0 &&
        priorLowCandidates[priorLowCandidates.length - 1].ts - point.ts > MAX_LOW_SAMPLE_GAP_MS
      ) break;
      priorLowCandidates.unshift(point);
    }

    const firstCandidate = priorLowCandidates[0];
    if (
      firstCandidate &&
      ts - firstCandidate.ts >= LOW_DROP_HOLD_MS &&
      ts - (priorLowCandidates[priorLowCandidates.length - 1]?.ts ?? ts) <= MAX_LOW_SAMPLE_GAP_MS
    ) {
      const acceptedLevel = median([...priorLowCandidates.map((point) => point.raw), raw]);
      const candidateTimestamps = new Set(priorLowCandidates.map((point) => point.ts));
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

    return [
      ...history,
      { ts, raw, filtered: baseline, flagged: true },
    ].slice(-HISTORY_LIMIT);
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

  return [
    ...history,
    { ts, raw, filtered: baseline, flagged: true },
  ].slice(-HISTORY_LIMIT);
}
