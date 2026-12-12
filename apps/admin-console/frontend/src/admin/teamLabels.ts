import type { TenantTeam } from "@/api/admin";

/** A team as people read it: the title the tenant gave it, and its name where it gave none. */
export function teamLabel(name: string, teams?: TenantTeam[]) {
  return teams?.find((team) => team.name === name)?.title || name;
}

/** The tenant's teams in the order people look for them: by what they are called. */
export function sortedTeams(teams: TenantTeam[]) {
  return [...teams].sort((a, b) => (a.title || a.name).localeCompare(b.title || b.name));
}
