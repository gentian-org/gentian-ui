import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/api/client";
import { approveSignUp, fetchSignUps, refuseSignUp, type WaitingSignUp } from "@/api/admin";
import { formatDate, formatDateTime } from "@/lib/format";
import "./admin.css";

/** Where the waiting accounts are cached: under people, so a change to either reads both again. */
export const signUpsKey = ["admin", "people", "sign-ups"] as const;

/**
 * The accounts that wait to come into the workspace, apart from its members.
 *
 * Which kind waits says how the workspace admits sign-ups: a pending account
 * waits for an administrator (admission by approval), a queued one for a seat
 * (a capped workspace). A workspace that admits everybody, or has nobody
 * waiting, shows nothing here.
 */
export function SignUpsCards() {
  const query = useQuery({
    queryKey: signUpsKey,
    queryFn: () => fetchSignUps(),
    retry: false,
  });
  const list = query.data?.signUps ?? [];
  const pending = list.filter((s) => s.state === "pending");
  const queued = list
    .filter((s) => s.state === "queued")
    .sort((a, b) => (a.place ?? Number.MAX_SAFE_INTEGER) - (b.place ?? Number.MAX_SAFE_INTEGER));

  if (query.isError) {
    // A director without the sign-up routes: there is nothing to show.
    if (query.error instanceof ApiError && query.error.status === 404) return null;
    return <SignUpsUnreadable error={query.error} />;
  }
  return (
    <>
      {pending.length > 0 && <PendingCard pending={pending} />}
      {queued.length > 0 && <QueueCard queued={queued} />}
    </>
  );
}

function SignUpsUnreadable({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return (
    <div className="admin-console__card">
      <div className="admin-console__card-main">
        <p className="admin-console__error">
          {t("signUps.cannotBeRead")} {String(error)}
        </p>
      </div>
    </div>
  );
}

function PendingCard({ pending }: { pending: WaitingSignUp[] }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["admin", "people"] });
  const approve = useMutation({ mutationFn: (address: string) => approveSignUp(address), onSettled: refresh });
  const refuse = useMutation({ mutationFn: (address: string) => refuseSignUp(address), onSettled: refresh });
  const busy = approve.isPending || refuse.isPending;

  return (
    <div className="admin-console__card">
      <div className="admin-console__card-main">
        <h3 className="admin-console__card-title">{t("signUps.pendingTitle", { count: pending.length })}</h3>
        <p className="admin-console__card-desc">{t("signUps.pendingLead")}</p>
        <table className="admin-console__table">
          <thead>
            <tr>
              <th>{t("signUps.colAddress")}</th>
              <th>{t("signUps.colSignedUp")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {pending.map((s) => (
              <tr key={s.address}>
                <td className="admin-console__mono">{s.address}</td>
                <td>{formatDateTime(s.signedUpAt)}</td>
                <td>
                  <button
                    className="admin-console__btn admin-console__btn--primary"
                    type="button"
                    disabled={busy}
                    onClick={() => approve.mutate(s.address)}
                  >
                    {t("signUps.approve")}
                  </button>{" "}
                  <button
                    className="admin-console__btn admin-console__btn--danger"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(t("signUps.refuseConfirm", { address: s.address }))) refuse.mutate(s.address);
                    }}
                  >
                    {t("signUps.refuse")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {approve.isError && <p className="admin-console__error">{String(approve.error)}</p>}
        {refuse.isError && <p className="admin-console__error">{String(refuse.error)}</p>}
      </div>
    </div>
  );
}

function QueueCard({ queued }: { queued: WaitingSignUp[] }) {
  const { t } = useTranslation();
  return (
    <div className="admin-console__card">
      <div className="admin-console__card-main">
        <h3 className="admin-console__card-title">{t("signUps.queueTitle", { count: queued.length })}</h3>
        <p className="admin-console__card-desc">{t("signUps.queueLead")}</p>
        <table className="admin-console__table">
          <thead>
            <tr>
              <th>{t("signUps.colPlace")}</th>
              <th>{t("signUps.colAddress")}</th>
              <th>{t("signUps.colSeatNight")}</th>
            </tr>
          </thead>
          <tbody>
            {queued.map((s) => (
              <tr key={s.address}>
                <td>{s.place ?? "—"}</td>
                <td className="admin-console__mono">{s.address}</td>
                <td>{s.seatAt ? formatDate(s.seatAt) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
