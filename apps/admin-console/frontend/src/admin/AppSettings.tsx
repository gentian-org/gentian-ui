/* SPDX-License-Identifier: Apache-2.0 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { TFunction } from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { fetchAdminContext } from "@/api/admin";
import {
  getAppSettings,
  saveAppSettings,
  type AppSetting,
  type AppSettingValue,
  type AppWriteResult,
} from "@/api/apps";
import { ApiError } from "@/api/client";

const mono = { mono: <span className="admin-console__mono" /> };

/**
 * What the person changed and has not saved, by the setting's name: the value
 * as the control holds it, or null for "back to default". A setting that is
 * not named was not touched.
 */
export type SettingsDraft = Record<string, string | null>;

/** A served value as a control holds it. An empty one says nothing. */
const textOf = (value: AppSettingValue | undefined) => (value === undefined || value === "" ? undefined : String(value));

/**
 * A control's value as the director takes it: a string, whatever the
 * setting's type. A switch is "true" or "false", and a number its decimal
 * digits, without the spaces or leading zeros a person may have typed.
 */
function wireValue(setting: AppSetting, text: string): AppSettingValue {
  if (setting.type === "boolean") return text === "true" ? "true" : "false";
  if (setting.type === "integer") return String(Number(text.trim()));
  return text;
}

/**
 * What a save sends: only the settings whose value differs from what the
 * administrator has set, and a null for one that goes back to its default.
 * A setting that is at its default already is not sent a null.
 */
export function changedValues(settings: AppSetting[], draft: SettingsDraft): Record<string, AppSettingValue | null> {
  const values: Record<string, AppSettingValue | null> = {};
  for (const setting of settings) {
    if (!(setting.name in draft)) continue;
    const next = draft[setting.name];
    const set = setting.value;
    if (next === null) {
      if (set !== undefined) values[setting.name] = null;
    } else if (wireValue(setting, next) !== set) {
      values[setting.name] = wireValue(setting, next);
    }
  }
  return values;
}

/** What a setting's control holds: the unsaved choice, else what is set, else what applies. Null: at its default. */
function shownValue(setting: AppSetting, draft: SettingsDraft): string | null {
  if (setting.name in draft) return draft[setting.name];
  return setting.value ?? null;
}

/**
 * Whether a value is one the setting's control can show as chosen. What the
 * administrator set stays as it was set, so it can be a value the installed
 * build no longer takes: an option that is gone, a number out of bounds.
 */
export function admits(setting: AppSetting, value: string): boolean {
  if (setting.type === "boolean") return value === "true" || value === "false";
  if (setting.type === "choice") return (setting.options ?? []).some((option) => option.value === value);
  if (setting.type === "integer") return validInteger(setting, value);
  if (setting.type === "wayDirection") return value === "oneWay" || value === "twoWay";
  return true;
}

/** Whether what a number box holds is a whole number within the setting's bounds. */
function validInteger(setting: AppSetting, text: string): boolean {
  if (!/^-?\d+$/.test(text.trim())) return false;
  const n = Number(text);
  if (setting.minimum !== undefined && n < setting.minimum) return false;
  if (setting.maximum !== undefined && n > setting.maximum) return false;
  return true;
}

/** Whether every changed value is one its control could have produced. */
export function draftValid(settings: AppSetting[], draft: SettingsDraft): boolean {
  return settings.every((setting) => {
    const next = draft[setting.name];
    return setting.type !== "integer" || next === undefined || next === null || validInteger(setting, next);
  });
}

/** A value in the words the person reads: an option's name, on or off, or the value itself. */
function valueLabel(t: TFunction, setting: AppSetting, value: AppSettingValue | undefined): string {
  if (value === undefined) return "";
  const text = String(value);
  if (setting.type === "boolean") return text === "true" ? t("apps.settingsOn") : t("apps.settingsOff");
  if (setting.type === "choice") {
    return (setting.options ?? []).find((option) => option.value === text)?.displayName ?? text;
  }
  if (setting.type === "wayDirection") {
    return text === "twoWay" ? t("apps.publicDirectionTwoWay") : text === "oneWay" ? t("apps.publicDirectionOneWay") : text;
  }
  return text;
}

/**
 * The settings an installed app's profile declares, for the workspace
 * administrator to set.
 *
 * Shown only for an app that declares at least one. The director says which
 * settings there are, what each means and what its default is; this part
 * renders one control per setting by its type and writes nothing of its own.
 * One Save sends the values that changed, as one commit, and the director
 * decides whether each is one its setting takes -- its refusal is shown in
 * its words.
 *
 * Whoever does not administer the workspace reads the settings and changes
 * none (`isTenantAdmin` of the console's context); the director asks again
 * on every save.
 */
export function AppSettings({ app }: { app: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = ["admin", "apps", "settings", app];
  const query = useQuery({ queryKey, queryFn: () => getAppSettings(app), retry: false });
  const context = useQuery({ queryKey: ["admin", "context"], queryFn: () => fetchAdminContext() });
  const editable = context.data?.isTenantAdmin === true;
  const [draft, setDraft] = useState<SettingsDraft>({});
  const [saved, setSaved] = useState<AppWriteResult | null>(null);
  const settings = query.data?.settings ?? [];

  const save = useMutation({
    mutationFn: (values: Record<string, AppSettingValue | null>) => saveAppSettings(app, values),
    onSuccess: (result) => {
      setDraft({});
      setSaved(result ?? { status: "no_change" });
      void queryClient.invalidateQueries({ queryKey });
      // A way's direction is shown with its approval as well.
      void queryClient.invalidateQueries({ queryKey: ["admin", "apps", "exposures"] });
    },
  });

  // An app that declares no setting has no Settings part, and neither has one
  // whose settings a director without them cannot be asked for.
  if (settings.length === 0) return null;

  const values = changedValues(settings, draft);
  const changed = Object.keys(values).length > 0;
  const valid = draftValid(settings, draft);

  return (
    <form
      className="admin-console__subsection"
      onSubmit={(event) => {
        event.preventDefault();
        if (!editable || !changed || !valid) return;
        setSaved(null);
        save.mutate(values);
      }}
    >
      <h3 className="admin-console__subsection-title">{t("apps.settingsTitle")}</h3>
      <p className="admin-console__hint">{t("apps.settingsLead")}</p>
      {context.isSuccess && !editable ? <p className="admin-console__hint">{t("apps.settingsReadOnly")}</p> : null}
      {saved ? <SavedNotice app={app} result={saved} /> : null}
      <SettingsFields
        settings={settings}
        draft={draft}
        editable={editable}
        disabled={save.isPending}
        onChange={(name, value) => setDraft((current) => ({ ...current, [name]: value }))}
      />
      {save.isError ? (
        <p className="admin-console__error" role="alert">
          {t("apps.settingsSaveFailed")} {refusalOf(save.error)}
        </p>
      ) : null}
      {editable ? (
        <div className="admin-console__actions">
          <button
            type="submit"
            className="admin-console__btn admin-console__btn--primary"
            disabled={!changed || !valid || save.isPending}
          >
            {save.isPending ? t("apps.settingsSaving") : t("apps.settingsSave")}
          </button>
          {Object.keys(draft).length > 0 ? (
            <button
              type="button"
              className="admin-console__btn admin-console__btn--quiet"
              disabled={save.isPending}
              onClick={() => setDraft({})}
            >
              {t("apps.settingsDiscard")}
            </button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

/** The director's own sentence where it gave one, else the failure as it reached this screen. */
export function refusalOf(err: unknown): string {
  if (err instanceof ApiError && err.detail) return err.detail;
  return err instanceof Error ? err.message : String(err);
}

/**
 * What the director answered to a save, said once. With a commit, git has
 * the values and the cluster does not yet. Without one, every value already
 * was as asked and nothing was written.
 */
export function SavedNotice({ app, result }: { app: string; result: AppWriteResult }) {
  const values = { app, commit: (result.commit ?? "").slice(0, 8) };
  if (!result.commit) {
    return (
      <p className="admin-console__hint" role="status">
        <Trans i18nKey="apps.settingsOutcomeNoChange" values={values} components={mono} />
      </p>
    );
  }
  return (
    <p className="admin-console__success" role="status">
      <Trans i18nKey="apps.settingsOutcomeCommitted" values={values} components={mono} />
    </p>
  );
}

/** One control per setting, in the order the director lists them. */
export function SettingsFields({
  settings,
  draft,
  editable,
  disabled = false,
  onChange,
}: {
  settings: AppSetting[];
  draft: SettingsDraft;
  /** Whether this person may change the settings; otherwise every control is shown and none can be used. */
  editable: boolean;
  /** A save is under way. */
  disabled?: boolean;
  onChange: (name: string, value: string | null) => void;
}) {
  return (
    <>
      {settings.map((setting) => (
        <SettingField
          key={setting.name}
          setting={setting}
          shown={shownValue(setting, draft)}
          reset={draft[setting.name] === null}
          locked={!editable || disabled}
          editable={editable}
          onChange={(value) => onChange(setting.name, value)}
        />
      ))}
    </>
  );
}

/**
 * One setting: its name, what it means, its control, its default, and
 * whether the administrator's value replaces the default.
 */
function SettingField({
  setting,
  shown,
  reset,
  locked,
  editable,
  onChange,
}: {
  setting: AppSetting;
  /** The value the control holds, or null while the setting is at its default. */
  shown: string | null;
  /** The person sent the setting back to its default and has not saved: what applies is still the old value. */
  reset: boolean;
  locked: boolean;
  editable: boolean;
  onChange: (value: string | null) => void;
}) {
  const { t } = useTranslation();
  const title = setting.displayName || setting.name;
  const way = setting.type === "wayDirection";
  // What the control shows while nothing is set: what applies, else the default.
  const current = shown ?? (reset ? undefined : textOf(setting.effective)) ?? textOf(setting.default) ?? "";
  const id = `app-setting-${setting.name}`;

  return (
    <div className="admin-console__field" data-setting={setting.name} role="group" aria-labelledby={`${id}-title`}>
      <span id={`${id}-title`}>{title}</span>
      {setting.description ? <p className="admin-console__hint">{setting.description}</p> : null}

      {setting.type === "boolean" ? (
        <label className="admin-console__checkbox">
          <input
            type="checkbox"
            role="switch"
            checked={current === "true"}
            disabled={locked}
            onChange={(event) => onChange(event.target.checked ? "true" : "false")}
          />
          {current === "true" ? t("apps.settingsOn") : t("apps.settingsOff")}
        </label>
      ) : setting.type === "choice" ? (
        <div className="admin-console__choices" role="radiogroup" aria-labelledby={`${id}-title`}>
          {(setting.options ?? []).map((option) => (
            <Choice
              key={option.value}
              name={id}
              value={option.value}
              checked={current === option.value}
              disabled={locked}
              title={option.displayName || option.value}
              description={option.description}
              onChoose={() => onChange(option.value)}
            />
          ))}
        </div>
      ) : setting.type === "integer" ? (
        <>
          <input
            type="number"
            className="admin-console__days"
            aria-labelledby={`${id}-title`}
            value={current}
            min={setting.minimum}
            max={setting.maximum}
            step={1}
            required
            disabled={locked}
            onChange={(event) => onChange(event.target.value)}
          />
          {setting.minimum !== undefined && setting.maximum !== undefined ? (
            <span className="admin-console__hint">
              {" "}
              {t("apps.settingsIntegerRange", { minimum: setting.minimum, maximum: setting.maximum })}
            </span>
          ) : setting.minimum !== undefined ? (
            <span className="admin-console__hint"> {t("apps.settingsIntegerMinimum", { minimum: setting.minimum })}</span>
          ) : setting.maximum !== undefined ? (
            <span className="admin-console__hint"> {t("apps.settingsIntegerMaximum", { maximum: setting.maximum })}</span>
          ) : null}
        </>
      ) : way ? (
        <WayDirection setting={setting} id={id} shown={shown} locked={locked} onChange={onChange} />
      ) : (
        // A type this console has no control for is shown as it stands.
        <p className="admin-console__hint">
          <span className="admin-console__mono">{current}</span> {t("apps.settingsUnknownType")}
        </p>
      )}

      {shown !== null && !admits(setting, shown) ? (
        <p className="admin-console__warning" role="note">
          <Trans i18nKey="apps.settingsValueNotTaken" values={{ value: shown }} components={mono} />
        </p>
      ) : null}
      <p className="admin-console__hint">
        {way
          ? t("apps.settingsDefaultAsApproved")
          : setting.default !== undefined
            ? t("apps.settingsDefault", { value: valueLabel(t, setting, setting.default) })
            : t("apps.settingsNoDefault")}
        {shown !== null ? <> {t("apps.settingsChanged")}</> : null}
      </p>
      {/* A way goes back to its default by its own choice, "As approved". */}
      {editable && shown !== null && !way ? (
        <div className="admin-console__actions">
          <button
            type="button"
            className="admin-console__btn admin-console__btn--quiet"
            disabled={locked}
            onClick={() => onChange(null)}
          >
            {t("apps.settingsBackToDefault")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** One radio card: a choice and what it implies. */
function Choice({
  name,
  value,
  checked,
  disabled,
  title,
  description,
  onChoose,
}: {
  name: string;
  value: string;
  checked: boolean;
  disabled: boolean;
  title: string;
  description?: string;
  onChoose: () => void;
}) {
  return (
    <label className={`admin-console__choice${checked ? " admin-console__choice--selected" : ""}`}>
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={onChoose} />
      <span>
        <span className="admin-console__choice-title">{title}</span>
        {description ? <span className="admin-console__choice-desc">{description}</span> : null}
      </span>
    </label>
  );
}

/**
 * The direction of one way of a home bridge, within what its approval allows.
 *
 * Three choices: as approved (nothing set), one way, two way. The setting
 * only narrows: two way applies only where the approver approved two way, so
 * it cannot be chosen for a way approved for one way only, and what is said
 * under the choices follows the approval and the choice together.
 */
function WayDirection({
  setting,
  id,
  shown,
  locked,
  onChange,
}: {
  setting: AppSetting;
  id: string;
  shown: string | null;
  locked: boolean;
  onChange: (value: string | null) => void;
}) {
  const { t } = useTranslation();
  const approved = setting.approved ?? "";
  // Both ways only when two way was approved and this setting does not say one way.
  const twoWayApplies = approved === "twoWay" && shown !== "oneWay";

  return (
    <>
      <div className="admin-console__choices" role="radiogroup" aria-labelledby={`${id}-title`}>
        <Choice
          name={id}
          value=""
          checked={shown === null}
          disabled={locked}
          title={t("apps.settingsWayAsApproved")}
          description={
            approved === "twoWay"
              ? t("apps.settingsWayAsApprovedTwoWay")
              : approved === "oneWay"
                ? t("apps.settingsWayAsApprovedOneWay")
                : t("apps.settingsWayAsApprovedDesc")
          }
          onChoose={() => onChange(null)}
        />
        <Choice
          name={id}
          value="oneWay"
          checked={shown === "oneWay"}
          disabled={locked}
          title={t("apps.publicDirectionOneWay")}
          description={t("apps.publicDirectionOneWayDesc")}
          onChoose={() => onChange("oneWay")}
        />
        <Choice
          name={id}
          value="twoWay"
          checked={shown === "twoWay"}
          disabled={locked || approved === "oneWay"}
          title={t("apps.publicDirectionTwoWay")}
          description={t("apps.publicDirectionTwoWayDesc")}
          onChoose={() => onChange("twoWay")}
        />
      </div>
      {approved === "oneWay" ? <p className="admin-console__hint">{t("apps.settingsWayApprovedOneWayOnly")}</p> : null}
      {approved === "" ? <p className="admin-console__hint">{t("apps.settingsWayNotApproved")}</p> : null}
      {approved === "twoWay" && shown === "oneWay" ? (
        <p className="admin-console__hint">{t("apps.settingsWayNarrowed")}</p>
      ) : null}
      {twoWayApplies ? (
        <div className="admin-console__warning" role="note">
          {t("apps.publicDirectionTwoWayWarning")}
        </div>
      ) : null}
    </>
  );
}
