/* SPDX-License-Identifier: Apache-2.0 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { PrivilegeGrant, WorkspaceBuilds } from "@/api/apps";
import { parseHosts } from "@/api/approvals";
import { redirectsOf } from "./AppPublicAddresses";
import { RequestedHosts } from "./ApprovalsSection";
import { BuildKeyView, TrustedDomainsView, WithdrawGrant } from "./PerimeterSection";

const grant: PrivilegeGrant = {
  install: "odoo-base-ce",
  privilege: "egress/module-source",
  approver: "ada@acme.example",
  approvedAt: "2026-11-21T08:42:52Z",
  reason: "",
};

describe("WithdrawGrant", () => {
  it("offers taking a grant back, and says nothing of an outcome before it is asked", () => {
    const html = renderToString(
      <QueryClientProvider client={new QueryClient()}>
        <WithdrawGrant grant={grant} />
      </QueryClientProvider>,
    );
    expect(html).toContain("Withdraw");
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("Withdrawn.");
    expect(html).not.toContain("Not withdrawn");
  });
});

describe("TrustedDomainsView", () => {
  const render = (props: { delegated: boolean; domains: string[]; mayChange: boolean }) =>
    renderToString(
      <QueryClientProvider client={new QueryClient()}>
        <TrustedDomainsView {...props} />
      </QueryClientProvider>,
    );

  it("lets the perimeter approver add and remove while the list is delegated", () => {
    const html = render({ delegated: true, domains: ["example.org"], mayChange: true });
    expect(html).toContain("example.org");
    expect(html).toContain("Remove");
    expect(html).toContain("Trust a domain");
  });

  it("warns, beside the field, that a trusted domain opens all of it to every app", () => {
    const html = render({ delegated: true, domains: [], mayChange: true });
    expect(html).toContain("admin-console__warning");
    expect(html).toContain("never the path");
    expect(html).toContain("unasked");
  });

  it("shows the list without a way to change it to anybody else", () => {
    const html = render({ delegated: true, domains: ["example.org"], mayChange: false });
    expect(html).toContain("example.org");
    expect(html).not.toContain("Remove");
    expect(html).not.toContain("Trust a domain");
    expect(html).not.toContain("never the path");
    expect(html).toContain("perimeter approver");
  });

  it("says a list that is not delegated answers nothing, and offers no change", () => {
    const html = render({ delegated: false, domains: [], mayChange: true });
    expect(html).toContain("has not delegated trusted domains");
    expect(html).toContain("no trusted domains of its own");
    expect(html).not.toContain("Trust a domain");
  });
});

describe("hosts named at approval", () => {
  it("reads the hosts typed into an approval, each once and in lower case", () => {
    expect(parseHosts(" ERP.example.org\nfiles.example.org:8443, erp.example.org  ")).toEqual([
      "erp.example.org",
      "files.example.org:8443",
    ]);
    expect(parseHosts("  \n ")).toEqual([]);
  });

  it("says what an egress request reaches, or that its approval names it", () => {
    const named = renderToString(<RequestedHosts approval={{ hosts: ["graph.microsoft.com"] }} />);
    expect(named).toContain("graph.microsoft.com");
    const atApproval = renderToString(<RequestedHosts approval={{ hostsAtApproval: true }} />);
    expect(atApproval).toContain("the approval names the hosts");
    expect(renderToString(<RequestedHosts approval={{}} />)).toBe("");
  });
});

describe("BuildKeyView", () => {
  const trusted = { repository: "builds", publicKey: "k", fingerprint: "a".repeat(64) };
  const proposed = { repository: "builds", publicKey: "k2", fingerprint: "b".repeat(64) };
  const render = (builds: WorkspaceBuilds, mayPropose: boolean, mayApprove: boolean) =>
    renderToString(
      <QueryClientProvider client={new QueryClient()}>
        <BuildKeyView builds={builds} mayPropose={mayPropose} mayApprove={mayApprove} />
      </QueryClientProvider>,
    );

  it("says no build runs while no key is trusted, and lets the administrator propose one", () => {
    const html = render({ tenant: "acme" }, true, false);
    expect(html).toContain("No build key is trusted");
    expect(html).toContain("Propose this key");
    expect(html).not.toContain("Approve this key");
  });

  it("shows the perimeter approver the fingerprint they approve, with a warning", () => {
    const html = render({ tenant: "acme", trusted, proposed }, false, true);
    expect(html).toContain("a".repeat(64));
    expect(html).toContain("b".repeat(64));
    expect(html).toContain("Approve this key");
    expect(html).toContain("admin-console__warning");
    expect(html).not.toContain("Propose this key");
    expect(html).not.toContain("Trust no build key");
  });

  it("tells the administrator a proposal waits for the approver", () => {
    const html = render({ tenant: "acme", proposed }, true, false);
    expect(html).toContain("perimeter approver approves it");
    expect(html).not.toContain("Approve this key");
    expect(html).toContain("Trust no build key");
  });
});

describe("redirect addresses of a token entry", () => {
  it("reads the addresses typed into an approval, one per line and each once", () => {
    expect(
      redirectsOf(
        " https://chat.acme.example/oauth/clients/mcp:tools/callback \n\nhttps://b.acme.example/cb\nhttps://b.acme.example/cb\n",
      ),
    ).toEqual(["https://chat.acme.example/oauth/clients/mcp:tools/callback", "https://b.acme.example/cb"]);
    expect(redirectsOf("  \n")).toEqual([]);
  });
});
