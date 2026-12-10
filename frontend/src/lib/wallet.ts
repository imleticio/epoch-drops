// CIP-30 wallet helpers, kept free of React and of window so they are
// unit-tested: connect with the preprod guard, re-check the network later,
// and watch for wallets that inject window.cardano after first paint.
import { addressNetworkError, walletNetworkError } from "./network.js";

/** The part of a CIP-30 wallet (MeshJS BrowserWallet) the guards need. */
export interface NetworkAware {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
}

export interface Connected<W> {
  name: string;
  address: string;
  api: W;
}

export type ConnectResult<W> =
  | { ok: true; wallet: Connected<W> }
  | { ok: false; error: string };

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

/** Display form of a wallet id: "lace" -> "Lace". */
const displayName = (name: string) =>
  name ? name.charAt(0).toUpperCase() + name.slice(1) : "Wallet";

/**
 * The CIP-30 APIError code in `err`: either an object with a numeric `code`,
 * or JSON (`{"code":-3,...}`) embedded in an Error message, as MeshJS wraps
 * it ("[BrowserWallet] An error occurred during enable: {...}").
 */
export function cip30ErrorCode(err: unknown): number | undefined {
  if (err && typeof err === "object" && "code" in err) {
    const code = Number((err as { code: unknown }).code);
    if (Number.isInteger(code)) return code;
  }
  const match = /"code"\s*:\s*(-?\d+)/.exec(messageOf(err));
  return match ? Number(match[1]) : undefined;
}

/** A user-facing message for a failed CIP-30 enable of wallet `name`. */
export function connectErrorMessage(name: string, err: unknown): string {
  const w = displayName(name);
  switch (cip30ErrorCode(err)) {
    case -1:
      return `${w} rejected the connection request. Reload the page and try again.`;
    case -2:
      return `${w} hit an internal error. Unlock it and try again.`;
    case -3:
      return `${w} did not authorize this page. Open ${w}, unlock it and approve the connection.`;
    case -4:
      return `${w} account changed — reconnect.`;
    default:
      return `Could not connect ${w}. Check that it is unlocked and set to Preprod.`;
  }
}

const rawDetail = (err: unknown) => {
  if (err instanceof Error) return err.message;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
};

/** Enables wallet `name` and accepts it only when it is on a testnet. */
export async function connectWallet<W extends NetworkAware>(
  name: string,
  enable: (name: string) => Promise<W>,
): Promise<ConnectResult<W>> {
  try {
    const api = await enable(name);
    const address = await api.getChangeAddress();
    const problem =
      walletNetworkError(await api.getNetworkId()) ??
      addressNetworkError(address);
    return problem
      ? { ok: false, error: problem }
      : { ok: true, wallet: { name, address, api } };
  } catch (err) {
    console.warn(`Could not connect ${name}:`, rawDetail(err));
    return { ok: false, error: connectErrorMessage(name, err) };
  }
}

/**
 * Why an already connected wallet can no longer be used (switched to mainnet,
 * or stopped answering), or undefined. Call it on focus and before signing.
 */
export async function walletProblem(
  api: NetworkAware,
): Promise<string | undefined> {
  try {
    return (
      walletNetworkError(await api.getNetworkId()) ??
      addressNetworkError(await api.getChangeAddress())
    );
  } catch (err) {
    return `Lost the wallet connection: ${messageOf(err)}. Connect again.`;
  }
}

/** Re-read delays after mount: extensions may inject window.cardano late. */
export const WALLET_RETRY_DELAYS_MS = [250, 1000, 3000];

interface FocusTarget {
  addEventListener(type: "focus", listener: () => void): void;
  removeEventListener(type: "focus", listener: () => void): void;
}

/**
 * Reads the installed wallets now, again after each delay and on every window
 * focus, and reports the list whenever its ids change. Returns a cleanup.
 */
export function watchInstalledWallets<T extends { id: string }>(
  read: () => T[],
  onChange: (wallets: T[]) => void,
  {
    target,
    delays = WALLET_RETRY_DELAYS_MS,
  }: { target: FocusTarget; delays?: number[] },
): () => void {
  let lastIds: string | null = null;
  const refresh = () => {
    let wallets: T[];
    try {
      wallets = read();
    } catch {
      wallets = [];
    }
    const ids = wallets.map((w) => w.id).join("\n");
    if (ids === lastIds) return;
    lastIds = ids;
    onChange(wallets);
  };

  refresh();
  const timers = delays.map((ms) => setTimeout(refresh, ms));
  target.addEventListener("focus", refresh);
  return () => {
    for (const timer of timers) clearTimeout(timer);
    target.removeEventListener("focus", refresh);
  };
}
