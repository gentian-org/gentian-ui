/**
 * OIDC configuration from Vite env (M1, M3).
 * Public client + PKCE — no client secret in the browser.
 */
import { forgetBackground } from "@/lib/backgroundChoice";
import { forgetShell } from "@/lib/shellMemory";
import { loginPathWithReturnTo } from "@/lib/returnTo";

export type OidcConfig = {
  issuer: string;
  clientId: string;
  redirectUri: string;
  scopes: string;
  authDisabled: boolean;
  /**
   * How a session comes to exist. "pkce": this bundle runs the code flow as a
   * public client and keeps the token. "edge": the Gateway ran the code flow
   * with the zone's one confidential client, keeps the session in its own
   * cookie and forwards the token to the BFF on every request (AD-13); the
   * bundle holds no token, runs no flow and asks the BFF who it is.
   */
  authMode: "pkce" | "edge";
};

const TOKEN_STORAGE_KEY = "gentian.access_token";
const ID_TOKEN_STORAGE_KEY = "gentian.id_token";
const PKCE_VERIFIER_KEY = "gentian.pkce_verifier";
// The realm a user authenticates in depends on their email, so the issuer is not
// known until /auth/login-route has answered. The callback must exchange the code
// against that same realm's token endpoint, and by then the redirect has wiped
// everything but storage — so it is recorded here alongside the verifier.
const ISSUER_KEY = "gentian.oidc_issuer";

type JwtClaims = {
  iss?: string;
  azp?: string;
  exp?: number;
};

function decodeJwtPayload(token: string): JwtClaims | null {
  try {
    const part = token.split(".")[1];
    if (!part) {
      return null;
    }
    const padded = part + "=".repeat((4 - (part.length % 4)) % 4);
    const json = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json) as JwtClaims;
  } catch {
    return null;
  }
}

function realmFromIssuer(issuer: string): string | null {
  const match = issuer.replace(/\/$/, "").match(/\/realms\/([^/]+)$/);
  return match?.[1] ?? null;
}

/**
 * The kernel domain, derived from the configured issuer.
 *
 * Not a guess: the backend builds the browser-facing issuer as
 * `https://id.<kernel-domain>/auth/realms/<realm>` (Settings.idp_public_base_url),
 * so dropping the leading `id.` label is exact. Deriving it here rather than
 * counting labels avoids assuming how deep the domain is.
 */
function kernelDomainFromIssuer(): string | null {
  const issuer = getOidcConfig().issuer;
  if (!issuer) {
    return null;
  }
  try {
    const host = new URL(issuer).hostname;
    return host.startsWith("id.") ? host.slice(3) : null;
  } catch {
    return null;
  }
}

/**
 * Where sign-out should land, for a session in this realm.
 *
 * A tenant member goes back to their own entry — the absolute
 * `https://<tenant>.<kernel-domain>/`, not a path on whichever host happened to
 * be showing. Returning to the apex asks them for an email again, turning every
 * sign-out into a two-stage sign-in, and the realm is already in the token so
 * there is nothing to ask. Platform operators authenticate in the kernel realm
 * and belong on the plain login page.
 */
function logoutLandingForRealm(realm: string | null): string {
  const kernelRealm = realmFromIssuer(getOidcConfig().issuer);
  if (!realm || realm === kernelRealm) {
    return `${window.location.origin}/login`;
  }
  const kernelDomain = getKernelDomain();
  if (!kernelDomain) {
    // Fall back to this origin's login rather than building a bad hostname; the
    // server resolves the realm from whichever host that turns out to be.
    return `${window.location.origin}/login`;
  }
  return `https://${realm}.${kernelDomain}/`;
}

/**
 * Where an already-authenticated session should actually be, if not here.
 *
 * demo.desk.gentian.org (and every tenant host) is canonical for its members.
 * A session can still exist on the shared portal host from before that was
 * true, or from a bookmark, or from a link someone shares out of habit.
 * Rather than leave it there, an authenticated tenant session found
 * on the wrong host is walked over to the right one, carrying the current path so
 * the visit is not lost — cheap to do, since the SSO cookie makes the resulting
 * re-login on the new origin silent.
 *
 * Returns null when there is nothing to do: no session, a platform operator (no
 * tenant host to prefer), or already on the right host.
 */
export function nonCanonicalRedirectTarget(): string | null {
  const config = getOidcConfig();
  if (config.authDisabled) {
    return null;
  }
  const token = sessionStorage.getItem(ID_TOKEN_STORAGE_KEY) ?? sessionStorage.getItem(TOKEN_STORAGE_KEY);
  if (!token) {
    return null;
  }
  const claims = decodeJwtPayload(token);
  const issuer = typeof claims?.iss === "string" ? claims.iss : null;
  if (!issuer) {
    return null;
  }
  const realm = realmFromIssuer(issuer);
  const kernelRealm = realmFromIssuer(config.issuer);
  if (!realm || realm === kernelRealm) {
    return null;
  }
  const kernelDomain = getKernelDomain();
  if (!kernelDomain) {
    return null;
  }
  const canonicalHost = `${realm}.${kernelDomain}`;
  if (window.location.hostname === canonicalHost) {
    return null;
  }
  return `https://${canonicalHost}${window.location.pathname}${window.location.search}`;
}

/** Map in-cluster Keycloak issuers to the browser-facing id.* URL. */
function externalLogoutIssuer(issuer: string): string {
  const normalized = issuer.replace(/\/$/, "");
  const config = getOidcConfig();
  const kernelIssuer = (config.issuer || "").replace(/\/$/, "");
  if (!kernelIssuer || !normalized.includes("/realms/")) {
    return normalized;
  }
  if (!normalized.includes(".svc.cluster.local") && !normalized.includes("://gentian-idp")) {
    return normalized;
  }
  const realm = realmFromIssuer(normalized);
  const kernelBase = kernelIssuer.replace(/\/realms\/[^/]+$/, "");
  return realm ? `${kernelBase}/realms/${realm}` : normalized;
}

/**
 * Build a Keycloak end-session URL when browser logout is supported.
 * Returns null for BFF password-login sessions (confidential client / tenant realm).
 */
export function resolveLogoutUrl(
  idToken: string | null,
  accessToken: string | null,
): string | null {
  const config = getOidcConfig();
  const token = idToken ?? accessToken;
  if (!token || !config.issuer || !config.clientId) {
    return null;
  }

  const claims = decodeJwtPayload(token);
  if (!claims) {
    return null;
  }

  const issuer = typeof claims.iss === "string" ? claims.iss : config.issuer;
  const clientId = typeof claims.azp === "string" ? claims.azp : config.clientId;

  const params = new URLSearchParams({
    client_id: clientId,
    post_logout_redirect_uri: logoutLandingForRealm(realmFromIssuer(issuer)),
  });
  if (idToken) {
    params.set("id_token_hint", idToken);
  }

  return `${externalLogoutIssuer(issuer)}/protocol/openid-connect/logout?${params.toString()}`;
}

/**
 * Deployment configuration, supplied at RUNTIME.
 *
 * window.__GENTIAN_CONFIG__ is written into /config.js by the container's
 * entrypoint from environment variables, and index.html loads it before this
 * bundle. Nothing cluster-, tenant- or app-specific may be read from
 * import.meta.env in production: Vite freezes those at build time, and one image
 * is deployed to every cluster.
 *
 * That is not hypothetical. VITE_OIDC_ISSUER was baked in as the test cluster's
 * https://id.desk.gentian.org/auth/realms/kernel, so every other cluster ran a
 * portal that derived "desk.gentian.org" as its kernel domain and sent tenant
 * sessions from corp.gtn.host to corp.desk.gentian.org — a different deployment.
 *
 * import.meta.env remains only as a fallback for `vite dev`, where no container
 * entrypoint runs and values come from .env.local.
 */
type RuntimeConfig = {
  oidcIssuer?: string;
  oidcClientId?: string;
  oidcScopes?: string;
  authDisabled?: string;
  authMode?: string;
  kernelDomain?: string;
};

function runtimeConfig(): RuntimeConfig {
  return (window as unknown as { __GENTIAN_CONFIG__?: RuntimeConfig }).__GENTIAN_CONFIG__ ?? {};
}

/**
 * The cluster's kernel domain, e.g. "gtn.host".
 *
 * Prefers the value the deployment supplies directly. Falls back to deriving it
 * from the issuer host (id.<kernel-domain>) so a deployment that sets only
 * OIDC_ISSUER still behaves correctly.
 */
export function getKernelDomain(): string | null {
  const explicit = runtimeConfig().kernelDomain;
  if (explicit) {
    return explicit;
  }
  return kernelDomainFromIssuer();
}

export function getOidcConfig(): OidcConfig {
  const runtime = runtimeConfig();
  return {
    issuer: runtime.oidcIssuer || import.meta.env.VITE_OIDC_ISSUER || "",
    clientId: runtime.oidcClientId || import.meta.env.VITE_OIDC_CLIENT_ID || "",
    // Always this origin's own /login, never a build-time constant.
    //
    // The portal is served on several hostnames — the shared one and every
    // tenant's own — and a single baked-in value can only ever be correct for
    // one of them. It used to be VITE_OIDC_REDIRECT_URI, fixed at build time to
    // https://portal.<kernel-domain>/login, so a login that started on
    // <tenant>.<kernel-domain> sent that redirect_uri to Keycloak anyway and
    // finished back on the shared host — the tenant host was never actually
    // canonical, it only looked that way until the token exchange landed
    // somewhere else. The Keycloak client is registered with both the shared
    // origin and every tenant origin (keycloak_portal_client.go), so whichever
    // host initiates the flow is a valid place for it to finish.
    redirectUri: `${window.location.origin}/login`,
    scopes: runtime.oidcScopes || import.meta.env.VITE_OIDC_SCOPES || "openid profile email",
    authDisabled:
      (runtime.authDisabled ?? import.meta.env.VITE_AUTH_DISABLED) === "true",
    authMode: runtime.authMode === "edge" ? "edge" : "pkce",
  };
}

/** True when the Gateway holds the session (AD-13). */
/**
 * The realm's own account console, where a person manages their credentials.
 *
 * Derived from the issuer, which already names the realm: no second source and
 * nothing for this bundle to be told. It opens with the session they hold.
 */
export function accountConsoleUrl(): string {
  const issuer = getOidcConfig().issuer.replace(/\/$/, "");
  return `${issuer}/account/`;
}

export function isEdgeSession(): boolean {
  return getOidcConfig().authMode === "edge";
}

/** Where the edge ends its session: Envoy Gateway's logout path on this host. */
export const EDGE_LOGOUT_PATH = "/oauth2/logout";

/**
 * Where the edge answers a sign-out that ends both sessions: it reads the
 * zone's ID token cookie, sends the person to the realm with the hint that
 * lets it end the session without asking, and names the Gateway's logout as
 * the way back.
 */
export const EDGE_SIGN_OUT_PATH = "/oauth2/sign-out";


function randomUrlSafeString(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function pkceChallengeFromVerifier(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function isAccessTokenExpired(token: string): boolean {
  const claims = decodeJwtPayload(token);
  const exp = claims?.exp;
  if (typeof exp !== "number") {
    return false;
  }
  return Date.now() >= exp * 1000;
}

export function getAccessTokenExpiryMs(token: string): number | null {
  const claims = decodeJwtPayload(token);
  const exp = claims?.exp;
  if (typeof exp !== "number") {
    return null;
  }
  return exp * 1000;
}

/** Clear portal tokens and send the user back to login (unless already there). */
export function redirectToLoginForExpiredSession(): void {
  if (isEdgeSession()) {
    // The edge decides: a request with no live session is sent to sign in.
    window.location.reload();
    return;
  }
  clearAccessToken();
  if (window.location.pathname.startsWith("/login")) {
    return;
  }
  const returnTo = `${window.location.pathname}${window.location.search}`;
  window.location.replace(loginPathWithReturnTo(returnTo));
}

/** Return a stored access token, clearing it when missing or expired. */
export function getAccessToken(): string | null {
  const config = getOidcConfig();
  if (config.authDisabled || config.authMode === "edge") {
    return null;
  }
  const token = sessionStorage.getItem(TOKEN_STORAGE_KEY);
  if (!token) {
    return null;
  }
  if (isAccessTokenExpired(token)) {
    clearAccessToken();
    return null;
  }
  return token;
}

export function setAccessToken(token: string): void {
  sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function setIdToken(token: string): void {
  sessionStorage.setItem(ID_TOKEN_STORAGE_KEY, token);
}

export function clearAccessToken(): void {
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(ID_TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(ISSUER_KEY);
}

export type LoginRedirectOptions = {
  returnTo?: string;
  loginHint?: string;
  idpHint?: string;
  /**
   * Realm issuer to authenticate against, overriding the build-time default.
   *
   * The portal resolves this from the email via /auth/login-route: a tenant
   * member signs in to their own realm, which is where their account and every
   * per-app OIDC client live, and therefore where the SSO session must exist for
   * app launches to reuse it.
   */
  issuer?: string;
  /** Ask the realm for a sign-in even when a session is there (prompt=login). */
  freshSignIn?: boolean;
};

/**
 * Browser OIDC authorization redirect — how every portal sign-in happens.
 *
 * This is what gives the browser a real Keycloak session cookie. The portal used
 * to post credentials to its own backend and exchange them server-side, which
 * left no session for any other application to reuse, so every OIDC app had to
 * authenticate from scratch.
 */
export async function loginRedirect(options: LoginRedirectOptions | string = "/desktop"): Promise<void> {
  const normalized =
    typeof options === "string" ? { returnTo: options } : options;
  const returnTo = normalized.returnTo ?? "/desktop";
  const config = getOidcConfig();
  if (config.authMode === "edge") {
    // Any navigation without a session is the edge's to answer.
    window.location.assign(returnTo);
    return;
  }
  if (config.authDisabled || !config.issuer || !config.clientId) {
    return;
  }

  const issuer = (normalized.issuer || config.issuer).replace(/\/$/, "");
  const verifier = randomUrlSafeString(32);
  sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  sessionStorage.setItem(ISSUER_KEY, issuer);
  const challenge = await pkceChallengeFromVerifier(verifier);

  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: config.scopes,
    state: returnTo,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  if (normalized.loginHint) {
    params.set("login_hint", normalized.loginHint);
  }
  if (normalized.idpHint) {
    params.set("kc_idp_hint", normalized.idpHint);
  }
  if (normalized.freshSignIn) {
    params.set("prompt", "login");
  }

  // Authenticate in the top-level window, never in a frame.
  //
  // The shell opens apps framed, and Keycloak is reachable framed on purpose —
  // the tenant realm clears xFrameOptions so the portal can embed it. But a
  // framed Keycloak is a third-party context, and its cookies are SameSite=None,
  // which browsers accept first-party only. Chrome blocks them in private
  // windows outright and is removing them elsewhere; Safari and Firefox already
  // partition them.
  //
  // The cookie that goes missing first is AUTH_SESSION_ID, which Keycloak sets
  // before the password is even entered and uses to correlate the form POST with
  // the authentication session it started. Without it the flow restarts, so the
  // password is accepted and asked for again — two or three times before a retry
  // happens to land. Whatever finally succeeds leaves no KEYCLOAK_IDENTITY
  // behind, so the session exists on the server and nowhere in the browser, and
  // every app that authenticates through Keycloak prompts as if nobody had
  // signed in. Apps reached through the portal's own ticket bridge are unaffected,
  // which is what makes the failure look app-specific rather than systemic.
  //
  // window.top is same-origin when the shell frames its own pages, and cross-
  // origin framing still permits top navigation for a non-sandboxed frame. The
  // fallback covers the case where the assignment is refused; it is no worse
  // than the previous behavior.
  const authorizeUrl = `${issuer}/protocol/openid-connect/auth?${params}`;
  const topWindow = window.top ?? window;
  try {
    topWindow.location.href = authorizeUrl;
  } catch {
    window.location.href = authorizeUrl;
  }
}

/**
 * A sign-in made now, for an act that asks for one moments before (making a
 * device password). Behind the edge the session is the edge's, and the way to
 * a new sign-in is to end it: the person signs in again, with whatever second
 * factor the realm asks, and comes back to the desktop.
 */
export async function signInAgain(returnTo = "/desktop"): Promise<void> {
  if (isEdgeSession()) {
    const topWindow = window.top ?? window;
    try {
      topWindow.location.assign(EDGE_SIGN_OUT_PATH);
    } catch {
      window.location.assign(EDGE_SIGN_OUT_PATH);
    }
    return;
  }
  await loginRedirect({ returnTo, freshSignIn: true });
}

export async function logoutRedirect(): Promise<void> {
  // The next person at this browser is not shown this one's background or
  // tiles.
  forgetBackground(window.localStorage);
  forgetShell(window.sessionStorage);
  if (isEdgeSession()) {
    // The edge's sign-out, not Keycloak's logout endpoint directly. Only the
    // edge holds the zone's ID token cookie, and Keycloak ends a session
    // without asking only when the logout carries that token as its hint;
    // sent here with a client_id alone, it asked "do you want to log out?"
    // every time. The Admin Console has done this since the edge learnt it.
    window.location.assign(EDGE_SIGN_OUT_PATH);
    return;
  }
  const accessToken = sessionStorage.getItem(TOKEN_STORAGE_KEY);
  const idToken = sessionStorage.getItem(ID_TOKEN_STORAGE_KEY);
  if (accessToken) {
    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
    } catch (e) {
      console.error("Backchannel logout failed", e);
    }
  }
  // Read the realm before clearing, or the token that names it is already gone.
  // Either token carries iss; the id token is not always present.
  const claims = decodeJwtPayload(idToken ?? accessToken ?? "");
  const realm = typeof claims?.iss === "string" ? realmFromIssuer(claims.iss) : null;
  clearAccessToken();
  window.location.replace(logoutLandingForRealm(realm));
}


export function isAuthenticated(): boolean {
  const config = getOidcConfig();
  if (config.authDisabled || config.authMode === "edge") {
    // Behind the edge a request reaches this bundle only with a session.
    return true;
  }
  return getAccessToken() !== null;
}

export async function handleOAuthCallback(): Promise<boolean> {
  if (isEdgeSession()) {
    return false;
  }
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  if (!code) {
    return false;
  }

  const config = getOidcConfig();
  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  if (!config.issuer || !config.clientId || !verifier) {
    return false;
  }

  // The realm that issued the code is the one that must redeem it; falling back
  // to the build-time issuer would send a tenant user's code to the kernel realm.
  const issuer = (sessionStorage.getItem(ISSUER_KEY) || config.issuer).replace(/\/$/, "");
  const tokenUrl = `${issuer}/protocol/openid-connect/token`;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.clientId,
    code,
    redirect_uri: config.redirectUri,
    code_verifier: verifier,
  });

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!response.ok) {
    sessionStorage.removeItem(PKCE_VERIFIER_KEY);
    sessionStorage.removeItem(ISSUER_KEY);
    return false;
  }

  const payload = (await response.json()) as { access_token?: string; id_token?: string };
  if (!payload.access_token) {
    sessionStorage.removeItem(PKCE_VERIFIER_KEY);
    sessionStorage.removeItem(ISSUER_KEY);
    return false;
  }

  setAccessToken(payload.access_token);
  if (payload.id_token) {
    setIdToken(payload.id_token);
  }
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(ISSUER_KEY);

  const state = params.get("state") ?? "/desktop";
  window.history.replaceState({}, "", state.startsWith("/") ? state : `/${state}`);
  return true;
}
