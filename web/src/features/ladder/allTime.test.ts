import { describe, expect, it } from "vitest";

import type { MmaMathData } from "../../data/types";
import { allTimeRanking } from "./ladder";

// Four fighters: A beats B, C and D (peaks, then loses to D); B, C and D trade wins.
const fighter = (id: string) => ({ id, name: id.toUpperCase(), record: { wins: 0, losses: 0, draws: 0 }, champion: null, rank: null, image: null });
const fight = (w: number, l: number, date: string, wc = "Lightweight") => [w, l, date, "DEC", 3, false, null, wc];
const mma = {
  fighters: ["a", "b", "c", "d"].map(fighter),
  fights: [
    fight(0, 1, "2020-01-01"),
    fight(0, 2, "2020-06-01"),
    fight(0, 3, "2021-01-01"),
    fight(3, 0, "2022-01-01", "Welterweight"),
    fight(1, 2, "2020-03-01"),
    fight(2, 3, "2020-09-01"),
  ],
} as unknown as MmaMathData;

describe("the all-time Elo ranking", () => {
  const rows = allTimeRanking(mma);

  it("ranks by the best Elo each fighter ever reached, and keeps where they ended", () => {
    const a = rows[0]!;
    expect(a.id).toBe("a");
    expect(a.peakDate).toBe("2021-01-01");
    expect(a.final).toBeLessThan(a.peak); // the loss to D came after the peak
    expect(a.weight_class).toBe("Welterweight"); // their last fight's division
    expect([a.first, a.last]).toEqual(["2020-01-01", "2022-01-01"]);
  });

  it("leaves out fighters with fewer than three UFC fights", () => {
    // B has two fights here (A, C): out. C and D have three each.
    expect(rows.map((r) => r.id).sort()).toEqual(["a", "c", "d"]);
  });
});
