import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import { WakeTenantPanel } from "./WakeTenantPanel";

describe("WakeTenantPanel", () => {
  it("wakes for good unless the box is ticked: the days are offered and not asked for", () => {
    const html = renderToString(<WakeTenantPanel tenant="acme" pending={false} onWake={() => {}} onClose={() => {}} />);
    expect(html).toContain("Wake workspace acme");
    expect(html).toContain("Hibernate again in");
    expect(html).toMatch(/<input type="checkbox"(?![^>]*checked)/);
    expect(html).toMatch(/<input type="number"[^>]*disabled/);
    expect(html).toMatch(/<input type="number"[^>]*max="365"/);
  });

  it("holds both buttons while a wake is being committed", () => {
    const html = renderToString(<WakeTenantPanel tenant="acme" pending onWake={() => {}} onClose={() => {}} />);
    expect(html.match(/<button[^>]*disabled/g)?.length).toBe(2);
  });
});
