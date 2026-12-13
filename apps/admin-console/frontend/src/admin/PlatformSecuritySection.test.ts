import { describe, expect, it } from "vitest";
import { clusterRoleKey, personOf } from "./PlatformSecuritySection";

const candidates = [
  { tenant: "platform", realm: "kernel", people: [{ id: "1ac4", username: "admin@example.com", enabled: true }] },
  { tenant: "acme", displayName: "Acme AG", realm: "acme", people: [{ id: "77", username: "ada@acme.example", enabled: true }] },
];

describe("personOf", () => {
  it("names a person by realm and account id", () => {
    expect(personOf("kernel/1ac4", candidates, [])).toEqual({ username: "admin@example.com", where: "platform" });
    expect(personOf("acme/77", candidates, [])).toEqual({ username: "ada@acme.example", where: "Acme AG" });
  });

  it("does not take an account of another realm with the same id", () => {
    expect(personOf("acme/1ac4", candidates, [])).toBeUndefined();
  });

  it("falls back to the claim's role holders, and to nothing", () => {
    const holders = [{ role: "auditor" as const, tenant: "beta", subject: "9", username: "bob@beta.example" }];
    expect(personOf("beta/9", candidates, holders)).toEqual({ username: "bob@beta.example", where: "beta" });
    expect(personOf("beta/10", undefined, undefined)).toBeUndefined();
  });
});

describe("clusterRoleKey", () => {
  it("turns the model's role into the Cluster roles tab's", () => {
    expect(clusterRoleKey("security_officer")).toBe("securityOfficer");
    expect(clusterRoleKey("shared_apps_admin")).toBe("sharedAppsAdmin");
    expect(clusterRoleKey("admin")).toBe("admin");
  });
});
