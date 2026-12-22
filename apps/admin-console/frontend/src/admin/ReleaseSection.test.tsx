import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { ReleaseView } from "@/api/cluster";
import { RELEASE_QUERY_KEY, ReleaseSection } from "./ReleaseSection";

function render(view: ReleaseView) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(RELEASE_QUERY_KEY, view);
  return renderToString(
    <QueryClientProvider client={client}>
      <ReleaseSection />
    </QueryClientProvider>,
  );
}

describe("ReleaseSection", () => {
  it("shows the release the claim declares, what was applied and what waits for a person", () => {
    const html = render({
      cluster: "demo",
      spec: { version: "v0.5.1", autoUpgrade: "patch" },
      status: { state: "Applied", message: "release v0.5.1", revision: "v0.5.1", image: "0.5.1", pending: "v0.6.0", pendingNotes: "https://example.org/v0.6.0" },
      platform: { version: "0.5.1", build: "0.5.1" },
      window: { start: "02:00", end: "05:00", timezone: "Europe/Zurich" },
      windowOpen: false,
    });
    expect(html).toContain("v0.5.1");
    expect(html).toContain("Applied: release v0.5.1");
    expect(html).toContain("02:00–05:00 Europe/Zurich");
    expect(html).toContain("v0.6.0");
    expect(html).toContain("Take v0.6.0");
    expect(html).toContain("https://example.org/v0.6.0");
  });

  it("names a release nobody confirmed, what it needs, and offers to confirm it", () => {
    const html = render({
      cluster: "demo",
      spec: { version: "v0.5.8", autoUpgrade: "patch", confirmed: "v0.5.6" },
      status: {
        state: "Applied",
        revision: "v0.5.8",
        unconfirmed: "v0.5.7",
        unconfirmedManual: "installer run",
        unconfirmedNotes: "https://example.org/v0.5.7",
      },
      windowOpen: true,
    });
    expect(html).toContain("v0.5.7 needed a person");
    expect(html).toContain("It needs: installer run.");
    expect(html).toContain("https://example.org/v0.5.7");
    expect(html).toContain(">Confirm<");
    expect(html).toContain("The steps by hand are done up to v0.5.6");
  });

  it("offers no confirmation where nothing waits for one", () => {
    const html = render({
      cluster: "demo",
      spec: { version: "v0.5.8", autoUpgrade: "patch" },
      status: { state: "Applied", revision: "v0.5.8" },
      windowOpen: true,
    });
    expect(html).not.toContain(">Confirm<");
    expect(html).not.toContain("Confirmed");
  });

  it("says what a pending release needs when that is what keeps the mode from taking it", () => {
    const html = render({
      cluster: "demo",
      spec: { version: "v0.5.6", autoUpgrade: "patch" },
      status: { state: "Applied", revision: "v0.5.6", pending: "v0.5.7", pendingManual: "installer run" },
      windowOpen: true,
    });
    expect(html).toContain("v0.5.7 is out and waits for a person. It needs: installer run.");
    expect(html).toContain("Take v0.5.7");
  });

  it("names the release a cluster waits for, from when it is taken, and the delay", () => {
    const html = render({
      cluster: "demo",
      spec: { version: "v0.5.8", autoUpgrade: "patch", delayDays: 7 },
      status: { state: "Applied", revision: "v0.5.8", waiting: "v0.5.9", waitingUntil: "2026-12-29T00:00:00Z" },
      windowOpen: true,
    });
    expect(html).toContain("v0.5.9 is out and inside the cluster");
    expect(html).toContain("delay of 7 days");
    expect(html).toContain("2026");
    expect(html).toContain("Take v0.5.9");
    expect(html).toContain("7 days after a release");
    expect(html).toMatch(/type="number"[^>]*value="7"/);
  });

  it("shows the default delay where the claim names none", () => {
    const html = render({
      cluster: "demo",
      spec: { version: "v0.5.8", autoUpgrade: "minor" },
      status: { state: "Applied", revision: "v0.5.8" },
      windowOpen: true,
    });
    expect(html).toContain("3 days after a release");
    expect(html).toMatch(/type="number"[^>]*value="3"/);
  });

  it("shows no delay for a mode that takes nothing by itself, nor for a track", () => {
    for (const spec of [{ version: "v0.5.8", autoUpgrade: "none" }, { track: "develop" }]) {
      const html = render({ cluster: "demo", spec, windowOpen: true });
      expect(html).not.toContain("after a release");
      expect(html).not.toContain('type="number"');
    }
  });

  it("says when nothing is declared and offers to set a release", () => {
    const html = render({ cluster: "demo", spec: {}, windowOpen: true });
    expect(html).toContain("declares no release");
    expect(html).not.toContain("Take ");
    expect(html).toContain("Follow branch");
  });

  it("shows a track as a branch the cluster follows", () => {
    const html = render({
      cluster: "demo",
      spec: { track: "develop" },
      status: { state: "Pending", message: "branch develop is at abc1234, whose build is not published yet" },
      windowOpen: true,
    });
    expect(html).toContain("Follows branch develop");
    expect(html).toContain("Pending: branch develop");
  });
});
