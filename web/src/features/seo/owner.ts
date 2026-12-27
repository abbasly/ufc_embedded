// The one "fighter" who isn't one: the site's author, findable like any fighter on the fighters
// page and in its search. The page is a fighter page in form (a radar, a profile, a record),
// with science in place of striking and grappling, and the academic road in place of fights.
// Every fact is from anarli.com; the percentiles are for fun, and the page says so.

import type { FighterPage, StatRow } from "./content";

export const OWNER_ID = "anar-abbasli";
export const OWNER_NAME = "Anar Abbasli";
const PATH = `fighters/${OWNER_ID}`;
const SITE_URL = "https://anarli.com";

/** The radar's three groups, in place of striking, shot selection and grappling. */
const GROUPS: { name: string; rows: StatRow[] }[] = [
  {
    name: "Machine learning",
    rows: [
      { label: "Generative models", short: "Diffusion", value: "Master's thesis on diffusion", pct: 95 },
      { label: "Deep learning", short: "Deep learning", value: "139M-parameter models", pct: 90 },
      { label: "Computer vision", short: "Vision", value: "Medical segmentation (ZEISS)", pct: 82 },
      { label: "Gaussian processes", short: "GPs", value: "IAV, and this site's forecast", pct: 80 },
    ],
  },
  {
    name: "Mathematics",
    rows: [
      { label: "Olympiad mathematics", short: "Olympiad", value: "2015–18, for Azerbaijan", pct: 97 },
      { label: "Probability and statistics", short: "Prob & stats", value: "Survival analysis (IAV)", pct: 88 },
      { label: "Optimisation", short: "Optimisation", value: "BFGS docking (BionSight)", pct: 75 },
    ],
  },
  {
    name: "Engineering",
    rows: [
      { label: "Python", short: "Python", value: "Every day", pct: 93 },
      { label: "Full stack", short: "Full stack", value: "This site", pct: 80 },
      { label: "C and C++", short: "C/C++", value: "V2X security (Saesol)", pct: 70 },
      { label: "Training at scale", short: "MLOps", value: "Slurm, Docker, W&B", pct: 74 },
    ],
  },
];

export interface OwnerRow {
  when: string;
  where: string;
  what: string;
  field: string;
  href?: string;
}

/** The track record, latest first: degrees, research and work, the olympiads. */
const RECORD: OwnerRow[] = [
  { when: "2026", where: "DAML, TUM", what: "Master's thesis", field: "Discrete diffusion language models" },
  { when: "2024–26", where: "IAV", what: "Data scientist", field: "Reliability statistics" },
  { when: "2024", where: "ZEISS × TUM DI-LAB", what: "ML researcher", field: "Continual learning, medical images" },
  { when: "2023–", where: "Technical University of Munich", what: "M.Sc. Mathematics in Data Science", field: "Munich, Germany" },
  { when: "2023", where: "Saesol Tech", what: "Software developer", field: "Security for connected vehicles" },
  { when: "2022", where: "BionSight", what: "Bioinformatics intern", field: "Molecular docking" },
  { when: "2021", where: "Software Security Lab, KAIST", what: "Research intern", field: "Binary lifting" },
  { when: "2018–23", where: "KAIST", what: "B.Sc. Computer Science, minor in Mathematics", field: "Daejeon, South Korea · full merit scholarship" },
  { when: "2018", where: "IMO, Cluj-Napoca", what: "Honourable mention", field: "International Mathematical Olympiad" },
  { when: "2018", where: "Balkan MO, Belgrade", what: "Bronze medal", field: "Balkan Mathematical Olympiad" },
  { when: "2017", where: "IMO, Rio de Janeiro", what: "Bronze medal", field: "International Mathematical Olympiad" },
  { when: "2017", where: "Balkan MO, Ohrid", what: "Bronze medal", field: "Balkan Mathematical Olympiad" },
  { when: "2015", where: "Junior Balkan MO, Belgrade", what: "Bronze medal", field: "Junior Balkan Mathematical Olympiad" },
];

/** The owner's page, shaped like a fighter's. */
export function ownerPage(siteUrl: string): FighterPage & { owner: { record: OwnerRow[]; site: string } } {
  const intro = "I made this site. The stats here are science instead of fighting, and the percentiles are just for fun.";
  const image = `${siteUrl}anar-taekwondo.jpg`;
  return {
    kind: "fighter",
    id: OWNER_ID,
    name: OWNER_NAME,
    intro,
    image: { url: image, creditUrl: SITE_URL },
    facts: [
      { label: "Role", value: "Project owner" },
      { label: "Division", value: "Machine learning" },
      { label: "Fighting out of", value: "Munich, Germany" },
      { label: "Martial art", value: "Taekwondo, as a kid" },
      { label: "Website", value: "anarli.com" },
    ],
    stats: { record: "0-0-0", elo: 0, rank: "Project owner · not a UFC fighter", division: "Mathematics in Data Science" },
    recent: [],
    style: {
      name: "Mathematician who builds things",
      color: "#4dabf7",
      description: "Machine learning, mathematics and engineering in place of striking and grappling.",
      traits: ["Olympiad mathematics", "Generative models", "Python"],
      groups: GROUPS,
    },
    history: [],
    elo: [],
    forecast: null,
    similar: [],
    similarPath: null,
    explore: [
      { href: SITE_URL, title: "anarli.com", text: "My website: education, experience, olympiads" },
      { href: "paper.pdf", title: "The paper", text: "This project as a technical report" },
      { href: "about", title: "About this site", text: "How the site and its models are made" },
      { href: "https://github.com/abbasly/ufc_embedded", title: "Source", text: "All of the code, on GitHub" },
    ],
    next: null,
    country: null,
    video: null,
    owner: { record: RECORD, site: SITE_URL },
    meta: {
      path: PATH,
      title: `${OWNER_NAME}, the person behind UFC Embedded | UFC Embedded`,
      description: `${OWNER_NAME} built UFC Embedded: a mathematician working on machine learning (M.Sc. TUM, B.Sc. KAIST, IMO bronze). Not a UFC fighter.`,
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "Person",
          name: OWNER_NAME,
          url: SITE_URL,
          image,
          jobTitle: "Mathematician, machine learning",
          sameAs: [SITE_URL, "https://github.com/abbasly"],
          alumniOf: [
            { "@type": "CollegeOrUniversity", name: "Technical University of Munich" },
            { "@type": "CollegeOrUniversity", name: "KAIST" },
          ],
        },
      ],
    },
  };
}
