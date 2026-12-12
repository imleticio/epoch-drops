// Transaction failures as shown to the user. A wallet that lags the chain
// (stale or phantom UTxOs) gets the off-chain WalletSyncError's friendly
// text; a raw node rejection (multi-KB ledger dump) is never rendered: it is
// logged with console.warn and replaced by a short message.
import { isStaleInputsError, WalletSyncError } from "epoch-drops-off-chain";

/** Any thrown value as text (CIP-30 wallets throw `{ code, info }` objects). */
export const messageOf = (err: unknown): string => {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
};

/** A node/ledger rejection, as the node or a provider reports it. */
const NODE_ERROR =
  /ConwayUtxo|ShelleyTxValidationError|TxValidationError|UtxoFailure|ApplyTxErr|TxSubmitFail|Transaction submit failed/;

/** Anything this long is a dump, not a message for a person. */
const MAX_SHOWN_LENGTH = 400;

/**
 * The text for a failed `action` ("Claim", "Close", …) when the error is a
 * wallet sync problem or a raw node rejection; null for any other error.
 */
export function txErrorText(err: unknown, action: string): string | null {
  if (err instanceof WalletSyncError) return err.message;
  const text = messageOf(err);
  if (isStaleInputsError(err)) {
    console.warn(`${action}: the node rejected the transaction's inputs:`, err);
    return new WalletSyncError("stale-inputs").message;
  }
  if (NODE_ERROR.test(text) || text.length > MAX_SHOWN_LENGTH) {
    console.warn(`${action}: the node rejected the transaction:`, err);
    return `${action} failed: the network rejected the transaction. Reload the page and try again.`;
  }
  return null;
}

/** A failed `action` as shown to the user: friendly text, else prefixed. */
export function failureText(err: unknown, action: string): string {
  return txErrorText(err, action) ?? `${action} failed: ${messageOf(err)}`;
}
