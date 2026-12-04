// The trading cards' symbols, drawn for them instead of emojis: one per card type (the badge
// beside the Elo) and one per signature move. Line icons on a 24-unit grid, in currentColor.

import type { CSSProperties, ReactNode } from "react";

export type SymbolName =
  // card types
  | "kick" // Kickboxer: a whole-body high kick
  | "takedown" // Wrestler (and the Takedown move): an arc driving down
  | "clinch" // Clinch: two linked rings
  | "glove" // Boxer: a glove
  | "compass" // All-rounder: a ring in three equal arcs (striking, shot selection, grappling)
  | "octagon" // a fighter without a style type: the cage
  // moves
  | "combo" // Combination: the 1-2
  | "power" // Knockout Power: an impact burst
  | "lock" // Ground Control: pinned
  | "choke" // Submission Hunt: an arm-triangle
  | "shield" // Slip & Counter: defence
  // the site owner's card (features/seo/OwnerCard.tsx)
  | "sigma" // Scientist type and Olympiad Proof: a sum
  | "descent"; // Gradient Descent: a loss curve falling to its minimum

const PATHS: Record<SymbolName, ReactNode> = {
  // Material Symbols' "sports_martial_arts" (Google, Apache License 2.0), a filled figure drawn
  // on a 960-unit grid, scaled here onto the 24-unit one.
  kick: (
    <g transform="translate(0 24) scale(0.025)" fill="currentColor" stroke="none">
      <path d="M510-464 491-69q-1 12-10 20.5T458-40q-12 0-20.5-8.5T428-69l-18-357-163-94-19 68 63 111q6 11 3.5 22.5T281-301q-11 6-23 3t-18-14l-71-120q-3-5-4-11t1-12l43-152 237-137-91-91q-9-9-9-21t9-21q9-9 21-9t21 9l119 118q11 11 9 25.5T510-711l-111 63 85 69 299-266q8-7 19-6.5t20 9.5q8 8 8.5 18.5T823-805L510-464ZM193-677q-30 0-51.5-21.5T120-750q0-30 21.5-51.5T193-823q30 0 51.5 21.5T266-750q0 30-21.5 51.5T193-677Z" />
    </g>
  ),
  takedown: (
    <>
      <path d="M5 6.5c7 0 11 4 11 11" />
      <path d="M12.5 14.5l3.5 3.5L19.5 14.5" />
    </>
  ),
  clinch: (
    <>
      <circle cx="9" cy="12" r="5" />
      <circle cx="15" cy="12" r="5" />
    </>
  ),
  glove: (
    <>
      <path d="M6 11c0-4 3-7 7-7s6 3 6 7v3c0 2.5-2 4-4.5 4H10c-2.5 0-4-1.5-4-4z" />
      <path d="M6 12.5c2.2 0 3.6 1 3.6 3M9.5 18v3h6v-3" />
    </>
  ),
  compass: (
    <>
      <path d="M13.48 3.63A8.5 8.5 0 0 1 19.99 14.91 M18.51 17.46A8.5 8.5 0 0 1 5.49 17.46 M4.01 14.91A8.5 8.5 0 0 1 10.52 3.63" />
    </>
  ),
  octagon: (
    <>
      <path d="M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7z" />
    </>
  ),
  combo: (
    <>
      <path d="M4 8l2.5-2v13" />
      <path d="M10 13.5h3" />
      <path d="M15.5 8a2.75 2.75 0 0 1 5.5.5c0 2.5-5.5 5.5-5.5 10.5H21" />
    </>
  ),
  power: (
    <>
      <path d="M12 2l1.8 6.2L20 5.5l-3.6 5.3L22 12l-5.6 1.2L20 18.5l-6.2-2.7L12 22l-1.8-6.2L4 18.5l3.6-5.3L2 12l5.6-1.2L4 5.5l6.2 2.7z" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  choke: (
    <>
      <path d="M12 4l8 15H4z" />
    </>
  ),
  sigma: (
    <>
      <path d="M18 5H6.5l6 7-6 7H18" />
    </>
  ),
  descent: (
    <>
      <path d="M4 4v16h16" />
      <path d="M7.5 6c1.2 6 4 10 12 10.5" />
      <circle cx="19.5" cy="16.5" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z" />
    </>
  ),
};

export function CardSymbol({ name, size, stroke = 2, style }: { name: SymbolName; size: string; stroke?: number; style?: CSSProperties }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ display: "block", ...style }}
    >
      {PATHS[name]}
    </svg>
  );
}
