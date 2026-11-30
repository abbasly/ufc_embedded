// A number that counts up from 0 when it first shows (ease-out), like the radar drawing itself
// in. The static page and people who prefer less motion get the number straight away.

import { useEffect, useState } from "react";

export function CountUp({ to, ms = 900, delay = 0 }: { to: number; ms?: number; delay?: number }) {
  const [shown, setShown] = useState(to); // the final number first: right in the static HTML
  useEffect(() => {
    if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let start = 0;
    setShown(0);
    const tick = (t: number) => {
      if (!start) start = t + delay;
      const k = Math.min(1, Math.max(0, (t - start) / ms));
      setShown(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, ms, delay]);
  return <>{shown}</>;
}
