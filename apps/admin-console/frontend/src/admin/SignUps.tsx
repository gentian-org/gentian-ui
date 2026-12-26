import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/api/client";
import {
  approveSignUp,
  fetchSignUps,
  refuseSignUp,
  withdrawSignUp,
  type ApprovedSignUp,
  type WaitingSignUp,
} from "@/api/admin";
import { formatDate, formatDateTime } from "@/lib/format";
import "./admin.css";

/** Where the waiting accounts are cached: under people, so a change to either reads both again. */
export const signUpsKey = ["admin", "people", "sign-ups"] as const;

/**
 * The accounts that wait to come into the workspace, apart from its members.
 *
 * Which kind waits says how the workspace admits sign-ups: a pending account
 * waits for an administrator (admission by approval), a queued one for a seat
 * (a capped workspace). A workspace that admits by approval also shows the
 * addresses it has approved, so that one can be added before anybody signs up
 * with it. A workspace that admits everybody shows nothing here.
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
      {query.data?.admission === "approval" && <ApprovedCard approved={query.data.approved ?? []} />}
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

function ApprovedCard({ approved }: { approved: ApprovedSignUp[] }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [address, setAddress] = useState("");
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["admin", "people"] });
  const add = useMutation({
    mutationFn: (value: string) => approveSignUp(value),
    onSuccess: () => setAddress(""),
    onSettled: refresh,
  });
  const withdraw = useMutation({ mutationFn: (value: string) => withdrawSignUp(value), onSettled: refresh });
  const busy = add.isPending || withdraw.isPending;

  return (
    <div className="admin-console__card">
      <div className="admin-console__card-main">
        <h3 className="admin-console__card-title">{t("signUps.approvedTitle")}</h3>
        <p className="admin-console__card-desc">{t("signUps.approvedLead")}</p>
        <form
          className="admin-console__form-grid"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate(address.trim());
          }}
        >
          <div className="admin-console__field">
            <label htmlFor="approve-address">{t("signUps.approvedAdd")}</label>
            <input
              id="approve-address"
              type="email"
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              required
              maxLength={254}
              placeholder={t("signUps.approvedPlaceholder")}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>
          <div>
            <button className="admin-console__btn admin-console__btn--primary" type="submit" disabled={busy}>
              {t("signUps.approve")}
            </button>
          </div>
        </form>
        {add.isError && <p className="admin-console__error">{String(add.error)}</p>}
        {approved.length > 0 && (
          <table className="admin-console__table">
            <thead>
              <tr>
                <th>{t("signUps.colAddress")}</th>
                <th>{t("signUps.colApproved")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {approved.map((a) => (
                <tr key={a.address}>
                  <td className="admin-console__mono">{a.address}</td>
                  <td>{formatDateTime(a.approvedAt)}</td>
                  <td>
                    <button
                      className="admin-console__btn admin-console__btn--danger"
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(t("signUps.withdrawConfirm", { address: a.address }))) withdraw.mutate(a.address);
                      }}
                    >
                      {t("signUps.withdraw")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {withdraw.isError && <p className="admin-console__error">{String(withdraw.error)}</p>}
      </div>
    </div>
  );
}
