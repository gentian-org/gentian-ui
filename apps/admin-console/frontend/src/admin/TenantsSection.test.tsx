import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { ClusterTenant } from "@/api/cluster";
import { TenantsSection } from "./TenantsSection";

function render(tenants: ClusterTenant[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["cluster", "tenants"], { cluster: "demo", tenants });
  client.setQueryData(["cluster", "admin-invitations"], []);
  return renderToString(
    <QueryClientProvider client={client}>
      <TenantsSection />
    </QueryClientProvider>,
  );
}

/** The table row of one tenant, so a claim about it is not met by another's. */
function row(html: string, name: string) {
  const found = html.split("<tr").find((part) => part.includes(`>${name}</span>`));
  expect(found).toBeDefined();
  return found as string;
}

describe("TenantsSection", () => {
  it("offers to hibernate a workspace that is awake, and no wake", () => {
    const acme = row(render([{ name: "acme", apps: [], protected: false, asleep: false }]), "acme");
    expect(acme).toContain(">Hibernate<");
    expect(acme).not.toContain(">Wake<");
    expect(acme).not.toContain("hibernated</span>");
  });

  it("shows a hibernated workspace as such and offers to wake it", () => {
    const acme = row(render([{ name: "acme", apps: [], protected: false, asleep: true }]), "acme");
    expect(acme).toContain("hibernated</span>");
    expect(acme).toContain(">Wake<");
    expect(acme).not.toContain(">Hibernate<");
  });

  it("shows until when a workspace is kept awake and offers both", () => {
    const acme = row(
      render([{ name: "acme", apps: [], protected: false, asleep: false, awakeUntil: "2026-12-01T10:00:00Z" }]),
      "acme",
    );
    expect(acme).toContain("awake until");
    expect(acme).toContain(">Hibernate<");
    expect(acme).toContain(">Wake<");
  });

  it("offers neither to the platform tenant nor to one being purged", () => {
    const html = render([
      { name: "platform", apps: [], protected: true },
      { name: "gone", apps: [], protected: false, purging: true },
    ]);
    for (const name of ["platform", "gone"]) {
      expect(row(html, name)).not.toContain(">Hibernate<");
      expect(row(html, name)).not.toContain(">Wake<");
    }
  });

  it("offers, when creating a workspace, to let platform administrators enter and another workspace's people sign in", () => {
    const html = render([
      { name: "team", apps: [], protected: false },
      { name: "gone", apps: [], protected: false, purging: true },
    ]);
    const form = html.slice(html.indexOf("<form"));
    expect(form).toContain("Platform administrators may enter this workspace");
    expect(form).toContain("People of another workspace may sign in");
    expect(form).toContain('<option value="team">team</option>');
    // A workspace being purged is no source, and nothing is given until one is chosen.
    expect(form).not.toContain('<option value="gone">');
    expect(form).not.toContain("What they are given");
  });

  it("opens a workspace's sign-ins from its row, but not the platform's nor one being purged", () => {
    const html = render([
      { name: "acme", apps: [], protected: false },
      { name: "platform", apps: [], protected: true },
      { name: "gone", apps: [], protected: false, purging: true },
    ]);
    expect(row(html, "acme")).toContain("Sign-in…");
    expect(row(html, "platform")).not.toContain("Sign-in…");
    expect(row(html, "gone")).not.toContain("Sign-in…");
  });
});
