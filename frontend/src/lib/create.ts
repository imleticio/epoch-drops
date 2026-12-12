// The "Create campaign" form, kept free of React so it is unit-tested:
// default schedule, date-time inputs, the wallet's reward-token choices, the
// fee preview and every check made before asking the wallet to sign. The fee
// rule itself comes from the off-chain core.
import type { UTxO } from "@meshsdk/core";
import {
  addressToData,
  CAMPAIGN_FEE_BPS,
  campaignFee,
} from "epoch-drops-off-chain";

import { txErrorText } from "./txError.js";

export const DAY_MS = 86_400_000;
/** Default vesting length: 30 days. */
export const VESTING_DEFAULT_MS = 30 * DAY_MS;
/** Default claim window after the vesting end: 7 days. */
export const CLAIM_WINDOW_MS = 7 * DAY_MS;

export interface Schedule {
  /** POSIX ms. */
  vestingStart: number;
  vestingEnd: number;
  claimDeadline: number;
}

/** Start now, end 30 days later, close claims 7 days after the end. */
export function defaultSchedule(now: number): Schedule {
  const vestingEnd = now + VESTING_DEFAULT_MS;
  return {
    vestingStart: now,
    vestingEnd,
    claimDeadline: vestingEnd + CLAIM_WINDOW_MS,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `ms` as an `<input type="datetime-local">` value (local time, minutes). */
export function toDateTimeLocal(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A datetime-local value as POSIX ms; NaN when empty or malformed. */
export function fromDateTimeLocal(text: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(text);
  if (!m) return Number.NaN;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}

/** A native asset the wallet holds, offered as the reward token. */
export interface RewardTokenOption {
  unit: string;
  policyId: string;
  assetName: string;
  quantity: bigint;
  label: string;
}

/** An asset name as text when it is printable ASCII, else hex. */
export function assetLabel(assetName: string): string {
  if (assetName === "") return "(no name)";
  const bytes = assetName.match(/../g) ?? [];
  const codes = bytes.map((b) => Number.parseInt(b, 16));
  return codes.every((c) => c >= 0x20 && c < 0x7f)
    ? String.fromCharCode(...codes)
    : assetName;
}

/** Every native asset (not ADA) across `utxos`, summed, sorted by label. */
export function walletTokens(utxos: readonly UTxO[]): RewardTokenOption[] {
  const totals = new Map<string, bigint>();
  for (const u of utxos) {
    for (const { unit, quantity } of u.output.amount) {
      if (unit === "lovelace") continue;
      totals.set(unit, (totals.get(unit) ?? 0n) + BigInt(quantity));
    }
  }
  return [...totals]
    .map(([unit, quantity]) => {
      const policyId = unit.slice(0, 56);
      const assetName = unit.slice(56);
      return {
        unit,
        policyId,
        assetName,
        quantity,
        label: `${assetLabel(assetName)} · ${policyId.slice(0, 8)}…`,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

const fmt = (n: bigint) => n.toLocaleString("en-US");

/** The platform fee and what the wallet must hold for a campaign `total`. */
export function feePreview(total: bigint): {
  fee: bigint;
  locked: bigint;
  needed: bigint;
} {
  const fee = campaignFee(total, CAMPAIGN_FEE_BPS);
  return { fee, locked: total, needed: total + fee };
}

/** "0.5% fee: X tokens to the platform, total locked Y". */
export function feePreviewText(total: bigint): string {
  const { fee, locked } = feePreview(total);
  return `${CAMPAIGN_FEE_BPS / 100}% fee: ${fmt(fee)} tokens to the platform, total locked ${fmt(locked)}`;
}

export interface CreateForm extends Schedule {
  /** Campaign total (sum of the CSV amounts). */
  total: bigint;
  token: RewardTokenOption | null;
  /** POSIX ms. */
  now: number;
}

/** Every reason the form cannot be submitted yet; empty when it can. */
export function validateCreateForm(form: CreateForm): string[] {
  const errors: string[] = [];
  if (form.token === null) errors.push("Choose the reward token.");

  const dates: [number, string][] = [
    [form.vestingStart, "Set the vesting start."],
    [form.vestingEnd, "Set the vesting end."],
    [form.claimDeadline, "Set the claim deadline."],
  ];
  const missing = dates.filter(([ms]) => !Number.isFinite(ms));
  errors.push(...missing.map(([, message]) => message));
  if (missing.length === 0) {
    if (!(form.vestingStart < form.vestingEnd)) {
      errors.push("Vesting start must be before vesting end.");
    }
    if (!(form.claimDeadline > form.vestingEnd)) {
      errors.push("Claim deadline must be after vesting end.");
    } else if (!(form.claimDeadline > form.now)) {
      errors.push("Claim deadline must be in the future.");
    }
  }

  if (form.token !== null) {
    const { fee, needed } = feePreview(form.total);
    if (form.token.quantity < needed) {
      errors.push(
        `Your wallet holds ${fmt(form.token.quantity)} ${assetLabel(form.token.assetName)}; the campaign needs total + fee = ${fmt(form.total)} + ${fmt(fee)} = ${fmt(needed)}.`,
      );
    }
  }
  return errors;
}

export type PlatformAddress =
  | { ok: true; address: string }
  | { ok: false; error: string };

/**
 * The PLATFORM_ADDRESS env value, accepted only as a preprod address.
 * `feature` names what is disabled without it.
 */
export function resolvePlatformAddress(
  raw?: string,
  feature = "Create campaign",
): PlatformAddress {
  const address = raw?.trim() ?? "";
  if (address === "") {
    return {
      ok: false,
      error: `${feature} is disabled: PLATFORM_ADDRESS is not set. Add the platform's preprod address (addr_test1…) to .env.`,
    };
  }
  let valid = address.startsWith("addr_test1");
  if (valid) {
    try {
      addressToData(address);
    } catch {
      valid = false;
    }
  }
  return valid
    ? { ok: true, address }
    : {
        ok: false,
        error: `${feature} is disabled: PLATFORM_ADDRESS "${address}" is not a preprod address (addr_test1…).`,
      };
}

/**
 * A failed Create as shown to the user: the friendly text for a wallet sync
 * problem or a node rejection (never the raw node error), else the message.
 */
export function createErrorText(err: unknown): string {
  return (
    txErrorText(err, "Create") ??
    (err instanceof Error ? err.message : String(err))
  );
}

/** The transaction on Cardanoscan (preprod). */
export function explorerTxUrl(txHash: string): string {
  return `https://preprod.cardanoscan.io/transaction/${txHash}`;
}
