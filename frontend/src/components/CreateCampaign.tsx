// "Create campaign" screen: CSV → validation / preview → terms → submit.
import { useEffect, useMemo, useState } from "react";

import type { ProviderConfig } from "../lib/config.js";
import type { PlatformAddress } from "../lib/create.js";
import { debounce } from "../lib/debounce.js";
import { reviewCsvInput } from "../lib/review.js";
import { CampaignPreview } from "./CampaignPreview.js";
import { CreateForm } from "./CreateForm.js";
import { CsvInput } from "./CsvInput.js";
import { IssueList } from "./IssueList.js";
import type { ConnectedWallet } from "./WalletPanel.js";

/** Quiet period before re-validating typed CSV text (up to 4096 rows). */
const REVIEW_DELAY_MS = 250;

interface Props {
  wallet: ConnectedWallet | null;
  provider: ProviderConfig | null;
  platform: PlatformAddress;
}

export function CreateCampaign({ wallet, provider, platform }: Props) {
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
      {!pending && review?.ok ? (
        <CreateForm
          key={review.campaign.root}
          wallet={wallet}
          campaign={review.campaign}
          provider={provider}
          platform={platform}
        />
      ) : (
        <>
          <button type="button" disabled>
            Create campaign
          </button>
          <p className="muted">
            Enter a valid CSV first.
            {!platform.ok && ` ${platform.error}`}
          </p>
        </>
      )}
    </section>
  );
}
