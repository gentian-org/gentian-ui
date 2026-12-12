import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchPlatformAccess, type PlatformAccess } from "@/api/admin";
import { formatDate } from "@/lib/format";
import "./admin.css";

/**
 * What a dismissal is kept under: the workspace, and the moment the switch
 * was turned on. Turned off and on again, the moment is another one and the
 * notice is back for everybody.
 */
export function dismissalKey(access: PlatformAccess): string {
  return `admin-console:platform-access-notice:${access.tenant}:${access.setAt ?? "on"}`;
}

/** Which of the notice's sentences says who turned the switch on. */
export function noticeKey(access: PlatformAccess): string {
  if (access.setAtCreation) {
    return access.setBy ? "members.adminsEnterAtCreationBy" : "members.adminsEnterAtCreation";
  }
  return access.setBy ? "members.adminsEnterBy" : "members.adminsEnterOn";
}

function dismissed(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/**
 * Says, to a workspace's administrators, that the platform's administrators
 * may enter the workspace as administrators.
 *
 * The cluster's administrator can turn this on when creating the workspace,
 * so the people who administer it may never have chosen it. It is said
 * where they look at who is in the workspace, with who turned it on and
 * the way to the switch. Each administrator can put the notice away; it
 * stays away in that browser until the switch is turned on anew.
 */
export function PlatformAccessNotice({ onOpenSecurity }: { onOpenSecurity?: () => void }) {
  const { t } = useTranslation();
  const accessQuery = useQuery({
    queryKey: ["admin", "platform-access", "own"],
    queryFn: () => fetchPlatformAccess(),
    retry: false,
  });
  const [putAway, setPutAway] = useState<string | null>(null);
  const access = accessQuery.data;
  if (!access?.adminsEnter) {
    return null;
  }
  const key = dismissalKey(access);
  if (putAway === key || dismissed(key)) {
    return null;
  }
  return (
    <div className="admin-console__notice admin-console__notice--warning" role="status">
      <p>
        <strong>{t("members.adminsEnterTitle")}</strong>{" "}
        {t(noticeKey(access), { who: access.setBy ?? "", when: access.setAt ? formatDate(access.setAt) : "" })}{" "}
        {t("members.adminsEnterMeans")}
      </p>
      {onOpenSecurity ? (
        <button type="button" className="admin-console__btn admin-console__btn--quiet" onClick={onOpenSecurity}>
          {t("members.adminsEnterOpenSecurity")}
        </button>
      ) : null}
      <button
        type="button"
        className="admin-console__close"
        aria-label={t("members.adminsEnterDismiss")}
        title={t("members.adminsEnterDismiss")}
        onClick={() => {
          try {
            window.localStorage.setItem(key, "1");
          } catch {
            // A browser that keeps nothing: put away for this visit.
          }
          setPutAway(key);
        }}
      >
        <span aria-hidden="true">✕</span>
      </button>
    </div>
  );
}
