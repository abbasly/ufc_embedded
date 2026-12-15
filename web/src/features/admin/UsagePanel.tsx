// The admin panel's PostHog section: what visitors who accepted cookies did on the site. People
// and visits per day, the Pick'em funnel, which parts of the site get used, the top pages, where
// people came from and on what. Read through our Worker (worker/visits.js), which holds the
// PostHog key and checks you're an admin.

import "./Visits.css";

import { Alert, Anchor, Group, Paper, SegmentedControl, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { useAuth } from "../../auth/AuthProvider";
import type { UsageStats } from "../../backend";
import { RANGES, StatTile, VisitsChart, n } from "./VisitsPanel";

const SITES = [
  { value: "live", label: "Live" },
  { value: "beta", label: "Beta" },
  { value: "dev", label: "Localhost" },
];
const pct = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "–");
const DEVICES: Record<string, string> = { Mobile: "Phone", Desktop: "Computer", Tablet: "Tablet" };

/** Ranked bars from one baseline: one colour, the number in plain text at the end. */
function Bars({ rows, of }: { rows: { label: string; value: number; note?: string }[]; of?: number }) {
  const max = of ?? Math.max(...rows.map((r) => r.value), 1);
  if (!rows.length) {
    return (
      <Text size="sm" c="dimmed">
        Nothing yet.
      </Text>
    );
  }
  return (
    <Stack gap={6}>
      {rows.map((r) => (
        <div key={r.label} className="usage-row" title={`${r.label}: ${n(r.value)}${r.note ? ` (${r.note})` : ""}`}>
          <Text size="sm" truncate>
            {r.label}
          </Text>
          <div className="usage-track">
            <div className="usage-bar" style={{ width: `${(100 * r.value) / max}%` }} />
          </div>
          <Text size="sm" fw={700} ta="right" className="usage-value">
            {n(r.value)}
            {r.note && (
              <Text span size="xs" c="dimmed" fw={500}>
                {" "}
                {r.note}
              </Text>
            )}
          </Text>
        </div>
      ))}
    </Stack>
  );
}

function Part({ title, children, error }: { title: string; children: React.ReactNode; error?: string }) {
  return (
    <div>
      <Text size="sm" fw={700} mb={8}>
        {title}
      </Text>
      {error ? (
        <Text size="sm" c="dimmed">
          Couldn't load this: {error}
        </Text>
      ) : (
        children
      )}
    </div>
  );
}

function Usage({ stats }: { stats: UsageStats }) {
  const f = stats.funnel;
  const act = (e: string) => stats.actions[e] ?? { count: 0, people: 0 };
  const e = stats.errors;
  return (
    <Stack gap="lg">
      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
        <StatTile label="people" value={n(stats.people)} />
        <StatTile label={`came back another day · ${pct(stats.returning, stats.people)}`} value={n(stats.returning)} />
        <StatTile label="visits" value={n(stats.visits)} />
        <StatTile label="pages per visit" value={stats.visits ? (stats.pageViews / stats.visits).toFixed(1) : "–"} />
      </SimpleGrid>

      <Part title="People per day" error={e.daily}>
        <VisitsChart series={stats.series.map((d) => ({ date: d.date, visits: d.people, pageViews: d.pageViews }))} unit="people" />
      </Part>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xl">
        <Part title="Pick'em, step by step" error={e.funnel}>
          <Bars
            of={f.visitors}
            rows={[
              { label: "Visited the site", value: f.visitors },
              { label: "Opened Pick'em", value: f.sawPickem, note: pct(f.sawPickem, f.visitors) },
              { label: "Signed up", value: f.signedUp, note: pct(f.signedUp, f.sawPickem) },
              { label: "Made a pick", value: f.picked, note: pct(f.picked, f.sawPickem) },
              { label: "In a league", value: f.inLeague, note: pct(f.inLeague, f.picked) },
            ]}
          />
          <Text size="xs" c="dimmed" mt={6}>
            People who did each step in this period; the % is of the step before (signing up and picking: of those who
            opened Pick'em). Players who signed up earlier count as picking, not signing up.
          </Text>
        </Part>
        <Part title="What people use" error={e.sections}>
          <Bars rows={stats.sections.map((s) => ({ label: s.name, value: s.people, note: `${n(s.views)} views` }))} />
        </Part>
      </SimpleGrid>

      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
        <StatTile label={`picks · by ${n(act("picked").people)} people`} value={n(act("picked").count)} />
        <StatTile label="new players" value={n(act("signed up").count)} />
        <StatTile label="leagues created / joined" value={`${n(act("league created").count)} / ${n(act("league joined").count)}`} />
        <StatTile label={`shares · ${stats.shares.map((s) => `${n(s.count)} ${s.how}`).join(", ") || "none"}`} value={n(act("shared").count)} />
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xl">
        <Part title="Top pages" error={e.pages}>
          <Bars rows={stats.pages.map((p) => ({ label: p.path || "/", value: p.views }))} />
        </Part>
        <Part title="Where visits came from" error={e.referrers}>
          <Bars rows={stats.referrers.map((r) => ({ label: r.source, value: r.visits }))} />
          <Text size="xs" c="dimmed" mt={6}>
            Other sites only: typed in, bookmarks and the site's own links aren't listed.
          </Text>
        </Part>
        <Part title="On what" error={e.devices}>
          <Bars rows={stats.devices.map((d) => ({ label: DEVICES[d.device] ?? d.device, value: d.people, note: pct(d.people, stats.people) }))} />
        </Part>
      </SimpleGrid>
    </Stack>
  );
}

export function UsagePanel() {
  const { backend } = useAuth();
  const [days, setDays] = useState("30");
  const [site, setSite] = useState<UsageStats["site"]>("live");
  const query = useQuery({
    queryKey: ["admin", "usage", days, site],
    queryFn: () => backend!.admin.usage(Number(days), site),
    enabled: !!backend,
    staleTime: 10 * 60_000,
    retry: false,
    placeholderData: keepPreviousData,
  });
  const stats = query.data;
  const home = stats ? `https://eu.posthog.com/project/${stats.project}` : "https://eu.posthog.com";

  return (
    <Paper p="md" radius="md" className="pickem-board">
      <Group justify="space-between" mb="md" wrap="wrap" gap="sm">
        <Group gap="sm" align="baseline">
          <Title order={4}>How the site is used</Title>
          <Anchor href={home} target="_blank" rel="noopener" size="xs" c="dimmed">
            PostHog ↗
          </Anchor>
          <Anchor href={`${home}/replay/home`} target="_blank" rel="noopener" size="xs" c="dimmed">
            Recordings ↗
          </Anchor>
        </Group>
        <Group gap="xs">
          <SegmentedControl size="xs" value={site} onChange={(v) => setSite(v as UsageStats["site"])} data={SITES} aria-label="Which site" />
          <SegmentedControl size="xs" value={days} onChange={setDays} data={RANGES} aria-label="Time range" />
        </Group>
      </Group>
      {query.isError ? (
        <Text size="sm" c="dimmed">
          Couldn't load PostHog's numbers: {query.error.message}
        </Text>
      ) : !stats ? (
        <Text size="sm" c="dimmed">
          {query.isPending ? "Loading…" : "Stats are off on this site (no VITE_VISITS_URL)."}
        </Text>
      ) : (
        <Stack gap="md" style={{ opacity: query.isPlaceholderData ? 0.5 : 1, transition: "opacity 0.15s" }}>
          <Alert variant="light" color="gray" p="xs">
            <Text size="xs">Only visitors who accepted cookies are counted, so these are lower than the visits above.</Text>
          </Alert>
          <Usage stats={stats} />
        </Stack>
      )}
    </Paper>
  );
}
