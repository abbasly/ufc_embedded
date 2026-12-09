import { Anchor, AppShell, Group, Title } from "@mantine/core";
import { Suspense, useEffect, useRef } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigationType, useSearchParams } from "react-router-dom";

import { accountsEnabled } from "../backend";
import { ArenaBackdrop } from "../components/ArenaBackdrop";
import { FighterSearch } from "./FighterSearch";
import { PageLoader } from "../components/LogoLoader";
import { AboutPage } from "../pages/AboutPage";
import { ImpressumPage } from "../pages/ImpressumPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { PrivacyPage } from "../pages/PrivacyPage";
import { usePickemTag } from "../features/pickem/usePickem";
import { countPage } from "./goatcounter";
import { lazyPage } from "./lazyPage";
import { inNativeApp } from "./native";
import { ICONS, type NavItem, NavMenu, NavTabs, TabBar } from "./NavTabs";
import "./NewBadge.css";
// With the app's first styles: the fighter and card pages are readable before any code has run.
import "../features/seo/seo.css";

// The account corner (sign-in window, user menu) loads only when accounts are on, so a build
// without them carries none of its code.
const UserMenu = accountsEnabled ? lazyPage(() => import("../auth/UserMenu").then((m) => ({ default: m.UserMenu }))) : null;

// Each product is its own lazily loaded feature, so heavy deps (three.js) only load where used.
const StyleMapPage = lazyPage(() => import("../features/style-map/StyleMapPage"));
const MmaMathPage = lazyPage(() => import("../features/mma-math/MmaMathPage"));
const PredictorPage = lazyPage(() => import("../features/predictor/PredictorPage"));
const LadderPage = lazyPage(() => import("../features/ladder/LadderPage"));
const PickemPage = lazyPage(() => import("../features/pickem/PickemPage"));
const ProfilePage = lazyPage(() => import("../features/profile/ProfilePage"));
const PlayerPage = lazyPage(() => import("../features/profile/PlayerPage"));
const AdminPage = lazyPage(() => import("../features/admin/AdminPage"));
const SeoPage = lazyPage(() => import("../features/seo/SeoPage"));

// The tabs: across the header on wider screens, behind the header's menu button on phones. `fresh` tabs get a tag ("NEW", or `tag`). Fighter Lab first: it's the landing page.
// Pick'em only where accounts are on.
const NAV: NavItem[] = [
  { to: "/fighter-lab", label: "Fighter Lab", short: "Lab", icon: ICONS.map },
  ...(accountsEnabled ? [{ to: "/pickem", label: "Pick'em", short: "Picks", icon: ICONS.picks }] : []),
  { to: "/predictor", label: "Predictor", short: "Predict", icon: ICONS.predictor },
  { to: "/mma-math", label: "MMA Math", icon: ICONS.math, fresh: !accountsEnabled },
  { to: "/ladder", label: "Elo", icon: ICONS.ladder },
  { to: "/fighters", label: "Fighters", icon: ICONS.fighters },
  { to: "/about", label: "About", icon: ICONS.about },
];

// Inside the iPhone app: the page runs under the status bar (its height, the safe-area inset, is
// added to the header) and the pages are in a tab bar at the bottom, as in apps, instead of the
// menu button. The app's main tabs; the rest are under "More".
const APP = inNativeApp();
const APP_TABS = ["/fighter-lab", ...(accountsEnabled ? ["/pickem"] : []), "/predictor", "/ladder"];

// The header: the desk's own dark, a shade deeper than behind the pages.
const BAR = { background: "#121315" };

// Browser tab titles (also what search results show); keep in sync with scripts/route-previews.mjs.
const TITLES: Record<string, string> = {
  "/": "UFC Embedded by Anar Abbasli: UFC fight predictor, style map and Elo rankings",
  "/fighter-lab": "Fighter Lab: fighter math and the UFC style map | UFC Embedded",
  "/predictor": "UFC fight predictor: who wins and how | UFC Embedded",
  "/ladder": "UFC Elo rankings: every fighter rated since 1994 | UFC Embedded",
  "/mma-math": "MMA math calculator: prove any UFC fighter beats any other | UFC Embedded",
  "/about": "About UFC Embedded: a machine learning project by Anar Abbasli",
  "/privacy": "Privacy | UFC Embedded",
  "/impressum": "Impressum | UFC Embedded",
  "/pickem": "Pick'em: pick the winners of the next UFC card | UFC Embedded",
  "/me": "Your profile | UFC Embedded",
};

/** The landing page: Fighter Lab. Pick'em was the landing page before, so its old links
 * (results emails: /?event=..., invites: /?join=...) still go to Pick'em. */
function Home() {
  const [params] = useSearchParams();
  const search = params.size ? `?${params}` : "";
  const pickem = accountsEnabled && (params.has("event") || params.has("join") || params.has("league"));
  return <Navigate to={`${pickem ? "/pickem" : "/fighter-lab"}${search}`} replace />;
}

/** The old address of Fighter Lab, from before it was renamed: kept for old links. */
function ToFighterLab() {
  return <Navigate to={{ pathname: "/fighter-lab", search: useLocation().search }} replace />;
}

export function App() {
  // GitHub Pages serves the pages that have their own link-preview file as a folder, so a
  // refresh lands on "/predictor/": compare without the trailing slash.
  const pathname = useLocation().pathname.replace(/(.)\/$/, "$1");
  // Pick'em's tab says when the next card closes (or that one is live), to bring people in.
  const pickem = usePickemTag();
  const active = pathname.startsWith("/fighters/") ? "/fighters" : pathname;
  const nav = NAV.map((item) => (item.to === "/pickem" && pickem ? { ...item, fresh: true, tag: pickem.text, live: pickem.live } : item));
  useEffect(() => {
    // Pages not listed (player pages, admin, not found) set their own title.
    if (TITLES[pathname]) document.title = TITLES[pathname];
  }, [pathname]);
  // A new page starts at the top: the browser does that for a real page load, but moving between
  // pages inside the app only swaps the content, so it would keep the old page's scroll. Back and
  // forward ("POP") keep the browser's own place; query changes on a page (Fighter Lab's
  // ?fighter=) don't count as a new page.
  const navigationType = useNavigationType();
  useEffect(() => {
    if (navigationType !== "POP") window.scrollTo(0, 0);
    // Only on a new page, not when the navigation type alone changes.
  }, [pathname]);
  // Count each page moved to within the app; GoatCounter's script counted the first one.
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) firstPage.current = false;
    else countPage(pathname);
  }, [pathname]);

  return (
    <AppShell
      header={{ height: APP ? "calc(56px + env(safe-area-inset-top, 0px))" : 56 }}
      footer={APP ? { height: "calc(54px + env(safe-area-inset-bottom, 0px))" } : undefined}
      padding={{ base: "xs", sm: "md" }}
    >
      {/* The plain arena behind every page. */}
      <ArenaBackdrop />
      {/* Dark glass rather than flat grey, so the arena's colours show through the menu. */}
      <AppShell.Header style={{ ...BAR, borderBottom: "1px solid rgba(255, 255, 255, 0.08)", paddingTop: APP ? "env(safe-area-inset-top, 0px)" : undefined }}>
        <Group h="100%" px={{ base: "sm", sm: "md" }} justify="space-between" wrap="nowrap">
          <Anchor component={Link} to="/" c="inherit" underline="never">
            <Group gap={8} wrap="nowrap">
              <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={28} height={28} />
              <Title order={4} fz={{ base: "md", sm: "lg" }} fw={850} style={{ whiteSpace: "nowrap", letterSpacing: "-0.01em" }}>
                UFC Embedded
              </Title>
            </Group>
          </Anchor>
          <Group gap="xs" wrap="nowrap">
            <Group visibleFrom="sm" gap={0}>
              <NavTabs items={nav} active={active} />
            </Group>
            <FighterSearch />
            {/* Sign in / account menu: only when accounts are on (src/backend). */}
            {UserMenu && (
              <Group gap={0}>
                <Suspense fallback={null}>
                  <UserMenu />
                </Suspense>
              </Group>
            )}
            {!APP && (
              <Group hiddenFrom="sm" gap={0}>
                <NavMenu items={nav} active={active} />
              </Group>
            )}
          </Group>
        </Group>
      </AppShell.Header>

      {APP && (
        <AppShell.Footer style={{ ...BAR, borderTop: "1px solid rgba(255, 255, 255, 0.08)" }}>
          <TabBar items={nav} active={active} main={APP_TABS} />
        </AppShell.Footer>
      )}

      <AppShell.Main>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/fighter-lab" element={<StyleMapPage />} />
            <Route path="/style-map" element={<ToFighterLab />} />
            <Route path="/mma-math" element={<MmaMathPage />} />
            <Route path="/predictor" element={<PredictorPage />} />
            <Route path="/ladder" element={<LadderPage />} />
            {accountsEnabled && <Route path="/pickem" element={<PickemPage />} />}
            {accountsEnabled && <Route path="/me" element={<ProfilePage />} />}
            {accountsEnabled && <Route path="/u/:name" element={<PlayerPage />} />}
            {accountsEnabled && <Route path="/admin" element={<AdminPage />} />}
            <Route path="/fighters/*" element={<SeoPage />} />
            <Route path="/cards/*" element={<SeoPage />} />
            <Route path="/fights/*" element={<SeoPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/impressum" element={<ImpressumPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </AppShell.Main>
    </AppShell>
  );
}
