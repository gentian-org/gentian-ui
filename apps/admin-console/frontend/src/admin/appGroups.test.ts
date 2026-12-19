import { describe, expect, it } from "vitest";
import type { AppState } from "@/api/admin";
import { groupApps, kindOf, usersOf } from "./appGroups";
import type { AppRow } from "./AppsSection";

const row = (profile: string, state: Partial<AppState> = {}, addons?: string[]): AppRow => ({
  profile,
  declared: { profile, addons },
  state: { profile, name: profile, ready: true, phase: "ready", ...state },
});

const rows = [
  row("voles", { class: "app", launch: "tile", uses: [
    { contract: "process-engine", provider: "flowable" },
    { contract: "tool-calls", provider: "chaperone" },
  ] }),
  row("flowable", { class: "app", launch: "none" }),
  row("chaperone", { class: "app", launch: "none" }),
  row("voles-agent-bridge", { class: "bridge", launch: "none", bridgeOf: "voles" }),
  row("odoo", { class: "app", launch: "tile" }, ["odoo-payroll"]),
  row("odoo-payroll", { class: "app", launch: "tile" }),
  row("mail-bridge", { class: "bridge", bridgeOf: "mail" }),
  row("report", { class: "action" }),
  { profile: "old" },
];

describe("kindOf", () => {
  it("sorts by class, and an app nobody opens is a service", () => {
    expect(rows.map(kindOf)).toEqual(["app", "service", "service", "bridge", "app", "app", "bridge", "action", "app"]);
  });
});

describe("groupApps", () => {
  const groups = groupApps(rows);
  const names = (kind: keyof typeof groups) => groups[kind].map((entry) => entry.row.profile);

  it("keeps a bridge and an add-on with their app", () => {
    expect(names("app")).toEqual(["voles", "odoo", "old"]);
    expect(groups.app[0].children.map((child) => child.profile)).toEqual(["voles-agent-bridge"]);
    expect(groups.app[1].children.map((child) => child.profile)).toEqual(["odoo-payroll"]);
  });

  it("lists a bridge whose app is not installed on its own", () => {
    expect(names("bridge")).toEqual(["mail-bridge"]);
  });

  it("says which apps use a service", () => {
    expect(names("service")).toEqual(["flowable", "chaperone"]);
    expect(groups.service.map((entry) => entry.usedBy)).toEqual([["voles"], ["voles"]]);
  });

  it("does not count an app's own bridge as using it", () => {
    expect(groups.app[0].usedBy).toEqual([]);
  });

  it("lists actions apart", () => {
    expect(names("action")).toEqual(["report"]);
  });
});

describe("usersOf", () => {
  it("names who uses a component and for what", () => {
    expect(usersOf("flowable", rows)).toEqual([{ profile: "voles", contract: "process-engine" }]);
    expect(usersOf("voles", rows)).toEqual([{ profile: "voles-agent-bridge" }]);
    expect(usersOf("report", rows)).toEqual([]);
  });
});
