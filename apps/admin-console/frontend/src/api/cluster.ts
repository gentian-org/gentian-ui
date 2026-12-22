import { ApiError, apiFetch } from "@/api/client";

/**
 * One setting of the cluster, as the director describes it.
 *
 * The catalog arrives with the values, so the console renders the screen
 * from one answer and holds no list of its own. A setting with no `value` is
 * unset in the claim, which is a different thing from set to nothing: the
 * schema's default applies, and the screen says so rather than showing a blank
 * box that looks like someone cleared it.
 */
export type ClusterSetting = {
  /** Dotted path within the claim's spec, e.g. "mail.serviceMode". */
  path: string;
  /** What this setting is for, written for the person changing it. */
  doc: string;
  /** The values it accepts, when it is a closed set. */
  oneOf?: string[];
  /** What the claim carries now. Absent when the claim does not set it. */
  value?: string;
  /**
   * What applies while the setting is unset, from the Cluster XRD. Absent
   * when the schema declares no default, which is itself the answer: nothing
   * is applied, and the screen must not invent a value.
   */
  default?: string;
};

export type ClusterSettingsResponse = {
  cluster: string;
  settings: ClusterSetting[];
};

/**
 * The outcome of a write, which is a commit rather than a save.
 *
 * 202 means git has the change and the cluster does not yet, and `commit` is
 * the handle to follow it. 200 means the state asked for already held and
 * nothing was committed.
 */
export type ClusterSettingsWriteResult = {
  status: string;
  commit?: string;
  /** False when the request changed nothing. */
  changed: boolean;
};

export function fetchClusterSettings() {
  return apiFetch<ClusterSettingsResponse>("/cluster/settings");
}

export async function updateClusterSettings(
  settings: Record<string, string>,
): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>("/cluster/settings", {
    method: "PATCH",
    body: JSON.stringify({ settings }),
  });
  return { ...body, changed: Boolean(body.commit) };
}

/**
 * One tenant, as the deployments repository has it.
 *
 * From git and not from the cluster: a tenant whose manifest is committed but
 * which the operator has not finished provisioning is still a tenant, and the
 * screen says committed rather than pretending it is absent.
 */
export type ClusterTenant = {
  name: string;
  displayName?: string;
  /** The Keycloak realm this tenant's people live in. */
  realm?: string;
  /** Profile names installed into it. */
  apps: string[];
  /** Its country, ISO 3166-1 alpha-2, when it names one. */
  country?: string;
  /** True for a tenant the director refuses to retire. */
  protected: boolean;
  /** True while a purge is under way: its data is set to be deleted and the
   * tenant goes once the cluster has taken that in. */
  purging?: boolean;
  /** The domain its people sign in under: its own, or <tenant>.<kernel domain>. */
  loginDomain?: string;
  /**
   * True where the tenant's administrators let the platform's administrators
   * sign in to it (spec.platformAccess.adminsEnter): the Enter action then
   * leads to its desktop through the kernel realm. Absent from an older
   * director, which is a no.
   */
  adminsEnter?: boolean;
  /**
   * Whether the person asking may set this tenant's policy, as the director
   * would decide: the cluster's administrators may while the tenant is
   * operated by its cluster, and not in one that administers itself. Absent
   * from an older director, which leaves the deciding to the attempt.
   */
  canSetPolicy?: boolean;
  /** True while the tenant sleeps: it runs nothing and keeps its data. */
  asleep?: boolean;
  /** When a tenant that is kept awake sleeps again, while that is ahead. */
  awakeUntil?: string;
};

export type ClusterTenantsResponse = {
  cluster: string;
  tenants: ClusterTenant[];
};

export function fetchClusterTenants() {
  return apiFetch<ClusterTenantsResponse>("/cluster/tenants");
}

export async function createClusterTenant(
  name: string,
  displayName: string,
  requireMFA = true,
  /** ISO 3166-1 alpha-2; empty names none. */
  country = "",
  /**
   * The platform's administrators may sign in to it as its administrators
   * (spec.platformAccess.adminsEnter). Creating the workspace is the one time
   * the cluster's administrator says so; afterwards it is the workspace's
   * administrators' switch.
   */
  adminsEnter = false,
): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>("/cluster/tenants", {
    method: "POST",
    body: JSON.stringify({
      name,
      displayName,
      requireMFA,
      ...(country ? { country } : {}),
      ...(adminsEnter ? { platformAccess: { adminsEnter: true } } : {}),
    }),
  });
  return { ...body, changed: Boolean(body.commit) };
}

/**
 * The positions a workspace gives the people of another who sign in to it:
 * `user` lets them enter it, `all-apps` also gives them every installed app.
 * The director takes a position of the workspace's own too, and never one
 * that administers.
 */
export const SIGN_IN_POSITIONS = ["user", "all-apps"] as const;

/** One workspace whose people may sign in to another, with what they are given. */
export type TenantSignInSource = {
  tenant: string;
  positions: string[];
  /** Only its people who hold one of these positions of their own workspace. */
  holding?: string[];
};

export type TenantSignIn = {
  tenant: string;
  signInFrom: TenantSignInSource[];
  /** The workspaces this one's people may sign in to. */
  signInTo: string[];
};

export function fetchTenantSignIn(tenant: string) {
  return apiFetch<TenantSignIn>(`/cluster/tenants/${encodeURIComponent(tenant)}/sign-in`);
}

/** Let the people of `source` sign in to `tenant` with the positions given. */
export async function setTenantSignIn(
  tenant: string,
  source: string,
  positions: string[],
): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>(
    `/cluster/tenants/${encodeURIComponent(tenant)}/sign-in/${encodeURIComponent(source)}`,
    { method: "PUT", body: JSON.stringify({ positions }) },
  );
  return { ...body, changed: Boolean(body.commit) };
}

export async function removeTenantSignIn(tenant: string, source: string): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>(
    `/cluster/tenants/${encodeURIComponent(tenant)}/sign-in/${encodeURIComponent(source)}`,
    { method: "DELETE" },
  );
  return { ...body, changed: Boolean(body.commit) };
}

export async function retireClusterTenant(name: string): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>(
    `/cluster/tenants/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );
  return { ...body, changed: Boolean(body.commit) };
}

/**
 * Retire a tenant and delete its data. The answer is the first of two
 * commits; the tenant is listed as purging until the second removes it.
 */
export async function purgeClusterTenant(name: string, keepBundles = false): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>(
    `/cluster/tenants/${encodeURIComponent(name)}/purge`,
    { method: "POST", body: JSON.stringify(keepBundles ? { keepBundles: true } : {}) },
  );
  return { ...body, changed: Boolean(body.commit) };
}

/** Put a tenant to sleep until somebody wakes it. */
export async function hibernateClusterTenant(name: string): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>(
    `/cluster/tenants/${encodeURIComponent(name)}/hibernate`,
    { method: "POST" },
  );
  return { ...body, changed: Boolean(body.commit) };
}

/**
 * Wake a tenant: for a number of days, after which it sleeps again by
 * itself, or for good when no number is given.
 */
export async function wakeClusterTenant(name: string, days?: number): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>(
    `/cluster/tenants/${encodeURIComponent(name)}/wake`,
    { method: "POST", body: JSON.stringify(days ? { for: `${days}d` } : {}) },
  );
  return { ...body, changed: Boolean(body.commit) };
}

/** How an administrator account was handed over: mailed, or a link to show once. */
export type AdminActivation = {
  tenant: string;
  username: string;
  activation: {
    mailed: boolean;
    email?: string;
    link?: string;
    /** Seconds since the epoch. */
    expiresAt?: number;
    actions: string[];
    /** Why a link meant for `email` was not mailed: what the realm answered. */
    mailError?: string;
  };
};

/**
 * Whether a refused activation says "not there yet" rather than "failed".
 *
 * A tenant is a commit first and a tenant on the cluster some minutes later,
 * and the registrar, which reads the cluster, answers for each stage of that:
 * 404 while the cluster has no such tenant, 503 naming the provisioning while
 * its realm's credential or its login domain has not arrived, and 409 while
 * the administrator account does not exist. The screen only ever asks about a
 * tenant the deployments repository has, so each of those is a tenant on its
 * way -- except one whose creation failed (see creationFailed). Every other
 * answer is a failure and is shown as one -- a 503 that does not speak of the
 * tenant is a service that is down, not a tenant to wait for.
 */
export function notThereYet(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  if (err.status === 404 || err.status === 409) return true;
  return (
    err.status === 503 && /still being provisioned|login domain cannot be read/i.test(err.detail ?? "")
  );
}

/**
 * Whether a refused activation says the cluster tried to create the tenant
 * and failed: the registrar answers 424, with Argo CD's message, when the
 * tenant is not on the cluster and the last sync of its Application failed.
 * Not a tenant on its way, so not waited for.
 */
export function creationFailed(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 424;
}

export function activateTenantAdmin(tenant: string, recoveryEmail?: string) {
  return apiFetch<AdminActivation>(`/cluster/tenants/${encodeURIComponent(tenant)}/activate-admin`, {
    method: "POST",
    body: JSON.stringify(recoveryEmail ? { recoveryEmail } : {}),
  });
}

/**
 * What became of the invitation the registrar was asked to send to a tenant's
 * administrator once the tenant is ready. Presence and state, never the
 * address: the registrar keeps that and answers it to nobody.
 */
export type AdminInvitationState = "none" | "pending" | "sent" | "expired" | "not-mailed" | "refused";

export type AdminInvitation = {
  tenant: string;
  state: AdminInvitationState;
  /** Seconds since the epoch, while it is pending. */
  expiresAt?: number;
  /** Why it was not mailed or was refused, as the registrar recorded it. */
  reason?: string;
};

/**
 * Hand the invitation of a tenant's administrator to the registrar. The
 * tenant need not exist yet: the registrar keeps the request and mails the
 * invitation itself when it does, so no page has to stay open for it.
 */
export function requestAdminInvitation(tenant: string, recoveryEmail: string) {
  return apiFetch<AdminInvitation>(`/cluster/tenants/${encodeURIComponent(tenant)}/admin-invitation`, {
    method: "POST",
    body: JSON.stringify({ recoveryEmail }),
  });
}

export function fetchAdminInvitation(tenant: string) {
  return apiFetch<AdminInvitation>(`/cluster/tenants/${encodeURIComponent(tenant)}/admin-invitation`);
}

/** The tenants whose administrator's invitation is waiting. */
export async function fetchPendingAdminInvitations(): Promise<string[]> {
  const body = await apiFetch<{ pending?: { tenant: string }[] }>("/cluster/admin-invitations");
  return (body.pending ?? []).map((entry) => entry.tenant);
}

/** A model the cluster serves from its own weights: one entry of spec.llm.instances. */
export type ModelInstance = {
  name: string;
  modelId: string;
  /** Sizing the instance's own chart reads. Carried through as the claim has it. */
  gpuMemoryUtilization?: string;
  maxModelLen?: string;
  modelCacheSize?: string;
  imageTag?: string;
  toolCallParser?: string;
};

export type ProviderModel = {
  name: string;
  model: string;
  maxTokens?: number;
  mode?: string;
};

/** The APIs a provider's endpoint may speak. Unset is the first. */
export const PROVIDER_APIS = ["openai", "mistral"] as const;

/** An external provider: one entry of spec.llm.providers. */
export type ModelProvider = {
  name: string;
  displayName?: string;
  /** Which API the endpoint speaks; unset is openai. The gateway reads its answers by it. */
  api?: string;
  apiBase: string;
  /**
   * Which property of the shared provider credential holds its token. Never
   * the token. It is the provider's own and follows from its name
   * (`providerKeyProperty`); the director refuses any other.
   */
  apiKeyProperty: string;
  models: ProviderModel[];
};

/** The part of the Cluster claim that decides which models the gateway offers. */
export type ModelSettings = {
  enabled: boolean;
  gpuAcceleration: boolean;
  /**
   * Whether the gateway's own console has a public address. Always present
   * in what is read; left out of a write, the claim's setting stays.
   */
  console?: { enabled: boolean };
  instances: ModelInstance[];
  providers: ModelProvider[];
};

/** The one property a provider's token is kept under: its name with "_" for "-", and "_api_key". */
export function providerKeyProperty(name: string): string {
  return `${name.replace(/-/g, "_")}_api_key`;
}

/**
 * One model under the name the gateway gives it, with what the claim alone
 * says about it. The director reads git and asks neither the gateway nor the
 * vault: `not-offered` is a model the gateway does not list, and `declared`
 * one it lists -- served by the cluster's own instance, or by a provider whose
 * token is the credential named here. `not-served` is what a director answered
 * before the platform ran instances.
 */
export type GatewayModel = {
  name: string;
  kind: "instance" | "provider";
  source: string;
  credential?: string;
  apiKeyProperty?: string;
  state: "not-served" | "not-offered" | "declared";
  reason?: string;
};

export type ClusterModelsResponse = {
  cluster: string;
  settings: ModelSettings;
  models: GatewayModel[];
};

export function fetchClusterModels() {
  return apiFetch<ClusterModelsResponse>("/cluster/models");
}

/** The whole of the settings: a model they do not name is removed from the claim. */
export async function updateClusterModels(settings: ModelSettings): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>("/cluster/models", {
    method: "PUT",
    body: JSON.stringify(settings),
  });
  return { ...body, changed: Boolean(body.commit) };
}

/**
 * A tenant's cap at the model gateway, all its apps together. Each field is
 * optional and one left out caps nothing; `maxBudget` is whole US dollars per
 * `budgetDuration` (e.g. `30d`, `1mo`).
 */
export type ModelAccessBudget = {
  maxBudget?: number;
  budgetDuration?: string;
  rpmLimit?: number;
  tpmLimit?: number;
};

/**
 * What a tenant's apps may use at the model gateway (Tenant.spec.llm), and
 * each of the cluster's models with whether the tenant may use it. A model
 * the cluster serves itself is always allowed; a provider's once the tenant
 * names the provider.
 */
export type TenantModelAccess = {
  tenant: string;
  providers: string[];
  /** Null when no budget is set. */
  budget: ModelAccessBudget | null;
  /** The tenant's administrators may change the providers. */
  delegated: boolean;
  models: (GatewayModel & { allowed: boolean })[];
};

/** The whole of spec.llm, as the director's PUT takes it. */
export type TenantModelAccessBody = {
  providers: string[];
  budget?: ModelAccessBudget | null;
  delegated: boolean;
};

export function modelAccessQueryKey(tenant: string) {
  return ["cluster", "model-access", tenant] as const;
}

export function fetchTenantModelAccess(tenant: string) {
  return apiFetch<TenantModelAccess>(`/cluster/tenants/${encodeURIComponent(tenant)}/model-access`);
}

/** The whole of the tenant's model access: a budget the body leaves out is removed. */
export async function updateTenantModelAccess(
  tenant: string,
  body: TenantModelAccessBody,
): Promise<ClusterSettingsWriteResult> {
  const answer = await apiFetch<{ status: string; commit?: string }>(
    `/cluster/tenants/${encodeURIComponent(tenant)}/model-access`,
    { method: "PUT", body: JSON.stringify(body) },
  );
  return { ...answer, changed: Boolean(answer.commit) };
}

/**
 * One installed app in the cluster's update report (gentian-os
 * docs/concepts/versioning.md §4.2): the build git pins, the build the cluster
 * runs, the newest build its catalog offers, the mode it moves under and
 * what keeps it where it is.
 */
export type UpdateEntry = {
  tenant: string;
  profile: string;
  /** The app an add-on's pin sits in: the entry is that add-on, moved under the app's mode. */
  addonOf?: string;
  pinned?: string;
  running?: string;
  catalogue?: string;
  newest?: string;
  newestVersion?: string;
  outdated: boolean;
  unmet?: string;
  mode: string;
  modeFrom: string;
  held?: string[];
  rollout?: { target?: string; phase?: string; reason?: string; message?: string; movedAt?: string; movedBy?: string };
  ready: boolean;
};

/**
 * Whether an entry's last update failed and is halted: the app is pinned to
 * the build that was asked for, and the move to it was rolled back or did not
 * start. The cluster tries it again only when somebody asks.
 */
export function updateFailed(e: UpdateEntry): boolean {
  return (
    !e.outdated &&
    Boolean(e.pinned) &&
    e.rollout?.target === e.pinned &&
    (e.rollout?.phase === "RolledBack" || e.rollout?.phase === "Failed")
  );
}

export type UpdateReport = {
  cluster: string;
  policy: { mode: string; window?: { start?: string; end?: string; timezone?: string }; apps?: Record<string, string> };
  windowOpen: boolean;
  entries: UpdateEntry[];
  unread?: string[];
  partial?: string;
};

export function fetchClusterUpdates() {
  return apiFetch<UpdateReport>("/cluster/updates");
}

export type MoveOutcome = { tenant: string; profile: string; to?: string; status: string; detail?: string };

/** Move every outdated app, or those named, to the newest build its catalog offers. */
export function moveOutdated(selection: { tenants?: string[]; apps?: string[] }) {
  return apiFetch<{ moved: MoveOutcome[]; skipped: MoveOutcome[] }>("/cluster/updates/move", {
    method: "POST",
    body: JSON.stringify(selection),
  });
}

/** How one tenant's app moves to newer builds; "" removes the override. */
export function setAppUpdateMode(tenant: string, profile: string, mode: string) {
  return apiFetch<{ status: string; commit?: string }>(
    `/cluster/tenants/${encodeURIComponent(tenant)}/apps/${encodeURIComponent(profile)}/update-mode`,
    { method: "PUT", body: JSON.stringify({ mode }) },
  );
}

// --- The platform release the cluster runs (versioning.md §2.1) ------------

/** spec.release as the Cluster claim declares it. */
export type ReleaseSpec = {
  track?: string;
  version?: string;
  autoUpgrade?: string;
  /** The steps by hand are done up to this release. */
  confirmed?: string;
  /** Days after a release's date before the mode takes it; absent, RELEASE_DEFAULT_DELAY_DAYS. */
  delayDays?: number;
};

/** The delay of a claim that names none, and the longest a claim may name (gentian-os versioning.md). */
export const RELEASE_DEFAULT_DELAY_DAYS = 3;
export const RELEASE_MAX_DELAY_DAYS = 90;

/** status.release as the operator wrote it. */
export type ReleaseStatus = {
  state?: string;
  message?: string;
  desired?: string;
  revision?: string;
  image?: string;
  appliedAt?: string;
  available?: string;
  pending?: string;
  pendingNotes?: string;
  /** What a person does for the pending release, where that keeps the mode from taking it. */
  pendingManual?: string;
  /** The newest release with steps by hand that nobody has confirmed; the mode takes nothing while it is set. */
  unconfirmed?: string;
  unconfirmedManual?: string;
  unconfirmedNotes?: string;
  /** A release the mode takes once the cluster's delay has passed, and from when. */
  waiting?: string;
  waitingUntil?: string;
};

export type ReleaseView = {
  cluster: string;
  spec: ReleaseSpec;
  status?: ReleaseStatus;
  platform?: { version?: string; versionLine?: string; build?: string; latestRelease?: string; latestReleaseNotes?: string };
  window?: { start?: string; end?: string; timezone?: string };
  windowOpen: boolean;
  partial?: string;
};

export function fetchClusterRelease() {
  return apiFetch<ReleaseView>("/cluster/release");
}

/** Run a release, or follow a branch: one signed commit by the director. */
export function setClusterRelease(want: ReleaseSpec) {
  return apiFetch<{ status: string; commit?: string }>("/cluster/release", {
    method: "POST",
    body: JSON.stringify(want),
  });
}

/**
 * Say that the steps by hand of the release the cluster runs are done: one
 * signed commit by the director. Until then the cluster's mode takes nothing.
 */
export function confirmClusterRelease() {
  return apiFetch<{ status: string; commit?: string }>("/cluster/release/confirm", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

// --- The cluster roles held by name (iam.md 1.1c) ---------------------------

/** A cluster role an account can hold by name. */
export type ClusterRole =
  | "admin"
  | "securityOfficer"
  | "auditor"
  | "perimeterApprover"
  | "serviceAdmin"
  | "sharedAppsAdmin"
  | "breakGlass";

/**
 * One holder of a cluster role, as the Cluster claim declares it: an account
 * of a tenant's realm, by its subject there. The holder signs in to their own
 * tenant. `scope` is "cluster" or "tenant:<t>"; an entry from an older
 * cluster may lack it (and the reason), which is "cluster".
 */
export type RoleHolder = {
  role: ClusterRole;
  scope?: string;
  tenant: string;
  subject: string;
  username: string;
  email?: string;
  reason?: string;
  expiresAt?: string;
  /**
   * Why the entry grants nothing, as the director says: "expired", or "no
   * longer an administrator of <t>". Absent while it is in effect.
   */
  notInEffect?: string;
};

export function fetchRoleHolders() {
  return apiFetch<{ cluster: string; roles: ClusterRole[]; roleHolders: RoleHolder[] }>("/cluster/role-holders");
}

function roleHolderPath(role: string, tenant: string, subject: string) {
  return `/cluster/role-holders/${encodeURIComponent(role)}/${encodeURIComponent(tenant)}/${encodeURIComponent(subject)}`;
}

/** Give an account a cluster role: one commit to the claim. The director fills in the scope. */
export async function addRoleHolder(
  holder: Pick<RoleHolder, "role" | "tenant" | "subject" | "username" | "email" | "reason" | "expiresAt">,
): Promise<ClusterSettingsWriteResult> {
  const { role, tenant, subject, ...body } = holder;
  const answer = await apiFetch<{ status: string; commit?: string }>(roleHolderPath(role, tenant, subject), {
    method: "PUT",
    body: JSON.stringify(body),
  });
  return { ...answer, changed: Boolean(answer.commit) };
}

export async function removeRoleHolder(holder: RoleHolder): Promise<ClusterSettingsWriteResult> {
  const body = await apiFetch<{ status: string; commit?: string }>(
    roleHolderPath(holder.role, holder.tenant, holder.subject),
    { method: "DELETE" },
  );
  return { ...body, changed: Boolean(body.commit) };
}

/** One person of a tenant's realm, as the registrar lists them. */
export type RolePerson = {
  id: string;
  username: string;
  email?: string;
  name?: string;
  enabled: boolean;
};

/**
 * One tenant's candidates: every person of the platform tenant (`platform`),
 * the administrators of any other.
 */
export type RoleCandidates = {
  tenant: string;
  displayName?: string;
  realm: string;
  platform?: boolean;
  /** Absent where the realm could not be read; `unavailable` then says so. */
  people?: RolePerson[];
  unavailable?: boolean;
};

/** Who could hold a role, from the registrar. */
export function fetchRoleCandidates() {
  return apiFetch<{ cluster: string; complete: boolean; tenants: RoleCandidates[] }>("/cluster/role-candidates");
}

/** One approved privilege exception of one tenant's app, as git has it. */
export type GrantedPrivilege = {
  tenant: string;
  install: string;
  privilege: string;
  approver: string;
  approvedAt: string;
  reason: string;
  expiresAt?: string;
};

/** Every tenant's approved privilege exceptions, from the director. */
export function fetchGrantedPrivileges() {
  return apiFetch<{ cluster: string; privileges: GrantedPrivilege[] }>("/cluster/privileges");
}
