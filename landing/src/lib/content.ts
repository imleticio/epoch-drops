// The facts the page shows, all from the README ("Deployment (preprod)") and
// docs/pitch.md. Nothing here is invented: the demo values are the preprod
// demo's.

export type Tone = "amber" | "danger" | "violet" | "cyan";
export type StampTone = "lilac" | "violet" | "lime";
export type Mesh = "teal" | "peach" | "blue";

/** The deployed campaign script hash (= the campaign NFT policy ID). */
export const SCRIPT_HASH =
  "e87a1ac5bff63619796e83faa14e58cdf4fd43f5efbafcdd9d1320e6";

export interface Stat {
  figure: string;
  caption: string;
  left: string;
  right: string;
  foot: [string, string];
  tone: StampTone;
}

export const STATS: Stat[] = [
  {
    figure: "65.8%",
    caption: "of airdrop tokens went to an exchange as the first action.",
    left: "Lido",
    right: "Sold/ 001",
    foot: ["arXiv", "2023"],
    tone: "lilac",
  },
  {
    figure: "58.7%",
    caption: "of airdrop tokens: same first action.",
    left: "1inch",
    right: "Sold/ 002",
    foot: ["arXiv", "2023"],
    tone: "violet",
  },
  {
    figure: "41%",
    caption: "of the top 10,000 addresses sold everything within a day.",
    left: "ZKsync",
    right: "24h/ 003",
    foot: ["Nansen", "2024"],
    tone: "lime",
  },
  {
    figure: "88%",
    caption:
      "of tokens launched with airdrops fell in price, most within 15 days.",
    left: "2024",
    right: "Down/ 004",
    foot: ["Keyrock", "2024"],
    tone: "lilac",
  },
];

export interface Source {
  text: string;
  href?: string;
}

export const SOURCES: Source[] = [
  {
    text: "Messias, Yaish & Livshits, “Airdrops: Giving Money Away Is Harder Than It Seems”, arXiv 2312.02752",
    href: "https://arxiv.org/html/2312.02752",
  },
  { text: "Same paper, 1inch recipients" },
  {
    text: "Nansen via Cryptonews, June 2024",
    href: "https://cryptonews.com/news/almost-half-of-zksync-airdrop-recipients-sold-all-of-their-tokens-nansen/",
  },
  {
    text: "Keyrock, “Airdrops in the Barren Desert”, Sep 2024 — 62 airdrops, 6 chains",
    href: "https://keyrock.com/airdrops-in-the-barren-desert/",
  },
];

export interface Step {
  title: string;
  signer: string;
  body: string;
  mesh: Mesh;
}

export const STEPS: Step[] = [
  {
    title: "Create",
    signer: "Signed by the creator",
    body: "Only the 32-byte Merkle root goes on-chain, with the deposit, the schedule and the claim deadline. A unique NFT names the campaign.",
    mesh: "teal",
  },
  {
    title: "Claim",
    signer: "Signed by the member",
    body: "One proof, one transaction: exactly the allocated amount moves into a vesting position in the member’s name.",
    mesh: "peach",
  },
  {
    title: "Vesting",
    signer: "Signed by the beneficiary",
    body: "Tokens release linearly. Withdraw what has been released, through IOG’s contracts-library validator.",
    mesh: "blue",
  },
  {
    title: "Close",
    signer: "Signed by the creator",
    body: "After the deadline, the creator recovers whatever was not claimed and the NFT is burned.",
    mesh: "teal",
  },
];

export const TIMELINE = [
  "Deposit",
  "Claim window",
  "Linear release",
  "Deadline → close",
];

export interface Receipt {
  step: string;
  hash: string;
  what: string;
  tone: Tone;
  /** Tells the link apart for screen readers. */
  label: string;
}

export const RECEIPTS: Receipt[] = [
  {
    step: "Create",
    hash: "7055a67e5a80c658d7f06de7cb1cb5d9d31b9f64d5126d6939d921e6ee416043",
    what: "1,500 EPOCHTEST locked for 2 beneficiaries, NFT minted, 8 paid as fee",
    tone: "amber",
    label: "Create",
  },
  {
    step: "Claim",
    hash: "193576791fa8fa230fa1f367880e08cc8ee912df00b19c414ddc48c2d9d6c812",
    what: "500 EPOCHTEST moved into a vesting UTxO",
    tone: "danger",
    label: "Claim",
  },
  {
    step: "Withdraw",
    hash: "ed69ddddafa59d3ce9ce245af28a3a6eae80075fc8061279be2929bcc9ddb655",
    what: "56 of 100 released, withdrawn; 44 stay locked",
    tone: "violet",
    label: "first Withdraw",
  },
  {
    step: "Withdraw",
    hash: "b65786ac701367f8c41648bf85d5fae461449c91d161a8988e7e498d8d34d1d8",
    what: "The final 44, after the window ended",
    tone: "violet",
    label: "final Withdraw",
  },
  {
    step: "Close",
    hash: "9173c82a901c0987114ed7895724206efcb588d117adee9cda2eba66f2da00c5",
    what: "NFT burned, 100 unclaimed returned to the owner",
    tone: "cyan",
    label: "Close",
  },
];

/** The transactions that set the demo up (README, "Deployment (preprod)"). */
export const SETUP_TXS: { what: string; hash: string }[] = [
  {
    what: "Test-token mint (1,000,000,000 EPOCHTEST)",
    hash: "9d08affeeb1faeffb49b800b9dfcfab87243b2cadad668ad3727024391b3c939",
  },
  {
    what: "Claim that opened the withdrawn position",
    hash: "bbd0153a8a887ab602647d78fe49b26143cbd32809a172ab58d94841fed7d752",
  },
  {
    what: "Create of the closed campaign",
    hash: "fe7905b6fa76943d321c4ba1c19ab255084098ecdb845088c0106591cdf0ead6",
  },
];

export interface Member {
  name: string;
  role: string;
  github: string;
}

export const TEAM: Member[] = [
  { name: "Leonel", role: "On-chain validators · Aiken", github: "imleticio" },
  {
    name: "Joel",
    role: "Off-chain & frontend · TypeScript, MeshJS",
    github: "senkuch4n",
  },
];

// ── Product theatre ──────────────────────────────────────────────────────────
// A simulated campaign played on the page (labelled as simulated where it is
// shown). Its limits are the validator's: up to 4,096 beneficiaries (a Merkle
// tree 12 levels deep, a 512-byte claim bitmap) and a 0.5% platform fee.

export const DEMO = {
  token: "EPOCHTEST",
  total: 2_000_000,
  fee: 10_000,
  beneficiaries: 4_096,
  levels: 12,
  allocation: 500,
  vestFrom: "Dec 12",
  vestTo: "Jan 11",
  vestDays: 30,
  /** The simulated position's released amount shown when not animating. */
  released: 280,
} as const;

/** Example CSV rows (shortened preprod-style addresses, illustrative). */
export const DEMO_ROWS: [string, number][] = [
  ["addr_test1qz8f…9k2w", 1000],
  ["addr_test1qr2m…u7xl", 500],
  ["addr_test1qp4d…3hcz", 750],
  ["addr_test1qx9a…r0te", 250],
  ["addr_test1qv7k…m2pd", 1250],
];

/** The simulated Merkle root (64 hex characters). */
export const DEMO_ROOT =
  "7a3fe0c19d52b4e8a1f06c3d27b9e4108f5a6c2db3e7190a4c8f2e61b81d24e9";

export interface Chapter {
  short: string;
  title: string;
  body: string;
  /** The app tab the chapter happens in. */
  appTab: 0 | 1 | 2;
  mesh: Mesh;
}

export const APP_TABS = ["Create campaign", "Claim", "Vesting"];

export const CHAPTERS: Chapter[] = [
  {
    short: "Upload",
    title: "Upload the list",
    body: "Paste or drop a CSV of address,amount. Rows are checked as they parse.",
    appTab: 0,
    mesh: "teal",
  },
  {
    short: "Root",
    title: "Publish one root",
    body: "Only the 32-byte Merkle root goes on-chain, with the deposit and a 0.5% fee the validator enforces.",
    appTab: 0,
    mesh: "blue",
  },
  {
    short: "Claim",
    title: "Claim with a proof",
    body: "One proof, one transaction. The tokens never touch the wallet: they move into vesting in the member’s name.",
    appTab: 1,
    mesh: "peach",
  },
  {
    short: "Vest",
    title: "Watch it vest",
    body: "Tokens release linearly through IOG’s contracts-library. Withdraw what has been released, any time.",
    appTab: 2,
    mesh: "blue",
  },
  {
    short: "Close",
    title: "Close and recover",
    body: "After the claim deadline, the creator recovers what was not claimed and the campaign NFT is burned.",
    appTab: 0,
    mesh: "teal",
  },
];

export interface Guarantee {
  label: string;
  figure: string;
  title: string;
  body: string;
  mesh: Mesh;
}

export const GUARANTEES: Guarantee[] = [
  {
    label: "Fee in the contract",
    figure: "0.5%",
    title: "Checked at creation",
    body: "A campaign cannot exist unless creation pays at least ceil(total × 0.5%). One payment can’t back two campaigns.",
    mesh: "teal",
  },
  {
    label: "Bounded state",
    figure: "512 B",
    title: "4,096 claims, one bit each",
    body: "A fixed bitmap records claims, so a campaign never grows too large to spend.",
    mesh: "peach",
  },
  {
    label: "Threat model",
    figure: "16",
    title: "Threats, each with a failing test",
    body: "Forged proofs, double claims, early close, stake-key capture. Golden vectors shared on- and off-chain.",
    mesh: "blue",
  },
];

// ── Section transitions ──────────────────────────────────────────────────────
// What sits between two sections (`to` is the next section's id). A few loud
// signs, the rest quiet editorial indices:
//   sign  — an oversized marquee of display words, drifting with the scroll
//   code  — a mono code snippet beside the next section's index and name
//   facts — the next section's index over a marquee of on-chain facts
//   stat  — one giant figure with its caption
//   index — a hairline, "( 06 )", the next section's name and a meta note

export type TransitionKind = "sign" | "code" | "facts" | "stat" | "index";

export interface Transition {
  to: string;
  kind: TransitionKind;
  /** The next section's number, shown as "( 02 )". */
  index: string;
  label: string;
  meta: string;
}

export const TRANSITIONS: Transition[] = [
  {
    to: "theatre",
    kind: "sign",
    index: "01",
    label: "The product",
    meta: "CSV in, vesting positions out",
  },
  {
    to: "problem",
    kind: "code",
    index: "02",
    label: "The problem",
    meta: "Why rewards should vest",
  },
  {
    to: "live",
    kind: "facts",
    index: "03",
    label: "On-chain facts",
    meta: "What the validator guarantees",
  },
  {
    to: "security",
    kind: "index",
    index: "04",
    label: "Security",
    meta: "Claims settle on-chain",
  },
  {
    to: "proof",
    kind: "stat",
    index: "05",
    label: "Proof",
    meta: "Real transactions · Preprod",
  },
  {
    to: "team",
    kind: "index",
    index: "06",
    label: "Team",
    meta: "Two builders · open source",
  },
  {
    to: "launch",
    kind: "index",
    index: "07",
    label: "Launch",
    meta: "Run your own campaign",
  },
];

/**
 * The hero → theatre sign: phrases of display words, each part solid or an
 * italic violet accent.
 */
export const SIGN_PHRASES: [string, boolean][][] = [
  [
    ["Airdrops that ", false],
    ["vest", true],
  ],
  [
    ["No dump on ", false],
    ["day one", true],
  ],
  [
    ["One root, ", false],
    ["every", true],
    [" holder", false],
  ],
];

/**
 * The theatre → problem code sign: the flow sketched as code (not a real
 * SDK). Each line is [token kind, text] pairs.
 */
export type CodeToken = "com" | "kw" | "fn" | "id" | "num" | "str" | "pun";
export const CODE_SIGN: [CodeToken, string][][] = [
  [["com", "// the whole flow, sketched"]],
  [
    ["kw", "const "],
    ["id", "drop"],
    ["pun", " = "],
    ["kw", "await "],
    ["id", "epochDrops"],
    ["pun", "."],
    ["fn", "create"],
    ["pun", "({"],
  ],
  [
    ["id", "  holders"],
    ["pun", ": "],
    ["num", "4_096"],
    ["pun", ", "],
    ["id", "vest"],
    ["pun", ": "],
    ["str", '"30d"'],
    ["pun", ", "],
    ["id", "fee"],
    ["pun", ": "],
    ["str", '"0.5%"'],
    ["pun", ","],
  ],
  [["pun", "});"]],
  [
    ["kw", "await "],
    ["id", "drop"],
    ["pun", "."],
    ["fn", "claim"],
    ["pun", "("],
    ["id", "proof"],
    ["pun", "); "],
    ["com", "// → vesting UTxO, not a wallet"],
  ],
];

/** The security → proof stat sign. */
export const STAT_SIGN = {
  figure: "512 B",
  caption: "hold every claim of 4,096 holders — the campaign state never grows",
  left: "Claim bitmap",
  right: "4,096 bits · one per holder",
};

/** Facts for the marquee, each checked by the validator or the deployment. */
export const FACTS = [
  "0.5% fee enforced on-chain",
  "up to 4,096 claims in 512 B",
  "Merkle root, one proof per holder",
  "Live on Cardano Preprod",
  "Linear vesting via IOG contracts-library",
];
