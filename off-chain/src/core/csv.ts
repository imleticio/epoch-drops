// Creator CSV parsing (spec "Beneficiary", issue #4). Pure: takes the CSV text,
// returns validated rows; no file or network access.
//
// Format: one `address,amount` row per beneficiary, an optional
// `address,amount` header, blank lines ignored. The row order is the leaf
// index order of the Merkle tree.
import { deserializeAddress } from "@meshsdk/core";

/** Maximum number of beneficiaries per campaign (512-byte bitmap, spec T12). */
export const MAX_ROWS = 4096;

/** Largest amount a leaf can commit to: `int_be(amount, 16)`. */
export const MAX_AMOUNT = (1n << 128n) - 1n;

export interface CsvRow {
  /** 1-based line number in the CSV text. */
  line: number;
  /** The bech32 address as written in the CSV (trimmed). */
  address: string;
  /** 28-byte payment key hash, lowercase hex: what the leaf commits to. */
  pkh: string;
  amount: bigint;
}

export interface CsvIssue {
  /** 1-based line number of the offending row. */
  line: number;
  message: string;
}

/** Thrown by `parseCsv`; lists every offending line, in order. */
export class CsvError extends Error {
  readonly issues: CsvIssue[];

  constructor(issues: CsvIssue[]) {
    super(issues.map((i) => `line ${i.line}: ${i.message}`).join("\n"));
    this.name = "CsvError";
    this.issues = issues;
  }
}

/**
 * The 28-byte payment key hash (hex) of a bech32 Shelley payment address.
 * Throws for script addresses and for anything that is not a payment address
 * (stake addresses, Byron addresses, malformed text).
 */
export function paymentKeyHash(address: string): string {
  if (!/^addr(_test)?1/.test(address)) {
    throw new Error(`not a payment address: ${JSON.stringify(address)}`);
  }
  let parts: ReturnType<typeof deserializeAddress>;
  try {
    parts = deserializeAddress(address);
  } catch {
    throw new Error(`not a payment address: ${JSON.stringify(address)}`);
  }
  if (parts.scriptHash) {
    throw new Error(
      `script address not allowed, the beneficiary must be a key: ${address}`,
    );
  }
  if (!/^[0-9a-f]{56}$/.test(parts.pubKeyHash)) {
    throw new Error(`not a payment address: ${JSON.stringify(address)}`);
  }
  return parts.pubKeyHash;
}

/** Parses a decimal amount; returns an error message when it is not a valid leaf amount. */
function parseAmount(text: string): bigint | string {
  if (!/^[+-]?\d+$/.test(text))
    return `amount ${JSON.stringify(text)} is not an integer`;
  const amount = BigInt(text);
  if (amount <= 0n) return `amount ${text} must be > 0`;
  if (amount > MAX_AMOUNT) return `amount ${text} does not fit in 16 bytes`;
  return amount;
}

const isHeader = (cells: string[]) =>
  cells.length === 2 &&
  cells[0].toLowerCase() === "address" &&
  cells[1].toLowerCase() === "amount";

/**
 * Parses the creator's `address,amount` CSV. Rejects script addresses,
 * duplicate beneficiaries (same payment key hash), amounts that are not
 * integers or are `<= 0`, and more than `MAX_ROWS` rows. Every offending line
 * is reported in the thrown `CsvError`.
 */
export function parseCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  const issues: CsvIssue[] = [];
  const firstLineOf = new Map<string, number>();
  let rowCount = 0;
  let headerAllowed = true;

  const lines = text.split(/\r?\n/);
  for (let n = 0; n < lines.length; n++) {
    const line = n + 1;
    if (lines[n].trim() === "") continue;
    const cells = lines[n].split(",").map((c) => c.trim());
    if (headerAllowed && isHeader(cells)) {
      headerAllowed = false;
      continue;
    }
    headerAllowed = false;

    rowCount++;
    if (rowCount > MAX_ROWS) {
      if (rowCount === MAX_ROWS + 1) {
        issues.push({ line, message: `more than ${MAX_ROWS} rows` });
      }
      continue;
    }
    if (cells.length !== 2) {
      issues.push({
        line,
        message: `expected 2 columns "address,amount", got ${cells.length}`,
      });
      continue;
    }

    const [address, amountText] = cells;
    let pkh: string;
    try {
      pkh = paymentKeyHash(address);
    } catch (err) {
      issues.push({ line, message: (err as Error).message });
      continue;
    }
    const amount = parseAmount(amountText);
    if (typeof amount === "string") {
      issues.push({ line, message: amount });
      continue;
    }
    const first = firstLineOf.get(pkh);
    if (first !== undefined) {
      issues.push({
        line,
        message: `duplicate beneficiary: same wallet (payment key) as line ${first}`,
      });
      continue;
    }
    firstLineOf.set(pkh, line);
    rows.push({ line, address, pkh, amount });
  }

  if (rowCount === 0) issues.push({ line: 1, message: "the CSV has no rows" });
  if (issues.length > 0) throw new CsvError(issues);
  return rows;
}
