import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import { ActivationResult, AdminActivationPanel } from "./AdminActivationPanel";

describe("AdminActivationPanel", () => {
  it("offers to show the link when no address is given, and says nothing is mailed then", () => {
    const html = renderToString(<AdminActivationPanel tenant="acme" onClose={() => {}} />);
    expect(html).toContain("Show activation link");
    expect(html).not.toContain("Send activation link");
    expect(html).toContain("nothing is mailed");
    expect(html).not.toContain("has no password");
  });

  it("offers to send the link when an address is given", () => {
    const html = renderToString(
      <AdminActivationPanel tenant="acme" initialEmail="owner@example.org" onClose={() => {}} />,
    );
    expect(html).toContain("Send activation link");
  });
});

describe("ActivationResult", () => {
  it("shows a link that was not mailed, and never says it was sent", () => {
    const html = renderToString(
      <ActivationResult
        activation={{ mailed: false, link: "https://id.example/link", expiresAt: 1_900_000_000, actions: ["UPDATE_PASSWORD"] }}
        username="admin@acme.example"
        onClose={() => {}}
      />,
    );
    expect(html).toContain("https://id.example/link");
    expect(html).not.toContain("was sent to");
  });

  it("says where a mailed link went, and shows none", () => {
    const html = renderToString(
      <ActivationResult
        activation={{ mailed: true, email: "owner@example.org", actions: ["UPDATE_PASSWORD"] }}
        username="admin@acme.example"
        onClose={() => {}}
      />,
    );
    expect(html).toContain("was sent to owner@example.org");
    expect(html).not.toContain("https://");
  });
});
