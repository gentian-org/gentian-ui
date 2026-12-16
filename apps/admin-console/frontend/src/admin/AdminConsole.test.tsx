import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { AdminContext, TenantSettings } from "@/api/admin";
import type { CatalogueSource } from "@/api/catalogue";
import { AdminConsole } from "./AdminConsole";

const base: AdminContext = {
  tenant: "platform",
  realm: "kernel",
  isPlatformAdmin: false,
  isTenantAdmin: true,
  availableTenants: ["platform"],
  storeConfigured: true,
  kernelDomain: "example",
};

const complete: TenantSettings = {
  displayName: "Platform",
  country: "CH",
  locales: ["de"],
  organization: { legalName: "Platform AG", currency: "CHF", timeZone: "Europe/Zurich" },
  missing: [],
};

function render(context: AdminContext, settings: TenantSettings = complete, catalogues?: CatalogueSource[]): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["admin", "context"], context);
  client.setQueryData(["admin", "approvals"], { approvals: [] });
  client.setQueryData(["admin", "tenant-settings", context.tenant], settings);
  if (catalogues) {
    client.setQueryData(["catalogue", "sources", context.tenant], {
      tenant: context.tenant,
      storeUrl: "https://store.example",
      catalogues,
    });
  }
  return renderToString(
    <QueryClientProvider client={client}>
      <AdminConsole embedded />
    </QueryClientProvider>,
  );
}

function tabs(context: AdminContext, catalogues?: CatalogueSource[]): string[] {
  return [...render(context, complete, catalogues).matchAll(/class="admin-console__tab[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1]);
}

function activeTab(context: AdminContext, settings?: TenantSettings): string | undefined {
  return render(context, settings).match(/class="admin-console__tab admin-console__tab--active"[^>]*>([^<]+)</)?.[1];
}

describe("AdminConsole", () => {
  it("opens on Workspace settings while a required fact is missing, and on Members once none is", () => {
    expect(activeTab(base, { ...complete, missing: ["organization.legalName"] })).toBe("Workspace settings");
    expect(activeTab(base)).toBe("Members");
  });

  it("shows the Approvals tab to the security officer, the perimeter approver and the cluster's administrator", () => {
    expect(tabs({ ...base, canApproveNodePrivilege: true })).toContain("Approvals");
    expect(tabs({ ...base, canApprovePerimeter: true })).toContain("Approvals");
    expect(tabs({ ...base, isPlatformAdmin: true })).toContain("Approvals");
    expect(tabs(base)).not.toContain("Approvals");
  });

  it("shows one Models tab, which holds the model access, to every administrator of the tenant", () => {
    expect(tabs(base)).toContain("Models");
    expect(tabs({ ...base, isPlatformAdmin: true }).filter((tab) => tab === "Models")).toHaveLength(1);
    expect(tabs({ ...base, isPlatformAdmin: true })).not.toContain("Model access");
  });

  it("shows a perimeter approver who does not administer the tenant the Approvals tab alone", () => {
    expect(tabs({ ...base, isTenantAdmin: false, canApprovePerimeter: true })).toEqual(["Approvals"]);
  });

  it("shows a security officer who does not administer the tenant the Approvals tab alone", () => {
    expect(tabs({ ...base, isTenantAdmin: false, canApproveNodePrivilege: true })).toEqual(["Approvals"]);
  });

  it("shows the Approvals tab in a tenant's own console to its security officer", () => {
    const tenant = { ...base, tenant: "acme", realm: "acme", availableTenants: ["acme"] };
    expect(tabs({ ...tenant, canApproveNodePrivilege: true })).toContain("Approvals");
  });

  it("shows the Cluster roles tab to whoever may read them", () => {
    expect(tabs({ ...base, canAuditCluster: true })).toContain("Cluster roles");
    expect(tabs(base)).not.toContain("Cluster roles");
  });

  it("shows a person a backend older than isTenantAdmin let in every tenant tab, as before", () => {
    const { isTenantAdmin: _omitted, ...older } = base;
    const shown = tabs(older as AdminContext);
    expect(shown).toContain("Members");
    expect(shown).toContain("Apps");
  });

  it("shows the Catalogs tab only to a tenant that names a catalog of its own", () => {
    const cluster: CatalogueSource = { name: "community", scope: "cluster", addedBy: "store" };
    const own: CatalogueSource = { name: "internal", scope: "tenant", addedBy: "cluster" };
    expect(tabs(base)).not.toContain("Catalogs");
    expect(tabs(base, [])).not.toContain("Catalogs");
    expect(tabs(base, [cluster])).not.toContain("Catalogs");
    const shown = tabs(base, [cluster, own]);
    expect(shown).toContain("Catalogs");
    // In its place: after Integrations, before Credentials.
    expect(shown.indexOf("Catalogs")).toBe(shown.indexOf("Integrations") + 1);
    expect(shown.indexOf("Credentials")).toBe(shown.indexOf("Catalogs") + 1);
  });
});
