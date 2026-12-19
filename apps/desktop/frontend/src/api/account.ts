import { getAccessToken } from "@/auth/oidc";

const API_BASE = "/api/v1";

export type AccountProfile = {
  email: string | null;
  firstName: string;
  lastName: string;
  username: string | null;
  totpConfigured: boolean;
  totpPending: boolean;
};

export type AccountSession = {
  id: string | null;
  ipAddress: string | null;
  started: number | null;
  lastAccess: number | null;
  current: boolean;
  clients: Array<{ clientName?: string }>;
};

async function accountFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAccessToken();
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.body && !(init.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!response.ok) {
    let detail = "";
    try {
      const body = (await response.json()) as { detail?: unknown; error?: string };
      const said = typeof body.detail === "string" ? body.detail : body.error;
      if (said) {
        detail = `: ${said}`;
      }
    } catch {
      // ignore
    }
    throw new Error(`Account request failed${detail}`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : (undefined as T);
}

export function fetchAccountProfile() {
  return accountFetch<AccountProfile>("/account/");
}

export function updateAccountProfile(body: { firstName?: string; lastName?: string }) {
  return accountFetch<AccountProfile>("/account/profile", {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function fetchAccountSessions() {
  return accountFetch<AccountSession[]>("/account/sessions");
}

export function revokeAccountSession(sessionId: string) {
  return accountFetch<void>(`/account/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });
}

export function revokeAllAccountSessions() {
  return accountFetch<void>("/account/sessions/revoke-all", { method: "POST" });
}

// A team's lead: the teams they lead, and each one's members. The registrar
// decides whether the caller leads the team a path names.

export type LedTeam = { name: string; title?: string };
export type TeamPerson = { id: string; username?: string; name?: string };
export type TeamPeople = { team: string; members: TeamPerson[]; leads: TeamPerson[] };

function teamPath(team: string) {
  return `/account/teams/${encodeURIComponent(team)}`;
}

export function fetchLedTeams() {
  return accountFetch<{ leads: LedTeam[] }>("/account/teams");
}

export function fetchTeamPeople(team: string) {
  return accountFetch<TeamPeople>(`${teamPath(team)}/members`);
}

export function searchTeamCandidates(team: string, search: string) {
  return accountFetch<{ people: TeamPerson[] }>(
    `${teamPath(team)}/candidates?search=${encodeURIComponent(search.trim())}`,
  );
}

export function changeTeamMember(team: string, person: string, add: boolean) {
  return accountFetch<{ changed: boolean }>(`${teamPath(team)}/members/${add ? "add" : "remove"}`, {
    method: "POST",
    body: JSON.stringify({ person }),
  });
}
