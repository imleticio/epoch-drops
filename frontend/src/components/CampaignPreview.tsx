// Preview of a valid campaign: summary, rows and the proofs-file download.
import type { CsvRow, MerkleCampaign } from "epoch-drops-off-chain";

import { downloadJson } from "../lib/files.js";
import { campaignDownload } from "../lib/review.js";
import { DotMatrix } from "./DotMatrix.js";
import { label, panel, Row, Rows } from "./ui.js";

const th = `sticky top-0 bg-surface-2 py-3 pr-4 text-left ${label}`;
const td = "border-t border-line py-3 pr-4 align-top";

interface Props {
  rows: CsvRow[];
  campaign: MerkleCampaign;
}

function download(campaign: MerkleCampaign) {
  const { fileName, json } = campaignDownload(campaign);
  downloadJson(fileName, json);
}

export function CampaignPreview({ rows, campaign }: Props) {
  const total = campaign.total.toLocaleString("en-US");
  return (
    <div>
      <div className={`mt-4 ${panel}`}>
        <DotMatrix value={total} caption="tokens to distribute" size="lg" />
      </div>
      <Rows>
        <Row label="Beneficiaries (total_leaves)">{campaign.total_leaves}</Row>
        <Row label="Total">{total}</Row>
        <Row label="Merkle root">
          <code>{campaign.root}</code>
        </Row>
      </Rows>
      <section
        className="my-4 max-h-90 overflow-y-auto rounded-panel bg-surface-2 px-5 pb-1 sm:px-6"
        aria-label="Beneficiaries"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        tabIndex={0}
      >
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={th}>Line</th>
              <th className={th}>Address</th>
              <th className={`${th} pr-0 text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.line}>
                <td className={`${td} text-muted`}>{row.line}</td>
                <td className={td}>
                  <code>{row.address}</code>
                </td>
                <td className={`${td} pr-0 text-right font-semibold`}>
                  {row.amount.toLocaleString("en-US")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <button type="button" onClick={() => download(campaign)}>
        Download preview JSON (backup, no campaign id)
      </button>
    </div>
  );
}
