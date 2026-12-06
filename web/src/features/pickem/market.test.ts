import { describe, expect, it } from "vitest";

import type { PastPick, PickemBout } from "../../backend";
import { cardDuel, historyDuel, marketPick } from "./market";

let n = 0;
function bout(opts: Partial<PickemBout> & { winner?: string | null }): PickemBout {
  return {
    id: `b${n++}`,
    eventId: "e1",
    position: 1,
    fighterA: "a",
    fighterB: "b",
    aName: "Alex Pereira",
    bName: "Bo Nickal",
    modelPA: 0.6,
    marketPA: 0.6,
    segment: "main",
    title: false,
    outcome: "win",
    method: "DEC",
    ...opts,
    winner: opts.winner === undefined ? "a" : opts.winner,
  };
}

const past = (b: PickemBout, winner: string, event = "e1", day = "2026-10-01"): PastPick => ({
  pick: { boutId: b.id, winner, method: null },
  bout: { ...b, eventId: event },
  eventName: event,
  startsOn: day,
});

describe("model vs market", () => {
  it("picks the favourite of each", () => {
    expect(marketPick(bout({ marketPA: 0.4 }))).toBe("b");
    expect(marketPick(bout({ marketPA: null }))).toBeNull();
  });

  it("counts right winners on decided fights both called, from the model's actual picks", () => {
    const bouts = [
      bout({ marketPA: 0.6, winner: "a" }), // both right
      bout({ marketPA: 0.4, winner: "a" }), // they disagree, the model is right
      bout({ marketPA: 0.4, winner: "b" }), // they disagree, the market is right
      bout({ outcome: null, winner: null }), // not fought yet
      bout({ outcome: "draw", winner: null }), // a draw counts for neither
      bout({ marketPA: null }), // no odds: no market pick
      bout({ modelPA: null, marketPA: 0.7, winner: "b" }), // the model didn't pick it
    ];
    const picks = new Map(bouts.slice(0, 6).map((b) => [b.id, "a"]));
    expect(cardDuel(bouts, picks)).toEqual({ fights: 3, model: 2, market: 2, disagreed: 2 });
    // The stored model chances don't count: 5 Dec 2026 had none, and the model read as the market.
    expect(cardDuel([bout({ modelPA: null, marketPA: 0.7, winner: "a" })], new Map([["x", "b"]])).fights).toBe(0);
  });

  it("uses the model's actual picks, card by card, newest first", () => {
    const { total, cards } = historyDuel([
      past(bout({ marketPA: 0.7, winner: "b" }), "b", "old", "2026-09-01"), // model right, market wrong
      past(bout({ marketPA: 0.7, winner: "a" }), "a", "new", "2026-10-01"), // both right
    ]);
    expect(total).toEqual({ fights: 2, model: 2, market: 1, disagreed: 1 });
    expect(cards.map((c) => [c.eventId, c.model, c.market])).toEqual([["new", 1, 1], ["old", 1, 0]]);
  });
});
