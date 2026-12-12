import { pubKeyAddress, serializeAddressObj, type UTxO } from "@meshsdk/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  confirmedWalletUtxos,
  isStaleInputsError,
  STALE_INPUTS_TEXT,
  spentInputRefs,
  submitSigned,
  WALLET_NOT_SYNCED_TEXT,
  WalletSyncError,
} from "./walletSync.js";

// Offline: a fake CIP-30 wallet that offers stale (already spent) or phantom
// (from a rejected tx) UTxOs, and a fake indexer reporting what is on chain.

const addr = (pkh: string) => serializeAddressObj(pubKeyAddress(pkh), 0);
const CHANGE = addr("c1".repeat(28));
const USED = addr("c2".repeat(28));

const utxo = (txHash: string, outputIndex: number, address = CHANGE): UTxO => ({
  input: { txHash, outputIndex },
  output: { address, amount: [{ unit: "lovelace", quantity: "9000000" }] },
});

const noWait = async () => {};

const CONFIRMED = utxo("11".repeat(32), 0);
const SPENT = utxo("22".repeat(32), 1);
const PHANTOM = utxo("33".repeat(32), 2);
const AT_USED = utxo("44".repeat(32), 0, USED);

/** The real preprod node rejection, trimmed (the incident's BadInputsUTxO). */
const BAD_INPUTS_TEXT = `Transaction submit failed: {"contents":{"contents":{"contents":{"era":"ShelleyBasedEraConway","error":["ConwayUtxowFailure (UtxoFailure (BadInputsUTxO (NonEmptySet (fromList [TxIn (TxId {unTxId = SafeHash \\"38341c${"ab".repeat(29)}\\"}) (TxIx {unTxIx = 2})]))))","ConwayUtxowFailure (UtxoFailure (ValueNotConservedUTxO (Mismatch {mismatchSupplied = MaryValue (Coin 0) (MultiAsset (fromList [])), mismatchRequired = MaryValue (Coin 9000000) (MultiAsset (fromList []))})))","ConwayUtxowFailure (UtxoFailure (InsufficientCollateral (DeltaCoin 0) (Coin 500000)))"],"kind":"ShelleyTxValidationError"},"tag":"TxValidationErrorInCardanoMode"},"tag":"TxCmdTxSubmitValidationError"},"tag":"TxSubmitFail"}`;

const wallet = (utxos: UTxO[], used?: string[]) => ({
  getUtxos: async () => utxos,
  getChangeAddress: async () => CHANGE,
  ...(used ? { getUsedAddresses: async () => used } : {}),
});

const indexer = (onChain: Record<string, UTxO[]>, fetched: string[] = []) => {
  return async (address: string) => {
    fetched.push(address);
    return onChain[address] ?? [];
  };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("confirmedWalletUtxos", () => {
  it("keeps only the wallet UTxOs the indexer confirms on chain", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await confirmedWalletUtxos({
      wallet: wallet([SPENT, CONFIRMED]),
      fetchAddressUtxos: indexer({ [CHANGE]: [CONFIRMED] }),
      changeAddress: CHANGE,
      sleep: noWait,
    });
    expect(result).toEqual([CONFIRMED]);
  });

  it("also reads the wallet's used addresses, each once", async () => {
    const fetched: string[] = [];
    const result = await confirmedWalletUtxos({
      wallet: wallet([CONFIRMED, AT_USED], [USED, CHANGE, USED]),
      fetchAddressUtxos: indexer(
        { [CHANGE]: [CONFIRMED], [USED]: [AT_USED] },
        fetched,
      ),
      changeAddress: CHANGE,
    });
    expect(result).toEqual([CONFIRMED, AT_USED]);
    expect(fetched.sort()).toEqual([CHANGE, USED].sort());
  });

  it("throws wallet-not-synced when the wallet offers only phantom UTxOs", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = await confirmedWalletUtxos({
      wallet: wallet([PHANTOM, SPENT]),
      fetchAddressUtxos: indexer({ [CHANGE]: [CONFIRMED] }),
      changeAddress: CHANGE,
      sleep: noWait,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(WalletSyncError);
    expect(err.code).toBe("wallet-not-synced");
    expect(err.message).toBe(WALLET_NOT_SYNCED_TEXT);
  });

  it("falls back to the wallet's list when the indexer fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await confirmedWalletUtxos({
      wallet: wallet([PHANTOM, CONFIRMED]),
      fetchAddressUtxos: async () => {
        throw new Error("HTTP 503");
      },
      changeAddress: CHANGE,
    });
    expect(result).toEqual([PHANTOM, CONFIRMED]);
    expect(warn).toHaveBeenCalled();
  });

  it("uses only the change address when getUsedAddresses fails", async () => {
    const fetched: string[] = [];
    const result = await confirmedWalletUtxos({
      wallet: {
        ...wallet([CONFIRMED]),
        getUsedAddresses: async () => {
          throw new Error("not supported");
        },
      },
      fetchAddressUtxos: indexer({ [CHANGE]: [CONFIRMED] }, fetched),
      changeAddress: CHANGE,
    });
    expect(result).toEqual([CONFIRMED]);
    expect(fetched).toEqual([CHANGE]);
  });

  it("returns the wallet's list unchecked without an indexer", async () => {
    const result = await confirmedWalletUtxos({
      wallet: wallet([PHANTOM]),
      changeAddress: CHANGE,
    });
    expect(result).toEqual([PHANTOM]);
  });

  it("returns an empty wallet as is (no funds is not a sync problem)", async () => {
    const result = await confirmedWalletUtxos({
      wallet: wallet([]),
      fetchAddressUtxos: indexer({}),
      changeAddress: CHANGE,
    });
    expect(result).toEqual([]);
  });
});

describe("confirmedWalletUtxos with a lagging or slow indexer", () => {
  /** An indexer whose n-th read of CHANGE serves `reads[n]` (the last repeats). */
  const lagging = (reads: UTxO[][]) => {
    let n = 0;
    const fetch = async (address: string) => {
      if (address !== CHANGE) return [];
      return reads[Math.min(n++, reads.length - 1)];
    };
    return { fetch, reads: () => n };
  };

  it("re-reads the indexer until it confirms a UTxO, instead of failing", async () => {
    const waits: number[] = [];
    const idx = lagging([[], [], [CONFIRMED]]);
    const result = await confirmedWalletUtxos({
      wallet: wallet([CONFIRMED]),
      fetchAddressUtxos: idx.fetch,
      changeAddress: CHANGE,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    expect(result).toEqual([CONFIRMED]);
    expect(idx.reads()).toBe(3);
    expect(waits).toEqual([5_000, 5_000]);
  });

  it("throws wallet-not-synced only after 4 reads, 5 s apart, confirm nothing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const waits: number[] = [];
    const idx = lagging([[]]);
    const err = await confirmedWalletUtxos({
      wallet: wallet([PHANTOM]),
      fetchAddressUtxos: idx.fetch,
      changeAddress: CHANGE,
      sleep: async (ms) => {
        waits.push(ms);
      },
    }).catch((e) => e);
    expect(err).toBeInstanceOf(WalletSyncError);
    expect(err.code).toBe("wallet-not-synced");
    expect(idx.reads()).toBe(4);
    expect(waits).toEqual([5_000, 5_000, 5_000]);
  });

  it("takes the number of reads and the wait as options", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const waits: number[] = [];
    const idx = lagging([[]]);
    await confirmedWalletUtxos({
      wallet: wallet([PHANTOM]),
      fetchAddressUtxos: idx.fetch,
      changeAddress: CHANGE,
      attempts: 2,
      delayMs: 10,
      sleep: async (ms) => {
        waits.push(ms);
      },
    }).catch(() => {});
    expect(idx.reads()).toBe(2);
    expect(waits).toEqual([10]);
  });

  it("re-reads once when only some UTxOs are confirmed, picking up fresh change", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const FRESH = utxo("55".repeat(32), 1);
    const idx = lagging([[CONFIRMED], [CONFIRMED, FRESH]]);
    const result = await confirmedWalletUtxos({
      wallet: wallet([CONFIRMED, FRESH, SPENT]),
      fetchAddressUtxos: idx.fetch,
      changeAddress: CHANGE,
      sleep: noWait,
    });
    expect(result).toEqual([CONFIRMED, FRESH]);
    // Once: SPENT stays unconfirmed, and is not waited for again.
    expect(idx.reads()).toBe(2);
  });

  it("falls back to the wallet's list when a re-read fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let n = 0;
    const result = await confirmedWalletUtxos({
      wallet: wallet([PHANTOM]),
      fetchAddressUtxos: async () => {
        if (n++ === 0) return [];
        throw new Error("HTTP 503");
      },
      changeAddress: CHANGE,
      sleep: noWait,
    });
    expect(result).toEqual([PHANTOM]);
  });

  it("times out a hanging indexer read and falls back to the wallet's list", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await confirmedWalletUtxos({
      wallet: wallet([PHANTOM, CONFIRMED]),
      fetchAddressUtxos: () => new Promise<UTxO[]>(() => {}),
      changeAddress: CHANGE,
      timeoutMs: 20,
      sleep: noWait,
    });
    expect(result).toEqual([PHANTOM, CONFIRMED]);
    expect(warn).toHaveBeenCalled();
  });

  it("reads one address at a time", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const result = await confirmedWalletUtxos({
      wallet: wallet([CONFIRMED, AT_USED], [USED, addr("c3".repeat(28))]),
      fetchAddressUtxos: async (address) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight--;
        return address === CHANGE
          ? [CONFIRMED]
          : address === USED
            ? [AT_USED]
            : [];
      },
      changeAddress: CHANGE,
    });
    expect(result).toEqual([CONFIRMED, AT_USED]);
    expect(maxInFlight).toBe(1);
  });
});

describe("isStaleInputsError / spentInputRefs", () => {
  it("recognises the node's BadInputsUTxO and its spent input", () => {
    expect(isStaleInputsError(new Error(BAD_INPUTS_TEXT))).toBe(true);
    expect(spentInputRefs(new Error(BAD_INPUTS_TEXT))).toEqual([
      `38341c${"ab".repeat(29)}#2`,
    ]);
  });

  it("recognises 'inputs are spent' and TranslationLogicMissingInput", () => {
    expect(isStaleInputsError("All inputs are spent.")).toBe(true);
    expect(
      isStaleInputsError({
        code: -2,
        info: "TranslationLogicMissingInput (TxIn ...)",
      }),
    ).toBe(true);
  });

  it("does not take other failures for stale inputs", () => {
    expect(isStaleInputsError(new Error("ValueNotConservedUTxO"))).toBe(false);
    expect(isStaleInputsError(new Error("user declined"))).toBe(false);
    expect(spentInputRefs(new Error("user declined"))).toEqual([]);
  });
});

describe("submitSigned", () => {
  it("turns the node's BadInputsUTxO into stale-inputs and logs the raw error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const raw = new Error(BAD_INPUTS_TEXT);
    const err = await submitSigned(
      {
        submitTx: async () => {
          throw raw;
        },
      },
      "signed",
    ).catch((e) => e);
    expect(err).toBeInstanceOf(WalletSyncError);
    expect(err.code).toBe("stale-inputs");
    expect(err.message).toBe(
      "Your wallet is still catching up with the chain (it offered funds that are already spent). Wait until Lace shows your last transaction as confirmed, reload the page and try again.",
    );
    expect(err.message).toBe(STALE_INPUTS_TEXT);
    expect(warn).toHaveBeenCalledWith(expect.any(String), raw);
  });

  it("rethrows other submission failures unchanged", async () => {
    const raw = new Error("ValueNotConservedUTxO");
    await expect(
      submitSigned(
        {
          submitTx: async () => {
            throw raw;
          },
        },
        "signed",
      ),
    ).rejects.toBe(raw);
  });

  it("returns the tx hash on success", async () => {
    await expect(
      submitSigned({ submitTx: async (tx) => `hash:${tx}` }, "signed"),
    ).resolves.toBe("hash:signed");
  });
});
