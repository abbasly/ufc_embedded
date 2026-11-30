// How a fight moves Elo, acted out: a 1700 favourite against a 1500 underdog. First the
// expected result (the rating gap as a win chance), then the fight: the winner takes
// K * (result - expected) points from the loser. It plays the expected win and the upset in
// turn (or the one you pick), so you see why upsets move so many more points.

import "./EloExplainer.css";

import { UnstyledButton } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { useEffect, useRef, useState } from "react";

/** The site's K: the size of a rating step, picked by the model's training (it fit best). */
const K = 80;
const FAV = 1700;
const DOG = 1500;
const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));
const E_FAV = expected(FAV, DOG); // 0.76

type Outcome = "favourite" | "upset";

const STEP_MS = 1700; // the win chance, then the result
const HOLD_MS = 5000; // the result stays up this long before the other outcome plays

export function EloExplainer() {
  const reduce = useReducedMotion();
  const [outcome, setOutcome] = useState<Outcome>("favourite");
  const [phase, setPhase] = useState<"before" | "after">(reduce ? "after" : "before");
  const [auto, setAuto] = useState(true); // plays both outcomes in turn until you pick one

  // The play: before → after, then the other outcome, again and again (until a pick).
  useEffect(() => {
    if (reduce) return;
    if (phase === "before") {
      const t = setTimeout(() => setPhase("after"), STEP_MS);
      return () => clearTimeout(t);
    }
    if (!auto) return;
    const t = setTimeout(() => {
      setOutcome((o) => (o === "favourite" ? "upset" : "favourite"));
      setPhase("before");
    }, HOLD_MS);
    return () => clearTimeout(t);
  }, [phase, auto, reduce]);

  const pick = (o: Outcome) => {
    setAuto(false);
    setOutcome(o);
    setPhase(reduce ? "after" : "before");
  };

  const favWins = outcome === "favourite";
  const winnerExpected = favWins ? E_FAV : 1 - E_FAV;
  const delta = Math.round(K * (1 - winnerExpected));
  const after = phase === "after";
  const favNow = after ? FAV + (favWins ? delta : -delta) : FAV;
  const dogNow = after ? DOG + (favWins ? -delta : delta) : DOG;
  const pct = Math.round(E_FAV * 100);

  return (
    <section className="elo-x" data-outcome={outcome} data-phase={phase} aria-label="How a fight changes Elo ratings">
      <div className="elo-x-head">
        <h3>One fight, two ways it can go</h3>
        <div className="elo-x-picks" role="group" aria-label="Pick a result">
          <UnstyledButton className="elo-x-pick" data-on={outcome === "favourite" || undefined} onClick={() => pick("favourite")}>
            Favourite wins
          </UnstyledButton>
          <UnstyledButton className="elo-x-pick" data-on={outcome === "upset" || undefined} onClick={() => pick("upset")}>
            Upset
          </UnstyledButton>
        </div>
      </div>

      <div className="elo-x-ring">
        <Corner name="Favourite" rating={favNow} change={after ? (favWins ? delta : -delta) : null} won={after && favWins} />
        <div className="elo-x-mid">
          {/* Before: the gap as a win chance. After: the points that changed hands. */}
          <div className="elo-x-chance" aria-label={`Chance to win: favourite ${pct}%, underdog ${100 - pct}%`}>
            <span className="elo-x-fav" style={{ width: `${pct}%` }}>
              {pct}%
            </span>
            <span className="elo-x-dog">{100 - pct}%</span>
          </div>
          <div className="elo-x-caption">{after ? (favWins ? "The favourite won: a small step" : "Upset: a big jump") : "Chance to win, from the 200-point gap"}</div>
          {after && (
            <div key={outcome} className="elo-x-flow" data-dir={favWins ? "left" : "right"} aria-hidden>
              <span>{delta} pts</span>
            </div>
          )}
        </div>
        <Corner name="Underdog" rating={dogNow} change={after ? (favWins ? -delta : delta) : null} won={after && !favWins} right />
      </div>

      <p className="elo-x-math">
        <span>
          Winner gains <i>K</i> × (1 − their chance to win) ={" "}
          <b>
            {K} × (1 − {winnerExpected.toFixed(2)}) = {delta}
          </b>
        </span>
        <span className="elo-x-note">
          The loser loses the same. <i>K</i> = {K}, the step size that predicted past fights best. Everyone starts at 1500.
        </span>
      </p>
    </section>
  );
}

/** A number that ticks over to its new value (ease-out), in time with the points flying across. */
function useTween(to: number, ms = 1800, delay = 250): number {
  const [shown, setShown] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    const start = from.current;
    if (start === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = to;
      setShown(to);
      return;
    }
    let frame = 0;
    let t0 = 0;
    const tick = (t: number) => {
      if (!t0) t0 = t + delay;
      const k = Math.min(1, Math.max(0, (t - t0) / ms));
      const v = Math.round(start + (to - start) * (1 - (1 - k) ** 3));
      setShown(v);
      from.current = v;
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, ms, delay]);
  return shown;
}

function Corner({ name, rating, change, won, right }: { name: string; rating: number; change: number | null; won: boolean; right?: boolean }) {
  const shown = useTween(rating);
  return (
    <div className="elo-x-corner" data-right={right || undefined} data-won={won || undefined}>
      <span className="elo-x-name">{name}</span>
      <b className="elo-x-rating">{shown}</b>
      <span className="elo-x-change" data-up={(change ?? 0) > 0 || undefined}>
        {change === null ? " " : change > 0 ? `+${change}` : `${change}`}
      </span>
    </div>
  );
}
