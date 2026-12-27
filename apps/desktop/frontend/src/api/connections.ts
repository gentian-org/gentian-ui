import { getAccessToken } from "@/auth/oidc";

const API_BASE = "/api/v1/account/connections";

/** How the last round of one kind of data went, for a connection that copies data here. */
export type ConnectionRound = {
  /** The kind: files, calendars, contacts. */
  name: string;
  /** When the round ended, in seconds since the epoch. */
  at: number;
  ok: boolean;
  /** One sentence where there is something to say. */
  detail?: string;
  /** How many items are kept in step. */
  items: number;
  /** Deletions made here that the round holds back, because they are many, until the person decides. */
  held?: HeldDeletions;
};

/** What the person decides about held deletions: move them to the trash at the service, or bring the items back here. */
export type HeldAnswer = "release" | "restore";

export type HeldDeletions = {
  /** How many deletions are held back. */
  count: number;
  /** Present once the person answered and the next round has not acted on it yet. */
  answer?: HeldAnswer;
};

/** A service outside the workspace the person can sign in to. */
export type Connection = {
  name: string;
  service: string;
  connected: boolean;
  /** The kinds of data the connection copies into the workspace; absent for one the agents call. */
  keeps?: string[];
  /** The kinds among `keeps` that are kept in step both ways: what changes here is written back to the service. */
  both?: string[];
  /** True when a kind was switched on after the person connected: they have to connect again. */
  reconnect?: boolean;
  rounds?: ConnectionRound[];
};

export type Connections = {
  /** False where the workspace has no liaison: no app names such a service. */
  available: boolean;
  connections: Connection[];
};

/** A request the desktop or the liaison refused, with the status it was refused with. */
export class ConnectionsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function connectionsFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body) {
    headers["Content-Type"] = "application/json";
  }
  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers, cache: "no-store" });
  if (!response.ok) {
    let detail = "";
    try {
      const body = (await response.json()) as { error?: string; detail?: string };
      detail = body.error ?? body.detail ?? "";
    } catch {
      // ignore
    }
    throw new ConnectionsError(detail || `Request failed (${response.status})`, response.status);
  }
  // An action may answer with nothing at all.
  const text = response.status === 204 ? "" : await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function fetchConnections() {
  return connectionsFetch<Connections>("");
}

/** Starts the sign-in at the service: answers where to send the person. */
export function startConnection(name: string) {
  return connectionsFetch<{ url: string }>(`/${encodeURIComponent(name)}/connect`, {
    method: "POST",
  });
}

export function endConnection(name: string) {
  return connectionsFetch<void>(`/${encodeURIComponent(name)}/disconnect`, { method: "POST" });
}

/**
 * Answers the deletions of one kind that a round holds back; the next round
 * acts on the answer. `count` is the number the person was shown: the answer
 * is refused with 409 when the held deletions changed since.
 */
export function answerHeldDeletions(name: string, kind: string, answer: HeldAnswer, count: number) {
  return connectionsFetch<void>(
    `/${encodeURIComponent(name)}/held/${encodeURIComponent(kind)}`,
    { method: "POST", body: JSON.stringify({ answer, count }) },
  );
}
