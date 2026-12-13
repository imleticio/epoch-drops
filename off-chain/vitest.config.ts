import { defineConfig } from "vitest/config";

// The devnet integration tests share one Yaci devnet and its faucet, so run
// test files one at a time when a devnet is configured (INDEXER_URL set).
// Without a devnet those tests skip and the unit tests stay parallel.
export default defineConfig({
  test: {
    fileParallelism: !process.env.INDEXER_URL,
  },
});
