/* SPDX-License-Identifier: Apache-2.0 */
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { ExposureEntry } from "@/api/apps";
import { ApproveDialog, StateCell, offeredFor, startingDirection } from "./AppPublicAddresses";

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

const oneWay = { name: "oneWay" as const, scopes: ["Files.Read"], access: "Copies each person's files into their home." };
const twoWay = {
  name: "twoWay" as const,
  scopes: ["Files.ReadWrite"],
  access: "Copies each person's files and writes their changes back.",
};

/** A way of a home bridge, as the director lists it. */
const homeWay = (over: Partial<ExposureEntry> = {}): ExposureEntry => ({
  install: "drive-bridge",
  exposureName: "files",
  kind: "bridgeWay",
  publicAddress: false,
  state: "requested",
  access: "Copies each person's files into their home.",
  directions: [oneWay, twoWay],
  ...over,
});

const approval = { owner: "ada@acme.example", publishedAt: "2026-11-21T08:42:52Z", reviewAt: "2027-05-21T08:42:52Z" };

const dialog = (entry: ExposureEntry) =>
  renderToString(
    <ApproveDialog entry={entry} tenant="acme" pending={false} refusal={null} onConfirm={() => {}} onClose={() => {}} />,
  );

describe("the direction an approval starts from", () => {
  it("is one way until two way was approved", () => {
    expect(startingDirection(homeWay())).toBe("oneWay");
    expect(startingDirection(homeWay({ state: "approved", direction: "twoWay" }))).toBe("twoWay");
  });

  it("is one the way still offers", () => {
    expect(startingDirection(homeWay({ direction: "twoWay", directions: [oneWay] }))).toBe("oneWay");
  });
});

describe("approving a way of a home bridge", () => {
  it("asks for the direction, starting one way, with that direction's sentences and scopes", () => {
    const html = dialog(homeWay());
    expect(html).toContain("One way");
    expect(html).toContain("Two way");
    expect(html).toMatch(/<input[^>]*type="radio"[^>]*checked=""[^>]*value="oneWay"|<input[^>]*value="oneWay"[^>]*checked=""/);
    expect(html).toContain("Files.Read<");
    expect(html).not.toContain("Files.ReadWrite");
    expect(html).not.toContain("admin-console__warning");
    // Said as a way that copies a person's data, not as a bridge that is called.
    expect(html).toContain("between the outside service and their home");
    expect(html).not.toContain("lets the bridge be called");
  });

  it("starts a review from the approved direction, and warns while two way is chosen", () => {
    const html = dialog(homeWay({ state: "approved", direction: "twoWay", approval }));
    expect(html).toMatch(/<input[^>]*value="twoWay"[^>]*checked=""|<input[^>]*checked=""[^>]*value="twoWay"/);
    expect(html).toContain("writes their changes back");
    expect(html).toContain("Files.ReadWrite");
    expect(html).toContain("admin-console__warning");
    expect(html).toContain("write access");
    expect(html).toContain("trash");
    expect(html).toContain("connect again");
    expect(html).toContain("Direction: two way");
  });

  it("offers no choice where the bridge cannot write back", () => {
    const html = dialog(homeWay({ directions: [oneWay] }));
    expect(html).not.toContain('type="radio"');
    expect(html).toContain(oneWay.access.replaceAll("'", "&#x27;"));
    expect(html).not.toContain("admin-console__warning");
  });

  it("keeps the wording of a bridge way that is called", () => {
    const html = dialog({ install: "search-bridge-ce", exposureName: "agents", kind: "bridgeWay", publicAddress: false, state: "requested" });
    expect(html).toContain("lets the bridge be called");
    expect(html).not.toContain('type="radio"');
  });
});

describe("the state of a way of a home bridge", () => {
  it("names the approved direction to everybody who reads the list", () => {
    expect(renderToString(<StateCell entry={homeWay({ state: "approved", direction: "twoWay", approval })} />)).toContain(
      "two way",
    );
    // Approved without a direction is one way.
    expect(renderToString(<StateCell entry={homeWay({ state: "approved", approval })} />)).toContain("one way");
  });

  it("names no direction for any other entry, or before an approval", () => {
    const other = { install: "site", exposureName: "www", kind: "public", authMode: "none", state: "approved", approval };
    expect(renderToString(<StateCell entry={other} />)).not.toContain("one way");
    expect(renderToString(<StateCell entry={homeWay()} />)).not.toContain("one way");
  });
});
