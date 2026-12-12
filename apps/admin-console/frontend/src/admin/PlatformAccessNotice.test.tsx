import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { PlatformAccess } from "@/api/admin";
import { dismissalKey, noticeKey, PlatformAccessNotice } from "./PlatformAccessNotice";

function render(access: PlatformAccess) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["admin", "platform-access", "own"], access);
  return renderToString(
    <QueryClientProvider client={client}>
      <PlatformAccessNotice onOpenSecurity={() => undefined} />
    </QueryClientProvider>,
  );
}

describe("PlatformAccessNotice", () => {
  it("says nothing while the platform's administrators may not enter", () => {
    expect(render({ tenant: "acme", adminsEnter: false })).toBe("");
  });

  it("says who turned it on when creating the workspace, and offers the switch and to dismiss", () => {
    const html = render({
      tenant: "acme",
      adminsEnter: true,
      setBy: "alice@example.com",
      setAt: "2026-11-30T08:30:00Z",
      setAtCreation: true,
    });
    expect(html).toContain("Platform administrators may enter this workspace.");
    expect(html).toContain("alice@example.com turned this on when creating the workspace");
    expect(html).toContain("You can turn it off at any time.");
    expect(html).toContain("Open Security");
    expect(html).toContain('aria-label="Dismiss"');
    expect(html).toContain("admin-console__notice--warning");
  });

  it("names a workspace administrator who turned it on themselves", () => {
    const html = render({ tenant: "acme", adminsEnter: true, setBy: "tom@acme.example", setAt: "2026-11-30T08:30:00Z" });
    expect(html).toContain("tom@acme.example turned this on, on");
    expect(html).not.toContain("when creating the workspace");
  });

  it("still says so where the director names nobody", () => {
    expect(noticeKey({ tenant: "acme", adminsEnter: true })).toBe("members.adminsEnterOn");
    expect(noticeKey({ tenant: "acme", adminsEnter: true, setAtCreation: true })).toBe("members.adminsEnterAtCreation");
    expect(render({ tenant: "acme", adminsEnter: true })).toContain("Platform administrators may enter this workspace.");
  });

  it("keeps a dismissal until the switch is turned on anew", () => {
    const first = dismissalKey({ tenant: "acme", adminsEnter: true, setAt: "2026-11-30T08:30:00Z" });
    const again = dismissalKey({ tenant: "acme", adminsEnter: true, setAt: "2026-12-05T10:00:00Z" });
    const other = dismissalKey({ tenant: "other", adminsEnter: true, setAt: "2026-11-30T08:30:00Z" });
    expect(new Set([first, again, other]).size).toBe(3);
  });
});
