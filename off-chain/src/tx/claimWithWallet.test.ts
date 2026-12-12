import {
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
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
  claimedDatum,
  initialCampaignDatum,
} from "../core/datums.js";
import { bytesToHex, nftName } from "../core/encoding.js";
import { buildCampaign } from "../core/merkle.js";
import {
  CAMPAIGN_FEE_BPS,
  type CampaignParams,
  campaignScript,
  VESTING_SCRIPT_HASH,
  vestingAddress,
} from "./campaign.js";
import {
  CLAIM_MAX_RETRIES,
  ClaimError,
  type ClaimRetry,
  type ClaimWithWalletInput,
  claimWithWallet,
  isContentionError,
  lookupClaim,
} from "./claimWithWallet.js";
import type { CampaignWallet } from "./createWithWallet.js";
import { STALE_INPUTS_TEXT, WalletSyncError } from "./walletSync.js";

// Offline: a fake CIP-30 wallet, a fake fetcher serving fabricated campaign
// UTxOs, Mesh's default protocol parameters. Mesh's local evaluator runs the
// real compiled `campaign` validator on every Claim built here.

const bundled = hasCampaignValidator();
const NETWORK = "preprod" as const;
const addr = (pkh: string) => serializeAddressObj(pubKeyAddress(pkh), 0);

const PLATFORM = addr("b0".repeat(28));
const PARAMS: CampaignParams = {
  platform: PLATFORM,
  feeBps: CAMPAIGN_FEE_BPS,
  vestingHash: VESTING_SCRIPT_HASH,
};
const SUBMITTER_PKH = "c1".repeat(28);
const REWARD = { policyId: "d2".repeat(28), assetName: "45504f4348" };
const REWARD_UNIT = REWARD.policyId + REWARD.assetName;

const BENEFICIARIES = [3n, 1000n, 7n].map((amount, i) => {
  const pkh = (0xa0 + i).toString(16).repeat(28);
  return { address: addr(pkh), pkh, amount };
});
// Beneficiary 1 claims with its own wallet.
const CLAIMER = BENEFICIARIES[1].address;
const CAMPAIGN = buildCampaign(BENEFICIARIES);
const OUTSIDER = addr("e7".repeat(28));

const NOW = 1_760_000_000_000;
const DAY = 86_400_000;
const DATUM: CampaignDatum = initialCampaignDatum({
  owner: "0f".repeat(28),
  rewardToken: REWARD,
  merkleRoot: CAMPAIGN.root,
  totalLeaves: CAMPAIGN.total_leaves,
  vestingStart: NOW,
  vestingEnd: NOW + 30 * DAY,
  claimDeadline: NOW + 37 * DAY,
});

const SCRIPT = bundled ? campaignScript(PARAMS, NETWORK) : undefined;
const NFT = bytesToHex(nftName("33".repeat(32), 0));

function campaignUtxo(txHash: string, datum: CampaignDatum = DATUM): UTxO {
  const script = SCRIPT as NonNullable<typeof SCRIPT>;
  return {
    input: { txHash, outputIndex: 0 },
    output: {
      address: script.address,
      amount: [
        { unit: "lovelace", quantity: "3000000" },
        { unit: script.policyId + NFT, quantity: "1" },
        { unit: REWARD_UNIT, quantity: CAMPAIGN.total.toString() },
      ],
      plutusData: campaignDatumCbor(datum),
    },
  };
}

// A UTxO at the campaign address without the NFT: must be ignored.
function decoy(): UTxO {
  const real = campaignUtxo("55".repeat(32));
  return {
    ...real,
    output: {
      ...real.output,
      amount: real.output.amount.filter((a) => !a.unit.endsWith(NFT)),
    },
  };
}

const SUBMITTER = addr(SUBMITTER_PKH);
const WALLET_UTXOS: UTxO[] = [
  {
    input: { txHash: "66".repeat(32), outputIndex: 0 },
    output: {
      address: SUBMITTER,
      amount: [{ unit: "lovelace", quantity: "50000000" }],
    },
  },
];

// Offered by a wallet that lags the chain: spent on chain, or the change of a
// rejected tx (a phantom). The indexer never reports them.
const STALE_WALLET_UTXO: UTxO = {
  input: { txHash: "99".repeat(32), outputIndex: 1 },
  output: {
    address: SUBMITTER,
    amount: [{ unit: "lovelace", quantity: "500000000" }],
  },
};

/** The real node rejection (trimmed): BadInputsUTxO naming `txHash#ix`. */
const badInputs = (txHash: string, ix: number) =>
  new Error(
    `Transaction submit failed: {"contents":{"era":"ShelleyBasedEraConway","error":["ConwayUtxowFailure (UtxoFailure (BadInputsUTxO (NonEmptySet (fromList [TxIn (TxId {unTxId = SafeHash \\"${txHash}\\"}) (TxIx {unTxIx = ${ix}})]))))"],"kind":"ShelleyTxValidationError"}}`,
  );

interface Calls {
  signed: string[];
  partials: (boolean | undefined)[];
  submitted: string[];
  fetched: string[];
  retries: ClaimRetry[];
}

const newCalls = (): Calls => ({
  signed: [],
  partials: [],
  submitted: [],
  fetched: [],
  retries: [],
});

const SPENT = new Error(
  'Transaction submit failed: {"contents":{"era":"ShelleyBasedEraConway","error":["ConwayUtxowFailure (UtxoFailure (BadInputsUTxO (fromList [TxIn ...])))"]}}',
);

/**
 * A wallet whose first `failures` submissions fail because the campaign UTxO
 * was spent, and a fetcher that serves a fresh campaign UTxO (new tx hash)
 * on each read, with the datums in `datums` (the last one repeats).
 */
function fakes(
  calls: Calls,
  {
    failures = 0,
    datums = [DATUM],
    offered = WALLET_UTXOS,
    failWith = () => SPENT,
  }: {
    failures?: number;
    datums?: CampaignDatum[];
    /** What the wallet's getUtxos offers; the indexer confirms WALLET_UTXOS. */
    offered?: UTxO[];
    /** The submission failure, given the last campaign UTxO's tx hash. */
    failWith?: (campaignTxHash: string) => unknown;
  } = {},
) {
  let reads = 0;
  let campaignTxHash = "";
  const wallet: CampaignWallet = {
    getUtxos: async () => offered,
    getChangeAddress: async () => SUBMITTER,
    signTx: async (tx, partial) => {
      calls.signed.push(tx);
      calls.partials.push(partial);
      return `signed:${tx}`;
    },
    submitTx: async (tx) => {
      calls.submitted.push(tx);
      if (calls.submitted.length <= failures) throw failWith(campaignTxHash);
      return resolveTxHash(tx.slice("signed:".length));
    },
  };
  const fetchAddressUtxos = async (address: string) => {
    // The indexer's view of the wallet: only its confirmed UTxOs.
    if (address === SUBMITTER) return WALLET_UTXOS;
    calls.fetched.push(address);
    const datum = datums[Math.min(reads, datums.length - 1)];
    const txHash = (0x40 + reads).toString(16).repeat(32);
    campaignTxHash = txHash;
    reads++;
    return [decoy(), campaignUtxo(txHash, datum)];
  };
  return { wallet, fetchAddressUtxos };
}

function input(
  f: ReturnType<typeof fakes>,
  calls: Calls,
  over: Partial<ClaimWithWalletInput> = {},
): ClaimWithWalletInput {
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
    chainTime: async () => NOW + DAY,
    params: PARAMS,
    network: NETWORK,
    nftName: NFT,
    campaign: CAMPAIGN,
    claimer: CLAIMER,
    onRetry: (retry) => calls.retries.push(retry),
    retryDelayMs: 0,
    walletSync: { sleep: async () => {} },
    ...over,
  };
}

describe("isContentionError", () => {
  it.each([
    SPENT,
    new Error("The transaction contains unknown UTxO references as inputs"),
    { code: 2, info: "UnknownOutputReference" },
    "All inputs are spent. Transaction has probably already been included",
  ])("recognises a spent campaign input: %s", (err) => {
    expect(isContentionError(err)).toBe(true);
  });

  it.each([
    new Error("user declined"),
    new Error("ValueNotConservedUTxO"),
    { code: 1, info: "Wallet could not send the tx." },
  ])("ignores other failures: %s", (err) => {
    expect(isContentionError(err)).toBe(false);
  });
});

describe.runIf(bundled)("lookupClaim", () => {
  it("reports an eligible claimer with its leaf and the on-chain schedule", async () => {
    const calls = newCalls();
    const result = await lookupClaim(input(fakes(calls), calls));
    expect(result).toMatchObject({
      status: "eligible",
      leaf: { index: 1, amount: 1000n },
      vestingStart: DATUM.vestingStart,
      vestingEnd: DATUM.vestingEnd,
      claimDeadline: DATUM.claimDeadline,
      rewardToken: REWARD,
    });
    expect(calls.fetched).toEqual([SCRIPT?.address]);
  });

  it("reports a wallet that is not in the campaign without reading the chain", async () => {
    const calls = newCalls();
    const result = await lookupClaim(
      input(fakes(calls), calls, { claimer: OUTSIDER }),
    );
    expect(result).toEqual({ status: "not-listed" });
    expect(calls.fetched).toEqual([]);
  });

  it("reports a leaf whose bit is set as claimed", async () => {
    const calls = newCalls();
    const result = await lookupClaim(
      input(fakes(calls, { datums: [claimedDatum(DATUM, 1)] }), calls),
    );
    expect(result).toMatchObject({ status: "claimed", leaf: { index: 1 } });
  });

  it("rejects a policy id that the platform parameters do not derive", async () => {
    const calls = newCalls();
    await expect(
      lookupClaim(input(fakes(calls), calls, { policyId: "ab".repeat(28) })),
    ).rejects.toMatchObject({ code: "wrong-campaign" });
  });

  it("rejects a campaign JSON whose root differs from the on-chain one", async () => {
    const calls = newCalls();
    const other = { ...DATUM, merkleRoot: "99".repeat(32) };
    await expect(
      lookupClaim(input(fakes(calls, { datums: [other] }), calls)),
    ).rejects.toThrow(
      "The campaign JSON does not match the on-chain campaign (different Merkle root)",
    );
  });
});

describe.runIf(bundled)("claimWithWallet", () => {
  it("builds the Claim, signs it once, submits it and returns the vesting output", async () => {
    const calls = newCalls();
    const result = await claimWithWallet(input(fakes(calls), calls));

    expect(calls.signed).toHaveLength(1);
    expect(calls.submitted).toEqual([`signed:${calls.signed[0]}`]);
    expect(result.txHash).toBe(resolveTxHash(calls.signed[0]));
    expect(result.amount).toBe(1000n);
    // The Claim spends the campaign script UTxO, which the wallet holds no
    // key for: a CIP-30 wallet refuses a full sign (ProofGeneration error).
    expect(calls.partials).toEqual([true]);
    expect(result.index).toBe(1);
    expect(result.vestingAddress).toBe(
      vestingAddress(VESTING_SCRIPT_HASH, NETWORK),
    );
    expect(result.vestingOutputIndex).toBeGreaterThanOrEqual(0);
    expect(result.vestingStart).toBe(DATUM.vestingStart);
    expect(result.vestingEnd).toBe(DATUM.vestingEnd);
    expect(result.retries).toBe(0);
    expect(calls.retries).toEqual([]);
  });

  it("says already claimed without signing when the bit is set", async () => {
    const calls = newCalls();
    const err = await claimWithWallet(
      input(fakes(calls, { datums: [claimedDatum(DATUM, 1)] }), calls),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ClaimError);
    expect(err.code).toBe("already-claimed");
    expect(err.message).toBe(
      "Already claimed: this wallet's allocation in the campaign has been claimed.",
    );
    expect(calls.signed).toEqual([]);
    expect(calls.submitted).toEqual([]);
  });

  it("says not in the campaign without signing or reading the chain", async () => {
    const calls = newCalls();
    const err = await claimWithWallet(
      input(fakes(calls), calls, { claimer: OUTSIDER }),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ClaimError);
    expect(err.code).toBe("not-listed");
    expect(err.message).toBe("This wallet is not in the campaign.");
    expect(calls).toMatchObject({ signed: [], submitted: [], fetched: [] });
  });

  it("re-reads the campaign UTxO and retries when it was spent meanwhile", async () => {
    const calls = newCalls();
    const result = await claimWithWallet(
      input(fakes(calls, { failures: 2 }), calls),
    );
    expect(calls.submitted).toHaveLength(3);
    expect(calls.signed).toHaveLength(3);
    // One read per attempt, each built on the freshly read UTxO.
    expect(calls.fetched).toHaveLength(3);
    expect(new Set(calls.signed).size).toBe(3);
    expect(calls.retries).toEqual([
      { retry: 1, maxRetries: CLAIM_MAX_RETRIES },
      { retry: 2, maxRetries: CLAIM_MAX_RETRIES },
    ]);
    expect(result.retries).toBe(2);
    expect(result.txHash).toBe(resolveTxHash(calls.signed[2]));
  });

  it("gives up with a clear error after CLAIM_MAX_RETRIES retries", async () => {
    expect(CLAIM_MAX_RETRIES).toBe(3);
    const calls = newCalls();
    const err = await claimWithWallet(
      input(fakes(calls, { failures: 99 }), calls),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ClaimError);
    expect(err.code).toBe("contention");
    expect(err.message).toBe(
      "The campaign is busy: other claims kept spending its UTxO, and 3 retries failed. Try again in a minute.",
    );
    // The first attempt plus 3 retries.
    expect(calls.submitted).toHaveLength(1 + CLAIM_MAX_RETRIES);
    expect(calls.retries.map((r) => r.retry)).toEqual([1, 2, 3]);
  });

  it("stops retrying with already claimed when the re-read shows the bit set", async () => {
    const calls = newCalls();
    const err = await claimWithWallet(
      input(
        fakes(calls, { failures: 1, datums: [DATUM, claimedDatum(DATUM, 1)] }),
        calls,
      ),
    ).catch((e) => e);
    expect(err.code).toBe("already-claimed");
    expect(calls.signed).toHaveLength(1);
    expect(calls.submitted).toHaveLength(1);
  });

  it("retries the node's real BadInputsUTxO when it names the campaign UTxO", async () => {
    const calls = newCalls();
    const result = await claimWithWallet(
      input(
        fakes(calls, { failures: 1, failWith: (hash) => badInputs(hash, 0) }),
        calls,
      ),
    );
    expect(calls.submitted).toHaveLength(2);
    expect(calls.retries).toEqual([
      { retry: 1, maxRetries: CLAIM_MAX_RETRIES },
    ]);
    expect(result.retries).toBe(1);
  });

  it("builds only on wallet UTxOs confirmed on chain, ignoring a spent one", async () => {
    const calls = newCalls();
    await claimWithWallet(
      input(
        fakes(calls, { offered: [STALE_WALLET_UTXO, ...WALLET_UTXOS] }),
        calls,
      ),
    );
    expect(calls.signed).toHaveLength(1);
    expect(calls.signed[0]).not.toContain("99".repeat(32));
    expect(calls.signed[0]).toContain("66".repeat(32));
  });

  it("says wallet-not-synced without signing when the wallet offers only phantom UTxOs", async () => {
    const calls = newCalls();
    const err = await claimWithWallet(
      input(fakes(calls, { offered: [STALE_WALLET_UTXO] }), calls),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(WalletSyncError);
    expect(err.code).toBe("wallet-not-synced");
    expect(calls.signed).toEqual([]);
    expect(calls.submitted).toEqual([]);
  });

  it("does not retry the node's BadInputsUTxO on a wallet input: stale-inputs", async () => {
    const calls = newCalls();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const raw = badInputs(`38341c${"ab".repeat(29)}`, 2);
    const err = await claimWithWallet(
      input(fakes(calls, { failures: 99, failWith: () => raw }), calls),
    ).catch((e) => e);
    warn.mockRestore();
    expect(err).toBeInstanceOf(WalletSyncError);
    expect(err.code).toBe("stale-inputs");
    expect(err.message).toBe(STALE_INPUTS_TEXT);
    expect(calls.submitted).toHaveLength(1);
    expect(calls.retries).toEqual([]);
  });

  it("does not retry other submission failures", async () => {
    const calls = newCalls();
    const f = fakes(calls);
    const wallet = {
      ...f.wallet,
      submitTx: async () => {
        throw new Error("ValueNotConservedUTxO");
      },
    };
    await expect(
      claimWithWallet(input({ ...f, wallet }, calls)),
    ).rejects.toThrow("ValueNotConservedUTxO");
    expect(calls.retries).toEqual([]);
    expect(calls.fetched).toHaveLength(1);
  });

  it("submits through the given submitter instead of the wallet", async () => {
    const calls = newCalls();
    const viaProvider: string[] = [];
    const result = await claimWithWallet(
      input(fakes(calls), calls, {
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
