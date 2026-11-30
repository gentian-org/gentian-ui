import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  fetchTenantSignIn,
  removeTenantSignIn,
  setTenantSignIn,
  SIGN_IN_POSITIONS,
  type ClusterSettingsWriteResult,
} from "@/api/cluster";
import "./admin.css";

/**
 * The workspaces whose people may sign in to this one.
 *
 * A sign-in between two workspaces of the cluster is the cluster's trust,
 * not one workspace's: the cluster's administrator writes it, and the
 * director commits both workspaces' line at once. The people who arrive are
 * given the positions named here, never one that administers.
 */
export function TenantSignInPanel({
  tenant,
  candidates,
  onCommitted,
  onClose,
}: {
  tenant: string;
  /** The other workspaces of the cluster, which a source is chosen from. */
  candidates: string[];
  onCommitted: (result: ClusterSettingsWriteResult) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const key = ["cluster", "tenants", tenant, "sign-in"];
  const query = useQuery({ queryKey: key, queryFn: () => fetchTenantSignIn(tenant), retry: false });
  const [source, setSource] = useState("");
  const [position, setPosition] = useState<string>(SIGN_IN_POSITIONS[0]);

  const mutation = useMutation({
    mutationFn: (change: { source: string; positions?: string[] }) =>
      change.positions ? setTenantSignIn(tenant, change.source, change.positions) : removeTenantSignIn(tenant, change.source),
    onSuccess: (result) => {
      setSource("");
      onCommitted(result);
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const sources = query.data?.signInFrom ?? [];
  const named = new Set(sources.map((entry) => entry.tenant));
  const free = candidates.filter((name) => name !== tenant && !named.has(name));

  return (
    <div className="admin-console__editor">
      <h3 className="admin-console__card-title">{t("tenants.signInTitle", { tenant })}</h3>
      <p className="admin-console__hint">{t("tenants.signInLead")}</p>
      {query.isLoading ? <p className="admin-console__loading">{t("tenants.signInLoading")}</p> : null}
      {query.isError ? (
        <p className="admin-console__error">{(query.error as Error).message || t("tenants.signInUnavailable")}</p>
      ) : null}
      {mutation.isError ? (
        <p className="admin-console__error">{(mutation.error as Error).message || t("tenants.signInCouldNotChange")}</p>
      ) : null}
      {query.data ? (
        <>
          {sources.length === 0 ? (
            <p className="admin-console__empty">{t("tenants.signInNone")}</p>
          ) : (
            <div className="admin-console__table-wrap">
              <table className="admin-console__table">
                <thead>
                  <tr>
                    <th>{t("tenants.signInSource")}</th>
                    <th>{t("tenants.signInGiven")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sources.map((entry) => (
                    <tr key={entry.tenant}>
                      <td className="admin-console__mono">{entry.tenant}</td>
                      <td>
                        {entry.positions.join(", ")}
                        {entry.holding?.length ? (
                          <div className="admin-console__card-meta">
                            {t("tenants.signInHolding", { positions: entry.holding.join(", ") })}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-console__btn admin-console__btn--danger"
                          disabled={mutation.isPending}
                          onClick={() => mutation.mutate({ source: entry.tenant })}
                        >
                          {t("tenants.signInRemove")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {free.length > 0 ? (
            <form
              className="admin-console__form admin-console__form--plain"
              onSubmit={(event) => {
                event.preventDefault();
                if (source) mutation.mutate({ source, positions: [position] });
              }}
            >
              <SignInFields
                idPrefix={`sign-in-${tenant}`}
                candidates={free}
                source={source}
                position={position}
                onSource={setSource}
                onPosition={setPosition}
              />
              <div className="admin-console__form-footer">
                <button
                  type="submit"
                  className="admin-console__btn admin-console__btn--primary"
                  disabled={!source || mutation.isPending}
                >
                  {t("tenants.signInAdd")}
                </button>
              </div>
            </form>
          ) : null}
        </>
      ) : null}
      <div className="admin-console__editor-footer">
        <button className="admin-console__btn admin-console__btn--quiet" type="button" onClick={onClose}>
          {t("tenants.close")}
        </button>
      </div>
    </div>
  );
}

/**
 * Which workspace's people may sign in, and what they are given. Used where
 * a workspace is created and where an existing one's sign-ins are changed.
 */
export function SignInFields({
  idPrefix,
  candidates,
  source,
  position,
  onSource,
  onPosition,
}: {
  idPrefix: string;
  candidates: string[];
  source: string;
  position: string;
  onSource: (source: string) => void;
  onPosition: (position: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="admin-console__field">
        <label className="admin-console__label" htmlFor={`${idPrefix}-source`}>
          <span className="admin-console__label-text">{t("tenants.signInFrom")}</span>
          <select id={`${idPrefix}-source`} value={source} onChange={(event) => onSource(event.target.value)}>
            <option value="">{t("tenants.signInFromNobody")}</option>
            {candidates.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <p className="admin-console__hint">{t("tenants.signInFromHint")}</p>
      </div>
      {source ? (
        <div className="admin-console__field">
          <label className="admin-console__label" htmlFor={`${idPrefix}-position`}>
            <span className="admin-console__label-text">{t("tenants.signInPosition")}</span>
            <select id={`${idPrefix}-position`} value={position} onChange={(event) => onPosition(event.target.value)}>
              <option value="user">{t("tenants.signInPositionUser")}</option>
              <option value="all-apps">{t("tenants.signInPositionAllApps")}</option>
            </select>
          </label>
          <p className="admin-console__hint">{t("tenants.signInPositionHint")}</p>
        </div>
      ) : null}
    </>
  );
}
