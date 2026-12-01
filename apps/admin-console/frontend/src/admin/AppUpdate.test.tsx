/* SPDX-License-Identifier: Apache-2.0 */
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import { updateFailed, type UpdateEntry } from "@/api/cluster";
import { AppUpdateView } from "./AppUpdate";

const one = "sha256:" + "1".repeat(64);
const two = "sha256:" + "2".repeat(64);

const base: UpdateEntry = { tenant: "acme", profile: "wiki", pinned: one, running: one, outdated: false, mode: "latest", modeFrom: "cluster", ready: true };

const render = (entry: UpdateEntry) =>
  renderToString(<AppUpdateView entry={entry} busy={false} outcome={null} onUpdate={() => undefined} />);

describe("updateFailed", () => {
  it("is a move to the pinned build that was rolled back or did not start", () => {
    const rolledBack = { ...base, pinned: two, rollout: { target: two, phase: "RolledBack" } };
    expect(updateFailed(rolledBack)).toBe(true);
    expect(updateFailed({ ...rolledBack, rollout: { target: two, phase: "Failed" } })).toBe(true);
    expect(updateFailed({ ...rolledBack, rollout: { target: two, phase: "Rolling" } })).toBe(false);
    // A newer build has arrived since: that one is tried, nothing is halted.
    expect(updateFailed({ ...rolledBack, outdated: true })).toBe(false);
    // The failed move was to another build than the one pinned now.
    expect(updateFailed({ ...rolledBack, rollout: { target: one, phase: "RolledBack" } })).toBe(false);
    expect(updateFailed(base)).toBe(false);
  });
});

describe("AppUpdateView", () => {
  it("says a failed update failed, why, that updating is halted, and offers the retry in every mode", () => {
    for (const mode of ["latest", "manual", "tenant"]) {
      const html = render({
        ...base,
        mode,
        pinned: two,
        rollout: { target: two, phase: "RolledBack", message: "the build did not come up within 15m0s" },
      });
      expect(html).toContain("Update failed: the build did not come up within 15m0s");
      expect(html).toContain("Updating is halted.");
      expect(html).toContain(">Retry</button>");
    }
  });

  it("offers a newer build only where the workspace moves the app", () => {
    const outdated = { ...base, outdated: true, newest: two, newestVersion: "2.0.0" };
    const held = render({ ...outdated, held: ["mode manual: the cluster's administrator moves it"] });
    expect(held).toContain("A newer build is available: 2.0.0");
    expect(held).toContain("mode manual");
    expect(held).not.toContain("<button");
    expect(render({ ...outdated, mode: "tenant" })).toContain(">Update now</button>");
  });

  it("offers nothing while an update is under way or the app is current", () => {
    const moving = render({ ...base, pinned: two, rollout: { target: two, phase: "Rolling" } });
    expect(moving).toContain("An update is under way.");
    expect(moving).not.toContain("<button");
    const current = render(base);
    expect(current).toContain("Up to date.");
    expect(current).not.toContain("<button");
  });
});
