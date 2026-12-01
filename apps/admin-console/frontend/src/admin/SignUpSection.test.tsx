import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { SignUpSettings } from "@/api/admin";
import { approversOf, optionsOf, SignUpSection, signUpKey, withMail, withPage } from "./SignUpSection";

// Both halves, as the director answers GET /v1/tenants/{t}/sign-up
// (gentian-os internal/director/api/tenant_sign_up.go).
const settings: SignUpSettings = {
  tenant: "shop",
  enabled: true,
  positions: ["customer"],
  notify: { component: "leads" },
  admission: "capped",
  seats: 50,
  approval: null,
  texts: { queued: { en: "You are number {position}.", fr: "Vous êtes le numéro {position}." } },
  consents: [{ id: "terms", version: "2026-12", text: { en: "I agree to the terms." } }],
  expiry: { at: "04:30" },
  passwordByLink: true,
  home: "https://shop.example.com/account",
};

function render(data: SignUpSettings) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(signUpKey("shop"), data);
  return renderToString(
    <QueryClientProvider client={client}>
      <SignUpSection tenant="shop" />
    </QueryClientProvider>,
  );
}

describe("SignUpSection", () => {
  it("writes back the workspace's half only, with what the screen does not show kept", () => {
    const options = optionsOf(settings);
    expect(options).not.toHaveProperty("enabled");
    expect(options).not.toHaveProperty("positions");
    expect(options).not.toHaveProperty("notify");
    expect(options.home).toBe("https://shop.example.com/account");
  });

  it("changes one language of a text and keeps the others", () => {
    const options = withPage(optionsOf(settings), "queued", "de", "Sie sind Nummer {position}.");
    expect(options.texts?.queued).toEqual({
      en: "You are number {position}.",
      fr: "Vous êtes le numéro {position}.",
      de: "Sie sind Nummer {position}.",
    });
    const cleared = withPage(options, "queued", "en", "  ");
    expect(cleared.texts?.queued).not.toHaveProperty("en");
    const mailed = withMail(options, "seatReady", "subject", "en", "Your seat");
    expect(mailed.texts?.seatReady).toEqual({ subject: { en: "Your seat" } });
    expect(mailed.texts?.queued).toEqual(options.texts?.queued);
  });

  it("reads the approvers one a line or separated by commas", () => {
    expect(approversOf("a@example.org\n b@example.org, \n\nc@example.org")).toEqual([
      "a@example.org",
      "b@example.org",
      "c@example.org",
    ]);
  });

  it("shows a capped workspace's seats, its queue's texts, the consents and the removal time", () => {
    const html = render(settings);
    expect(html).toContain('id="su-seats"');
    expect(html).toContain('value="50"');
    expect(html).toContain("su-queued-en");
    expect(html).toContain("You are number {position}.");
    expect(html).not.toContain("su-pending-en");
    expect(html).toContain('value="terms"');
    expect(html).toContain('value="04:30"');
    expect(html).not.toContain("su-approvers");
  });

  it("asks for the approvers in approval admission, and has no removal time without one", () => {
    const html = render({ ...settings, admission: "approval", expiry: null, approval: { notify: ["ops@example.org"] } });
    expect(html).toContain("su-approvers");
    expect(html).toContain("ops@example.org");
    expect(html).toContain("su-pending-en");
    expect(html).not.toContain("su-seats");
    expect(html).not.toContain('id="su-expiry"');
  });
});
