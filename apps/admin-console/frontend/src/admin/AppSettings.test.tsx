/* SPDX-License-Identifier: Apache-2.0 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { AppSetting } from "@/api/apps";
import { ApiError } from "@/api/client";
import {
  AppSettings,
  SavedNotice,
  SettingsFields,
  admits,
  changedValues,
  draftValid,
  refusalOf,
  type SettingsDraft,
} from "./AppSettings";

const trash: AppSetting = {
  name: "trash",
  displayName: "Keep deleted items",
  description: "What is deleted outside stays in the home's trash.",
  type: "boolean",
  default: "true",
  effective: "true",
};

const interval: AppSetting = {
  name: "interval",
  displayName: "How often it runs",
  description: "A shorter interval asks the outside service more often.",
  type: "choice",
  default: "1h",
  options: [
    { value: "15m", displayName: "Every 15 minutes", description: "Closest to the outside service." },
    { value: "1h", displayName: "Every hour", description: "Enough for most workspaces." },
  ],
  value: "15m",
  effective: "15m",
};

const batch: AppSetting = {
  name: "batch",
  displayName: "Items per run",
  type: "integer",
  default: "50",
  minimum: 1,
  maximum: 100,
  effective: "50",
};

const way = (over: Partial<AppSetting> = {}): AppSetting => ({
  name: "files-direction",
  displayName: "Files",
  description: "Whether changes in the home are written back.",
  type: "wayDirection",
  way: "files",
  approved: "twoWay",
  effective: "twoWay",
  ...over,
});

const fields = (settings: AppSetting[], draft: SettingsDraft = {}, editable = true) =>
  renderToString(<SettingsFields settings={settings} draft={draft} editable={editable} onChange={() => {}} />);

/** The whole part, with the director's answers already read. */
function part(settings: AppSetting[], isTenantAdmin: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["admin", "apps", "settings", "drive-bridge"], { settings });
  client.setQueryData(["admin", "context"], { tenant: "acme", isTenantAdmin });
  return renderToString(
    <QueryClientProvider client={client}>
      <AppSettings app="drive-bridge" />
    </QueryClientProvider>,
  );
}

const input = (html: string, value: string) =>
  html.match(new RegExp(`<input[^>]*value="${value}"[^>]*>`))?.[0] ?? "";

describe("a control per setting", () => {
  it("renders a boolean as a switch that says its state, with its default", () => {
    const html = fields([trash]);
    expect(html).toContain("Keep deleted items");
    expect(html).toContain("stays in the home");
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*role="switch"[^>]*checked=""/);
    expect(html).toContain("Default: On.");
    expect(html).not.toContain("Changed from the default.");
    expect(html).not.toContain("Back to default");
  });

  it("renders a choice as radio cards with each option's name and what it implies", () => {
    const html = fields([interval]);
    expect(html).toContain("Every 15 minutes");
    expect(html).toContain("Closest to the outside service.");
    expect(html).toContain("Enough for most workspaces.");
    expect(input(html, "15m")).toContain('checked=""');
    expect(input(html, "1h")).not.toContain('checked=""');
    // The default by the option's name, and that the administrator's value replaces it.
    expect(html).toContain("Default: Every hour.");
    expect(html).toContain("Changed from the default.");
    expect(html).toContain("Back to default");
  });

  it("renders an integer as a number box held to the setting's bounds", () => {
    const html = fields([batch]);
    const box = html.match(/<input[^>]*type="number"[^>]*>/)?.[0] ?? "";
    expect(box).toContain('min="1"');
    expect(box).toContain('max="100"');
    expect(box).toContain('value="50"');
    expect(html).toContain("A whole number from 1 to 100.");
    expect(html).toContain("Default: 50.");
  });

  it("shows what is chosen and not yet saved", () => {
    const html = fields([interval, trash], { interval: null, trash: "false" });
    // Sent back to its default: the control shows the default, not the value that still applies.
    expect(input(html, "1h")).toContain('checked=""');
    expect(input(html, "15m")).not.toContain('checked=""');
    expect(html).not.toMatch(/<input[^>]*role="switch"[^>]*checked=""/);
    expect(html).toContain("Off");
    // The boolean now replaces its default; the choice no longer does.
    expect(html.match(/Changed from the default\./g)?.length).toBe(1);
  });
});

describe("who may change the settings", () => {
  it("offers the workspace administrator Save", () => {
    const html = part([interval, trash], true);
    expect(html).toContain("Settings");
    expect(html).toContain("Save settings");
    expect(html).toContain("Back to default");
    expect(html).not.toContain("Only a workspace administrator");
    expect(input(html, "1h")).not.toContain("disabled");
  });

  it("shows everybody else the settings and lets them change none", () => {
    const html = part([interval, trash, batch, way()], false);
    expect(html).toContain("Only a workspace administrator");
    expect(html).toContain("Every 15 minutes");
    expect(html).not.toContain("Save settings");
    expect(html).not.toContain("Back to default");
    const inputs = html.match(/<input[^>]*>/g) ?? [];
    expect(inputs.length).toBeGreaterThan(0);
    for (const one of inputs) expect(one).toContain('disabled=""');
  });

  it("is not there for an app that declares no setting", () => {
    expect(part([], true)).toBe("");
  });
});

describe("what a save sends", () => {
  const all = [trash, interval, batch, way()];

  it("sends nothing while nothing was changed", () => {
    expect(changedValues(all, {})).toEqual({});
    // Chosen again as it is set: not a change.
    expect(changedValues(all, { interval: "15m" })).toEqual({});
  });

  it("sends only the values that changed, each as a string", () => {
    expect(changedValues(all, { trash: "false" })).toEqual({ trash: "false" });
    expect(changedValues(all, { batch: "20", interval: "15m" })).toEqual({ batch: "20" });
    // A number as the director takes it, whatever was typed around it.
    expect(changedValues(all, { batch: " 020 " })).toEqual({ batch: "20" });
    expect(changedValues([{ ...batch, value: "20" }], { batch: "020" })).toEqual({});
    expect(changedValues(all, { interval: "1h", "files-direction": "oneWay" })).toEqual({
      interval: "1h",
      "files-direction": "oneWay",
    });
  });

  it("sends a value that equals the default when the person set it", () => {
    expect(changedValues(all, { trash: "true" })).toEqual({ trash: "true" });
  });

  it("sends a null for a setting that goes back to its default", () => {
    expect(changedValues(all, { interval: null })).toEqual({ interval: null });
    expect(changedValues([way({ value: "oneWay" })], { "files-direction": null })).toEqual({ "files-direction": null });
  });

  it("sends no null for a setting that is at its default already", () => {
    expect(changedValues(all, { trash: null, "files-direction": null })).toEqual({});
  });

  it("holds a number to its bounds before anything is sent", () => {
    expect(draftValid(all, { batch: "20" })).toBe(true);
    expect(draftValid(all, { batch: "" })).toBe(false);
    expect(draftValid(all, { batch: "101" })).toBe(false);
    expect(draftValid(all, { batch: "2.5" })).toBe(false);
    expect(draftValid(all, { batch: null })).toBe(true);
  });
});

describe("the direction of a way", () => {
  it("offers as approved, one way and two way, and warns while two way applies", () => {
    const html = fields([way()]);
    expect(html).toContain("As approved");
    expect(html).toContain("One way");
    expect(html).toContain("Two way");
    expect(input(html, "")).toContain('checked=""');
    expect(input(html, "twoWay")).not.toContain("disabled");
    expect(html).toContain("Default: as approved.");
    // The approve dialog's own warning for two way.
    expect(html).toContain("admin-console__warning");
    expect(html).toContain("write access");
    expect(html).toContain("trash");
    expect(html).not.toContain("lesser rights");
    expect(html).not.toContain("Back to default");
  });

  it("says what narrowing an approved two way to one way does", () => {
    for (const html of [fields([way({ value: "oneWay", effective: "oneWay" })]), fields([way()], { "files-direction": "oneWay" })]) {
      expect(input(html, "oneWay")).toContain('checked=""');
      expect(html).toContain("Nothing is written back to the outside service.");
      expect(html).toContain("lesser rights");
      expect(html).not.toContain("admin-console__warning");
    }
  });

  it("says that two way needs the approver where one way was approved, and does not offer it", () => {
    const html = fields([way({ approved: "oneWay", effective: "oneWay" })]);
    expect(html).toContain("approved this way for one way only");
    expect(html).toContain("Two way needs the approver");
    expect(input(html, "twoWay")).toContain('disabled=""');
    expect(input(html, "oneWay")).not.toContain("disabled");
    expect(html).not.toContain("admin-console__warning");
  });

  it("says that a way is not approved yet", () => {
    const html = fields([way({ approved: "", effective: "" })]);
    expect(input(html, "")).toContain('checked=""');
    expect(html).toContain("This way is not approved yet.");
    expect(html).not.toContain("approved this way for one way only");
    expect(html).not.toContain("admin-console__warning");
  });
});

describe("a value the installed build no longer takes", () => {
  it("is shown as set, and can be put back to the default", () => {
    const gone = { ...interval, value: "5m", effective: "1h" };
    expect(admits(gone, "5m")).toBe(false);
    const html = fields([gone]);
    expect(html).toContain("5m");
    expect(html).toContain("does not take");
    expect(html).toContain("Changed from the default.");
    expect(html).toContain("Back to default");
    expect(input(html, "15m")).not.toContain('checked=""');
    expect(input(html, "1h")).not.toContain('checked=""');
    expect(changedValues([gone], { interval: null })).toEqual({ interval: null });
  });

  it("is a number out of the bounds too, which is not sent again untouched", () => {
    const over = { ...batch, value: "500", effective: "50" };
    const html = fields([over]);
    expect(html).toContain('value="500"');
    expect(html).toContain("does not take");
    expect(changedValues([over], {})).toEqual({});
    expect(draftValid([over], {})).toBe(true);
  });

  it("says nothing of a value the setting takes", () => {
    expect(fields([interval, trash, batch, way({ value: "oneWay" })])).not.toContain("does not take");
  });
});

describe("what is said after a save", () => {
  const notice = (result: { status: string; commit?: string }) =>
    renderToString(<SavedNotice app="drive-bridge" result={result} />);

  it("names the commit, and that the cluster has to take it in", () => {
    const html = notice({ status: "updated", commit: "a1b2c3d4e5f6" });
    expect(html).toContain("admin-console__success");
    expect(html).toContain("a1b2c3d4");
    expect(html).not.toContain("a1b2c3d4e");
    expect(html).toContain("once the cluster has synced");
  });

  it("says that nothing changed when the director wrote nothing", () => {
    const html = notice({ status: "no_change" });
    expect(html).toContain("Nothing changed");
    expect(html).not.toContain("admin-console__success");
    expect(html).not.toContain("committed");
  });

  it("gives a refusal in the director's own sentence", () => {
    const sentence = "Setting interval does not take the value 2m.";
    const refused = new ApiError(`API /admin/apps/drive-bridge/settings failed: 400: ${sentence}`, undefined, 400, sentence);
    expect(refusalOf(refused)).toBe(sentence);
    expect(refusalOf(new ApiError("API /x failed: 502", undefined, 502))).toBe("API /x failed: 502");
  });
});
