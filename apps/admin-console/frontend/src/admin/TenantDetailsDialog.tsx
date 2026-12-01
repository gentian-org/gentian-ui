import { useEffect, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";
import { TenantSettingsSection } from "./TenantSettingsSection";
import "./admin.css";

/**
 * A workspace's details, from the list of the cluster's workspaces.
 *
 * The same settings its own administrators keep, read and saved through the
 * same calls for the workspace named. Whether the person looking may set
 * them is the director's to say, as it is there: the cluster's administrators
 * may while the workspace is operated by its cluster, and a refusal is said
 * in the dialog.
 */
export function TenantDetailsDialog({
  tenant,
  onSaved,
  onClose,
}: {
  tenant: string;
  /** The details were saved: what the list shows of them may have changed. */
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="admin-console__dialog admin-console__dialog--wide"
      aria-labelledby="tenant-details-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="admin-console__dialog-body">
        <div className="admin-console__dialog-head">
          <h3 id="tenant-details-title" className="admin-console__dialog-title">
            <Trans
              i18nKey="tenants.detailsTitle"
              values={{ tenant }}
              components={{ mono: <span className="admin-console__mono" /> }}
            />
          </h3>
          <button type="button" className="admin-console__btn admin-console__btn--quiet" onClick={onClose}>
            {t("tenants.close")}
          </button>
        </div>
        <TenantSettingsSection tenant={tenant} onSaved={onSaved} />
      </div>
    </dialog>
  );
}
