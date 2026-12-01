import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";
import { ApiError } from "@/api/client";
import { TenantDetailsDialog } from "./TenantDetailsDialog";
import { unavailableKey } from "./TenantSettingsSection";

describe("TenantDetailsDialog", () => {
  it("opens the named workspace's settings under its name", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const html = renderToString(
      <QueryClientProvider client={client}>
        <TenantDetailsDialog tenant="acme" onSaved={() => {}} onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(html).toContain("Details of workspace");
    expect(html).toContain(">acme</span>");
    expect(html).toContain("Loading workspace settings");
    expect(html).toContain(">Close<");
  });

  it("says a refusal as one, and anything else as unavailable", () => {
    expect(i18n.t(unavailableKey(new ApiError("forbidden", undefined, 403)))).toContain("not yours to see");
    expect(unavailableKey(new ApiError("bad gateway", undefined, 502))).toBe("tenantSettings.unavailable");
    expect(unavailableKey(new Error("offline"))).toBe("tenantSettings.unavailable");
  });
});
