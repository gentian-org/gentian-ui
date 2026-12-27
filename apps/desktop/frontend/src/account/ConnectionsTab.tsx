import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  answerHeldDeletions,
  ConnectionsError,
  endConnection,
  fetchConnections,
  startConnection,
  type HeldAnswer,
} from "@/api/connections";
import type { AccountArrival } from "@/account/arrival";

type ConnectionsTabProps = {
  arrival?: AccountArrival | null;
};

/**
 * A person's own sign-ins at services outside the workspace: those the
 * agents they run call on their behalf, and those whose data the workspace
 * copies into the person's files, calendars and contacts -- one way, or kept
 * in step both ways where the workspace writes changes back. Where a round
 * holds many deletions back, the person decides here whether they go to the
 * service's trash or the items come back. Connect takes them
 * to the service's own sign-in and back here; what the service hands back
 * stays with the platform, never with an agent.
 */
export function ConnectionsTab({ arrival }: ConnectionsTabProps) {
  const { t, i18n } = useTranslation();
  /** The kind as the person reads it; a kind this desktop does not know stays as named. */
  const kind = (name: string) => t(`account.connectionsKind.${name}`, { defaultValue: name });
  const when = (at: number) =>
    new Date(at * 1000).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [notice] = useState<string | null>(() =>
    arrival?.connected ? t("account.connectionsConnected", { name: arrival.connected }) : null,
  );
  const [failed] = useState<string | null>(() =>
    arrival?.failed === "declined"
      ? t("account.connectionsDeclined")
      : arrival?.failed
        ? t("account.connectionsFailed")
        : null,
  );

  const listQuery = useQuery({ queryKey: ["account", "connections"], queryFn: fetchConnections });

  const connect = useMutation({
    mutationFn: (name: string) => startConnection(name),
    onSuccess: ({ url }) => {
      window.location.assign(url);
    },
    onError: (err: Error) => setError(err.message),
  });

  const disconnect = useMutation({
    mutationFn: (name: string) => endConnection(name),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ["account", "connections"] });
    },
    onError: (err: Error) => setError(err.message),
  });

  // The held deletions whose answer the person is changing, as "<connection>/<kind>".
  const [changing, setChanging] = useState<string | null>(null);

  const answerHeld = useMutation({
    mutationFn: (held: { name: string; kind: string; answer: HeldAnswer; count: number }) =>
      answerHeldDeletions(held.name, held.kind, held.answer, held.count),
    onSuccess: async () => {
      setError(null);
      setChanging(null);
      await queryClient.invalidateQueries({ queryKey: ["account", "connections"] });
    },
    onError: async (err: Error) => {
      // The held deletions are not what the person was shown anymore: show them as they are now.
      if (err instanceof ConnectionsError && err.status === 409) {
        setError(t("account.connectionsHeldChanged"));
        setChanging(null);
        await queryClient.invalidateQueries({ queryKey: ["account", "connections"] });
        return;
      }
      setError(err.message);
    },
  });

  const rows = listQuery.data?.connections ?? [];
  const busy = connect.isPending || disconnect.isPending || answerHeld.isPending;

  return (
    <section>
      <p className="shell-panel__hint" style={{ marginBottom: "1rem" }}>
        {t("account.connectionsIntro")}
      </p>
      {notice && (
        <p className="shell-panel__success" role="status">
          {notice}
        </p>
      )}
      {failed && (
        <p className="shell-panel__error" role="alert">
          {failed}
        </p>
      )}
      {error && (
        <p className="shell-panel__error" role="alert">
          {error}
        </p>
      )}
      {listQuery.isLoading && <p>{t("account.loading")}</p>}
      {listQuery.isError && <p className="shell-panel__error">{t("account.connectionsUnavailable")}</p>}
      {listQuery.data && rows.length === 0 && <p>{t("account.connectionsNone")}</p>}
      {rows.length > 0 && (
        <table className="shell-panel__table">
          <thead>
            <tr>
              <th>{t("account.connectionsService")}</th>
              <th>{t("account.connectionsState")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              // The kinds that only arrive here, and those also written back to the service.
              const both = (row.keeps ?? []).filter((name) => (row.both ?? []).includes(name));
              const copied = (row.keeps ?? []).filter((name) => !both.includes(name));
              return (
              <tr key={row.name}>
                <td>
                  <strong>{row.service}</strong>
                  <div className="shell-panel__hint">{row.name}</div>
                  {copied.length > 0 && (
                    <div className="shell-panel__hint">
                      {t("account.connectionsKeeps", { kinds: copied.map(kind).join(", ") })}
                    </div>
                  )}
                  {both.length > 0 && (
                    <div className="shell-panel__hint">
                      {t("account.connectionsBoth", { kinds: both.map(kind).join(", ") })}{" "}
                      {t("account.connectionsBothHint")}
                    </div>
                  )}
                </td>
                <td>
                  {row.connected ? t("account.connectionsYes") : t("account.connectionsNo")}
                  {row.connected && row.reconnect && (
                    <div className="shell-panel__error" role="status">
                      {t("account.connectionsReconnectHint")}
                    </div>
                  )}
                  {row.connected &&
                    (row.rounds ?? []).map((round) => (
                      <div key={round.name}>
                      <div className={round.ok ? "shell-panel__hint" : "shell-panel__error"}>
                        {round.ok
                          ? t(both.includes(round.name) ? "account.connectionsRoundBothOk" : "account.connectionsRoundOk", {
                              kind: kind(round.name),
                              count: round.items,
                              when: when(round.at),
                            })
                          : t(
                              both.includes(round.name)
                                ? "account.connectionsRoundBothFailed"
                                : "account.connectionsRoundFailed",
                              { kind: kind(round.name), when: when(round.at) },
                            )}
                        {round.detail ? ` ${round.detail}` : ""}
                      </div>
                      {round.held &&
                        (round.held.answer && changing !== `${row.name}/${round.name}` ? (
                          <div className="shell-panel__hint" role="status">
                            <strong>
                              {t("account.connectionsHeld", {
                                count: round.held.count,
                                kind: kind(round.name),
                              })}
                            </strong>{" "}
                            {round.held.answer === "release"
                              ? t("account.connectionsHeldReleased", { service: row.service })
                              : t("account.connectionsHeldRestored")}{" "}
                            <button
                              type="button"
                              className="shell-panel__btn"
                              disabled={busy}
                              onClick={() => setChanging(`${row.name}/${round.name}`)}
                            >
                              {t("account.connectionsHeldChange")}
                            </button>
                          </div>
                        ) : (
                          <div className="shell-panel__error" role="alert">
                            <strong>
                              {t("account.connectionsHeld", {
                                count: round.held.count,
                                kind: kind(round.name),
                              })}
                            </strong>{" "}
                            {t("account.connectionsHeldHint", { service: row.service })}
                            <div style={{ marginTop: "0.5rem" }}>
                              <button
                                type="button"
                                className="shell-panel__btn"
                                disabled={busy}
                                onClick={() => {
                                  const count = round.held?.count ?? 0;
                                  const sure = t("account.connectionsHeldReleaseConfirm", {
                                    count,
                                    kind: kind(round.name),
                                    service: row.service,
                                  });
                                  if (window.confirm(sure)) {
                                    setError(null);
                                    answerHeld.mutate({ name: row.name, kind: round.name, answer: "release", count });
                                  }
                                }}
                              >
                                {t("account.connectionsHeldRelease")}
                              </button>{" "}
                              <button
                                type="button"
                                className="shell-panel__btn shell-panel__btn--primary"
                                disabled={busy}
                                onClick={() => {
                                  setError(null);
                                  answerHeld.mutate({
                                    name: row.name,
                                    kind: round.name,
                                    answer: "restore",
                                    count: round.held?.count ?? 0,
                                  });
                                }}
                              >
                                {t("account.connectionsHeldRestore")}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  {row.connected && row.keeps && row.keeps.length > 0 && !row.rounds?.length && (
                    <div className="shell-panel__hint">{t("account.connectionsNoRound")}</div>
                  )}
                </td>
                <td>
                  {row.connected && row.reconnect && (
                    <button
                      type="button"
                      className="shell-panel__btn shell-panel__btn--primary"
                      disabled={busy}
                      onClick={() => {
                        setError(null);
                        connect.mutate(row.name);
                      }}
                    >
                      {t("account.connectionsReconnect")}
                    </button>
                  )}{" "}
                  {row.connected ? (
                    <button
                      type="button"
                      className="shell-panel__btn"
                      disabled={busy}
                      onClick={() => {
                        setError(null);
                        disconnect.mutate(row.name);
                      }}
                    >
                      {t("account.connectionsDisconnect")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="shell-panel__btn shell-panel__btn--primary"
                      disabled={busy}
                      onClick={() => {
                        setError(null);
                        connect.mutate(row.name);
                      }}
                    >
                      {t("account.connectionsConnect")}
                    </button>
                  )}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
