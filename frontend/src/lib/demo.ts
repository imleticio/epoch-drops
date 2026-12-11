// Demo mode (`?demo` in the URL): simulates Create, Claim and Withdraw with
// fake data so every transition can be seen without preprod access. Nothing
// here touches a wallet or a provider; components branch to these builders
// only when `isDemo` is true, so the real code paths stay as they are.
import {
  pubKeyAddress,
  scriptAddress,
  serializeAddressObj,
  stringToHex,
  type UTxO,
} from "@meshsdk/core";
import {
  buildCampaign,
  type ClaimLookup,
  type ClaimWithWalletResult,
  type CreateWithWalletResult,
  type ParsedCampaign,
  paymentKeyHash,
  type VestingPosition,
  vestingDatumFor,
  type WithdrawWithWalletResult,
} from "epoch-drops-off-chain";

import { DAY_MS, feePreview, type RewardTokenOption } from "./create.js";

/** How long a simulated transaction stays busy. */
export const DEMO_DELAY_MS = 2500;

/** Shown while demo mode is on. */
export const DEMO_NOTICE = "Demo mode · simulated, nothing is submitted";

/** The status of a simulated transaction in flight. */
export const DEMO_BUSY_TEXT = "Simulating the transaction (demo)…";

/** Demo mode is on when the URL query has a `demo` key (`?demo`). */
export function isDemo(search: string): boolean {
  return new URLSearchParams(search).has("demo");
}

/** A valid 10-row preprod CSV (22,900 tokens) for "Use sample CSV (demo)". */
export const DEMO_CSV = `${[
  "address,amount",
  "addr_test1qpm5n66ljgxhywvr2eu4wgtumahtde3uwkmpt2waeu6rmvly26kjqvust2zgv8e64s4eyahsenqffvsfwkugc89g94gqp7qga4,1000",
  "addr_test1qrfyjv69axcfwhw6rpawmldhjdp8zwtkg9s78wm92lzmk7s96lqyjfwekmj7347tm64h3tykneq8z0762f39nt3d0h8qzkwktw,2500",
  "addr_test1qp5dlqj2s9vdpycrxfvf7azgtf3rlzgunq4kgtscwge5qtusl5hkula9r2jrnmsttzumltrde2gk8l4yk8hr336edvjsyluap3,750",
  "addr_test1qzgu7mvxtz7t276kkjhhthjvgrp2zytg35dymt3vyu22ejfgshhcnnfcf2fkq3wzas3hn5425yk9nstn2gd9l4muqhdsf65tt6,5000",
  "addr_test1qr4aqnmumr3gnk0l9y36uc5q23zj9pgzpeu4tf8suc32zakvz6pdrg3355yfc3n8c775nc3m7n5s9ju6zz2dlh8pa54sr07wrj,1200",
  "addr_test1qqvl7789ggplukht2nm0swztfl7u5u96zlylaaypq25tfsgysuehxhnk9m4lg80pjx87yzzftw7jpkxupxegl23yh4zqf4hvjs,300",
  "addr_test1qp28jpjjkcu5cgzmcza4ke7nrmpkyyr2qham69dtselz3zjlpenpygyeyqhfqzcfyvckmqplgy4p5yuuqv6spzp78a2sc9yknt,8000",
  "addr_test1qp24wmggsfrz0rwm2mzpfdyz7kcyuxxhaptgygde3g5c9esp5sad4vzzrn0jg2ntmetat7f85ay44ldy4t6phypyhxyqcx5wu0,450",
  "addr_test1qrw8gvgmlmf7kkk9nvsargzv58829f84wqt5cfp6kjjxl8espcjfu8dwhxapsnrpgpm6caqd562lm53pqc2pehy5d9ps2xm4rm,1500",
  "addr_test1qppl4gq6tnaszzxg8fn949frqsg33zse6r9mkanmgmk7gqgnp7w56y9p8052v4ecwztu5r0xuhj0hz40a5nf4tkcjjhqfw7ddc,2200",
].join("\n")}\n`;

/** Resolves after the simulated signing and submission time. */
export const demoWait = (ms = DEMO_DELAY_MS) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** `bytes` of deterministic pseudo-random hex derived from `seed`. */
export function fakeHex(seed: string, bytes: number): string {
  // FNV-1a over the seed, then xorshift32 for the output stream.
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  }
  let out = "";
  for (let i = 0; i < bytes; i++) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    out += ((h >>> 0) & 0xff).toString(16).padStart(2, "0");
  }
  return out;
}

const preprodKey = (seed: string) =>
  serializeAddressObj(pubKeyAddress(fakeHex(seed, 28)), 0);
const preprodScript = (seed: string) =>
  serializeAddressObj(scriptAddress(fakeHex(seed, 28)), 0);

/** The demo wallet's preprod address. */
export const DEMO_WALLET_ADDRESS = preprodKey("demo-wallet");

const DEMO_POLICY = fakeHex("demo-token", 28);
const DEMO_ASSET = stringToHex("DROP");

/** The reward token every demo action uses. */
export const DEMO_TOKEN: RewardTokenOption = {
  unit: DEMO_POLICY + DEMO_ASSET,
  policyId: DEMO_POLICY,
  assetName: DEMO_ASSET,
  quantity: 1_000_000_000n,
  label: `DROP · ${DEMO_POLICY.slice(0, 8)}… (demo)`,
};

/** `tokens` plus the demo token, so Create can be tried with any wallet. */
export function withDemoToken(
  tokens: RewardTokenOption[],
): RewardTokenOption[] {
  return tokens.some((t) => t.unit === DEMO_TOKEN.unit)
    ? tokens
    : [...tokens, DEMO_TOKEN];
}

/** The CIP-30 calls the app makes on a wallet, answered for the demo wallet. */
export interface DemoWalletApi {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  getUtxos(): Promise<UTxO[]>;
}

/** A connected fake wallet on preprod (its token comes from `withDemoToken`). */
export function demoWallet(): {
  name: string;
  address: string;
  api: DemoWalletApi;
} {
  return {
    name: "Demo wallet",
    address: DEMO_WALLET_ADDRESS,
    api: {
      getNetworkId: async () => 0,
      getChangeAddress: async () => DEMO_WALLET_ADDRESS,
      getUtxos: async () => [],
    },
  };
}

/** A simulated Create of `campaign` at `now`. */
export function demoCreateResult(
  campaign: { root: string; total: bigint },
  now: number,
): CreateWithWalletResult {
  const seed = `${campaign.root}:${now}`;
  const policyId = fakeHex(`policy:${seed}`, 28);
  const nftName = fakeHex(`nft:${seed}`, 32);
  return {
    txHash: fakeHex(`create:${seed}`, 32),
    policyId,
    campaignAddress: preprodScript(`campaign:${seed}`),
    nftName,
    unit: policyId + nftName,
    fee: feePreview(campaign.total).fee,
    validUntil: now + 15 * 60_000,
  };
}

const SAMPLE_AMOUNTS = [25_000n, 12_500n, 40_000n, 7_500n];

/** A sample created campaign whose first beneficiary is the demo wallet. */
export function demoCampaign(): ParsedCampaign {
  const addresses = [
    DEMO_WALLET_ADDRESS,
    ...[1, 2, 3].map((n) => preprodKey(`demo-beneficiary-${n}`)),
  ];
  const campaign = buildCampaign(
    addresses.map((address, i) => ({
      address,
      pkh: paymentKeyHash(address),
      amount: SAMPLE_AMOUNTS[i],
    })),
  );
  const policyId = fakeHex("demo-campaign-policy", 28);
  const nftName = fakeHex("demo-campaign-nft", 32);
  return Object.assign(campaign, {
    id: {
      policyId,
      nftName,
      unit: policyId + nftName,
      txHash: fakeHex("demo-campaign-create", 32),
      network: "preprod",
    },
  });
}

/**
 * Any claimer is eligible for the campaign's first leaf in demo mode,
 * vesting over 30 days from `now`.
 */
export function demoLookup(campaign: ParsedCampaign, now: number): ClaimLookup {
  return {
    status: "eligible",
    leaf: { ...campaign.leaves[0], proof: campaign.proofFor(0) },
    vestingStart: now,
    vestingEnd: now + 30 * DAY_MS,
    claimDeadline: now + 37 * DAY_MS,
    rewardToken: { policyId: DEMO_POLICY, assetName: DEMO_ASSET },
    campaignAddress: preprodScript("demo-campaign-address"),
    policyId: campaign.id?.policyId ?? fakeHex("demo-campaign-policy", 28),
  };
}

/** A simulated Claim of an eligible `lookup`. */
export function demoClaimResult(
  lookup: Exclude<ClaimLookup, { status: "not-listed" }>,
  now: number,
): ClaimWithWalletResult {
  return {
    txHash: fakeHex(`claim:${lookup.leaf.leafHash}:${now}`, 32),
    index: lookup.leaf.index,
    amount: lookup.leaf.amount,
    vestingAddress: preprodScript("demo-vesting"),
    vestingOutputIndex: 0,
    vestingStart: lookup.vestingStart,
    vestingEnd: lookup.vestingEnd,
    rewardToken: lookup.rewardToken,
    retries: 0,
  };
}

const lockedUtxo = (txHash: string, locked: bigint): UTxO => ({
  input: { txHash, outputIndex: 0 },
  output: {
    address: preprodScript("demo-vesting"),
    amount: [
      { unit: "lovelace", quantity: "2000000" },
      { unit: DEMO_TOKEN.unit, quantity: locked.toString() },
    ],
  },
});

/**
 * One position at `now`: 120,000 DROP vesting over 30 days, 12 days in,
 * 10,000 already withdrawn.
 */
export function demoPositions(now: number): VestingPosition[] {
  const total = 120_000n;
  const startTime = now - 12 * DAY_MS;
  const endTime = now + 18 * DAY_MS;
  const vested = (total * 12n) / 30n;
  const withdrawn = 10_000n;
  const locked = total - withdrawn;
  const datum = vestingDatumFor({
    beneficiaryPkh: paymentKeyHash(DEMO_WALLET_ADDRESS),
    policyId: DEMO_POLICY,
    assetName: DEMO_ASSET,
    amount: total,
    startTime,
    endTime,
  });
  const utxo = lockedUtxo(fakeHex("demo-position", 32), locked);
  return [
    {
      utxo,
      ref: `${utxo.input.txHash}#0`,
      datum,
      token: { policyId: DEMO_POLICY, assetName: DEMO_ASSET },
      unit: DEMO_TOKEN.unit,
      total,
      startTime,
      endTime,
      recoveryTime: datum.recoveryTime,
      now,
      vested,
      withdrawn,
      locked,
      withdrawable: vested - withdrawn,
    },
  ];
}

/** A simulated Withdraw of `p`: the result and the continuing position. */
export function demoWithdraw(p: VestingPosition): {
  result: WithdrawWithWalletResult;
  position: VestingPosition;
} {
  const txHash = fakeHex(`withdraw:${p.ref}`, 32);
  const remaining = p.locked - p.withdrawable;
  const utxo = lockedUtxo(txHash, remaining);
  return {
    result: {
      txHash,
      unit: p.unit,
      withdrawn: p.withdrawable,
      remaining,
      position: p,
    },
    position: {
      ...p,
      utxo,
      ref: `${txHash}#0`,
      withdrawn: p.withdrawn + p.withdrawable,
      locked: remaining,
      withdrawable: 0n,
    },
  };
}
