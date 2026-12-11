// Display helpers for long identifiers (hashes, addresses, ids).

/**
 * `text` as its first `head` and last `tail` characters around "…", or
 * unchanged when that would not make it shorter.
 */
export function middleTruncate(text: string, head = 10, tail = 8): string {
  if (text.length <= head + tail + 1) return text;
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`;
}
