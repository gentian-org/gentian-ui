import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  WORKSPACE_BACKGROUND_MAX_BYTES,
  WORKSPACE_BACKGROUND_TYPES,
  fetchWorkspaceBackground,
  removeWorkspaceBackground,
  uploadWorkspaceBackground,
} from "@/api/admin";
import { ApiError } from "@/api/client";
import "./admin.css";

/**
 * The workspace's own desktop background.
 *
 * The image every member's desktop shows until that member chooses their
 * own. The desktop keeps it and decides who may set it; this block shows the
 * one in force and offers another or none. It is not part of the form above:
 * an upload is in force as soon as it is answered.
 *
 * A console reaches the desktop of its own tenant only. For another tenant,
 * looked at from the platform's console (409), the block says where the image
 * is set. A console that was told of no desktop (503) shows no block at all:
 * there is nothing a person could do about it here.
 */
export function WorkspaceBackground({ tenant }: { tenant: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const queryKey = ["admin", "workspace-background", tenant];
  const imageQuery = useQuery({
    queryKey,
    queryFn: () => fetchWorkspaceBackground(tenant),
    retry: false,
  });

  useEffect(() => {
    if (!imageQuery.data) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(imageQuery.data);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageQuery.data]);

  const settled = (message: string) => async () => {
    setError(null);
    setSuccess(message);
    await queryClient.invalidateQueries({ queryKey });
  };
  const failed = (err: Error) => {
    setSuccess(null);
    setError(err.message);
  };
  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadWorkspaceBackground(file, tenant),
    onSuccess: settled(t("workspaceBackground.updated")),
    onError: failed,
  });
  const removeMutation = useMutation({
    mutationFn: () => removeWorkspaceBackground(tenant),
    onSuccess: settled(t("workspaceBackground.removed")),
    onError: failed,
  });

  const choose = (file: File | undefined) => {
    if (!file) return;
    setSuccess(null);
    if (!WORKSPACE_BACKGROUND_TYPES.includes(file.type)) {
      setError(t("workspaceBackground.wrongType"));
      return;
    }
    if (file.size > WORKSPACE_BACKGROUND_MAX_BYTES) {
      setError(t("workspaceBackground.tooLarge"));
      return;
    }
    uploadMutation.mutate(file);
  };

  const status = imageQuery.error instanceof ApiError ? imageQuery.error.status : undefined;
  const busy = uploadMutation.isPending || removeMutation.isPending;

  if (status === 503) return null;

  return (
    <fieldset className="admin-console__fieldset admin-console__fieldset--narrow">
      <legend>{t("workspaceBackground.title")}</legend>
      <p className="admin-console__hint">{t("workspaceBackground.lead")}</p>
      {imageQuery.isLoading ? (
        <p className="admin-console__loading">{t("workspaceBackground.loading")}</p>
      ) : status === 409 ? (
        <p className="admin-console__hint">{t("workspaceBackground.otherWorkspace")}</p>
      ) : imageQuery.isError ? (
        <p className="admin-console__error">{t("workspaceBackground.unavailable")}</p>
      ) : (
        <>
          {preview ? (
            <img
              className="admin-console__background-preview"
              src={preview}
              alt={t("workspaceBackground.previewAlt")}
            />
          ) : (
            <p className="admin-console__hint">{t("workspaceBackground.none")}</p>
          )}
          <input
            ref={fileInput}
            type="file"
            hidden
            accept={WORKSPACE_BACKGROUND_TYPES.join(",")}
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className="admin-console__actions">
            <button
              className="admin-console__btn"
              type="button"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
            >
              {uploadMutation.isPending ? t("workspaceBackground.uploading") : t("workspaceBackground.upload")}
            </button>
            <button
              className="admin-console__btn admin-console__btn--danger"
              type="button"
              disabled={busy || !preview}
              onClick={() => removeMutation.mutate()}
            >
              {t("workspaceBackground.remove")}
            </button>
          </div>
          {error && <p className="admin-console__error">{error}</p>}
          {success && <p className="admin-console__success">{success}</p>}
        </>
      )}
    </fieldset>
  );
}
