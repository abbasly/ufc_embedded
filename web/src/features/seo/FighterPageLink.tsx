// A link from anywhere on the site to a fighter's own page. Every UFC fighter has one: the
// recent ones are in the predictor's data, the rest in MMA Math's (only read if the page already
// has it, as MMA Math does: it isn't downloaded for this).

import { Anchor, type AnchorProps, Button, type ButtonProps } from "@mantine/core";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { useMmaMath, usePredictor, useStyleMap } from "../../data/client";

/** A fighter's page, if they have one (every UFC fighter does). */
export function useFighterPage(id: string): string | null {
  const { data } = usePredictor();
  const { data: mma } = useMmaMath(false); // already loaded, or not at all
  return data?.fighters.some((f) => f.id === id) || mma?.fighters.some((f) => f.id === id) ? `/fighters/${id}/` : null;
}

export function FighterPageButton({ id, children, ...props }: ButtonProps & { id: string; children: ReactNode }) {
  const to = useFighterPage(id);
  return to ? (
    <Button component={Link} to={to} variant="default" {...props}>
      {children}
    </Button>
  ) : null;
}

/** To the "fighters like X" page: for fighters with a page and a fighting style. */
export function SimilarFightersButton({ id, children, ...props }: ButtonProps & { id: string; children: ReactNode }) {
  const page = useFighterPage(id);
  const { data } = useStyleMap();
  return page && data?.fighters.some((f) => f.id === id) ? (
    <Button component={Link} to={`${page}similar/`} variant="default" {...props}>
      {children}
    </Button>
  ) : null;
}

export function FighterPageLink({ id, children, ...props }: AnchorProps & { id: string; children: ReactNode }) {
  const to = useFighterPage(id);
  return to ? (
    <Anchor component={Link} to={to} {...props}>
      {children}
    </Anchor>
  ) : null;
}
