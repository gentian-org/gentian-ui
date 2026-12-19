import type { AppRow } from "./AppsSection";

/** The sections of the Apps tab, in the order shown. */
export const APP_KINDS = ["app", "service", "bridge", "action"] as const;
export type AppKind = (typeof APP_KINDS)[number];

/**
 * What a row is: an app people open, a service (an app nobody opens, which
 * programs call), a bridge or an action. A row the cluster says nothing about
 * (not on it yet, or an operator older than the class) is an app, as the tab
 * listed everything before.
 */
export function kindOf(row: AppRow): AppKind {
  const state = row.state;
  if (state?.class === "bridge") return "bridge";
  if (state?.class === "action") return "action";
  if (state?.launch === "none") return "service";
  return "app";
}

/** One component that uses another, and for what. */
export type AppUser = { profile: string; contract?: string };

/**
 * Who uses a component: the installed components whose profile names it as
 * the provider of a contract, and the bridges that connect it. A bridge is
 * listed with its app instead, and the app's own add-ons are part of it, so
 * neither is a user worth a warning of its own beyond the bridge.
 */
export function usersOf(profile: string, rows: AppRow[]): AppUser[] {
  const users: AppUser[] = [];
  for (const row of rows) {
    if (row.profile === profile) continue;
    for (const use of row.state?.uses ?? []) {
      if (use.provider === profile) users.push({ profile: row.profile, contract: use.contract });
    }
    if (row.state?.bridgeOf === profile) users.push({ profile: row.profile });
  }
  return users;
}

/** A row of a section, with what is shown under it. */
export type AppEntry = {
  row: AppRow;
  /** Its bridges, and add-ons git lists as apps of their own. */
  children: AppRow[];
  /** The other components that use it, by profile, each once. */
  usedBy: string[];
};

/**
 * The tab's sections. A bridge whose app is installed is shown under that
 * app, and so is an add-on git also lists on its own; neither is then a row
 * of its own section, so nobody takes one for an app they do not know.
 */
export function groupApps(rows: AppRow[]): Record<AppKind, AppEntry[]> {
  const profiles = new Set(rows.map((row) => row.profile));
  const parentOf = new Map<string, string>();
  for (const row of rows) {
    const bridged = row.state?.bridgeOf;
    if (bridged && profiles.has(bridged)) parentOf.set(row.profile, bridged);
    const addons = [...(row.declared?.addons ?? []), ...(row.state?.addons ?? []).map((addon) => addon.profile)];
    for (const addon of addons) {
      if (addon !== row.profile && profiles.has(addon)) parentOf.set(addon, row.profile);
    }
  }
  const groups: Record<AppKind, AppEntry[]> = { app: [], service: [], bridge: [], action: [] };
  for (const row of rows) {
    if (parentOf.has(row.profile)) continue;
    const users = usersOf(row.profile, rows).filter((user) => parentOf.get(user.profile) !== row.profile);
    groups[kindOf(row)].push({
      row,
      children: rows.filter((child) => parentOf.get(child.profile) === row.profile),
      usedBy: [...new Set(users.map((user) => user.profile))],
    });
  }
  return groups;
}
