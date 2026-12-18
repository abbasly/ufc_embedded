// Per-page HTML for link previews and search engines. Crawlers (WhatsApp, Slack, LinkedIn,
// and search engines that don't run JavaScript) would see the same index.html for every route
// of this single-page app. After `vite build`, write each page's own copy: the same app, with
// that page's title, description, preview image, canonical URL and a plain-text summary
// (<noscript>). Also writes sitemap.xml and robots.txt for search engines.
// GitHub Pages then also serves these routes with 200 instead of the 404.html fallback.
// Keep titles in sync with TITLES in src/app/App.tsx.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// path "" is the home page (About). Preview images (public/og-*.png, 1200x630) are screenshots of
// the pages themselves; retake them when a page's look changes.
const ROUTES = [
  {
    path: "",
    title: "UFC Embedded by Anar Abbasli: UFC fight predictor, style map and Elo rankings",
    description:
      "A machine learning project by Anar Abbasli: three decades of UFC fights turned into a fighting style map, a fight predictor, Elo rankings and MMA math. Free, no sign-up.",
    image: "og.png",
    text: "A personal machine learning project by Anar Abbasli, built on every UFC fight since 1994: a 3D map of fighting styles, a fight predictor, Elo ratings and MMA math.",
  },
  {
    path: "fighter-lab",
    title: "Fighter Lab: fighter math and the UFC style map | UFC Embedded",
    description:
      "Every active UFC fighter mapped by how they fight: striking, leg kicks, clinch, takedowns and control. See each fighter's 3 most similar fighters.",
    image: "og-fighter-lab.png",
    text: "Every active UFC fighter placed in 3D by fighting style, from 14 stats per fighter. Pick a fighter to see their 3 most similar fighters with a similarity score out of 100.",
  },
  {
    path: "predictor",
    title: "UFC fight predictor: who wins and how | UFC Embedded",
    description:
      "Pick any two UFC fighters for a win probability and the most likely ending: KO, submission or decision. Includes upcoming UFC cards.",
    image: "og-predictor.png",
    text: "A machine learning UFC fight predictor: win chance and method of victory for any matchup, trained only on fights before each fight it predicts, with upcoming UFC cards.",
  },
  {
    path: "ladder",
    title: "UFC Elo rankings: every fighter rated since 1994 | UFC Embedded",
    description:
      "Chess-style Elo ratings for every UFC fighter from every fight since UFC 1, next to the official rankings, with the year's biggest climbers and drops.",
    image: "og-elo.png",
    text: "Elo ratings for every UFC fighter, replaying every UFC fight since 1994 in order, compared with the official UFC rankings.",
  },
  {
    path: "mma-math",
    title: "MMA math calculator: prove any UFC fighter beats any other | UFC Embedded",
    description: "A beat B, B beat C, C beat A. Find loops of UFC fighters who beat each other, and prove anyone beats anyone with a chain of wins.",
    image: "og-mma-math.png",
    text: "MMA math: loops of UFC fighters who beat each other in a circle, and a calculator that finds a chain of wins from any fighter to any other.",
  },
  {
    path: "about",
    title: "About UFC Embedded: a machine learning project by Anar Abbasli",
    description:
      "How UFC Embedded is built: three decades of UFC fights, a Python pipeline (point-in-time features, style embeddings, Elo, fight models) and the pages that come out.",
    image: "og.png",
    text: "UFC Embedded is a personal machine learning project by Anar Abbasli, built on every UFC fight since 1994: the data, the Python pipeline and the pages.",
  },
  {
    path: "pickem",
    title: "Pick'em: pick the winners of the next UFC card | UFC Embedded",
    description: "Pick the winner and the method of every fight on the next UFC card, then compete with friends in your own league. Free.",
    image: "og-pickem.png",
    text: "UFC Pick'em: pick who wins every fight on the next card, and how, before it locks. Points for every right call, leaderboards and private leagues with friends.",
  },
];

// Link previews are cached by their address (WhatsApp, iMessage, X...): bump this when the images
// are retaken, so the new ones are fetched.
const PREVIEWS = 2;

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const html = readFileSync("dist/index.html", "utf8");
const siteUrl = html.match(/<meta property="og:url" content="([^"]*)"/)[1]; // ends with "/"
// GitHub Pages serves each page as a folder and redirects /predictor to /predictor/, so the
// addresses given to search engines end with "/" (no redirect on the way).
const pageUrl = (r) => (r.path && !r.forwardsHome ? `${siteUrl}${r.path}/` : siteUrl);
const listed = ROUTES.filter((r) => !r.forwardsHome);
const meta = (attr, key, value) => (page) =>
  page.replace(new RegExp(`(<meta ${attr}="${key}" content=")[^"]*(")`), `$1${escape(value)}$2`);

// Who made the site, for searches of the author's name: Google reads this schema.org data to
// connect the name (and its spellings) with the site and the GitHub profile.
const AUTHOR = {
  "@type": "Person",
  name: "Anar Abbasli",
  alternateName: ["Anar Abbas", "Anar Abbasly"],
  description: "Student and fight fan; machine learning projects.",
  url: siteUrl,
  sameAs: ["https://github.com/abbasly"],
};
const structuredData = () =>
  `<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "UFC Embedded",
    url: siteUrl,
    description: ROUTES[0].description,
    author: AUTHOR,
    creator: AUTHOR,
  })}</script>`;

/** What crawlers without JavaScript read: the page's summary and links to every page. */
const noscript = (route) =>
  `<noscript><h1>${escape(route.title)}</h1><p>${escape(route.text)}</p><ul>` +
  listed.map((r) => `<li><a href="${pageUrl(r)}">${escape(r.title)}</a></li>`).join("") +
  `<li><a href="${siteUrl}fighters/">All UFC fighters</a></li><li><a href="${siteUrl}cards/">Upcoming UFC cards and predictions</a></li></ul></noscript>`;

/** This page's own copy of the app's HTML: its title, description, preview and canonical URL. */
function pageHtml({ url, title, description, image }) {
  let page = html.replace(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`);
  for (const edit of [
    meta("name", "description", description),
    meta("property", "og:title", title),
    meta("property", "og:description", description),
    meta("property", "og:url", url),
    meta("property", "og:image", `${siteUrl}${image}?v=${PREVIEWS}`),
  ]) {
    page = edit(page);
  }
  return page.replace(/<link rel="canonical" href="[^"]*"/, `<link rel="canonical" href="${url}"`);
}

for (const route of ROUTES) {
  const url = pageUrl(route);
  let page = pageHtml({ url, title: route.title, description: route.description, image: route.image });
  page = page.replace('<div id="root"></div>', `<div id="root"></div>\n    ${noscript(route)}`);
  if (!route.path) page = page.replace("</head>", `  ${structuredData()}\n  </head>`);
  const file = route.path ? `dist/${route.path}/index.html` : "dist/index.html";
  if (route.path) mkdirSync(`dist/${route.path}`, { recursive: true });
  writeFileSync(file, page);
  console.log(`page: ${file}`);
}

// A real page for every fighter, upcoming card and upcoming fight, so a search for one of them
// has something to land on. The content sits in the HTML itself; the app takes over once loaded.
const json = (file) => JSON.parse(readFileSync(`public/data/${file}`, "utf8"));
const vite = await createServer({
  configFile: false,
  base: process.env.BASE_PATH || "/",
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true, include: [] },
});
const { buildPages } = await vite.ssrLoadModule("/src/features/seo/content.ts");
const { hydrateOffMap, hydrateStyleMap } = await vite.ssrLoadModule("/src/data/styleMap.ts");
const { SeoArticle } = await vite.ssrLoadModule("/src/features/seo/Articles.tsx");
const styles = hydrateStyleMap(json("style_map.json"));
// The fighters off the style map (their radars): in data made before this file existed, none.
const offMapFile = existsSync("public/data/fighter_styles.json");
const offMap = offMapFile ? hydrateOffMap(styles, json("fighter_styles.json")) : [];
const pages = [...buildPages({ predictor: json("predictor.json"), mma: json("mma_math.json"), styles, offMap }, siteUrl).values()];
await vite.close();

/** Safe inside a <script>: nothing in the data can close the tag. */
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

// These pages are drawn from the site's data: start downloading it with the page itself, in
// parallel with the app's code, instead of once that has arrived and run (src/data/client.ts
// picks the downloads up). The fighters list needs the predictor's file and MMA Math's (the
// former fighters); the pages also the style files.
const dataBase = `${process.env.BASE_PATH || "/"}data/`;
const prefetch = (files) =>
  `<script>window.__prefetch={};${JSON.stringify(files)}.forEach(function(f){window.__prefetch[f]=fetch(${JSON.stringify(dataBase)}+f,{cache:"no-cache"})})</script>`;

/** The generated pages' preview: fighters (and their lists) the fighters page, "fighters like X"
 * Fighter Lab's, cards and fights the predictor's. */
const previewOf = (path) =>
  path.endsWith("/similar") ? "og-fighter-lab.png" : path.startsWith("fighters") ? "og-fighters.png" : "og-predictor.png";

for (const seo of pages) {
  const { path, title, description, jsonLd: data, noindex } = seo.meta;
  const files =
    path === "fighters"
      ? ["predictor.json", "mma_math.json"]
      : ["predictor.json", "style_map.json", "mma_math.json", ...(offMapFile ? ["fighter_styles.json"] : [])];
  const page = pageHtml({ url: `${siteUrl}${path}/`, title, description, image: previewOf(path) })
    .replace("<head>", `<head>\n    ${prefetch(files)}`)
    .replace('<div id="root"></div>', `<div id="root">${renderToStaticMarkup(createElement(SeoArticle, { page: seo }))}</div>`)
    .replace("</head>", `  ${data.map(jsonLd).join("\n    ")}\n  </head>`)
    // Thin pages stay out of search results; their links are still followed.
    .replace("<head>", noindex ? '<head>\n    <meta name="robots" content="noindex, follow">' : "<head>");
  mkdirSync(`dist/${path}`, { recursive: true });
  writeFileSync(`dist/${path}/index.html`, page);
}
console.log(`${pages.length} fighter, card and fight pages`);

// Old addresses of renamed pages. GitHub Pages can't send a real redirect and would answer 404,
// so each gets a page that sends the visitor on at once; search engines take it as a redirect.
const MOVED = { "style-map": "fighter-lab" };
for (const [from, to] of Object.entries(MOVED)) {
  const target = `${siteUrl}${to}/`;
  mkdirSync(`dist/${from}`, { recursive: true });
  writeFileSync(
    `dist/${from}/index.html`,
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Moved</title>` +
      `<link rel="canonical" href="${target}"><meta name="robots" content="noindex">` +
      `<meta http-equiv="refresh" content="0; url=${target}">` +
      `<script>location.replace(${JSON.stringify(target)} + location.search + location.hash)</script>` +
      `</head><body><a href="${target}">This page moved here.</a></body></html>\n`,
  );
  console.log(`moved: /${from}/ -> /${to}/`);
}

// 404.html (the fallback for every other address) stays a plain copy of the home page.
// Each page's date is when its content last changed: a fighter's page their last fight; the
// pages drawn from the whole data set (cards, fights, lists) the data's own date. A date that
// changes every day for every page would teach search engines to ignore the dates. Pages kept
// out of search results aren't listed.
const dataDate = json("predictor.json").generated_at.slice(0, 10);
const entries = [
  ...listed.map((r) => ({ url: pageUrl(r), lastmod: dataDate })),
  ...pages.filter((p) => !p.meta.noindex).map((p) => ({ url: `${siteUrl}${p.meta.path}/`, lastmod: p.meta.lastmod ?? dataDate })),
];
writeFileSync(
  "dist/sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entries.map((e) => `  <url><loc>${e.url}</loc><lastmod>${e.lastmod}</lastmod></url>`).join("\n") +
    `\n</urlset>\n`,
);
writeFileSync("dist/robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}sitemap.xml\n`);
console.log("sitemap.xml and robots.txt");
