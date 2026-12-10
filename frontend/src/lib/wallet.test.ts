import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  connectWallet,
  walletProblem,
  watchInstalledWallets,
} from "./wallet.js";

const TESTNET_ADDR = "addr_test1qqexample";
const MAINNET_ADDR = "addr1qqexample";

const fakeApi = (networkId: number, address = TESTNET_ADDR) => ({
  getNetworkId: vi.fn(async () => networkId),
  getChangeAddress: vi.fn(async () => address),
});

describe("connectWallet", () => {
  it("returns the wallet when it is on a testnet", async () => {
    const api = fakeApi(0);
    const result = await connectWallet("eternl", async () => api);
    expect(result).toEqual({
      ok: true,
      wallet: { name: "eternl", address: TESTNET_ADDR, api },
    });
  });

  it("rejects a mainnet wallet", async () => {
    const result = await connectWallet("eternl", async () =>
      fakeApi(1, MAINNET_ADDR),
    );
    expect(result).toEqual({
      ok: false,
      error:
        "Your wallet is on mainnet (network id 1). Switch it to preprod and connect again.",
    });
  });

  it("rejects a testnet-id wallet whose change address is mainnet", async () => {
    const result = await connectWallet("lace", async () =>
      fakeApi(0, MAINNET_ADDR),
    );
    expect(result).toEqual({
      ok: false,
      error: `${MAINNET_ADDR} is a mainnet address; this app runs on preprod (addresses start with addr_test1)`,
    });
  });

  it("reports an enable / API failure as a connect error", async () => {
    const result = await connectWallet("nami", async () => {
      throw new Error("user declined");
    });
    expect(result).toEqual({
      ok: false,
      error: "Could not connect nami: user declined",
    });
  });
});

describe("walletProblem", () => {
  it("is undefined while the wallet stays on a testnet", async () => {
    expect(await walletProblem(fakeApi(0))).toBeUndefined();
  });

  it("reports a wallet that switched to mainnet since connecting", async () => {
    expect(await walletProblem(fakeApi(1))).toBe(
      "Your wallet is on mainnet (network id 1). Switch it to preprod and connect again.",
    );
  });

  it("reports a wallet that no longer answers", async () => {
    const api = fakeApi(0);
    api.getNetworkId.mockRejectedValueOnce(new Error("disconnected"));
    expect(await walletProblem(api)).toBe(
      "Lost the wallet connection: disconnected. Connect again.",
    );
  });
});

describe("watchInstalledWallets", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const w = (id: string) => ({ id, name: id, icon: "" });

  it("re-reads after mount until a late-injected wallet appears, emitting only on change", () => {
    let installed: ReturnType<typeof w>[] = [];
    const onChange = vi.fn();
    const target = new EventTarget();
    watchInstalledWallets(() => installed, onChange, {
      target,
      delays: [100, 500],
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith([]);

    vi.advanceTimersByTime(100);
    expect(onChange).toHaveBeenCalledTimes(1); // still empty: no re-emit

    installed = [w("eternl")];
    vi.advanceTimersByTime(400);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith([w("eternl")]);
  });

  it("re-reads on window focus and stops after cleanup", () => {
    let installed = [w("lace")];
    const onChange = vi.fn();
    const target = new EventTarget();
    const stop = watchInstalledWallets(() => installed, onChange, {
      target,
      delays: [],
    });
    installed = [w("lace"), w("eternl")];
    target.dispatchEvent(new Event("focus"));
    expect(onChange).toHaveBeenLastCalledWith([w("lace"), w("eternl")]);
    expect(onChange).toHaveBeenCalledTimes(2);

    stop();
    installed = [];
    target.dispatchEvent(new Event("focus"));
    vi.runAllTimers();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("treats a throwing reader as no wallets", () => {
    const onChange = vi.fn();
    watchInstalledWallets(
      () => {
        throw new Error("window.cardano broken");
      },
      onChange,
      { target: new EventTarget(), delays: [] },
    );
    expect(onChange).toHaveBeenCalledWith([]);
  });
});
