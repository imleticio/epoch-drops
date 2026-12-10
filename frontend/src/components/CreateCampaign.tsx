// "Create campaign" screen: CSV → validation / preview → (pending) submit.
import { useEffect, useMemo, useState } from "react";

import { debounce } from "../lib/debounce.js";
import { reviewCsvInput } from "../lib/review.js";
import { CampaignPreview } from "./CampaignPreview.js";
import { CsvInput } from "./CsvInput.js";
import { IssueList } from "./IssueList.js";
import type { ConnectedWallet } from "./WalletPanel.js";

/** Quiet period before re-validating typed CSV text (up to 4096 rows). */
const REVIEW_DELAY_MS = 250;

export function CreateCampaign({ wallet }: { wallet: ConnectedWallet | null }) {
  const [text, setText] = useState("");
  const [reviewed, setReviewed] = useState("");
  const scheduleReview = useMemo(
    () => debounce(setReviewed, REVIEW_DELAY_MS),
    [],
  );
  useEffect(() => scheduleReview.cancel, [scheduleReview]);
  const review = useMemo(() => reviewCsvInput(reviewed), [reviewed]);
  const pending = text !== reviewed;

  function onType(next: string) {
    setText(next);
    scheduleReview.call(next);
  }

  function onLoad(next: string) {
    scheduleReview.cancel();
    setText(next);
    setReviewed(next);
  }

  return (
    <section>
      <h2>2. Beneficiaries</h2>
      <CsvInput text={text} onChange={onType} onLoad={onLoad} />
      {pending ? (
        <p className="muted">Checking…</p>
      ) : review === null ? (
        <p className="muted">
          Paste or upload a CSV of <code>address,amount</code> rows (preprod
          addresses) to preview the campaign.
        </p>
      ) : review.ok ? (
        <CampaignPreview rows={review.rows} campaign={review.campaign} />
      ) : (
        <IssueList issues={review.issues} />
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
