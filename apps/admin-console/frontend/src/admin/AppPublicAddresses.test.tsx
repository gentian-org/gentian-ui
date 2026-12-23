import { describe, expect, it } from "vitest";

import { offeredFor } from "./AppPublicAddresses";

describe("what the console offers for an entry", () => {
  it("offers approving a way of a bridge to the outside, which has no address", () => {
    const way = { install: "search-bridge-ce", exposureName: "agents", kind: "bridgeWay", publicAddress: false };
    expect(offeredFor({ ...way, state: "requested" })).toEqual({ approve: "approve", withdraw: false, why: null });
    expect(offeredFor({ ...way, state: "approved" })).toEqual({ approve: "review", withdraw: true, why: null });
  });

  it("offers no approval of any other entry the director gives no address for", () => {
    const entry = { install: "site", exposureName: "www", kind: "public", authMode: "none", state: "requested" };
    expect(offeredFor(entry)).toEqual({ approve: null, withdraw: false, why: "nowhere" });
  });
});
