import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ApiError } from "@/api/client";
import {
  deleteRepository,
  fetchCredentials,
  fetchRepositories,
  NeedsConfirmation,
  saveRepository,
  setCredential,
  RELAY_CREDENTIAL,
  type ConfirmationRequired,
  type CredentialStatus,
  type RepositoryInput,
  type RepositoryView,
} from "@/api/credentials";
import type { SetCredentialResult } from "@/api/credentials";
import { fetchClusterSettings } from "@/api/cluster";
import "./admin.css";
import { Trans, useTranslation } from "react-i18next";
import { formatDateTime } from "@/lib/format";

/**
 * Credentials and repositories.
 *
 * Two rules this component exists inside, both enforced by the API rather than
 * here:
 *
 *   No credential value is ever rendered. The API cannot return one, so this
 *   shows whether a value exists, who set it and when — never the value. Lost
 *   credentials are rotated, not recovered, and the form says so.
 *
 *   The API decides what is dangerous. A 428 carries the reason and the string
 *   to retype; this renders that answer. Deciding it here as well would put the
 *   rules in two places, and the copy in the browser is the one an operator can
 *   skip.
 */
/**
 * One vendor's credentials together -- Infomaniak's DNS token beside its AI
 * token, Cloudflare's DNS token beside its tunnel token -- with the platform's
 * own (no provider) first. Within a group, by the name a person reads.
 */
export function groupByProvider(credentials: CredentialStatus[]): [string, CredentialStatus[]][] {
  const groups = new Map<string, CredentialStatus[]>();
  for (const c of credentials) {
    const key = c.provider ?? "";
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)))
    .map(([k, list]) => [k, [...list].sort((x, y) => x.displayName.localeCompare(y.displayName))]);
}

/** How often the list is re-read while a stored value waits to be confirmed. */
export const PENDING_POLL_FAST_MS = 3_000;
export const PENDING_POLL_SLOW_MS = 30_000;
/** How long the fast polling lasts after a save, before it slows down. */
export const PENDING_FAST_WINDOW_MS = 60_000;

/**
 * The list's refetch interval. A value just stored is confirmed by the
 * secret store within seconds, so the list is re-read every few seconds for a
 * minute after a save and then every half minute, for as long as anything is
 * still pending. Nothing pending, no polling: the custodian stops reporting a
 * value as pending once its window has passed, so this always comes to rest.
 */
export function credentialsRefetchInterval(
  credentials: CredentialStatus[] | undefined,
  pollingSince: number | null,
  now: number,
): number | false {
  if (!credentials?.some((c) => c.pending)) return false;
  if (pollingSince !== null && now - pollingSince < PENDING_FAST_WINDOW_MS) {
    return PENDING_POLL_FAST_MS;
  }
  return PENDING_POLL_SLOW_MS;
}

export function CredentialsSection() {
  const { t } = useTranslation();

  const queryClient = useQueryClient();
  // When the last save happened, or when a pending value was first seen on a
  // freshly opened page (stored by someone else a moment ago).
  const [pollingSince, setPollingSince] = useState<number | null>(null);
  const credentialsQuery = useQuery({
    queryKey: ["admin", "credentials"],
    queryFn: fetchCredentials,
    refetchInterval: (query) =>
      credentialsRefetchInterval(query.state.data, pollingSince, Date.now()),
  });
  const anyPending = credentialsQuery.data?.some((c) => c.pending) ?? false;
  useEffect(() => {
    if (anyPending && pollingSince === null) setPollingSince(Date.now());
  }, [anyPending, pollingSince]);
  const repositoriesQuery = useQuery({
    queryKey: ["admin", "repositories"],
    queryFn: fetchRepositories,
  });

  if (credentialsQuery.isLoading) {
    return <p className="admin-console__loading">{t("credentials.loadingCredentials")}</p>;
  }
  if (credentialsQuery.isError) {
    // The message, not a summary of it. apiFetch already distinguishes "the
    // upstream refused this token" from "the service is not reachable", and
    // replacing both with "unavailable" threw away the only text that said
    // which — leaving an operator to guess between a 503, a 502 and a 401.
    const detail = (credentialsQuery.error as Error)?.message ?? "";
    return (
      <section>
        <header className="admin-console__section-head">
          <h2 className="admin-console__section-title">{t("credentials.credentials")}</h2>
        </header>
        <p className="admin-console__error">{t("credentials.credentialsCannotBeReadRight")}</p>
        {detail ? <p className="admin-console__error"><code>{detail}</code></p> : null}
        <button
          type="button"
          className="admin-console__btn"
          onClick={() => void credentialsQuery.refetch()}
        >
          {t("credentials.tryAgain")}</button>
      </section>
    );
  }

  const credentials = credentialsQuery.data ?? [];
  const unsatisfied = credentials.filter((c) => !c.satisfied && !c.pending && !c.optional);

  return (
    <section>
      <header className="admin-console__section-head">
        <div>
          <h2 className="admin-console__section-title">{t("credentials.credentials2")}</h2>
          <p className="admin-console__lead">
            {t("credentials.valuesAreWriteOnlyThis")}</p>
        </div>
        <button
          type="button"
          className="admin-console__btn"
          onClick={() => void credentialsQuery.refetch()}
        >
          {t("credentials.refresh")}</button>
      </header>

      {unsatisfied.length > 0 ? (
        <p className="admin-console__warning" role="status">
          {t("credentials.unsatisfied", { count: unsatisfied.length })}
        </p>
      ) : null}

      {credentials.length === 0 ? (
        <p className="admin-console__empty">{t("credentials.noCredentialsAreDeclaredFor")}</p>
      ) : (
        groupByProvider(credentials).map(([provider, group]) => (
          <div key={provider || "platform"} className="admin-console__group">
            <h3 className="admin-console__group-title">
              {provider
                ? t(`credentials.provider_${provider}`, { defaultValue: provider })
                : t("credentials.providerPlatform")}
            </h3>
            <ul className="admin-console__cards">
              {group.map((credential) => (
                <CredentialCard
                  key={credential.name}
                  credential={credential}
                  onSaved={() => {
                    setPollingSince(Date.now());
                    void queryClient.invalidateQueries({ queryKey: ["admin", "credentials"] });
                  }}
                />
              ))}
            </ul>
          </div>
        ))
      )}

      <RepositoriesPanel
        repositories={repositoriesQuery.data ?? []}
        loading={repositoriesQuery.isLoading}
        onChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ["admin", "repositories"] });
          void queryClient.invalidateQueries({ queryKey: ["admin", "credentials"] });
        }}
      />
    </section>
  );
}

function CredentialCard({
  credential,
  onSaved,
}: {
  credential: CredentialStatus;
  onSaved: () => void;
}) {
  const { t } = useTranslation();

  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  // The mail relay's login is set with the relay itself: one form, and the
  // console writes the relay to the cluster's settings after the login is
  // stored and checked against it.
  const isRelay = credential.name === RELAY_CREDENTIAL;
  const settings = useQuery({
    queryKey: ["admin", "cluster-settings"],
    queryFn: fetchClusterSettings,
    enabled: isRelay && open,
  });
  const current = (path: string) =>
    settings.data?.settings.find((s) => s.path === path)?.value ?? "";
  const [relay, setRelay] = useState<{ host: string; port: string } | null>(null);
  const relayShown = relay ?? { host: current("mail.host"), port: current("mail.port") || "587" };
  const [relayOutcome, setRelayOutcome] = useState<SetCredentialResult["relay"]>(undefined);
  const mutation = useMutation({
    mutationFn: (fields: Record<string, string>) =>
      setCredential(credential.name, fields, isRelay ? relayShown : undefined),
    onSuccess: (answer) => {
      // Clear immediately: a submitted value has no reason to stay in component
      // state, where a later render could put it somewhere it does not belong.
      setValues({});
      setRelay(null);
      setRelayOutcome(answer?.relay);
      setOpen(answer?.relay?.status === "failed");
      onSaved();
    },
  });

  // Keyed by field name for O(1) lookup while rendering each input. Empty
  // when the error is not an ApiError, or carries no fields — an unreachable
  // endpoint, for instance, is not a claim about any one input.
  const fieldErrors: Record<string, string> =
    mutation.error instanceof ApiError && mutation.error.fields
      ? Object.fromEntries(mutation.error.fields.map((fe) => [fe.field, fe.message]))
      : {};

  const needsAttention = !credential.satisfied && !credential.pending && !credential.optional;

  return (
    <li
      className={`admin-console__card${needsAttention ? " admin-console__card--attention" : ""}`}
    >
      <div className="admin-console__card-main">
        <div className="admin-console__card-title">
          {credential.displayName}
          <span
            className={`admin-console__badge ${
              credential.satisfied
                ? "admin-console__badge--ok"
                : credential.pending
                  ? "admin-console__badge--info"
                  : credential.optional
                  ? "admin-console__badge--warn"
                  : "admin-console__badge--danger"
            }`}
          >
            {t(
              credential.satisfied
                ? "credentials.present"
                : credential.pending
                  ? "credentials.pending"
                  : credential.optional
                  ? "credentials.notSet"
                  : "credentials.missing",
            )}
          </span>
          {credential.tenant ? (
            <span className="admin-console__badge">{t("credentials.tenant")}{credential.tenant}</span>
          ) : null}
        </div>

        {credential.description ? (
          <p className="admin-console__card-desc">{credential.description}</p>
        ) : null}

        {/* ESO's verdict, not a guess — a "missing" here means the value is
            genuinely absent from OpenBao rather than that something failed to
            start. */}
        {!credential.satisfied && !credential.pending && credential.reason ? (
          <p className="admin-console__card-meta">{credential.reason}</p>
        ) : null}

        {relayOutcome?.status === "written" ? (
          <p className="admin-console__success">
            {t("credentials.relayWritten", { host: relayOutcome.host, port: relayOutcome.port })}
          </p>
        ) : null}
        {relayOutcome?.status === "failed" ? (
          <p className="admin-console__error">
            {t("credentials.relayFailed", {
              host: relayOutcome.host,
              port: relayOutcome.port,
              detail: String(relayOutcome.detail ?? ""),
            })}
          </p>
        ) : null}

        {credential.setBy ? (
          <p className="admin-console__card-meta">
            {credential.updatedAt
              ? t("credentials.setByOn", {
                  who: credential.setBy,
                  when: formatDateTime(credential.updatedAt),
                })
              : t("credentials.setBy", { who: credential.setBy })}
          </p>
        ) : null}
      </div>

      {open ? null : (
        <div className="admin-console__card-aside">
          <button type="button" className="admin-console__btn" onClick={() => setOpen(true)}>
            {credential.satisfied ? "Replace" : "Supply"}
          </button>
        </div>
      )}

      {open ? (
        <form
          className="admin-console__card-footer"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate(values);
          }}
        >
          <div className="admin-console__stack">
            {isRelay ? (
              <>
                <label className="admin-console__label">
                  <span className="admin-console__label-text">{t("credentials.relayHost")}</span>
                  <input
                    type="text"
                    autoComplete="off"
                    required
                    value={relayShown.host}
                    placeholder={"smtp.example.org"}
                    onChange={(event) => setRelay({ ...relayShown, host: event.target.value.trim() })}
                  />
                </label>
                <label className="admin-console__label">
                  <span className="admin-console__label-text">{t("credentials.relayPort")}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={relayShown.port}
                    placeholder={"587"}
                    onChange={(event) => setRelay({ ...relayShown, port: event.target.value.trim() })}
                  />
                </label>
                <p className="admin-console__hint">{t("credentials.relayHint")}</p>
              </>
            ) : null}
            {credential.fields.map((field) => {
              const fieldError = fieldErrors[field.key];
              return (
                <label key={field.key} className="admin-console__label">
                  <span className="admin-console__label-text">{field.key}</span>
                  <input
                    type={field.secret ? "password" : "text"}
                    autoComplete={field.secret ? "new-password" : "off"}
                    value={values[field.key] ?? ""}
                    placeholder={field.example}
                    aria-invalid={fieldError ? true : undefined}
                    onChange={(event) =>
                      setValues((prev) => ({ ...prev, [field.key]: event.target.value }))
                    }
                  />
                  {/* Attributed to this field by the API — audience, claims and
                      the rest stay a form-level message below, because the
                      target rejecting basic auth cannot say which half was
                      wrong, and guessing one would point at the wrong box. */}
                  {fieldError ? <span className="admin-console__field-error">{fieldError}</span> : null}
                </label>
              );
            })}
          </div>

          {/* Validation runs against the real endpoint before anything is
              stored, so a rejection here is the target refusing the value —
              not a format check this form invented. Shown only when the
              failure is not already attributed to a field above, so the same
              reason is not repeated once per box and once as a banner. */}
          {mutation.isError && Object.keys(fieldErrors).length === 0 ? (
            <p className="admin-console__error">{(mutation.error as Error).message}</p>
          ) : null}

          <div className="admin-console__actions">
            <button
              type="submit"
              className="admin-console__btn admin-console__btn--primary"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? "Validating…" : "Save"}
            </button>
            <button
              type="button"
              className="admin-console__btn admin-console__btn--quiet"
              onClick={() => setOpen(false)}
            >
              {t("credentials.cancel")}</button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

function RepositoriesPanel({
  repositories,
  loading,
  onChanged,
}: {
  repositories: RepositoryView[];
  loading: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation();

  const [pending, setPending] = useState<{
    name: string;
    input?: RepositoryInput;
    detail: ConfirmationRequired;
  } | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  // What the director said it did. A change is a commit the cluster applies
  // on its next sync, so the list below does not move at once; without this
  // sentence an accepted change looks like one that did nothing.
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<{ name: string } & RepositoryInput>({
    name: "",
    // apps, not deployments: an additive catalog alongside the cluster's is
    // what a tenant adds. deployments repoints what everything reconciles from,
    // which the API guards with a retype — offering it as an equal choice here
    // would invite the dangerous one by accident.
    role: "apps",
    type: "git",
    url: "",
    branch: "",
  });

  const run = async (name: string, input?: RepositoryInput, confirm?: string) => {
    setError(null);
    setNotice(null);
    // One already listed is changed where it is declared -- its tenant's, or
    // the cluster's own -- rather than wherever this console happens to run.
    const existing = repositories.find((repo) => repo.name === name);
    try {
      const change = input
        ? await saveRepository(name, { ...input, confirm }, existing)
        : await deleteRepository(name, confirm, existing);
      setNotice(change.message ?? null);
      setPending(null);
      setTyped("");
      setAdding(false);
      setDraft({ name: "", role: "apps", type: "git", url: "", branch: "" });
      onChanged();
    } catch (err) {
      if (err instanceof NeedsConfirmation) {
        setPending({ name, input, detail: err.detail });
        setTyped("");
        return;
      }
      setError((err as Error).message);
    }
  };

  return (
    <div className="admin-console__subsection">
      <h3 className="admin-console__subsection-title">{t("credentials.repositories")}</h3>
      <p className="admin-console__lead">
        {t("credentials.whereYourAppsComeFrom")}</p>

      {error ? <p className="admin-console__error">{error}</p> : null}
      {notice ? <p className="admin-console__hint" role="status">{notice}</p> : null}

      {/* Adding a repository. The API already accepted this — saveRepository has
          existed since the panel did — but nothing ever called it with an input,
          so the capability was reachable only by hand. A tenant admin could see
          their repositories and not add one. */}
      {adding ? (
        <form
          className="admin-console__form"
          onSubmit={(event) => {
            event.preventDefault();
            const { name, ...input } = draft;
            void run(name.trim(), {
              ...input,
              url: input.url.trim(),
              branch: input.branch?.trim() || undefined,
            });
          }}
        >
          <label className="admin-console__field">
            <span className="admin-console__label-text">{t("credentials.name")}</span><input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder={t("credentials.myCatalogue")}
              required
            />
          </label>
          <label className="admin-console__field">
            <span className="admin-console__label-text">{t("credentials.repositoryUrl")}</span><input
              value={draft.url}
              onChange={(e) => setDraft({ ...draft, url: e.target.value })}
              placeholder={t("credentials.httpsGithubComAcmeGentian")}
              required
            />
          </label>
          <label className="admin-console__field">
            <span className="admin-console__label-text">{t("credentials.kind")}</span><select
              value={draft.type}
              onChange={(e) => setDraft({ ...draft, type: e.target.value as "git" | "oci" })}
            >
              <option value="git">{t("credentials.git")}</option>
              <option value="oci">{t("credentials.oci")}</option>
            </select>
          </label>
          {draft.type === "git" ? (
            <label className="admin-console__field">
              <span className="admin-console__label-text">{t("credentials.branch")}</span><input
                value={draft.branch ?? ""}
                onChange={(e) => setDraft({ ...draft, branch: e.target.value })}
                placeholder={t("credentials.main")}
              />
            </label>
          ) : null}
          <p className="admin-console__hint">
            {t("credentials.anAdditiveAppCatalogueFor")}</p>
          <div className="admin-console__edit-actions">
            <button type="submit" className="admin-console__btn admin-console__btn--primary">
              {t("credentials.addRepository")}</button>
            <button
              type="button"
              className="admin-console__btn"
              onClick={() => {
                setAdding(false);
                setError(null);
              }}
            >
              {t("credentials.cancel2")}</button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="admin-console__btn admin-console__btn--primary"
          onClick={() => setAdding(true)}
        >
          {t("credentials.addARepository")}</button>
      )}

      {loading ? (
        <p className="admin-console__loading">{t("credentials.loadingRepositories")}</p>
      ) : repositories.length === 0 ? (
        <p className="admin-console__empty">{t("credentials.noRepositoriesAreConfiguredFor")}</p>
      ) : (
        <ul className="admin-console__cards">
          {repositories.map((repo) => (
            <li key={repo.name} className="admin-console__card">
              <div className="admin-console__card-main">
                <div className="admin-console__card-title">
                  {repo.name}
                  <span className="admin-console__badge admin-console__badge--info">
                    {repo.role}
                  </span>
                  <span className="admin-console__badge">{repo.type}</span>
                  {!repo.owned ? <span className="admin-console__badge">{t("credentials.cluster")}</span> : null}
                </div>
                <p className="admin-console__card-meta">
                  <code>{repo.url}</code>
                  {repo.branch ? ` (${repo.branch})` : ""}
                </p>
              </div>
              {repo.owned ? (
                <div className="admin-console__card-aside">
                  <button
                    type="button"
                    className="admin-console__btn admin-console__btn--danger"
                    onClick={() => void run(repo.name)}
                  >
                    {t("credentials.remove")}</button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {/* The danger zone. It appears only when the API says an operation is
          dangerous, and it repeats the exact string the API will compare —
          so the console cannot drift into asking for the wrong confirmation,
          or into skipping one. */}
      {pending ? (
        <div className="admin-console__danger" role="alertdialog" aria-labelledby="danger-zone-title">
          <h4 id="danger-zone-title" className="admin-console__danger-title">
            {t("credentials.thisCannotBeUndone")}</h4>
          <p>{pending.detail.error}</p>
          <label className="admin-console__label">
            <span className="admin-console__label-text">
                    <Trans
                      i18nKey="credentials.typeToConfirm"
                      values={{ name: pending.detail.confirmWith }}
                      components={{ code: <code /> }}
                    />
                  </span>
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
            />
          </label>
          <div className="admin-console__edit-actions">
            <button
              type="button"
              className="admin-console__btn admin-console__btn--danger-solid"
              disabled={typed !== pending.detail.confirmWith}
              onClick={() => void run(pending.name, pending.input, typed)}
            >
              {t("credentials.iUnderstandContinue")}</button>
            <button
              type="button"
              className="admin-console__btn"
              onClick={() => {
                setPending(null);
                setTyped("");
              }}
            >
              {t("credentials.cancel3")}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
