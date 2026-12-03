import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth/oidc", () => ({
  getAccessToken: () => "person-token",
  isEdgeSession: () => false,
  redirectToLoginForExpiredSession: () => undefined,
}));

import { createClusterTenant, removeTenantSignIn, setTenantSignIn } from "./cluster";

function answered(body: unknown, status = 202) {
  const fetchMock = vi.fn(
    async (_url: string, _init?: RequestInit) =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("creating a workspace", () => {
  it("says nothing about platform administrators unless asked to let them enter", async () => {
    const fetchMock = answered({ status: "created", commit: "abc" });
    await createClusterTenant("acme", "Acme", true, "CH");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      name: "acme",
      displayName: "Acme",
      requireMFA: true,
      country: "CH",
    });
  });

  it("lets the platform's administrators enter when asked", async () => {
    const fetchMock = answered({ status: "created", commit: "abc" });
    const result = await createClusterTenant("acme", "Acme", false, "", true);
    expect(result.changed).toBe(true);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      name: "acme",
      displayName: "Acme",
      requireMFA: false,
      platformAccess: { adminsEnter: true },
    });
  });
});

describe("the sign-in from another workspace", () => {
  it("is written with the positions its people are given", async () => {
    const fetchMock = answered({ status: "updated", commit: "abc" });
    await setTenantSignIn("acme", "team", ["all-apps"]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/cluster/tenants/acme/sign-in/team");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ positions: ["all-apps"] });
  });

  it("is ended by removing the source", async () => {
    const fetchMock = answered({ status: "updated", commit: "abc" });
    await removeTenantSignIn("acme", "team");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/cluster/tenants/acme/sign-in/team");
    expect(init?.method).toBe("DELETE");
  });
});
