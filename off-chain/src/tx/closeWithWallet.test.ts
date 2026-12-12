import {
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  deserializeAddress,
  pubKeyAddress,
  resolveTxHash,
  serializeAddressObj,
  type UTxO,
} from "@meshsdk/core";
import { describe, expect, it, vi } from "vitest";

import { hasCampaignValidator } from "../blueprint.js";
import {
  type CampaignDatum,
  campaignDatumCbor,
  initialCampaignDatum,
} from "../core/datums.js";
import { bytesToHex, nftName } from "../core/encoding.js";
import { buildCampaign } from "../core/merkle.js";
import {
  CAMPAIGN_FEE_BPS,
  type CampaignParams,
  campaignScript,
  VESTING_SCRIPT_HASH,
} from "./campaign.js";
import {
  CloseError,
  type CloseWithWalletInput,
  closeWithWallet,
  lookupClose,
} from "./closeWithWallet.js";
import type { CampaignWallet } from "./createWithWallet.js";
import { STALE_INPUTS_TEXT, WalletSyncError } from "./walletSync.js";

// Offline: a fake CIP-30 wallet, a fake fetcher serving fabricated campaign
// UTxOs, Mesh's default protocol parameters. Mesh's local evaluator runs the
// real compiled `campaign` validator on every Close built here.

const bundled = hasCampaignValidator();
const NETWORK = "preprod" as const;
const addr = (pkh: string) => serializeAddressObj(pubKeyAddress(pkh), 0);

const PARAMS: CampaignParams = {
  platform: addr("b0".repeat(28)),
  feeBps: CAMPAIGN_FEE_BPS,
  vestingHash: VESTING_SCRIPT_HASH,
};
const OWNER_PKH = "0f".repeat(28);
const OWNER = addr(OWNER_PKH);
const STRANGER = addr("e7".repeat(28));
const RECIPIENT = addr("c2".repeat(28));
const REWARD = { policyId: "d2".repeat(28), assetName: "45504f4348" };
const REWARD_UNIT = REWARD.policyId + REWARD.assetName;
const REMAINING = 1_003n;

const CAMPAIGN = buildCampaign(
  [3n, 1000n].map((amount, i) => {
    const pkh = (0xa0 + i).toString(16).repeat(28);
    return { address: addr(pkh), pkh, amount };
  }),
);

// Whole seconds, like the chain time of the latest block.
const DEADLINE = 1_760_000_000_000;
const DAY = 86_400_000;
const DATUM: CampaignDatum = initialCampaignDatum({
  owner: OWNER_PKH,
  rewardToken: REWARD,
  merkleRoot: CAMPAIGN.root,
  totalLeaves: CAMPAIGN.total_leaves,
  vestingStart: DEADLINE - 30 * DAY,
  vestingEnd: DEADLINE - 7 * DAY,
  claimDeadline: DEADLINE,
});

const SCRIPT = bundled ? campaignScript(PARAMS, NETWORK) : undefined;
const NFT = bytesToHex(nftName("33".repeat(32), 0));

function campaignUtxo(nft = true): UTxO {
  const script = SCRIPT as NonNullable<typeof SCRIPT>;
  const amount = [{ unit: "lovelace", quantity: "3000000" }];
  if (nft) amount.push({ unit: script.policyId + NFT, quantity: "1" });
  amount.push({ unit: REWARD_UNIT, quantity: REMAINING.toString() });
  return {
    input: { txHash: nft ? "44".repeat(32) : "55".repeat(32), outputIndex: 0 },
    output: {
      address: script.address,
      amount,
      plutusData: campaignDatumCbor(DATUM),
    },
  };
}

interface Calls {
  signed: string[];
  partials: (boolean | undefined)[];
  submitted: string[];
  fetched: string[];
}

const walletUtxo = (address: string, txHash = "66".repeat(32)): UTxO => ({
  input: { txHash, outputIndex: 0 },
  output: {
    address,
    amount: [{ unit: "lovelace", quantity: "50000000" }],
  },
});

/** The real node rejection (trimmed): BadInputsUTxO naming `txHash#ix`. */
const badInputs = (txHash: string, ix: number) =>
  new Error(
    `Transaction submit failed: {"contents":{"era":"ShelleyBasedEraConway","error":["ConwayUtxowFailure (UtxoFailure (BadInputsUTxO (NonEmptySet (fromList [TxIn (TxId {unTxId = SafeHash \\"${txHash}\\"}) (TxIx {unTxIx = ${ix}})]))))"],"kind":"ShelleyTxValidationError"}}`,
  );

function fakes(
  calls: Calls,
  {
    address = OWNER,
    utxos,
    offered,
    failWith,
  }: {
    address?: string;
    utxos?: UTxO[];
    /** What the wallet offers; the indexer confirms only `walletUtxo(address)`. */
    offered?: UTxO[];
    /** Every submission fails with it. */
    failWith?: unknown;
  } = {},
) {
  const wallet: CampaignWallet = {
    getUtxos: async () => offered ?? [walletUtxo(address)],
    getChangeAddress: async () => address,
    signTx: async (tx, partial) => {
      calls.signed.push(tx);
      calls.partials.push(partial);
      return `signed:${tx}`;
    },
    submitTx: async (tx) => {
      calls.submitted.push(tx);
      if (failWith !== undefined) throw failWith;
      return resolveTxHash(tx.slice("signed:".length));
    },
  };
  const fetchAddressUtxos = async (a: string) => {
    // The indexer's view of the wallet: only its confirmed UTxO.
    if (a === address) return [walletUtxo(address)];
    calls.fetched.push(a);
    return utxos ?? [campaignUtxo(false), campaignUtxo()];
  };
  return { wallet, fetchAddressUtxos };
}

const newCalls = (): Calls => ({
  signed: [],
  partials: [],
  submitted: [],
  fetched: [],
});

function input(
  f: ReturnType<typeof fakes>,
  over: Partial<CloseWithWalletInput> = {},
): CloseWithWalletInput {
  return {
    wallet: f.wallet,
    fetchAddressUtxos: f.fetchAddressUtxos,
    fetchChainParams: async () => ({
      protocolParams: DEFAULT_PROTOCOL_PARAMETERS,
      costModels: [
        DEFAULT_V1_COST_MODEL_LIST,
        DEFAULT_V2_COST_MODEL_LIST,
        DEFAULT_V3_COST_MODEL_LIST,
      ],
    }),
    chainTime: async () => DEADLINE + 60_000,
    walletSync: { sleep: async () => {} },
    params: PARAMS,
    network: NETWORK,
    nftName: NFT,
    ...over,
  };
}

describe.runIf(bundled)("lookupClose", () => {
  it("reads the campaign: owner, remaining tokens and deadline", async () => {
    const calls = newCalls();
    const f = fakes(calls);
    const result = await lookupClose({
      fetchAddressUtxos: f.fetchAddressUtxos,
      params: PARAMS,
      network: NETWORK,
      nftName: NFT,
      policyId: SCRIPT?.policyId,
      address: OWNER,
    });
    expect(result).toEqual({
      status: "found",
      owner: OWNER_PKH,
      isOwner: true,
      remaining: REMAINING,
      lovelace: 3_000_000n,
      rewardToken: REWARD,
      claimDeadline: DEADLINE,
      campaignAddress: SCRIPT?.address,
      policyId: SCRIPT?.policyId,
      utxoRef: `${"44".repeat(32)}#0`,
    });
    expect(calls.fetched).toEqual([SCRIPT?.address]);
  });

  it("reports another wallet as not the owner", async () => {
    const calls = newCalls();
    const f = fakes(calls);
    const result = await lookupClose({
      fetchAddressUtxos: f.fetchAddressUtxos,
      params: PARAMS,
      network: NETWORK,
      nftName: NFT,
      address: STRANGER,
    });
    expect(result).toMatchObject({ status: "found", isOwner: false });
  });

  it("reports a campaign whose NFT no UTxO holds as not found", async () => {
    const calls = newCalls();
    const f = fakes(calls, { utxos: [campaignUtxo(false)] });
    const result = await lookupClose({
      fetchAddressUtxos: f.fetchAddressUtxos,
      params: PARAMS,
      network: NETWORK,
      nftName: NFT,
      address: OWNER,
    });
    expect(result).toEqual({ status: "not-found" });
  });

  it("rejects a policy id that the platform parameters do not derive", async () => {
    const calls = newCalls();
    const f = fakes(calls);
    await expect(
      lookupClose({
        fetchAddressUtxos: f.fetchAddressUtxos,
        params: PARAMS,
        network: NETWORK,
        nftName: NFT,
        policyId: "ab".repeat(28),
        address: OWNER,
      }),
    ).rejects.toMatchObject({ code: "wrong-campaign" });
    expect(calls.fetched).toEqual([]);
  });
});

describe.runIf(bundled)("closeWithWallet", () => {
  it("builds the Close, signs it once, submits it and returns the recovered tokens", async () => {
    const calls = newCalls();
    const result = await closeWithWallet(input(fakes(calls)));

    expect(calls.signed).toHaveLength(1);
    // The Close spends the campaign script UTxO, which the wallet holds no
    // key for: a CIP-30 wallet refuses a full sign (ProofGeneration error).
    expect(calls.partials).toEqual([true]);
    expect(calls.submitted).toEqual([`signed:${calls.signed[0]}`]);
    expect(result).toEqual({
      txHash: resolveTxHash(calls.signed[0]),
      returned: REMAINING,
      rewardToken: REWARD,
      lovelace: 3_000_000n,
      recipient: OWNER,
      unit: (SCRIPT?.policyId ?? "") + NFT,
    });
  });

  it("sends the recovered tokens to the given recipient", async () => {
    const calls = newCalls();
    const result = await closeWithWallet(
      input(fakes(calls), { recipient: RECIPIENT }),
    );
    expect(result.recipient).toBe(RECIPIENT);
    expect(calls.submitted).toHaveLength(1);
  });

  it("refuses a wallet that is not the owner, without signing", async () => {
    const calls = newCalls();
    const err = await closeWithWallet(
      input(fakes(calls, { address: STRANGER })),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(CloseError);
    expect(err.code).toBe("not-owner");
    expect(err.message).toBe(
      `Only the campaign owner can close it: this wallet's key (${deserializeAddress(STRANGER).pubKeyHash}) is not the owner (${OWNER_PKH}).`,
    );
    expect(calls).toMatchObject({ signed: [], submitted: [] });
  });

  it("refuses before the deadline and says when it can close, without signing", async () => {
    const calls = newCalls();
    const err = await closeWithWallet(
      input(fakes(calls), { chainTime: async () => DEADLINE }),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(CloseError);
    expect(err.code).toBe("too-early");
    expect(err.closableAfter).toBe(DEADLINE);
    expect(err.message).toBe(
      "The claim deadline has not passed yet: this campaign can be closed after 2025-10-09 08:53 UTC.",
    );
    expect(calls).toMatchObject({ signed: [], submitted: [] });
  });

  it("says not found (already closed or wrong id) without signing", async () => {
    const calls = newCalls();
    const err = await closeWithWallet(
      input(fakes(calls, { utxos: [campaignUtxo(false)] })),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(CloseError);
    expect(err.code).toBe("not-found");
    expect(err.message).toBe(
      "Campaign not found: no UTxO at the campaign address holds its NFT. It is already closed, or the campaign id is wrong.",
    );
    expect(calls).toMatchObject({ signed: [], submitted: [] });
  });

  it("says wallet-not-synced without signing when the wallet offers only phantom UTxOs", async () => {
    const calls = newCalls();
    const err = await closeWithWallet(
      input(fakes(calls, { offered: [walletUtxo(OWNER, "99".repeat(32))] })),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(WalletSyncError);
    expect(err.code).toBe("wallet-not-synced");
    expect(calls).toMatchObject({ signed: [], submitted: [] });
  });

  it("builds only on confirmed wallet UTxOs, ignoring a spent one", async () => {
    const calls = newCalls();
    await closeWithWallet(
      input(
        fakes(calls, {
          offered: [walletUtxo(OWNER, "99".repeat(32)), walletUtxo(OWNER)],
        }),
      ),
    );
    expect(calls.signed).toHaveLength(1);
    expect(calls.signed[0]).not.toContain("99".repeat(32));
  });

  it("turns the node's BadInputsUTxO into stale-inputs", async () => {
    const calls = newCalls();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = await closeWithWallet(
      input(
        fakes(calls, { failWith: badInputs(`38341c${"ab".repeat(29)}`, 2) }),
      ),
    ).catch((e) => e);
    warn.mockRestore();
    expect(err).toBeInstanceOf(WalletSyncError);
    expect(err.code).toBe("stale-inputs");
    expect(err.message).toBe(STALE_INPUTS_TEXT);
    expect(calls.submitted).toHaveLength(1);
  });

  it("submits through the given submitter instead of the wallet", async () => {
    const calls = newCalls();
    const viaProvider: string[] = [];
    const result = await closeWithWallet(
      input(fakes(calls), {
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
});
