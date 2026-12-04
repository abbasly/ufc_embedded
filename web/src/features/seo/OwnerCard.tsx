// The site owner's trading card (features/seo/owner.ts): the fighters' card, with science in
// place of fighting. A foil card, since there's only one of it.

import { type CardContent, TradingCard } from "../predictor/TradingCard";

const metal = (dark: string, mid: string, shine: string) =>
  `linear-gradient(145deg, ${dark}, ${mid} 30%, ${shine} 50%, ${mid} 70%, ${dark})`;

const CARD: CardContent = {
  name: "Anar Abbasli",
  hpLabel: "HP",
  hp: "90",
  type: {
    label: "Scientist",
    icon: "sigma",
    color: "#1971c2",
    light: "#a5d8ff",
    face: "linear-gradient(160deg, #f3f9ff 0%, #d0ebff 28%, #74c0fc 70%, #1864ab 125%)",
    frame: metal("#0b3d6b", "#339af0", "#e7f5ff"),
  },
  subtitle: "Project owner · Munich",
  image: `${import.meta.env.BASE_URL}anar-taekwondo.jpg`,
  tagline: "M.Sc. TUM · B.Sc. KAIST · Taekwondo, as a kid",
  moves: [
    { name: "Gradient Descent", icon: "descent", value: "∞", describe: "keeps going until the loss stops moving" },
    { name: "Back of the Envelope", icon: "sigma", value: "≈", describe: "a rough estimate before any code" },
  ],
  footer: [
    ["weakness", "deadlines"],
    ["resistance", "noise"],
    ["record", "13-0-0"],
  ],
  description: "Made this site. Enjoys machine learning, maths and generative models.",
  rarity: "★",
  golden: false,
  back: {
    title: "Owner file",
    record: [
      [2, "degrees", "#51cf66"],
      [1, "thesis", "#74c0fc"],
      ["∞", "bugs fixed", "#ffd43b"],
    ],
    facts: [
      ["Master's", "TUM"],
      ["Bachelor's", "KAIST"],
      ["Thesis", "2026"],
      ["Based in", "Munich"],
    ],
    recentTitle: "Recent form",
    recent: [
      { result: "W", who: "Master's thesis, DAML TUM", meta: "Diffusion · 2026" },
      { result: "W", who: "IAV", meta: "Data scientist · 2024" },
      { result: "W", who: "ZEISS × TUM DI-LAB", meta: "Vision · 2024" },
      { result: "W", who: "M.Sc., TUM", meta: "Maths in DS · 2023" },
      { result: "W", who: "B.Sc., KAIST", meta: "CS · 2018" },
    ],
    empty: "",
    sheetTitle: "Stat sheet (for fun)",
    sheet: [
      { label: "Generative models", value: "95", fill: 0.95 },
      { label: "Deep learning", value: "90", fill: 0.9 },
      { label: "Computer vision", value: "82", fill: 0.82 },
      { label: "Gaussian processes", value: "80", fill: 0.8 },
      { label: "Olympiad mathematics", value: "97", fill: 0.97 },
      { label: "Probability & statistics", value: "88", fill: 0.88 },
      { label: "Python", value: "93", fill: 0.93 },
      { label: "Full stack", value: "80", fill: 0.8 },
      { label: "C and C++", value: "70", fill: 0.7 },
    ],
  },
};

export function OwnerCard() {
  return <TradingCard content={CARD} foil />;
}
