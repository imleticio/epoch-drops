import {
  cst,
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  pubKeyAddress,
  resolveTxHash,
  scriptAddress,
  serializeAddressObj,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasCampaignValidator } from "../blueprint.js";
import { bytesToHex, nftName } from "../core/encoding.js";
import { buildCampaign } from "../core/merkle.js";
import {
  CAMPAIGN_FEE_BPS,
  campaignScript,
  VESTING_SCRIPT_HASH,
} from "./campaign.js";
import {
  type CampaignWallet,
  CREATE_VALIDITY_MS,
  type CreateWithWalletInput,
  createCampaignWithWallet,
  pickSeed,
} from "./createWithWallet.js";

// Offline: a fake CIP-30 wallet over fabricated UTxOs, Mesh's default
// protocol parameters, and a fake submitter. No network.

const bundled = hasCampaignValidator();
const addr = (pkh: string) => serializeAddressObj(pubKeyAddress(pkh), 0);

const OWNER = "c1".repeat(28);
const WALLET = addr(OWNER);
const PLATFORM = addr("b0".repeat(28));
const REWARD = { policyId: "d2".repeat(28), assetName: "45504f4348" };
const REWARD_UNIT = REWARD.policyId + REWARD.assetName;

const CAMPAIGN = buildCampaign(
  [3n, 1000n, 1n].map((amount, i) => {
    const pkh = (0xa0 + i).toString(16).repeat(28);
    return { address: addr(pkh), pkh, amount };
  }),
);

function utxo(
  txHash: string,
  outputIndex: number,
  amount: { unit: string; quantity: string }[],
): UTxO {
  return {
    input: { txHash, outputIndex },
    output: { address: WALLET, amount },
  };
}

const TOKENS = utxo("11".repeat(32), 0, [
  { unit: "lovelace", quantity: "10000000" },
  { unit: REWARD_UNIT, quantity: "5000" },
]);
const ADA_ONLY = utxo("22".repeat(32), 3, [
  { unit: "lovelace", quantity: "50000000" },
]);

const NOW = 1_760_000_000_000;
const DAY = 86_400_000;

interface Calls {
  signed: { tx: string; partial: boolean | undefined }[];
  submitted: string[];
}

function fakeWallet(utxos: UTxO[], calls: Calls): CampaignWallet {
  return {
    getUtxos: async () => utxos,
    getChangeAddress: async () => WALLET,
    signTx: async (tx, partial) => {
      calls.signed.push({ tx, partial });
      return `signed:${tx}`;
    },
    submitTx: async (tx) => {
      calls.submitted.push(tx);
      return resolveTxHash(tx.slice("signed:".length));
    },
  };
}

function input(
  wallet: CampaignWallet,
  over: Partial<CreateWithWalletInput> = {},
): CreateWithWalletInput {
  return {
    wallet,
    fetchChainParams: async () => ({
      protocolParams: DEFAULT_PROTOCOL_PARAMETERS,
      costModels: [
        DEFAULT_V1_COST_MODEL_LIST,
        DEFAULT_V2_COST_MODEL_LIST,
        DEFAULT_V3_COST_MODEL_LIST,
      ],
    }),
    campaign: CAMPAIGN,
    rewardToken: REWARD,
    vestingStart: NOW,
    vestingEnd: NOW + 30 * DAY,
    claimDeadline: NOW + 37 * DAY,
    platform: PLATFORM,
    network: "preprod",
    now: () => NOW,
    ...over,
  };
}

describe("pickSeed", () => {
  it("prefers an ADA-only UTxO", () => {
    expect(pickSeed([TOKENS, ADA_ONLY])).toEqual(ADA_ONLY.input);
  });

  it("falls back to the first UTxO when none is ADA-only", () => {
    expect(pickSeed([TOKENS])).toEqual(TOKENS.input);
  });

  it("throws on an empty wallet", () => {
    expect(() => pickSeed([])).toThrow("The wallet has no UTxOs to spend");
  });
});

describe.runIf(bundled)("createCampaignWithWallet", () => {
  it("builds Create from the wallet, signs it once, submits the signed tx and returns its identifiers", async () => {
    const calls: Calls = { signed: [], submitted: [] };
    const result = await createCampaignWithWallet(
      input(fakeWallet([TOKENS, ADA_ONLY], calls)),
    );

    const { policyId, address } = campaignScript(
      {
        platform: PLATFORM,
        feeBps: CAMPAIGN_FEE_BPS,
        vestingHash: VESTING_SCRIPT_HASH,
      },
      "preprod",
    );
    expect(result.policyId).toBe(policyId);
    expect(result.campaignAddress).toBe(address);
    // The seed is the ADA-only UTxO.
    expect(result.nftName).toBe(
      bytesToHex(nftName(ADA_ONLY.input.txHash, ADA_ONLY.input.outputIndex)),
    );
    expect(calls.signed).toHaveLength(1);
    expect(calls.submitted).toEqual([`signed:${calls.signed[0].tx}`]);
    expect(result.txHash).toBe(resolveTxHash(calls.signed[0].tx));

    // The signed tx is the Create: it mints exactly the NFT and its upper
    // bound is finite, before claim_deadline and within CREATE_VALIDITY_MS.
    const tx = cst.deserializeTx(calls.signed[0].tx);
    const mint = [...(tx.body().mint() ?? new Map())].map(([id, q]) => [
      id.toString(),
      q,
    ]);
    expect(mint).toEqual([[result.policyId + result.nftName, 1n]]);
    expect(tx.body().ttl()).toBeDefined();
  });

  it("bounds validity by now + CREATE_VALIDITY_MS when the deadline is far", async () => {
    const calls: Calls = { signed: [], submitted: [] };
    const result = await createCampaignWithWallet(
      input(fakeWallet([TOKENS, ADA_ONLY], calls)),
    );
    expect(result.validUntil).toBe(NOW + CREATE_VALIDITY_MS);
  });

  it("bounds validity by claim_deadline - 1 when the deadline is closer", async () => {
    const calls: Calls = { signed: [], submitted: [] };
    const result = await createCampaignWithWallet(
      input(fakeWallet([TOKENS, ADA_ONLY], calls), {
        vestingEnd: NOW + 1000,
        claimDeadline: NOW + 60_000,
      }),
    );
    expect(result.validUntil).toBe(NOW + 59_999);
  });

  it("submits through the given submitter instead of the wallet", async () => {
    const calls: Calls = { signed: [], submitted: [] };
    const viaProvider: string[] = [];
    const result = await createCampaignWithWallet(
      input(fakeWallet([TOKENS, ADA_ONLY], calls), {
        submitter: {
          submitTx: async (tx) => {
            viaProvider.push(tx);
            return "ab".repeat(32);
          },
        },
      }),
    );
    expect(calls.submitted).toEqual([]);
    expect(viaProvider).toHaveLength(1);
    expect(result.txHash).toBe("ab".repeat(32));
  });

  it("rejects a change address without a payment key (no owner), before signing", async () => {
    const calls: Calls = { signed: [], submitted: [] };
    const wallet = {
      ...fakeWallet([TOKENS, ADA_ONLY], calls),
      getChangeAddress: async () =>
        serializeAddressObj(scriptAddress("e3".repeat(28)), 0),
    };
    await expect(createCampaignWithWallet(input(wallet))).rejects.toThrow(
      "The wallet's change address has no payment key hash",
    );
    expect(calls.signed).toEqual([]);
  });

  it("does not sign or submit when the wallet lacks total + fee", async () => {
    const calls: Calls = { signed: [], submitted: [] };
    await expect(
      createCampaignWithWallet(input(fakeWallet([ADA_ONLY], calls))),
    ).rejects.toThrow(`Wallet holds 0 of ${REWARD_UNIT}`);
    expect(calls).toEqual({ signed: [], submitted: [] });
  });

  it("does not submit when the wallet refuses to sign", async () => {
    const calls: Calls = { signed: [], submitted: [] };
    const wallet = {
      ...fakeWallet([TOKENS, ADA_ONLY], calls),
      signTx: async () => {
        throw new Error("user declined");
      },
    };
    await expect(createCampaignWithWallet(input(wallet))).rejects.toThrow(
      "user declined",
    );
    expect(calls.submitted).toEqual([]);
  });
});
