import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@/lib/i18n";
import type { Assignment, Person, PersonAccess, TenantTeams } from "@/api/admin";
import { PersonAccessView } from "./AccessSection";
import { teamsOf } from "./MembersSection";
import { pendingCell, personCell } from "./personMatrix";
import { sortedTeams, teamLabel } from "./teamLabels";
import { notListed, strayTeamRoles, teamHolds, TeamsSection, toggleTeamRole } from "./TeamsSection";

function render(node: ReactElement, seed: [unknown[], unknown][]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  for (const [key, data] of seed) client.setQueryData(key, data);
  return renderToString(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

/** The text as a person reads it: no markup, and no markers between the pieces. */
function text(html: string) {
  return html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");
}

const teams: TenantTeams = {
  tenant: "acme",
  teams: [
    { name: "project-x" },
    { name: "crm", title: "CRM", roles: [{ app: "odoo", role: "user" }] },
  ],
};

describe("TeamsSection", () => {
  it("lists the workspace's teams by what people call them", () => {
    const html = text(render(<TeamsSection />, [[["admin", "teams"], teams]]));
    expect(html).toContain("A team is people who work together");
    const order = ["CRM", "project-x"].map((label) => html.lastIndexOf(label));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain("Who is in a team changes at once.");
  });

  it("says so when the workspace has none", () => {
    const html = text(render(<TeamsSection />, [[["admin", "teams"], { tenant: "acme", teams: [] }]]));
    expect(html).toContain("The workspace has no team yet.");
  });
});

describe("a team's declaration", () => {
  it("is named by its title, and by its name where it has none", () => {
    expect(teamLabel("crm", teams.teams)).toBe("CRM");
    expect(teamLabel("project-x", teams.teams)).toBe("project-x");
    expect(teamLabel("gone", teams.teams)).toBe("gone");
    expect(sortedTeams(teams.teams).map((team) => team.name)).toEqual(["crm", "project-x"]);
  });

  it("ticks and unticks one role on one app, once", () => {
    const roles = [{ app: "odoo", role: "user" }];
    expect(teamHolds(roles, "odoo", "user")).toBe(true);
    expect(teamHolds(roles, "wiki", "user")).toBe(false);
    expect(toggleTeamRole(roles, "odoo", "user", true)).toEqual(roles);
    expect(toggleTeamRole(roles, "wiki", "editor", true)).toEqual([...roles, { app: "wiki", role: "editor" }]);
    expect(toggleTeamRole(roles, "odoo", "user", false)).toEqual([]);
  });

  it("keeps a role on an app the grid no longer lists in view", () => {
    const rows = [{ profile: "wiki", label: "Wiki", addon: false }];
    expect(strayTeamRoles([{ app: "odoo", role: "user" }, { app: "wiki", role: "user" }], rows)).toEqual([
      { app: "odoo", role: "user" },
    ]);
  });
});

describe("a team's people", () => {
  it("offers the people who are not on the list yet, by name", () => {
    const people = [
      { id: "u2", username: "zoe" },
      { id: "u1", username: "ada", name: "Ada" },
      { id: "u3", username: "erin" },
    ] as Person[];
    expect(notListed(people, [{ id: "u3" }]).map((person) => person.id)).toEqual(["u1", "u2"]);
  });

  it("reads a person's teams from what they were given, each team once", () => {
    const given: Assignment[] = [
      { position: "user" },
      { team: "crm" },
      { team: "crm", lead: true },
      { team: "project-x", lead: true },
      { app: "wiki", role: "user" },
    ];
    expect(teamsOf(given)).toEqual([
      { name: "crm", member: true, lead: true },
      { name: "project-x", member: false, lead: true },
    ]);
  });
});

const access: PersonAccess = {
  tenant: "acme",
  subject: "u1",
  positions: [{ name: "engineer" }],
  teams: [{ name: "crm", member: true }],
  onTenant: { object: "tenant:acme", held: [], roles: [], permissions: [] },
  apps: [
    {
      object: "app:acme/odoo",
      app: "odoo",
      held: [{ role: "user", team: "crm", carries: [] }],
      roles: ["user"],
      permissions: [],
    },
    {
      object: "app:acme/wiki",
      app: "wiki",
      held: [
        { role: "user", position: "engineer", carries: [] },
        { role: "user", team: "crm", carries: [] },
      ],
      roles: ["user"],
      permissions: [],
    },
  ],
};

describe("what a person holds through a team", () => {
  it("is not shown as given to the person themselves", () => {
    expect(personCell(access, "odoo", "user")).toEqual({ kind: "inherited", positions: [], teams: ["crm"] });
    expect(personCell(access, "wiki", "user")).toEqual({ kind: "inherited", positions: ["engineer"], teams: ["crm"] });
  });

  it("stays when the position that brings it too is unticked", () => {
    const lost = new Set(["engineer"]);
    expect(pendingCell(access, new Map(), lost, "wiki", "user").kind).toBe("inherited");
  });

  it("names the team on the access page", () => {
    const html = text(
      render(<PersonAccessView id="u1" />, [
        [["admin", "access", "person", "u1"], access],
        [["admin", "teams"], teams],
        [["admin", "positions"], { tenant: "acme", shipped: [], positions: [] }],
        [["admin", "apps", "status"], { apps: [] }],
      ]),
    );
    expect(html).toContain("Teams");
    expect(html).toContain("CRM member");
    expect(html).toContain("through the team CRM");
  });
});
