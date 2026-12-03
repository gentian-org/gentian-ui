import { useState } from "react";
import { useTranslation } from "react-i18next";
import "./admin.css";

/** The longest a workspace is kept awake, as the director allows. */
export const MAX_WAKE_DAYS = 365;

/**
 * Waking a hibernated workspace.
 *
 * Woken, it runs until somebody hibernates it again. The box is for a
 * workspace that is only needed for a while: ticked, the workspace hibernates
 * again by itself after the days named, with nobody having to remember.
 */
export function WakeTenantPanel({
  tenant,
  pending,
  onWake,
  onClose,
}: {
  tenant: string;
  pending: boolean;
  /** `days` unset wakes for good. */
  onWake: (days?: number) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [again, setAgain] = useState(false);
  const [days, setDays] = useState("7");

  const count = Number(days);
  const daysAreValid = Number.isInteger(count) && count >= 1 && count <= MAX_WAKE_DAYS;

  return (
    <form
      className="admin-console__editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (again && !daysAreValid) return;
        onWake(again ? count : undefined);
      }}
    >
      <h3 className="admin-console__card-title">{t("tenants.wakeTitle", { tenant })}</h3>
      <div>
        <label className="admin-console__checkbox">
          <input type="checkbox" checked={again} onChange={(event) => setAgain(event.target.checked)} />
          <span>{t("tenants.hibernateAgainIn")}</span>
          <input
            type="number"
            className="admin-console__days"
            min={1}
            max={MAX_WAKE_DAYS}
            step={1}
            value={days}
            disabled={!again}
            aria-label={t("tenants.hibernateAgainDays")}
            onChange={(event) => setDays(event.target.value)}
          />
          <span>{t("tenants.days")}</span>
        </label>
        <p className={again && !daysAreValid ? "admin-console__field-error" : "admin-console__hint"}>
          {t("tenants.hibernateAgainHint", { max: MAX_WAKE_DAYS })}
        </p>
      </div>
      <div className="admin-console__editor-footer">
        <button className="admin-console__btn admin-console__btn--quiet" type="button" disabled={pending} onClick={onClose}>
          {t("tenants.close")}
        </button>
        <button
          className="admin-console__btn admin-console__btn--primary"
          type="submit"
          disabled={pending || (again && !daysAreValid)}
        >
          {t("tenants.wake")}
        </button>
      </div>
    </form>
  );
}
