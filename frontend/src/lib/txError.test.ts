import { ClaimError, CloseError, WalletSyncError } from "epoch-drops-off-chain";
import { afterEach, describe, expect, it, vi } from "vitest";

import { claimErrorText } from "./claim.js";
import { closeErrorText } from "./close.js";
import { createErrorText } from "./create.js";
import { txErrorText } from "./txError.js";
import { withdrawErrorText } from "./vesting.js";

const STALE =
  "Your wallet is still catching up with the chain (it offered funds that are already spent). Wait until Lace shows your last transaction as confirmed, reload the page and try again.";
const NOT_SYNCED =
  "Your wallet is still catching up with the chain (none of the funds it offers are confirmed on chain yet). Wait until Lace shows your last transaction as confirmed, reload the page and try again.";

/** The real preprod node rejection (trimmed), as a provider reports it. */
const NODE_BAD_INPUTS = new Error(
  `Transaction submit failed: {"contents":{"era":"ShelleyBasedEraConway","error":["ConwayUtxowFailure (UtxoFailure (BadInputsUTxO (NonEmptySet (fromList [TxIn (TxId {unTxId = SafeHash \\"38341c${"ab".repeat(29)}\\"}) (TxIx {unTxIx = 2})]))))","ConwayUtxowFailure (UtxoFailure (InsufficientCollateral (DeltaCoin 0) (Coin 500000)))"],"kind":"ShelleyTxValidationError"}}`,
);
const NODE_OTHER = new Error(
  `Transaction submit failed: {"contents":{"era":"ShelleyBasedEraConway","error":["ConwayUtxowFailure (UtxoFailure (ValueNotConservedUTxO (Mismatch {mismatchSupplied = MaryValue (Coin 0) (MultiAsset (fromList [])), mismatchRequired = MaryValue (Coin 9000000) (MultiAsset (fromList []))})))"],"kind":"ShelleyTxValidationError"}}`,
);

// Each screen's error text and how it shows an ordinary failure ("boom").
const texts = [
  ["Claim", claimErrorText, "Claim failed: boom"],
  ["Close", closeErrorText, "Close failed: boom"],
  ["Create", createErrorText, "boom"],
  ["Withdrawal", withdrawErrorText, "Withdrawal failed: boom"],
] as const;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("txErrorText", () => {
  it("shows the stale-inputs text for a WalletSyncError", () => {
    expect(txErrorText(new WalletSyncError("stale-inputs"), "Claim")).toBe(
      STALE,
    );
  });

  it("shows the wallet-not-synced text for a WalletSyncError", () => {
    expect(txErrorText(new WalletSyncError("wallet-not-synced"), "Claim")).toBe(
      NOT_SYNCED,
    );
  });

  it("maps a raw BadInputsUTxO to the stale text, logging the raw error", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(txErrorText(NODE_BAD_INPUTS, "Close")).toBe(STALE);
    expect(warn).toHaveBeenCalledWith(expect.any(String), NODE_BAD_INPUTS);
  });

  it("never shows another raw node rejection, logging it instead", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const text = txErrorText(NODE_OTHER, "Close");
    expect(text).toBe(
      "Close failed: the network rejected the transaction. Reload the page and try again.",
    );
    expect(text).not.toContain("ConwayUtxowFailure");
    expect(warn).toHaveBeenCalledWith(expect.any(String), NODE_OTHER);
  });

  it("is null for an ordinary failure", () => {
    expect(txErrorText(new Error("user declined"), "Claim")).toBeNull();
  });
});

describe.each(texts)("%s error text", (action, errorText, ordinary) => {
  it("maps stale-inputs to the friendly text", () => {
    expect(errorText(new WalletSyncError("stale-inputs"))).toBe(STALE);
  });

  it("maps wallet-not-synced to the friendly text", () => {
    expect(errorText(new WalletSyncError("wallet-not-synced"))).toBe(
      NOT_SYNCED,
    );
  });

  it("never renders the raw node error", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(errorText(NODE_BAD_INPUTS)).toBe(STALE);
    expect(errorText(NODE_OTHER)).toBe(
      `${action} failed: the network rejected the transaction. Reload the page and try again.`,
    );
  });

  it("shows an ordinary failure as before", () => {
    expect(errorText(new Error("boom"))).toBe(ordinary);
  });

  it("serialises a CIP-30 error object instead of [object Object]", () => {
    const text = errorText({ code: -2, info: "User declined" });
    expect(text).toBe(
      ordinary.replace("boom", '{"code":-2,"info":"User declined"}'),
    );
    expect(text).not.toContain("[object Object]");
  });
});

describe("typed use-case errors stay as they are", () => {
  it("keeps ClaimError and CloseError messages", () => {
    expect(
      claimErrorText(new ClaimError("not-listed", "Not in the campaign.")),
    ).toBe("Not in the campaign.");
    expect(closeErrorText(new CloseError("not-owner", "Only the owner."))).toBe(
      "Only the owner.",
    );
  });
});
