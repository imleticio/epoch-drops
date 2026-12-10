import type { LineIssue } from "../lib/network.js";
import { formatIssue } from "../lib/review.js";

export function IssueList({ issues }: { issues: LineIssue[] }) {
  return (
    <div className="error">
      <p>
        Fix {issues.length} {issues.length === 1 ? "problem" : "problems"}{" "}
        before creating the campaign:
      </p>
      <ul>
        {issues.map((issue) => (
          <li key={formatIssue(issue)}>{formatIssue(issue)}</li>
        ))}
      </ul>
    </div>
  );
}
