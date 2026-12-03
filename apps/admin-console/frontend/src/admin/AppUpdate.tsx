/* SPDX-License-Identifier: Apache-2.0 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { fetchAppUpdates, updateApp } from "@/api/admin";
import { updateFailed, type UpdateEntry } from "@/api/cluster";
import "./admin.css";

/**
 * How one app stands on updates, in the words a workspace's administrator
 * acts on: up to date, a newer build and who moves it, an update under way,
 * or an update that failed -- and then why, that updating is halted, and the
 * retry.
 *
 * A retry is offered to everyone who sees this: whoever may install in the
 * workspace may ask again, whatever mode the app moves under, and the
 * director refuses anyone else. Moving to a newer build is offered only
 * where the app's mode leaves it to the workspace.
 */
export function AppUpdateView({
  entry,
  busy,
  outcome,
  onUpdate,
}: {
  entry: UpdateEntry;
  busy: boolean;
  outcome: string | null;
  onUpdate: () => void;
}) {
  const { t } = useTranslation();
  const moving = entry.rollout?.phase === "Exporting" || entry.rollout?.phase === "Rolling";
  const failed = updateFailed(entry);
  const who =
    entry.mode === "tenant" ? t("apps.updateModeTenant") : entry.mode === "manual" ? t("apps.updateModeManual") : t("apps.updateModeLatest");
  const button = (label: string) => (
    <button type="button" className="admin-console__btn" disabled={busy} onClick={onUpdate}>
      {label}
    </button>
  );
  return (
    <>
      {failed ? (
        <>
          <div className="admin-console__error">
            {t("apps.updateFailed", { reason: entry.rollout?.message || entry.rollout?.reason || t("apps.updateNoReason") })}
          </div>
          <div>{t("apps.updateHalted")}</div>
          <div>{button(t("apps.updateRetry"))}</div>
        </>
      ) : moving ? (
        <div>{t("apps.updateMoving")}</div>
      ) : entry.unmet ? (
        <div>{t("apps.updateUnmet", { why: entry.unmet })}</div>
      ) : entry.outdated ? (
        <>
          <div>{t("apps.updateAvailable", { version: entry.newestVersion ?? "" }).trim()}</div>
          <div className="admin-console__meta">{who}</div>
          {(entry.held ?? []).map((why) => (
            <div key={why} className="admin-console__meta">
              {why}
            </div>
          ))}
          {entry.mode === "tenant" ? <div>{button(t("apps.updateNow"))}</div> : null}
        </>
      ) : (
        <>
          <div>{t("apps.updateCurrent")}</div>
          <div className="admin-console__meta">{who}</div>
        </>
      )}
      {outcome ? (
        <div className="admin-console__meta" role="status">
          {outcome}
        </div>
      ) : null}
    </>
  );
}

/** The update standing of one installed app, read for the whole workspace once. */
export function AppUpdatePart({ profile }: { profile: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<string | null>(null);
  const report = useQuery({ queryKey: ["admin", "apps", "updates"], queryFn: fetchAppUpdates });
  const update = useMutation({
    mutationFn: () => updateApp(profile),
    onSuccess: (answer) => {
      setOutcome(answer.status === "retried" ? t("apps.updateRetried") : t("apps.updateAsked"));
      void queryClient.invalidateQueries({ queryKey: ["admin", "apps"] });
    },
    onError: (err: Error) => setOutcome(err.message),
  });
  if (report.isLoading) {
    return <>{t("apps.updateLoading")}</>;
  }
  const entry = report.data?.entries.find((e) => e.profile === profile && !e.addonOf);
  if (!entry) {
    return <>{t("apps.unknown")}</>;
  }
  return <AppUpdateView entry={entry} busy={update.isPending} outcome={outcome} onUpdate={() => update.mutate()} />;
}
