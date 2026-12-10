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
    return { ok: false, error: `Could not connect ${name}: ${messageOf(err)}` };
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
