// Preprod-only guards (UI policy: the off-chain core accepts any network).
//
// Preprod and preview share network id 0 and the `addr_test1` prefix, so an
// address or a wallet can only be told apart from mainnet, not from preview.

/** CIP-30 network id of every Cardano testnet, preprod included. */
export const TESTNET_NETWORK_ID = 0;

export interface LineIssue {
  /** 1-based CSV line; absent for issues that are not tied to a line. */
  line?: number;
  message: string;
}

/**
 * Why `address` cannot be used on preprod, or undefined when it can. Bech32
 * may be written all-caps, so the prefix check ignores case.
 */
export function addressNetworkError(address: string): string | undefined {
  const lower = address.toLowerCase();
  if (lower.startsWith("addr1") || lower.startsWith("stake1")) {
    return `${address} is a mainnet address; this app runs on preprod (addresses start with addr_test1)`;
  }
  return undefined;
}

/**
 * One issue per CSV line whose address (first cell) is a mainnet address.
 * Other address problems are left to the off-chain CSV parser. Lines are
 * split and numbered exactly like the core `parseCsv` (`\r?\n`, 1-based,
 * blank lines and the header counted), so both report the same line.
 */
export function csvNetworkIssues(text: string): LineIssue[] {
  const issues: LineIssue[] = [];
  text.split(/\r?\n/).forEach((raw, n) => {
    const message = addressNetworkError(raw.split(",")[0].trim());
    if (message) issues.push({ line: n + 1, message });
  });
  return issues;
}

/** Why a wallet on `networkId` cannot be used, or undefined when it can. */
export function walletNetworkError(networkId: number): string | undefined {
  if (networkId === TESTNET_NETWORK_ID) return undefined;
  return `Your wallet is on mainnet (network id ${networkId}). Switch it to preprod and connect again.`;
}
