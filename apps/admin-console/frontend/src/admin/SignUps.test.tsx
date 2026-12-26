import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { SignUpList, WaitingSignUp } from "@/api/admin";
import { formatDate } from "@/lib/format";
import { SignUpsCards, signUpsKey } from "./SignUps";

// The list as the director serves it (gentian-os
// internal/applifecycle/http_sign_ups.go).
const pending: WaitingSignUp[] = [
  { address: "ann@example.org", account: "ann", state: "pending", signedUpAt: "2026-11-30T18:02:00Z" },
];
const queued: WaitingSignUp[] = [
  {
    address: "cleo@example.org",
    account: "cleo",
    state: "queued",
    signedUpAt: "2026-11-30T19:00:00Z",
    place: 4,
    seatAt: "2026-12-03T02:00:00Z",
  },
  {
    address: "bob@example.org",
    account: "bob",
    state: "queued",
    signedUpAt: "2026-11-30T18:30:00Z",
    place: 3,
    seatAt: "2026-12-02T02:00:00Z",
  },
];

function render(signUps: WaitingSignUp[], more: Partial<SignUpList> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(signUpsKey, { signUps, ...more });
  return renderToString(
    <QueryClientProvider client={client}>
      <SignUpsCards />
    </QueryClientProvider>,
  );
}

describe("SignUpsCards", () => {
  it("shows nothing when nobody waits", () => {
    expect(render([])).toBe("");
  });

  it("lists the accounts waiting for approval with Approve and Refuse", () => {
    const html = render(pending);
    expect(html).toContain("waiting for approval");
    expect(html).toContain("ann@example.org");
    expect(html).toContain("Approve");
    expect(html).toContain("Refuse");
    expect(html).not.toContain("waiting for a seat");
    expect(html).not.toContain("tenant");
  });

  it("shows the approved addresses of a workspace that admits by approval, also when nobody waits", () => {
    const html = render([], {
      admission: "approval",
      approved: [{ address: "dora@example.org", approvedAt: "2026-12-01T10:00:00Z" }],
    });
    expect(html).toContain("Approved addresses");
    expect(html).toContain("dora@example.org");
    expect(html).toContain("Withdraw");
    expect(html).not.toContain("tenant");
    expect(render([], { admission: "approval", approved: [] })).toContain('type="email"');
  });

  it("shows no approved addresses where sign-ups come in another way", () => {
    expect(render([], { admission: "open", approved: [] })).toBe("");
    expect(render(queued, { admission: "capped", approved: [] })).not.toContain("Approved addresses");
  });

  it("shows the queue of a capped workspace read-only, in place order, with the night of the seat", () => {
    const html = render(queued);
    expect(html).toContain("waiting for a seat");
    expect(html).not.toContain("Approve");
    expect(html).not.toContain("Refuse");
    expect(html.indexOf("bob@example.org")).toBeLessThan(html.indexOf("cleo@example.org"));
    expect(html).toContain(formatDate("2026-12-02T02:00:00Z"));
    expect(html).not.toContain("tenant");
  });
});
