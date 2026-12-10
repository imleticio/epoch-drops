import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { downloadJson, REVOKE_DELAY_MS, readTextFile } from "./files.js";

describe("downloadJson", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("clicks a link to the blob and revokes the URL only after a delay", async () => {
    const link = { href: "", download: "", click: vi.fn() };
    const revokeObjectURL = vi.fn();
    const createObjectURL = vi.fn((_blob: Blob) => "blob:abc");
    downloadJson("c.json", '{"a":1}', {
      createObjectURL,
      revokeObjectURL,
      createLink: () => link,
    });
    expect(link).toMatchObject({ href: "blob:abc", download: "c.json" });
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(await createObjectURL.mock.calls[0][0].text()).toBe('{"a":1}');
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(REVOKE_DELAY_MS - 1);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:abc");
  });
});

describe("readTextFile", () => {
  it("returns the file text", async () => {
    expect(
      await readTextFile({ name: "a.csv", text: async () => "address,amount" }),
    ).toEqual({ ok: true, text: "address,amount" });
  });

  it("returns a readable error when the file cannot be read", async () => {
    expect(
      await readTextFile({
        name: "a.csv",
        text: async () => {
          throw new Error("NotReadableError");
        },
      }),
    ).toEqual({ ok: false, error: "Could not read a.csv: NotReadableError" });
  });
});
