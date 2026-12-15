// The analytics question, once: a small card at the bottom until the visitor answers. Yes starts
// PostHog (analytics.ts); no keeps it off. Either can be changed later on the privacy page
// (AnalyticsChoice).

import "./AnalyticsConsent.css";

import { Anchor, Button, Group, Paper, Switch, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { ASK_CONSENT, analyticsEnabled, consent, setConsent, startAnalytics } from "./analytics";

export function AnalyticsConsent() {
  const [open, setOpen] = useState(() => ASK_CONSENT && analyticsEnabled && consent() === null);
  useEffect(startAnalytics, []);
  if (!open) return null;
  const answer = (yes: boolean) => {
    setConsent(yes);
    setOpen(false);
  };
  return (
    <Paper className="consent" role="dialog" aria-label="Analytics" radius="md" p="sm" withBorder>
      <Text size="sm">
        We use cookies to see how the site is used and make it better.{" "}
        <Anchor component={Link} to="/privacy">Learn more</Anchor>
      </Text>
      <Group justify="flex-end" gap="xs" mt="xs" wrap="nowrap">
        <Button size="xs" variant="default" onClick={() => answer(false)}>
          Decline
        </Button>
        <Button size="xs" color="red" onClick={() => answer(true)}>
          Accept
        </Button>
      </Group>
    </Paper>
  );
}

/** On the privacy page: the visitor's answer, to change at any time. */
export function AnalyticsChoice() {
  const [on, setOn] = useState(() => consent() === "yes");
  if (!analyticsEnabled) return null;
  return (
    <Switch
      checked={on}
      onChange={(e) => {
        setConsent(e.currentTarget.checked);
        setOn(e.currentTarget.checked);
      }}
      label="Allow PostHog analytics on this device"
    />
  );
}
