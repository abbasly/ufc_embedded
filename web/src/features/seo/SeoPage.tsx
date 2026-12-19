// A fighter, card, fight or index page inside the app. The same page is already on screen as
// static HTML when the site loads (see scripts/route-previews.mjs): it stays up until the data
// has arrived, so there's no flash of a spinner.

import { Stack } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";

import { useMmaMath, useOffMap, usePredictor, useStyleMap } from "../../data/client";
import { NotFoundPage } from "../../pages/NotFoundPage";
import { FighterTradingCard } from "../predictor/FighterTradingCard";
import { SeoArticle } from "./Articles";
import { buildPages, type FighterPage, fightersIndex } from "./content";
import { FightersIndex } from "./FightersIndex";
import { OwnerCard } from "./OwnerCard";
import { prerendered, prerenderedPath } from "./prerendered";
import { ShareFighter } from "./ShareFighter";

function FighterCard({ page }: { page: FighterPage }) {
  return (
    <Stack gap={10}>
      {/* Without a card (a retired fighter with no fight statistics, or data still to come), their photo in the card's frame. */}
      <FighterTradingCard
        id={page.id}
        legend
        fallback={page.image && <div className="seo-card-skeleton"><img src={page.image.url} alt={page.name} width={256} height={150} /></div>}
      />
      <ShareFighter page={page} />
    </Stack>
  );
}

export default function SeoPage() {
  const predictor = usePredictor();
  const mma = useMmaMath();
  const styles = useStyleMap();
  const offMap = useOffMap(); // null without fighter_styles.json: pages then go without those radars
  const location = useLocation();
  const base = import.meta.env.BASE_URL;
  const path = location.pathname.slice(1).replace(/\/$/, "").replace(base.slice(1), "");

  const pages = useMemo(
    () =>
      predictor.data && mma.data && styles.data && offMap !== undefined
        ? buildPages({ predictor: predictor.data, mma: mma.data, styles: styles.data, offMap: offMap ?? [] }, `${window.location.origin}${base}`, path)
        : null,
    [predictor.data, mma.data, styles.data, offMap, base, path],
  );
  const page = pages?.get(path);
  // The fighters list needs only the predictor's data: show it (and its search) as soon as that's in.
  const index = useMemo(
    () => (path === "fighters" && predictor.data ? fightersIndex(predictor.data, `${window.location.origin}${base}`, mma.data) : null),
    [path, predictor.data, mma.data, base],
  );

  useEffect(() => {
    if (page) document.title = page.meta.title;
  }, [page]);

  // Back to this page with the browser's back button: it comes out of the back/forward cache as
  // it was left, its animations over. Count each such return, to mount the page fresh (below).
  const [returns, setReturns] = useState(0);
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && setReturns((n) => n + 1);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);

  if (index) return <FightersIndex page={index} predictor={predictor.data} mma={mma.data} />;
  if (!pages) {
    // Still loading: keep showing the static copy of this page, if that's what we have.
    return path === prerenderedPath && prerendered ? <div dangerouslySetInnerHTML={{ __html: prerendered }} /> : null;
  }
  if (page?.kind === "index" && page.meta.path === "fighters") return <FightersIndex page={page} predictor={predictor.data} mma={mma.data} />;
  // Keyed by the page (and each return to it): going from one fighter to another, or back,
  // mounts it fresh, so the radar draws itself and the numbers count up again, instead of
  // keeping the last visit's ended animations.
  return page ? <SeoArticle key={`${path}#${returns}`} page={page} card={page.kind === "fighter" ? page.owner ? <OwnerCard /> : <FighterCard page={page} /> : undefined} /> : <NotFoundPage />;
}
