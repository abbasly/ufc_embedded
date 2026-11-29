// The most likely outcome, acted out: three judges' scorecards for a decision, three
// heavy impacts for a KO/TKO, and a closing choke with three taps for a submission.

import type { CSSProperties } from "react";

interface Props {
  method: string; // "KO/TKO" | "SUB" | "DEC"
  name: string; // the winner
  p: number;
  color: string; // the winner's corner colour, as a CSS colour
  delayMs: number; // start once the win-chance bar has filled
  red: string; // the red corner's name (fighter A)
  blue: string; // the blue corner's name (fighter B)
  redColor: string; // the corners' colours, as CSS colours
  blueColor: string;
  winnerIsRed: boolean;
}

/** What a judge would write on the card: the surname, skipping suffixes like "Jr.". */
function surname(name: string): string {
  const parts = name.split(" ").filter((w) => !/^(jr\.?|sr\.?|ii|iii)$/i.test(w));
  return parts[parts.length - 1] ?? name;
}

/** Three judges, three rounds, a unanimous decision: 30-27, 29-28, 29-28. The winner's score
 * per round (10 or 9); the loser gets the other. */
const JUDGES: { rounds: [number, number, number] }[] = [{ rounds: [10, 10, 10] }, { rounds: [10, 9, 10] }, { rounds: [9, 10, 10] }];

function Scorecard({ judge, rounds, red, blue, winnerIsRed }: { judge: number; rounds: number[]; red: string; blue: string; winnerIsRed: boolean }) {
  const score = (r: number, corner: "red" | "blue") => ((corner === "red") === winnerIsRed ? r : 19 - r);
  const total = (corner: "red" | "blue") => rounds.reduce((s, r) => s + score(r, corner), 0);
  return (
    <div className="scorecard" style={{ "--i": judge } as CSSProperties}>
      <div className="scorecard-head">Judge {judge}</div>
      <div className="scorecard-grid">
        <span className="sc-corner sc-red" title={red}>
          {surname(red).slice(0, 3)}
        </span>
        <span className="sc-rd">Rd</span>
        <span className="sc-corner sc-blue" title={blue}>
          {surname(blue).slice(0, 3)}
        </span>
        {rounds.map((r, i) => (
          <Row key={i} left={score(r, "red")} mid={String(i + 1)} right={score(r, "blue")} />
        ))}
        <span className="sc-total" data-win={winnerIsRed || undefined}>
          {total("red")}
        </span>
        <span className="sc-rd">Tot</span>
        <span className="sc-total" data-win={!winnerIsRed || undefined}>
          {total("blue")}
        </span>
      </div>
    </div>
  );
}

function Row({ left, mid, right }: { left: number; mid: string; right: number }) {
  return (
    <>
      <span className="sc-score">{left}</span>
      <span className="sc-rd">{mid}</span>
      <span className="sc-score">{right}</span>
    </>
  );
}

export function OutcomeReveal({ method, name, p, color, delayMs, red, blue, redColor, blueColor, winnerIsRed }: Props) {
  const kind = method === "KO/TKO" ? "ko" : method === "SUB" ? "sub" : "dec";
  const style = { "--accent": color, "--red": redColor, "--blue": blueColor, "--reveal-delay": `${delayMs}ms` } as CSSProperties;
  const chance = `${Math.round(p * 100)}% chance`;

  if (kind === "dec") {
    return (
      <div className={`outcome outcome-dec`} style={style}>
        <div className="outcome-label">The judges' scorecards</div>
        <div className="scorecards">
          {JUDGES.map((j, i) => (
            <Scorecard key={i} judge={i + 1} rounds={j.rounds} red={red} blue={blue} winnerIsRed={winnerIsRed} />
          ))}
        </div>
        <div className="outcome-name">{name}</div>
        <div className="outcome-after">
          <div className="outcome-method">wins by unanimous decision</div>
          <div className="outcome-p">{chance}</div>
        </div>
      </div>
    );
  }

  if (kind === "ko") {
    return (
      <div className="outcome outcome-ko" style={style}>
        <div className="outcome-label">Most likely ending</div>
        {[0, 1, 2].map((i) => (
          <span key={i} className={`impact impact-${i}`} style={{ "--i": i } as CSSProperties} aria-hidden />
        ))}
        <div className="outcome-name">{name}</div>
        <div className="outcome-after">
          <div className="outcome-method">by KO / TKO</div>
          <div className="outcome-p">{chance}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="outcome outcome-sub" style={style}>
      <div className="outcome-label">Most likely ending</div>
      <div className="outcome-name">{name}</div>
      <div className="taps" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="tap" style={{ "--i": i } as CSSProperties}>
            TAP
          </span>
        ))}
      </div>
      <div className="outcome-after">
        <div className="outcome-method">by submission</div>
        <div className="outcome-p">{chance}</div>
      </div>
    </div>
  );
}
