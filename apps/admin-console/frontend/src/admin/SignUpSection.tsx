import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  fetchSignUpSettings,
  updateSignUpOptions,
  type SignUpAdmission,
  type SignUpConsent,
  type SignUpMail,
  type SignUpOptions,
  type SignUpSettings,
  type SignUpTexts,
} from "@/api/admin";
import { unavailableKey } from "@/admin/TenantSettingsSection";
import "./admin.css";

/**
 * A sign-up workspace's own options: Sign-up.
 *
 * How the workspace receives the people who make their own accounts: whether
 * they come in at once, wait for a seat or wait for an administrator, who is
 * asked, what the waiting pages and the mails say, what a person agrees to
 * before the account is made, when the nightly removal runs and whether the
 * form asks for a password. The director commits them into the workspace's
 * manifest. Whether anybody may sign up at all, and what such an account
 * holds, is the cluster's administrators' and not set here.
 */

/** Where the options are cached, shared with the tab strip that asks whether to show this tab. */
export const signUpKey = (tenant: string) => ["admin", "sign-up", tenant] as const;

/** The languages the console writes texts in. Others the manifest holds are kept as they are. */
export const SIGN_UP_LANGUAGES = ["en", "de"] as const;
type Language = (typeof SIGN_UP_LANGUAGES)[number];

type Page = "queued" | "pending";
type Mail = "seatReady" | "toApprover" | "approved";

/** The workspace's half of what the director answers: what a save writes back. */
export function optionsOf(settings: SignUpSettings): SignUpOptions {
  return {
    admission: settings.admission || "open",
    seats: settings.seats ?? 0,
    approval: settings.approval ?? null,
    texts: settings.texts ?? null,
    consents: settings.consents ?? [],
    expiry: settings.expiry ?? null,
    passwordByLink: settings.passwordByLink ?? false,
    home: settings.home ?? "",
  };
}

/** A text per language with one language changed; empty is none. */
function withLanguage(texts: SignUpTexts | null | undefined, lang: string, value: string): SignUpTexts | null {
  const next: SignUpTexts = { ...(texts ?? {}) };
  if (value.trim() === "") delete next[lang];
  else next[lang] = value;
  return Object.keys(next).length > 0 ? next : null;
}

/** The options with one waiting page's text in one language changed. */
export function withPage(options: SignUpOptions, page: Page, lang: string, value: string): SignUpOptions {
  return { ...options, texts: { ...(options.texts ?? {}), [page]: withLanguage(options.texts?.[page], lang, value) } };
}

/** The options with one mail's subject or body in one language changed. */
export function withMail(
  options: SignUpOptions,
  mail: Mail,
  part: "subject" | "body",
  lang: string,
  value: string,
): SignUpOptions {
  const have: SignUpMail = options.texts?.[mail] ?? {};
  return {
    ...options,
    texts: { ...(options.texts ?? {}), [mail]: { ...have, [part]: withLanguage(have[part], lang, value) } },
  };
}

/** The approvers' addresses as a person writes them: one a line, or separated by commas. */
export function approversOf(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((a) => a.trim())
    .filter((a) => a !== "");
}

export function SignUpSection({ tenant }: { tenant: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // What the person changed; null until they change something, so the
  // screen shows the director's answer from the first render on.
  const [draft, setDraft] = useState<SignUpOptions | null>(null);
  const [approversDraft, setApprovers] = useState<string | null>(null);
  const [lang, setLang] = useState<Language>("en");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const query = useQuery({
    queryKey: signUpKey(tenant),
    queryFn: () => fetchSignUpSettings(tenant),
    retry: false,
  });

  const save = useMutation({
    mutationFn: (body: SignUpOptions) => updateSignUpOptions(body, tenant),
    onSuccess: async (answer) => {
      setError(null);
      setSuccess(answer.status === "unchanged" ? t("signUp.unchanged") : t("signUp.saved"));
      await queryClient.invalidateQueries({ queryKey: signUpKey(tenant) });
      setDraft(null);
      setApprovers(null);
    },
    onError: (err: Error) => {
      setSuccess(null);
      setError(err.message);
    },
  });

  const form = draft ?? (query.data ? optionsOf(query.data) : null);
  const approvers = approversDraft ?? (form?.approval?.notify ?? []).join("\n");
  const setForm = (next: SignUpOptions) => setDraft(next);

  if (query.isLoading) {
    return <p className="admin-console__loading">{t("signUp.loading")}</p>;
  }
  if (query.isError || !query.data || !form) {
    return <p className="admin-console__error">{t(unavailableKey(query.error))}</p>;
  }

  const set = (patch: Partial<SignUpOptions>) => setForm({ ...form, ...patch });
  const cappedWithoutSeats = form.admission === "capped" && !(form.seats >= 1);
  const setConsent = (index: number, patch: Partial<SignUpConsent>) =>
    set({ consents: form.consents.map((c, i) => (i === index ? { ...c, ...patch } : c)) });

  const page = (id: Page, label: string) => (
    <div className="admin-console__field">
      <label className="admin-console__label" htmlFor={`su-${id}-${lang}`}>
        <span className="admin-console__label-text">{label}</span>
        <textarea
          id={`su-${id}-${lang}`}
          rows={4}
          value={form.texts?.[id]?.[lang] ?? ""}
          onChange={(event) => setForm(withPage(form, id, lang, event.target.value))}
        />
      </label>
    </div>
  );

  const mail = (id: Mail, label: string) => (
    <div className="admin-console__field">
      <span className="admin-console__label-text">{label}</span>
      <label className="admin-console__label" htmlFor={`su-${id}-subject-${lang}`}>
        <span className="admin-console__hint">{t("signUp.subject")}</span>
        <input
          id={`su-${id}-subject-${lang}`}
          type="text"
          autoComplete="off"
          value={form.texts?.[id]?.subject?.[lang] ?? ""}
          onChange={(event) => setForm(withMail(form, id, "subject", lang, event.target.value))}
        />
      </label>
      <label className="admin-console__label" htmlFor={`su-${id}-body-${lang}`}>
        <span className="admin-console__hint">{t("signUp.body")}</span>
        <textarea
          id={`su-${id}-body-${lang}`}
          rows={5}
          value={form.texts?.[id]?.body?.[lang] ?? ""}
          onChange={(event) => setForm(withMail(form, id, "body", lang, event.target.value))}
        />
      </label>
    </div>
  );

  const admissionChoice = (value: SignUpAdmission, label: string, hint: string) => (
    <label className={`admin-console__choice${form.admission === value ? " admin-console__choice--selected" : ""}`}>
      <input
        type="radio"
        name="su-admission"
        checked={form.admission === value}
        onChange={() => set({ admission: value })}
      />
      <span>
        <span className="admin-console__choice-title">{label}</span>
        <span className="admin-console__choice-desc">{hint}</span>
      </span>
    </label>
  );

  return (
    <section>
      <header className="admin-console__section-head">
        <div>
          <h2 className="admin-console__section-title">{t("signUp.title")}</h2>
          <p className="admin-console__lead">{t("signUp.lead")}</p>
        </div>
      </header>

      <form
        className="admin-console__form admin-console__form--wide"
        onSubmit={(event) => {
          event.preventDefault();
          setSuccess(null);
          const notify = approversOf(approvers);
          save.mutate({ ...form, approval: notify.length > 0 ? { notify } : null });
        }}
      >
        <fieldset className="admin-console__fieldset">
          <legend>{t("signUp.admission")}</legend>
          <div className="admin-console__choices">
            {admissionChoice("open", t("signUp.admissionOpen"), t("signUp.admissionOpenHint"))}
            {admissionChoice("capped", t("signUp.admissionCapped"), t("signUp.admissionCappedHint"))}
            {admissionChoice("approval", t("signUp.admissionApproval"), t("signUp.admissionApprovalHint"))}
          </div>
          {form.admission === "capped" && (
            <div className="admin-console__field">
              <label className="admin-console__label" htmlFor="su-seats">
                <span className="admin-console__label-text">{t("signUp.seats")}</span>
                <input
                  id="su-seats"
                  type="number"
                  min={1}
                  max={100000}
                  value={form.seats || ""}
                  onChange={(event) => set({ seats: Number(event.target.value) || 0 })}
                />
              </label>
              <p className={cappedWithoutSeats ? "admin-console__field-error" : "admin-console__hint"}>
                {cappedWithoutSeats ? t("signUp.seatsRequired") : t("signUp.seatsHint")}
              </p>
            </div>
          )}
          {form.admission === "approval" && (
            <div className="admin-console__field">
              <label className="admin-console__label" htmlFor="su-approvers">
                <span className="admin-console__label-text">{t("signUp.approvers")}</span>
                <textarea
                  id="su-approvers"
                  rows={3}
                  value={approvers}
                  placeholder={t("signUp.approversPlaceholder")}
                  onChange={(event) => setApprovers(event.target.value)}
                />
              </label>
              <p className="admin-console__hint">{t("signUp.approversHint")}</p>
            </div>
          )}
        </fieldset>

        <fieldset className="admin-console__fieldset">
          <legend>{t("signUp.form")}</legend>
          <label className="admin-console__checkbox">
            <input
              type="checkbox"
              checked={form.passwordByLink}
              onChange={(event) => set({ passwordByLink: event.target.checked })}
            />
            {t("signUp.passwordByLink")}
          </label>
          <p className="admin-console__hint">{t("signUp.passwordByLinkHint")}</p>
          {form.expiry ? (
            <div className="admin-console__field">
              <label className="admin-console__label" htmlFor="su-expiry">
                <span className="admin-console__label-text">{t("signUp.removalTime")}</span>
                <input
                  id="su-expiry"
                  type="time"
                  value={form.expiry.at || "03:00"}
                  onChange={(event) => set({ expiry: { at: event.target.value } })}
                />
              </label>
              <p className="admin-console__hint">{t("signUp.removalTimeHint")}</p>
            </div>
          ) : (
            <p className="admin-console__hint">{t("signUp.noRemoval")}</p>
          )}
        </fieldset>

        <fieldset className="admin-console__fieldset">
          <legend>{t("signUp.texts")}</legend>
          <p className="admin-console__hint">{t("signUp.textsHint")}</p>
          <div className="admin-console__toggle-group" role="group" aria-label={t("signUp.language")}>
            {SIGN_UP_LANGUAGES.map((code) => (
              <button
                key={code}
                type="button"
                className={`admin-console__btn${lang === code ? " admin-console__btn--primary" : ""}`}
                aria-pressed={lang === code}
                onClick={() => setLang(code)}
              >
                {code === "en" ? t("signUp.languageEn") : t("signUp.languageDe")}
              </button>
            ))}
          </div>
          {form.admission === "open" && <p className="admin-console__hint">{t("signUp.textsOpen")}</p>}
          {form.admission === "capped" && (
            <>
              {page("queued", t("signUp.queuedPage"))}
              {mail("seatReady", t("signUp.seatReadyMail"))}
            </>
          )}
          {form.admission === "approval" && (
            <>
              {page("pending", t("signUp.pendingPage"))}
              {mail("toApprover", t("signUp.toApproverMail"))}
              {mail("approved", t("signUp.approvedMail"))}
            </>
          )}
        </fieldset>

        <fieldset className="admin-console__fieldset">
          <legend>{t("signUp.consents")}</legend>
          <p className="admin-console__hint">{t("signUp.consentsHint")}</p>
          {form.consents.map((consent, index) => (
            <div key={index} className="admin-console__field">
              <label className="admin-console__label" htmlFor={`su-consent-id-${index}`}>
                <span className="admin-console__label-text">{t("signUp.consentId")}</span>
                <input
                  id={`su-consent-id-${index}`}
                  type="text"
                  autoComplete="off"
                  placeholder={t("signUp.consentIdPlaceholder")}
                  value={consent.id}
                  onChange={(event) => setConsent(index, { id: event.target.value })}
                />
              </label>
              <label className="admin-console__label" htmlFor={`su-consent-version-${index}`}>
                <span className="admin-console__label-text">{t("signUp.consentVersion")}</span>
                <input
                  id={`su-consent-version-${index}`}
                  type="text"
                  autoComplete="off"
                  placeholder="2026-12"
                  value={consent.version}
                  onChange={(event) => setConsent(index, { version: event.target.value })}
                />
              </label>
              <label className="admin-console__label" htmlFor={`su-consent-text-${index}-${lang}`}>
                <span className="admin-console__label-text">{t("signUp.consentText")}</span>
                <textarea
                  id={`su-consent-text-${index}-${lang}`}
                  rows={2}
                  value={consent.text?.[lang] ?? ""}
                  onChange={(event) =>
                    setConsent(index, { text: withLanguage(consent.text, lang, event.target.value) ?? {} })
                  }
                />
              </label>
              <button
                type="button"
                className="admin-console__btn admin-console__btn--danger"
                onClick={() => set({ consents: form.consents.filter((_, i) => i !== index) })}
              >
                {t("signUp.removeConsent")}
              </button>
            </div>
          ))}
          {form.consents.length < 8 && (
            <button
              type="button"
              className="admin-console__btn"
              onClick={() => set({ consents: [...form.consents, { id: "", version: "", text: {} }] })}
            >
              {t("signUp.addConsent")}
            </button>
          )}
        </fieldset>

        {error && <p className="admin-console__error">{error}</p>}
        {success && <p className="admin-console__success">{success}</p>}
        <button
          className="admin-console__btn admin-console__btn--primary"
          type="submit"
          disabled={save.isPending || cappedWithoutSeats}
        >
          {save.isPending ? t("signUp.saving") : t("signUp.save")}
        </button>
      </form>
    </section>
  );
}
