// CSV → campaign preview for the "Create campaign" screen. Parsing and the
// Merkle tree come from the off-chain core; this module only adds the UI's
// preprod check and merges every issue into one list ordered by line.
import {
  buildCampaign,
  type CampaignId,
  CsvError,
  type CsvRow,
  campaignToJson,
  type MerkleCampaign,
  parseCsv,
} from "epoch-drops-off-chain";

import { csvNetworkIssues, type LineIssue } from "./network.js";

export type Review =
  | { ok: true; rows: CsvRow[]; campaign: MerkleCampaign }
  | { ok: false; issues: LineIssue[] };

const byLine = (a: LineIssue, b: LineIssue) => (a.line ?? 0) - (b.line ?? 0);

/** Validates the creator's CSV and, when every row is valid, builds the campaign. */
export function reviewCsv(text: string): Review {
  const issues = csvNetworkIssues(text);
  let rows: CsvRow[] = [];
  try {
    rows = parseCsv(text);
  } catch (err) {
    if (!(err instanceof CsvError)) throw err;
    issues.push(...err.issues);
  }
  if (issues.length > 0) return { ok: false, issues: issues.sort(byLine) };

  try {
    return { ok: true, rows, campaign: buildCampaign(rows) };
  } catch (err) {
    return { ok: false, issues: [{ message: (err as Error).message }] };
  }
}

/**
 * The review to show for the editor's text: null for empty or whitespace-only
 * input (the screen shows an empty state, not "the CSV has no rows").
 */
export function reviewCsvInput(text: string): Review | null {
  return text.trim() === "" ? null : reviewCsv(text);
}

/** Unique React keys for an issue list (identical issues may repeat). */
export function issueKeys(issues: LineIssue[]): string[] {
  return issues.map((issue, i) => `${i}:${formatIssue(issue)}`);
}

/** One issue as shown to the user: `line N: message`. */
export function formatIssue(issue: LineIssue): string {
  return issue.line === undefined
    ? issue.message
    : `line ${issue.line}: ${issue.message}`;
}

/**
 * The proofs file to download, and its name. Before Create it is a preview /
 * backup (version 1, named after the root); with the campaign id from Create
 * it is the version 2 file to share with beneficiaries (named after the NFT).
 */
export function campaignDownload(
  campaign: MerkleCampaign,
  id?: CampaignId,
): {
  fileName: string;
  json: string;
} {
  return {
    fileName: `epoch-drops-campaign-${(id?.nftName ?? campaign.root).slice(0, 16)}.json`,
    json: campaignToJson(campaign, id),
  };
}
