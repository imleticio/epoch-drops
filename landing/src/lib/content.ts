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
