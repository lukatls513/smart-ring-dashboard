import { describe, expect, it } from "vitest";
import { addHeartRateReading, type LiveHrPoint } from "../hr-filter";

function readings(values: number[]): LiveHrPoint[] {
  return values.reduce<LiveHrPoint[]>(
    (history, value, index) => addHeartRateReading(history, value, index * 1000),
    [],
  );
}

describe("live heart-rate outlier handling", () => {
  it("flags an isolated sudden low reading and holds the estimate", () => {
    const history = readings([95, 96, 94, 65]);
    expect(history[3].flagged).toBe(true);
    expect(history[3].filtered).toBe(95);
  });

  it("does not accept a sudden low level before 60 seconds", () => {
    const history = readings([100, 101, 99, ...Array(59).fill(65)]);
    expect(history[history.length - 1].flagged).toBe(true);
    expect(history[history.length - 1].filtered).toBe(100);
  });

  it("accepts a continuous sudden low level after 60 seconds", () => {
    const history = readings([100, 101, 99, ...Array(61).fill(65)]);
    expect(history.slice(-61).every((point) => !point.flagged)).toBe(true);
    expect(history[history.length - 1].filtered).toBe(65);
  });

  it("resets low-drop confirmation if a reading returns above 80", () => {
    const history = readings([100, 101, 99, ...Array(35).fill(65), 100, ...Array(35).fill(65)]);
    expect(history[history.length - 1].flagged).toBe(true);
    expect(history[history.length - 1].filtered).toBe(100);
  });

  it("continues to accept a sustained sudden increase after three similar readings", () => {
    const history = readings([95, 96, 94, 120, 121, 120]);
    expect(history.slice(-3).every((point) => !point.flagged)).toBe(true);
    expect(history.slice(-3).every((point) => point.filtered === 120)).toBe(true);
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
