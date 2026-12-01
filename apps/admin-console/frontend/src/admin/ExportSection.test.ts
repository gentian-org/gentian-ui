import { describe, expect, it } from "vitest";
import { phaseBadgeClass, showsMessage } from "@/admin/ExportSection";
import { backupIsTerminal } from "@/api/admin";

describe("a backup that was skipped", () => {
  it("is finished, so it neither blocks the next backup nor is polled", () => {
    expect(backupIsTerminal({ phase: "Skipped" })).toBe(true);
    expect(backupIsTerminal({ phase: "Running" })).toBe(false);
    expect(backupIsTerminal({ phase: "Ready" })).toBe(true);
    expect(backupIsTerminal({ phase: "Failed" })).toBe(true);
  });

  it("has a badge of its own, neither working nor failed", () => {
    const skipped = phaseBadgeClass("Skipped");
    expect(skipped).not.toBe(phaseBadgeClass("Running"));
    expect(skipped).not.toBe(phaseBadgeClass("Failed"));
    expect(skipped).not.toBe(phaseBadgeClass("Ready"));
  });

  it("says why, as a failed one does", () => {
    expect(showsMessage({ phase: "Skipped", message: "the workspace is asleep" })).toBe(true);
    expect(showsMessage({ phase: "Failed", message: "no key" })).toBe(true);
    expect(showsMessage({ phase: "Skipped" })).toBe(false);
    expect(showsMessage({ phase: "Ready", message: "done" })).toBe(false);
  });
});
