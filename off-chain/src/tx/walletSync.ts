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

/** How patiently the indexer is asked (it can lag the wallet by a block). */
export interface WalletSyncOptions {
  /** Indexer reads before giving up on an all-unconfirmed wallet; 4 by default. */
  attempts?: number;
  /** Wait between reads, ms; WALLET_SYNC_DELAY_MS by default. */
  delayMs?: number;
  /** Per-request timeout, ms (a timeout is an indexer failure); 8 s by default. */
  timeoutMs?: number;
  /** Waits `ms`; injectable so tests run instantly. */
  sleep?: (ms: number) => Promise<void>;
}

export const WALLET_SYNC_ATTEMPTS = 4;
export const WALLET_SYNC_DELAY_MS = 5_000;
export const WALLET_SYNC_TIMEOUT_MS = 8_000;

export interface ConfirmedWalletUtxosInput extends WalletSyncOptions {
  wallet: SyncedWallet;
  /** UTxOs at an address from the indexer; without it nothing is checked. */
  fetchAddressUtxos?: (address: string) => Promise<UTxO[]>;
  /** The wallet's change address, always checked. */
  changeAddress: string;
}

const refOf = (u: { txHash: string; outputIndex: number }) =>
  `${u.txHash}#${u.outputIndex}`;

const realSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** `promise`, or a rejection after `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`The indexer did not answer within ${ms} ms`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * The wallet's UTxOs that the indexer reports on chain at the change address
 * or a used address. The indexer can lag the wallet right after a tx: when
 * it confirms none of the wallet's UTxOs it is read again, up to `attempts`
 * reads `delayMs` apart; when it confirms only some, it is read once more.
 * Throws WalletSyncError("wallet-not-synced") when the wallet offers UTxOs
 * but none is confirmed after that. When the indexer cannot be read (error
 * or timeout), the wallet's own list is returned (a degraded check never
 * blocks). Addresses are read one at a time.
 */
export async function confirmedWalletUtxos(
  input: ConfirmedWalletUtxosInput,
): Promise<UTxO[]> {
  const { wallet, fetchAddressUtxos } = input;
  const attempts = Math.max(1, input.attempts ?? WALLET_SYNC_ATTEMPTS);
  const delayMs = input.delayMs ?? WALLET_SYNC_DELAY_MS;
  const timeoutMs = input.timeoutMs ?? WALLET_SYNC_TIMEOUT_MS;
  const sleep = input.sleep ?? realSleep;
  const offered = await wallet.getUtxos();
  if (fetchAddressUtxos === undefined || offered.length === 0) return offered;

  let used: string[] = [];
  try {
    used = (await wallet.getUsedAddresses?.()) ?? [];
  } catch {
    // Optional: check the change address only.
  }
  const addresses = [...new Set([input.changeAddress, ...used])];

  /** The offered UTxOs the indexer confirms now; null when it fails. */
  const readConfirmed = async (): Promise<UTxO[] | null> => {
    const confirmed = new Set<string>();
    try {
      for (const address of addresses) {
        const utxos = await withTimeout(fetchAddressUtxos(address), timeoutMs);
        for (const u of utxos) confirmed.add(refOf(u.input));
      }
    } catch (err) {
      console.warn(
        "Could not confirm the wallet's UTxOs with the indexer; using the wallet's list.",
        err,
      );
      return null;
    }
    return offered.filter((u) => confirmed.has(refOf(u.input)));
  };

  let kept = await readConfirmed();
  if (kept === null) return offered;
  // Nothing confirmed yet: the indexer may not have the last tx.
  for (let read = 1; kept.length === 0 && read < attempts; read++) {
    await sleep(delayMs);
    kept = await readConfirmed();
    if (kept === null) return offered;
  }
  // Some confirmed: give fresh change one chance to appear.
  if (kept.length > 0 && kept.length < offered.length && attempts > 1) {
    await sleep(delayMs);
    const again = await readConfirmed();
    if (again === null) return offered;
    if (again.length > 0) kept = again;
  }
  const result = kept;
  if (result.length < offered.length) {
    console.warn(
      "Ignoring wallet UTxOs not confirmed on chain (spent, or from a rejected tx):",
      offered.filter((u) => !result.includes(u)).map((u) => refOf(u.input)),
    );
  }
  if (result.length === 0) throw new WalletSyncError("wallet-not-synced");
  return result;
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
