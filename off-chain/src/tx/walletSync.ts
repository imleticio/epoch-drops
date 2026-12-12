// Guard the wallet use cases against a CIP-30 wallet that lags the chain.
// Right after a few chained transactions a wallet (seen with Lace on preprod)
// can offer UTxOs that are already spent on chain, or the change of a tx the
// node rejected (a phantom). Building on them fails at the node with
// BadInputsUTxO. So, before building, keep only the wallet UTxOs the indexer
// confirms at the wallet's addresses; and turn a node rejection for spent
// inputs into a typed error with a message the user can act on.
// Browser-safe: the chain is reached only through the injected fetcher.
import type { ISubmitter, UTxO } from "@meshsdk/core";

export type WalletSyncErrorCode = "wallet-not-synced" | "stale-inputs";

/** Shown when the node rejects a tx because the wallet offered spent funds. */
export const STALE_INPUTS_TEXT =
  "Your wallet is still catching up with the chain (it offered funds that are already spent). Wait until Lace shows your last transaction as confirmed, reload the page and try again.";

/** Shown when none of the UTxOs the wallet offers is confirmed on chain. */
export const WALLET_NOT_SYNCED_TEXT =
  "Your wallet is still catching up with the chain (none of the funds it offers are confirmed on chain yet). Wait until Lace shows your last transaction as confirmed, reload the page and try again.";

/** The wallet's view of its funds is behind the chain. */
export class WalletSyncError extends Error {
  constructor(readonly code: WalletSyncErrorCode) {
    super(code === "stale-inputs" ? STALE_INPUTS_TEXT : WALLET_NOT_SYNCED_TEXT);
    this.name = "WalletSyncError";
  }
}

/** Any thrown value as text (CIP-30 wallets throw `{ code, info }` objects). */
export const errorText = (err: unknown): string => {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
};

/** The wallet calls the check needs (MeshJS BrowserWallet has them all). */
export interface SyncedWallet {
  getUtxos(): Promise<UTxO[]>;
  /** CIP-30 used addresses, bech32; optional. */
  getUsedAddresses?(): Promise<string[]>;
}

export interface ConfirmedWalletUtxosInput {
  wallet: SyncedWallet;
  /** UTxOs at an address from the indexer; without it nothing is checked. */
  fetchAddressUtxos?: (address: string) => Promise<UTxO[]>;
  /** The wallet's change address, always checked. */
  changeAddress: string;
}

const refOf = (u: { txHash: string; outputIndex: number }) =>
  `${u.txHash}#${u.outputIndex}`;

/**
 * The wallet's UTxOs that the indexer reports on chain at the change address
 * or a used address. Throws WalletSyncError("wallet-not-synced") when the
 * wallet offers UTxOs but none is confirmed. When the indexer cannot be read,
 * the wallet's own list is returned (a degraded check never blocks).
 */
export async function confirmedWalletUtxos(
  input: ConfirmedWalletUtxosInput,
): Promise<UTxO[]> {
  const { wallet, fetchAddressUtxos } = input;
  const offered = await wallet.getUtxos();
  if (fetchAddressUtxos === undefined || offered.length === 0) return offered;

  let used: string[] = [];
  try {
    used = (await wallet.getUsedAddresses?.()) ?? [];
  } catch {
    // Optional: check the change address only.
  }
  const addresses = [...new Set([input.changeAddress, ...used])];
  let onChain: UTxO[][];
  try {
    onChain = await Promise.all(addresses.map((a) => fetchAddressUtxos(a)));
  } catch (err) {
    console.warn(
      "Could not confirm the wallet's UTxOs with the indexer; using the wallet's list.",
      err,
    );
    return offered;
  }
  const confirmed = new Set(onChain.flat().map((u) => refOf(u.input)));
  const kept = offered.filter((u) => confirmed.has(refOf(u.input)));
  if (kept.length < offered.length) {
    console.warn(
      "Ignoring wallet UTxOs not confirmed on chain (spent, or from a rejected tx):",
      offered.filter((u) => !kept.includes(u)).map((u) => refOf(u.input)),
    );
  }
  if (kept.length === 0) throw new WalletSyncError("wallet-not-synced");
  return kept;
}

/**
 * Whether a submission failed because an input is spent or unknown: the
 * ledger's BadInputsUTxO, a provider's "inputs are spent", or the
 * evaluator's TranslationLogicMissingInput.
 */
export function isStaleInputsError(err: unknown): boolean {
  return /BadInputsUTxO|inputs? (are|is) spent|TranslationLogicMissingInput/i.test(
    errorText(err),
  );
}

/** The inputs (`txHash#index`) a node rejection names, as the ledger prints them. */
export function spentInputRefs(err: unknown): string[] {
  const re =
    /SafeHash\s*\\*"([0-9a-fA-F]{64})\\*"\s*\}\s*\)\s*\(\s*TxIx\s*\{\s*unTxIx\s*=\s*(\d+)/g;
  const refs = [...errorText(err).matchAll(re)].map(
    (m) => `${m[1].toLowerCase()}#${Number(m[2])}`,
  );
  return [...new Set(refs)];
}

/** Log the raw node rejection (never shown to the user) and type it. */
export function staleInputsError(raw: unknown): WalletSyncError {
  console.warn("The node rejected the transaction's inputs:", raw);
  return new WalletSyncError("stale-inputs");
}

/**
 * Submit `signed`; a rejection for spent inputs becomes
 * WalletSyncError("stale-inputs"), anything else is rethrown as is.
 */
export async function submitSigned(
  submitter: ISubmitter,
  signed: string,
): Promise<string> {
  try {
    return await submitter.submitTx(signed);
  } catch (err) {
    if (isStaleInputsError(err)) throw staleInputsError(err);
    throw err;
  }
}
