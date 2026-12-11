import type { LineIssue } from "../lib/network.js";
import { formatIssue, issueKeys } from "../lib/review.js";
import { danger } from "./ui.js";

export function IssueList({ issues }: { issues: LineIssue[] }) {
  const keys = issueKeys(issues);
  return (
    <div className={`my-4 rounded-panel bg-danger/10 px-5 py-4 ${danger}`}>
      <p>
        Fix {issues.length} {issues.length === 1 ? "problem" : "problems"}{" "}
        before creating the campaign:
      </p>
      <ul className="mb-2 list-disc pl-5">
        {issues.map((issue, i) => (
          <li key={keys[i]}>{formatIssue(issue)}</li>
        ))}
      </ul>
    </div>
  );
}
