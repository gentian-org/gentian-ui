import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  confirmClusterRelease,
  fetchClusterRelease,
  RELEASE_DEFAULT_DELAY_DAYS,
  RELEASE_MAX_DELAY_DAYS,
  setClusterRelease,
  type ReleaseSpec,
} from "@/api/cluster";
import { formatDateTime } from "@/lib/format";
import "./admin.css";

const MODES = ["none", "patch", "minor"] as const;

export const RELEASE_QUERY_KEY = ["admin", "cluster", "release"] as const;

/**
 * The platform release this cluster runs (gentian-os
 * docs/concepts/versioning.md §2.1): what the Cluster claim declares, what
 * the operator applied and what the release index offers under the
 * cluster's autoUpgrade mode. The writes are the director's set-release
 * and confirm-release actions, each a signed commit; the operator moves the
 * cluster from there.
 */
export function ReleaseSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<string | null>(null);
  const [version, setVersion] = useState("");
  const [mode, setMode] = useState<string>("");
  const [track, setTrack] = useState("");
  const [delay, setDelay] = useState("");

  const view = useQuery({ queryKey: RELEASE_QUERY_KEY, queryFn: fetchClusterRelease });
  const refresh = () => queryClient.invalidateQueries({ queryKey: RELEASE_QUERY_KEY });

  const set = useMutation({
    mutationFn: (want: ReleaseSpec) => setClusterRelease(want),
    onSuccess: (answer) => {
      setOutcome(answer.status === "unchanged" ? t("release.unchanged") : t("release.committed"));
      setVersion("");
      setTrack("");
      setDelay("");
      void refresh();
    },
    onError: (err: Error) => setOutcome(err.message),
  });

  const confirm = useMutation({
    mutationFn: () => confirmClusterRelease(),
    onSuccess: (answer) => {
      setOutcome(answer.status === "unchanged" ? t("release.unchanged") : t("release.confirmedNow"));
      void refresh();
    },
    onError: (err: Error) => setOutcome(err.message),
  });

  if (view.isLoading) {
    return <p className="admin-console__loading">{t("release.loading")}</p>;
  }
  if (view.isError || !view.data) {
    return <p className="admin-console__error">{t("release.unavailable")}</p>;
  }
  const data = view.data;
  const spec = data.spec ?? {};
  const status = data.status ?? {};
  const currentMode = spec.autoUpgrade || "none";
  const currentDelay = spec.delayDays ?? RELEASE_DEFAULT_DELAY_DAYS;
  const wantMode = mode || currentMode;
  // The delay belongs to a mode that takes releases by itself.
  const delayApplies = wantMode !== "none";
  // The release the form sets: the one typed, or the one the claim names,
  // so that the mode or the delay changes without typing the version again.
  const wantVersion = version || spec.version || "";
  const window =
    data.window?.start && data.window?.end
      ? `${data.window.start}–${data.window.end} ${data.window.timezone ?? "UTC"}`
      : t("release.anyTime");

  return (
    <section>
      <header className="admin-console__section-head">
        <div>
          <h2 className="admin-console__section-title">{t("release.title")}</h2>
          <p className="admin-console__lead">{t("release.lead")}</p>
        </div>
      </header>
      {data.partial ? <p className="admin-console__error">{t("release.partial", { detail: data.partial })}</p> : null}
      {outcome ? <p className="admin-console__meta" role="status">{outcome}</p> : null}

      <dl className="admin-console__facts">
        <dt>{t("release.declared")}</dt>
        <dd>
          {spec.version
            ? t("release.runsVersion", { version: spec.version, mode: currentMode })
            : spec.track
              ? t("release.followsTrack", { track: spec.track })
              : t("release.undeclared")}
        </dd>
        {spec.version && currentMode !== "none" ? (
          <>
            <dt>{t("release.delay")}</dt>
            <dd>{t("release.delayDays", { count: currentDelay })}</dd>
          </>
        ) : null}
        {spec.confirmed ? (
          <>
            <dt>{t("release.confirmed")}</dt>
            <dd>{t("release.confirmedUpTo", { version: spec.confirmed })}</dd>
          </>
        ) : null}
        <dt>{t("release.applied")}</dt>
        <dd>
          {status.revision ? (
            <>
              <span className="admin-console__mono">{status.revision}</span> ({status.image}){" "}
            </>
          ) : null}
          {status.state ? `${status.state}: ${status.message ?? ""}` : t("release.notYetApplied")}
        </dd>
        <dt>{t("release.operator")}</dt>
        <dd>
          {data.platform?.version ? (
            <>
              {data.platform.version} <span className="admin-console__mono">{data.platform.build}</span>
            </>
          ) : (
            "—"
          )}
        </dd>
        <dt>{t("release.window")}</dt>
        <dd>
          {window} {data.windowOpen ? t("release.windowOpen") : t("release.windowClosed")}
        </dd>
      </dl>

      {status.available ? (
        <p className="admin-console__meta">{t("release.available", { version: status.available, mode: currentMode })}</p>
      ) : null}
      {status.waiting ? (
        <div className="admin-console__notice">
          <p>
            {t("release.waiting", {
              version: status.waiting,
              when: status.waitingUntil ? formatDateTime(status.waitingUntil) : "",
              count: currentDelay,
            })}
          </p>
          <button
            type="button"
            className="admin-console__btn"
            disabled={set.isPending}
            onClick={() => set.mutate({ version: status.waiting, autoUpgrade: currentMode })}
          >
            {t("release.take", { version: status.waiting })}
          </button>
        </div>
      ) : null}
      {status.unconfirmed ? (
        <div className="admin-console__notice admin-console__notice--warning">
          <p>
            {t("release.unconfirmed", { version: status.unconfirmed })}{" "}
            {status.unconfirmedManual ? t("release.needs", { manual: status.unconfirmedManual }) : null}{" "}
            {status.unconfirmedNotes ? (
              <a href={status.unconfirmedNotes} target="_blank" rel="noreferrer">
                {t("release.notes")}
              </a>
            ) : null}
          </p>
          <button
            type="button"
            className="admin-console__btn admin-console__btn--primary"
            disabled={confirm.isPending}
            onClick={() => {
              if (globalThis.confirm(t("release.confirmAsk", { version: status.unconfirmed }))) confirm.mutate();
            }}
          >
            {t("release.confirm")}
          </button>
        </div>
      ) : null}
      {status.pending ? (
        <div className="admin-console__notice">
          <p>
            {status.pendingManual
              ? t("release.pendingManual", { version: status.pending, manual: status.pendingManual })
              : t("release.pending", { version: status.pending })}{" "}
            {status.pendingNotes ? (
              <a href={status.pendingNotes} target="_blank" rel="noreferrer">
                {t("release.notes")}
              </a>
            ) : null}
          </p>
          <button
            type="button"
            className="admin-console__btn admin-console__btn--primary"
            disabled={set.isPending}
            onClick={() => set.mutate({ version: status.pending, autoUpgrade: currentMode })}
          >
            {t("release.take", { version: status.pending })}
          </button>
        </div>
      ) : null}

      <div className="admin-console__subsection">
        <h3 className="admin-console__subtitle">{t("release.setTitle")}</h3>
        <form
          className="admin-console__form"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!wantVersion) return;
            set.mutate({
              version: wantVersion,
              autoUpgrade: wantMode,
              ...(delayApplies && delay !== "" ? { delayDays: Number(delay) } : {}),
            });
          }}
        >
          <label className="admin-console__field">
            <span className="admin-console__label-text">{t("release.versionLabel")}</span>
            <input
              type="text"
              value={version}
              placeholder={spec.version || "v0.5.1"}
              pattern="^v[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.-]+)?$"
              onChange={(ev) => setVersion(ev.target.value)}
            />
          </label>
          <label className="admin-console__field">
            <span className="admin-console__label-text">{t("release.modeLabel")}</span>
            <select value={wantMode} onChange={(ev) => setMode(ev.target.value)}>
              {MODES.map((m) => (
                <option key={m} value={m}>
                  {t(`release.mode_${m}`)}
                </option>
              ))}
            </select>
          </label>
          {delayApplies ? (
            <label className="admin-console__field">
              <span className="admin-console__label-text">{t("release.delayLabel")}</span>
              <input
                type="number"
                min={0}
                max={RELEASE_MAX_DELAY_DAYS}
                step={1}
                value={delay !== "" ? delay : String(currentDelay)}
                onChange={(ev) => setDelay(ev.target.value)}
              />
              <span className="admin-console__hint">{t("release.delayHint")}</span>
            </label>
          ) : null}
          <button type="submit" className="admin-console__btn" disabled={set.isPending || !wantVersion}>
            {t("release.set")}
          </button>
        </form>
      </div>

      <div className="admin-console__subsection">
        <h3 className="admin-console__subtitle">{t("release.trackTitle")}</h3>
        <p className="admin-console__lead">{t("release.trackLead")}</p>
        <form
          className="admin-console__form"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!track) return;
            set.mutate({ track });
          }}
        >
          <label className="admin-console__field">
            <span className="admin-console__label-text">{t("release.trackLabel")}</span>
            <input type="text" value={track} onChange={(ev) => setTrack(ev.target.value)} />
          </label>
          <button type="submit" className="admin-console__btn" disabled={set.isPending || !track}>
            {t("release.follow")}
          </button>
        </form>
      </div>
    </section>
  );
}
