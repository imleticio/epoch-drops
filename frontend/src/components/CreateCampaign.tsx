// "Create campaign" screen: CSV → validation / preview → (pending) submit.
import { useMemo, useState } from "react";

import { reviewCsv } from "../lib/review.js";
import { CampaignPreview } from "./CampaignPreview.js";
import { CsvInput } from "./CsvInput.js";
import { IssueList } from "./IssueList.js";
import type { ConnectedWallet } from "./WalletPanel.js";

export function CreateCampaign({ wallet }: { wallet: ConnectedWallet | null }) {
  const [text, setText] = useState("");
  const review = useMemo(
    () => (text.trim() === "" ? null : reviewCsv(text)),
    [text],
  );

  return (
    <section>
      <h2>2. Beneficiaries</h2>
      <CsvInput text={text} onChange={setText} />
      {review && !review.ok && <IssueList issues={review.issues} />}
      {review?.ok && (
        <CampaignPreview rows={review.rows} campaign={review.campaign} />
      )}

      <h2>3. Create campaign</h2>
      <button type="button" disabled>
        Create campaign
      </button>
      <p className="muted">
        Submitting is not available yet: the Create transaction builder (issue
        #8) is pending.
        {!wallet && " Connect a preprod wallet first."}
      </p>
    </section>
  );
}
