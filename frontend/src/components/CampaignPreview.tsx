// Preview of a valid campaign: summary, rows and the proofs-file download.
import type { CsvRow, MerkleCampaign } from "epoch-drops-off-chain";

import { campaignDownload } from "../lib/review.js";

interface Props {
  rows: CsvRow[];
  campaign: MerkleCampaign;
}

function download(campaign: MerkleCampaign) {
  const { fileName, json } = campaignDownload(campaign);
  const url = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function CampaignPreview({ rows, campaign }: Props) {
  return (
    <div>
      <dl className="summary">
        <dt>Beneficiaries (total_leaves)</dt>
        <dd>{campaign.total_leaves}</dd>
        <dt>Total</dt>
        <dd>{campaign.total.toLocaleString("en-US")}</dd>
        <dt>Merkle root</dt>
        <dd>
          <code>{campaign.root}</code>
        </dd>
      </dl>
      <table>
        <thead>
          <tr>
            <th>Line</th>
            <th>Address</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.line}>
              <td>{row.line}</td>
              <td>
                <code>{row.address}</code>
              </td>
              <td>{row.amount.toLocaleString("en-US")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" onClick={() => download(campaign)}>
        Download campaign JSON (proofs)
      </button>
    </div>
  );
}
