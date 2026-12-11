import { VestingError, type VestingPosition } from "epoch-drops-off-chain";
import { describe, expect, it } from "vitest";

import {
  blockAmounts,
  blockStates,
  countdownText,
  listErrorText,
  NO_POSITIONS_TEXT,
  releasedPercent,
  releasedText,
  scheduleText,
  vestingBlocker,
  withdrawButtonText,
  withdrawErrorText,
  withdrawnText,
} from "./vesting.js";

const POLICY = "d2".repeat(28);
const START = Date.UTC(2026, 0, 1, 0, 0);
const END = Date.UTC(2026, 0, 31, 0, 0);

const position = (over: Partial<VestingPosition> = {}): VestingPosition =>
  ({
    ref: `${"ab".repeat(32)}#1`,
    token: { policyId: POLICY, assetName: "45504f4348" },
    unit: `${POLICY}45504f4348`,
    total: 1_000_000n,
    startTime: START,
    endTime: END,
    recoveryTime: END + 30 * 86_400_000,
    now: START + 7 * 86_400_000,
    vested: 250_000n,
    withdrawn: 100_000n,
    locked: 900_000n,
    withdrawable: 150_000n,
    ...over,
  }) as VestingPosition;

describe("NO_POSITIONS_TEXT", () => {
  it("is the empty state", () => {
    expect(NO_POSITIONS_TEXT).toBe("No vesting positions for this wallet.");
  });
});

describe("releasedPercent", () => {
  it("is vested / total as a percentage, floored, within 0..100", () => {
    expect(releasedPercent(position())).toBe(25);
    expect(releasedPercent(position({ vested: 333_333n }))).toBe(33);
    expect(releasedPercent(position({ vested: 0n }))).toBe(0);
    expect(releasedPercent(position({ vested: 1_000_000n }))).toBe(100);
  });

  it("is 0 for a zero total", () => {
    expect(releasedPercent(position({ total: 0n, vested: 0n }))).toBe(0);
  });
});

describe("releasedText", () => {
  it("states released vs total, withdrawn and still locked", () => {
    expect(releasedText(position())).toBe(
      "250,000 of 1,000,000 EPOCH released (25%) · 100,000 withdrawn · 900,000 still locked",
    );
  });
});

describe("scheduleText", () => {
  it("states the vesting window and the recovery time", () => {
    expect(scheduleText(position())).toBe(
      "Vests linearly from 2026-01-01 00:00 UTC to 2026-01-31 00:00 UTC; unwithdrawn tokens can be recovered by the locker after 2026-03-02 00:00 UTC.",
    );
  });
});

describe("withdrawButtonText", () => {
  it("offers the withdrawable amount", () => {
    expect(withdrawButtonText(position())).toBe("Withdraw 150,000 available");
  });

  it("says when vesting has not started", () => {
    expect(
      withdrawButtonText(
        position({ now: START - 1, vested: 0n, withdrawable: 0n }),
      ),
    ).toBe("Nothing to withdraw yet");
  });

  it("says when everything released is already withdrawn", () => {
    expect(
      withdrawButtonText(position({ vested: 100_000n, withdrawable: 0n })),
    ).toBe("Nothing to withdraw now");
  });
});

describe("withdrawnText", () => {
  it("states what was withdrawn and what stays locked", () => {
    expect(withdrawnText(150_000n, 750_000n, "45504f4348")).toBe(
      "Withdrew 150,000 EPOCH; 750,000 stay locked.",
    );
    expect(withdrawnText(600n, 0n, "45504f4348")).toBe(
      "Withdrew 600 EPOCH; the position is fully withdrawn.",
    );
  });
});

describe("withdrawErrorText", () => {
  it("shows a VestingError as is", () => {
    expect(
      withdrawErrorText(
        new VestingError(
          "nothing-to-withdraw",
          "Nothing to withdraw now: everything released so far has already been withdrawn.",
        ),
      ),
    ).toBe(
      "Nothing to withdraw now: everything released so far has already been withdrawn.",
    );
  });

  it("prefixes other failures", () => {
    expect(withdrawErrorText(new Error("boom"))).toBe(
      "Withdrawal failed: boom",
    );
    expect(withdrawErrorText({ code: 2, info: "declined" })).toBe(
      'Withdrawal failed: {"code":2,"info":"declined"}',
    );
  });
});

describe("listErrorText", () => {
  it("explains a failed read", () => {
    expect(listErrorText(new Error("HTTP 403"))).toBe(
      "Could not read the vesting positions: HTTP 403",
    );
  });
});

describe("vestingBlocker", () => {
  it("is null with a wallet and a provider", () => {
    expect(vestingBlocker({ wallet: true, provider: true })).toBeNull();
  });

  it.each([
    [{ wallet: false, provider: true }, "Connect a preprod wallet first."],
    [
      { wallet: true, provider: false },
      "Set DEMETER_API_KEY (or BLOCKFROST_API_KEY) in .env to read the chain and submit.",
    ],
  ])("explains what is missing: %j", (r, message) => {
    expect(vestingBlocker(r)).toBe(message);
  });
});

describe("blockStates", () => {
  const count = (states: string[], s: string) =>
    states.filter((x) => x === s).length;

  it("splits the grid into withdrawn, available and locked, in that order", () => {
    const states = blockStates(position(), 20);
    expect(states).toHaveLength(20);
    expect(count(states, "withdrawn")).toBe(2);
    expect(count(states, "available")).toBe(3);
    expect(count(states, "locked")).toBe(15);
    expect(states.slice(0, 2)).toEqual(["withdrawn", "withdrawn"]);
    expect(states[19]).toBe("locked");
  });

  it("is all available when fully vested and nothing withdrawn", () => {
    const states = blockStates(
      position({ vested: 1_000_000n, withdrawn: 0n }),
      10,
    );
    expect(count(states, "available")).toBe(10);
  });

  it("is all withdrawn when fully withdrawn", () => {
    const states = blockStates(
      position({ vested: 1_000_000n, withdrawn: 1_000_000n }),
      10,
    );
    expect(count(states, "withdrawn")).toBe(10);
  });

  it("is all locked for a zero total", () => {
    const states = blockStates(
      position({ total: 0n, vested: 0n, withdrawn: 0n }),
      4,
    );
    expect(states).toEqual(["locked", "locked", "locked", "locked"]);
  });
});

describe("blockAmounts", () => {
  it("splits the total into withdrawn, available and locked", () => {
    expect(blockAmounts(position())).toEqual({
      withdrawn: 100_000n,
      available: 150_000n,
      locked: 750_000n,
    });
  });
});

describe("countdownText", () => {
  it("is the days and hours left until the vesting end", () => {
    expect(countdownText(position())).toBe("23d 00h");
    expect(
      countdownText(position({ now: END - 86_400_000 - 5 * 3_600_000 - 1 })),
    ).toBe("1d 05h");
  });

  it("is the hours and minutes left within the last day", () => {
    expect(countdownText(position({ now: END - 86_400_000 + 1 }))).toBe(
      "23h 59m",
    );
    expect(countdownText(position({ now: END - 90_000 }))).toBe("00h 01m");
    expect(countdownText(position({ now: END - 1 }))).toBe("00h 00m");
  });

  it("counts from before the vesting start too", () => {
    expect(countdownText(position({ now: START - 86_400_000 }))).toBe(
      "31d 00h",
    );
  });

  it("is null once the vesting has ended", () => {
    expect(countdownText(position({ now: END }))).toBeNull();
    expect(countdownText(position({ now: END + 1 }))).toBeNull();
  });
});
