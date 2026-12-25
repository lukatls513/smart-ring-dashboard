import { describe, expect, it } from "vitest";
import { addHeartRateReading, type LiveHrPoint } from "../hr-filter";

function readings(values: number[]): LiveHrPoint[] {
  return values.reduce<LiveHrPoint[]>(
    (history, value, index) => addHeartRateReading(history, value, index * 1000),
    [],
  );
}

describe("live heart-rate outlier handling", () => {
  it("flags an isolated jump and keeps the estimate at the recent level", () => {
    const history = readings([95, 96, 94, 65]);
    const latest = history[history.length - 1];

    expect(latest.raw).toBe(65);
    expect(latest.flagged).toBe(true);
    expect(latest.filtered).toBe(95);
  });

  it("accepts a new level after three similar readings within 20 seconds", () => {
    const history = readings([95, 96, 94, 70, 71, 70]);

    expect(history.slice(-3).every((point) => !point.flagged)).toBe(true);
    expect(history.slice(-3).every((point) => point.filtered === 70)).toBe(true);
  });

  it("does not treat a short-lived jump as a sustained change", () => {
    const history = readings([95, 96, 94, 70, 96]);

    expect(history[3].flagged).toBe(true);
    expect(history[4].flagged).toBe(false);
    expect(history[4].filtered).toBe(96);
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
