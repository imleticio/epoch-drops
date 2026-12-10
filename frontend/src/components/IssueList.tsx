import type { LineIssue } from "../lib/network.js";
import { formatIssue, issueKeys } from "../lib/review.js";

export function IssueList({ issues }: { issues: LineIssue[] }) {
  const keys = issueKeys(issues);
  return (
    <div className="error">
      <p>
        Fix {issues.length} {issues.length === 1 ? "problem" : "problems"}{" "}
        before creating the campaign:
      </p>
      <ul>
        {issues.map((issue, i) => (
          <li key={keys[i]}>{formatIssue(issue)}</li>
        ))}
      </ul>
    </div>
  );
}
