import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { Assignment } from "@/api/admin";
import { DirectRoles, directRoles, invitable, InvitationLink, type PositionChoice } from "./MembersSection";

describe("DirectRoles", () => {
  it("is folded under its title, closed when a person is opened", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["admin", "apps", "status"], { tenant: "acme", apps: [] });
    const html = renderToString(
      <QueryClientProvider client={client}>
        <DirectRoles person="p1" assignments={[]} pending={{}} onChanged={() => {}} />
      </QueryClientProvider>,
    );
    expect(html).toMatch(/<details class="[^"]*admin-console__fold[^"]*">/);
    expect(html).not.toMatch(/<details[^>]* open/);
    expect(html).toMatch(/<summary[^>]*>Roles beside their positions<\/summary>/);
  });
});

describe("invitable", () => {
  // The registrar gives every invited person the position User, so the
  // invitation does not offer it as a choice.
  it("leaves out User and offers the rest, All apps among them", () => {
    const positions: PositionChoice[] = [
      { name: "user", label: "User", shipped: true },
      { name: "all-apps", label: "All apps", shipped: true },
      { name: "app-administrator", label: "App administrator", shipped: true },
      { name: "tenant-administrator", label: "Tenant administrator", shipped: true },
      { name: "sales-manager", label: "Sales manager", shipped: false },
    ];
    expect(invitable(positions).map((p) => p.name)).toEqual([
      "all-apps",
      "app-administrator",
      "tenant-administrator",
      "sales-manager",
    ]);
  });
});

describe("directRoles", () => {
  it("is what a person was given beside their positions", () => {
    const assignments: Assignment[] = [
      { position: "user" },
      { role: "admin" },
      { app: "shop-sales", role: "configurator" },
      { position: "engineer" },
    ];
    expect(directRoles(assignments)).toEqual([{ role: "admin" }, { app: "shop-sales", role: "configurator" }]);
    expect(directRoles([{ position: "user" }])).toEqual([]);
  });
});

describe("InvitationLink", () => {
  // On a cluster without mail the invitation is the link: shown with a copy
  // button, and who it is for.
  it("shows the link to hand over, for whom, and that it works once", () => {
    const html = renderToString(
      <InvitationLink login="eve@acme.example" link="https://id.example/link?key=abc" expiresAt={1767225600} />,
    );
    expect(html).toContain('value="https://id.example/link?key=abc"');
    expect(html).toContain("eve@acme.example");
    expect(html).toContain("Copy");
    expect(html).toContain("works once");
  });
});
