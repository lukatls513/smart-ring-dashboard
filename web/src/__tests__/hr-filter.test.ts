import { describe, expect, it } from "vitest";
import { addHeartRateReading, type LiveHrPoint } from "../hr-filter";

function readings(values: number[]): LiveHrPoint[] {
  return values.reduce<LiveHrPoint[]>(
    (history, value, index) => addHeartRateReading(history, value, index * 1000),
    [],
  );
}

describe("live heart-rate outlier handling", () => {
  it("flags an isolated sudden low reading and keeps the estimate at the recent level", () => {
    const history = readings([95, 96, 94, 65]);
    const latest = history[history.length - 1];

    expect(latest.raw).toBe(65);
    expect(latest.flagged).toBe(true);
    expect(latest.filtered).toBe(95);
  });

  it("requires four similar readings to accept a sudden drop below 80 bpm", () => {
    const history = readings([100, 101, 99, 65, 66, 64]);

    expect(history.slice(-3).every((point) => point.flagged)).toBe(true);
    expect(history[history.length - 1].filtered).toBe(100);

    const confirmed = addHeartRateReading(history, 65, 6000);
    expect(confirmed.slice(-4).every((point) => !point.flagged)).toBe(true);
    expect(confirmed.slice(-4).every((point) => point.filtered === 65)).toBe(true);
  });

  it("continues to accept a sustained sudden increase after three similar readings", () => {
    const history = readings([95, 96, 94, 120, 121, 120]);

    expect(history.slice(-3).every((point) => !point.flagged)).toBe(true);
    expect(history.slice(-3).every((point) => point.filtered === 120)).toBe(true);
  });

  it("does not treat a short-lived low reading as a sustained change", () => {
    const history = readings([100, 101, 99, 65, 100]);

    expect(history[3].flagged).toBe(true);
    expect(history[4].flagged).toBe(false);
    expect(history[4].filtered).toBe(100);
  });

  it("does not apply the stricter rule to a sudden decrease that remains at or above 80 bpm", () => {
    const history = readings([120, 121, 119, 90, 91, 90]);

    expect(history.slice(-3).every((point) => !point.flagged)).toBe(true);
    expect(history.slice(-3).every((point) => point.filtered === 90)).toBe(true);
  });

  it("starts a fresh baseline after a gap longer than 20 seconds", () => {
    const first = addHeartRateReading([], 100, 0);
    const afterGap = addHeartRateReading(first, 65, 25_000);

    expect(afterGap[1].flagged).toBe(false);
    expect(afterGap[1].filtered).toBe(65);
  });

  it("keeps raw readings intact and caps the live graph history", () => {
    const history = Array.from({ length: 130 }, (_, index) => index).reduce<LiveHrPoint[]>(
      (points, index) => addHeartRateReading(points, 90 + (index % 3), index * 1000),
      [],
    );

    expect(history).toHaveLength(120);
    expect(history[history.length - 1].raw).toBe(91);
  });
});
