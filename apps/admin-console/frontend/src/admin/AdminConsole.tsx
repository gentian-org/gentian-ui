/* SPDX-License-Identifier: Apache-2.0 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchAdminContext, fetchSignUpSettings, fetchTenantSettings } from "@/api/admin";
import { fetchCatalogueSources, namesOwnCatalogue } from "@/api/catalogue";
import { AppsSection } from "@/admin/AppsSection";
import { ApprovalsSection } from "@/admin/ApprovalsSection";
import { AuditSection } from "@/admin/AuditSection";
import { ExportSection } from "@/admin/ExportSection";
import { OperationsPromo } from "@/admin/OperationsPromo";
import { CatalogueSection } from "@/admin/CatalogueSection";
import { CredentialsSection } from "@/admin/CredentialsSection";
import { CustomizationDebtSection } from "@/admin/CustomizationDebtSection";
import { UpdatesSection } from "@/admin/UpdatesSection";
import { ReleaseSection } from "@/admin/ReleaseSection";
import { ClusterSettingsSection } from "@/admin/ClusterSettingsSection";
import { PositionsSection } from "@/admin/PositionsSection";
import { TeamsSection } from "@/admin/TeamsSection";
import { MembersSection } from "@/admin/MembersSection";
import { ModelAccessSection } from "@/admin/ModelAccessSection";
import { ModelsSection } from "@/admin/ModelsSection";
import { IntegrationsSection } from "@/admin/IntegrationsSection";
import { UsageStatisticsSection } from "@/admin/UsageStatisticsSection";
import { NotificationsSection } from "@/admin/NotificationsSection";
import { ResourcesSection } from "@/admin/ResourcesSection";
import { PerimeterSection } from "@/admin/PerimeterSection";
import { PlatformSecuritySection } from "@/admin/PlatformSecuritySection";
import { RoleHoldersSection } from "@/admin/RoleHoldersSection";
import { SecurityPoliciesSection } from "@/admin/SecurityPoliciesSection";
import { SignUpSection, signUpKey } from "@/admin/SignUpSection";
import { TenantSettingsSection } from "@/admin/TenantSettingsSection";
import { TenantsSection } from "@/admin/TenantsSection";
import { AccessSection } from "@/admin/AccessSection";
import "./admin.css";
import { useTranslation } from "react-i18next";

type AdminTab =
  | "approvals"
  | "tenantSettings"
  | "updates"
  | "release"
  | "tenants"
  | "members"
  | "positions"
  | "teams"
  | "access"
  | "apps"
  | "resources"
  | "export"
  | "security"
  | "integrations"
  | "catalogue"
  | "credentials"
  | "perimeter"
  | "notifications"
  | "audit"
  | "settings"
  | "models"
  | "platform"
  | "clusterRoles"
  | "customization"
  | "usageStatistics"
  | "signUp";

/**
 * The tab strip, in display order. Kept as data so a new section is one entry
 * rather than another copy of the same button — the copies are how Backup and
 * Credentials ended up looking unlike the rest of the console.
 *
 * Ordered by what someone came here to do, not by the systems underneath.
 * People first because it is the most common errand, then what the tenant runs
 * and consumes, then what protects it, then the record, then the cluster's own
 * configuration for whoever administers the platform.
 *
 * People go through the registrar, which holds a credential per
 * realm and asks OpenFGA about the caller before using it; this console holds
 * none. Inviting somebody happens on Members, with the settings template the
 * desktop applies before they first sign in.
 */

const TABS: {
  id: AdminTab;
  labelKey: string;
  platformOnly?: boolean;
  /** Shown only to those the director says may publish for the tenant. */
  approverOnly?: boolean;
  /**
   * Shown only to the cluster's security officer (cluster can_approve), its
   * perimeter approver (can_approve_perimeter) and its administrator, and
   * the one tab a person who does not administer the tenant is shown: the
   * console lets them in for this screen alone (/admin/context).
   */
  officerOnly?: boolean;
  /** Shown only to those who may read the cluster's roles (cluster can_audit). */
  auditorOnly?: boolean;
  /**
   * Shown only while the tenant names a catalog source of its own, beyond
   * the cluster's defaults (namesOwnCatalogue). Apps come from the App
   * Store; a tenant's own catalog holds apps the store does not list, and
   * this is the screen that installs them.
   */
  ownCatalogueOnly?: boolean;
  /**
   * Shown only while the workspace takes sign-ups (the director's
   * spec.signUp.enabled): how it receives the people who make their own
   * accounts is the workspace's administrators' to set.
   */
  signUpOnly?: boolean;
}[] = [
  // First, and platform-only, because bringing a customer on is what an MSP
  // employee opens this console to do. A tenant administrator sees their own
  // tenant's screens and has no business listing the others.
  { id: "tenants", labelKey: "tabTenants", platformOnly: true },
  // What every tenant's apps ask of the platform, for the security officer
  // and the perimeter approver who answer it, in the console of their own tenant; the usher decides who
  // reads the list and the director decides each approval.
  { id: "approvals", labelKey: "tabApprovals", officerOnly: true },
  // Who the tenant is, which its apps set themselves up from. Before the
  // people because the console opens here while a required fact is missing.
  { id: "tenantSettings", labelKey: "tabTenantSettings" },
  { id: "members", labelKey: "tabMembers" },
  // Beside the members: how the people who sign up themselves come in.
  { id: "signUp", labelKey: "tabSignUp", signUpOnly: true },
  { id: "positions", labelKey: "tabPositions" },
  // People who work together, whatever position each holds: what a team's
  // members hold in addition, who is in it and who leads it.
  { id: "teams", labelKey: "tabTeams" },
  // Who may do what, and why: what a person, a position or an app holds, as the
  // rights store has it. Read-only, beside the two screens that change it.
  { id: "access", labelKey: "tabAccess" },
  // What the tenant has installed, and everything done to an app after it is
  // installed: who may open it, what it exchanges with other apps, what it
  // asked of the platform, taking it away. Nothing is installed from here.
  { id: "apps", labelKey: "tabApps" },
  { id: "resources", labelKey: "tabResources" },
  // The models: what the gateway offers, which spends the cluster's GPUs or a
  // provider's account for every tenant and is the cluster administrator's
  // alone (ModelsSection), and below it which of them this tenant's apps may
  // use and the tenant's budget there (ModelAccessSection). Every
  // administrator of the tenant sees the tab with the access part; what each
  // may change is the director's answer, which refuses anybody else whatever
  // this strip shows.
  { id: "models", labelKey: "tabModels" },
  { id: "export", labelKey: "tabExport" },
  { id: "security", labelKey: "tabSecurity" },
  { id: "integrations", labelKey: "tabIntegrations" },
  // Near the end on purpose. Apps come from the App Store; this tab is the
  // plain fallback for when the store is not the answer, and putting it where
  // a shop would go would make it look like a rival to the one that is
  // maintained. Shown only to a tenant that names a catalog of its own.
  { id: "catalogue", labelKey: "tabCatalogues", ownCatalogueOnly: true },
  { id: "credentials", labelKey: "tabCredentials" },
  // What the tenant has on the internet and what asks to be, for those who
  // answer for it (can_expose); the director guards the reads the same way.
  { id: "perimeter", labelKey: "tabPerimeter", approverOnly: true },
  { id: "notifications", labelKey: "tabNotifications" },
  { id: "audit", labelKey: "tabAudit" },
  { id: "settings", labelKey: "tabClusterSettings", platformOnly: true },
  { id: "platform", labelKey: "tabPlatform", platformOnly: true },
  // Who holds a cluster role by name: the tenants' administrators the
  // cluster's administrator picks, declared on the Cluster claim. Read-only
  // for an auditor; the director refuses anybody else whatever this shows.
  { id: "clusterRoles", labelKey: "tabClusterRoles", auditorOnly: true },
  { id: "customization", labelKey: "tabCustomization", platformOnly: true },
  { id: "updates", labelKey: "tabUpdates", platformOnly: true },
  // The platform release the cluster runs, beside the apps' updates: the
  // cluster administrator's, as the director refuses anybody else.
  { id: "release", labelKey: "tabRelease", platformOnly: true },
  // What the cluster reports about itself. Read-only, and the usher decides
  // who may read it: this entry only keeps it out of a tenant's own console.
  { id: "usageStatistics", labelKey: "tabUsageStatistics", platformOnly: true },
];

type AdminConsoleProps = {
  /** Render inside a desktop shell window instead of full-viewport overlay. */
  embedded?: boolean;
};

/** The tab a link names (?tab=approvals), when it is one. */
function linkedTab(): AdminTab | null {
  if (typeof window === "undefined") return null;
  const wanted = new URLSearchParams(window.location.search).get("tab");
  // Whether the tab is shown is decided once the console has loaded.
  const entry = TABS.find((candidate) => candidate.id === wanted);
  return entry ? entry.id : null;
}

export function AdminConsole({ embedded = false }: AdminConsoleProps) {
  const { t } = useTranslation();

  const [tab, setTab] = useState<AdminTab | null>(linkedTab);
  const contextQuery = useQuery({
    queryKey: ["admin", "context"],
    queryFn: () => fetchAdminContext(),
  });
  // No tenant literal as a fallback. Hooks must be declared before the early
  // returns below, so this runs before the loading and error guards -- but the
  // queries are gated on the context having loaded, and every consumer of
  // `tenant` sits after those guards, so the empty string is never used. It used
  // to read `?? "demo"`, which would have queried a real, unrelated tenant the
  // moment someone reordered any of that.
  const tenant = contextQuery.data?.tenant ?? "";
  // Whether the tenant still lacks a fact its apps set themselves up from:
  // while it does, the console opens on Tenant Settings rather than Members.
  const settingsQuery = useQuery({
    queryKey: ["admin", "tenant-settings", tenant],
    queryFn: () => fetchTenantSettings(tenant),
    enabled: !!contextQuery.data && contextQuery.data.isTenantAdmin !== false,
  });
  const settingsIncomplete = (settingsQuery.data?.missing.length ?? 0) > 0;
  // Whether the tenant names a catalog of its own, under the key the Catalogs
  // screen reads, so the two share one fetch. Neither the loading guard
  // below nor an error waits on it: the tab stays out until it answers yes.
  const cataloguesQuery = useQuery({
    queryKey: ["catalogue", "sources", tenant],
    queryFn: () => fetchCatalogueSources(tenant),
    enabled: !!contextQuery.data && contextQuery.data.isTenantAdmin !== false,
  });
  const ownCatalogue = namesOwnCatalogue(cataloguesQuery.data);
  // Whether the workspace takes sign-ups, under the key the Sign-up screen
  // reads. A director without the route, or a refusal, leaves the tab out.
  const signUpQuery = useQuery({
    queryKey: signUpKey(tenant),
    queryFn: () => fetchSignUpSettings(tenant),
    enabled: !!contextQuery.data && contextQuery.data.isTenantAdmin !== false,
    retry: false,
  });
  const takesSignUps = signUpQuery.data?.enabled === true;

  if (contextQuery.isLoading || settingsQuery.isLoading) {
    return (
      <div className={`admin-console${embedded ? " admin-console--embedded" : ""}`}>
        <div className="admin-console__frame">
          <div className="admin-console__body">
            <p className="admin-console__loading">{t("adminConsole.loadingAdminConsole")}</p>
          </div>
        </div>
      </div>
    );
  }

  if (contextQuery.isError || !contextQuery.data) {
    return (
      <div className={`admin-console${embedded ? " admin-console--embedded" : ""}`}>
        <div className="admin-console__frame">
          <div className="admin-console__body admin-console__error">
            {t("adminConsole.adminConsoleIsNotAvailable")}</div>
        </div>
      </div>
    );
  }

  const { realm, isPlatformAdmin, canExpose, canApproveNodePrivilege, canApprovePerimeter, canApprovePrivilege, canAuditCluster } =
    contextQuery.data;
  // False only for the approver let in for the Approvals screen; a
  // backend older than that field answered nobody who did not administer.
  const administers = contextQuery.data.isTenantAdmin !== false;
  const shown = TABS.filter(
    (entry) =>
      (!entry.ownCatalogueOnly || ownCatalogue) &&
      (!entry.signUpOnly || takesSignUps) &&
      (administers || entry.officerOnly) &&
      (!entry.platformOnly || isPlatformAdmin) &&
      (!entry.approverOnly || canExpose === true) &&
      (!entry.officerOnly ||
        canApproveNodePrivilege === true ||
        canApprovePerimeter === true ||
        isPlatformAdmin ||
        // The tenant's perimeter approver answers its own apps' egress there.
        (entry.id === "approvals" && administers && canApprovePrivilege === true)) &&
      (!entry.auditorOnly || canAuditCluster === true),
  );
  // Tenant Settings while the tenant is incomplete, otherwise Members, as it
  // always was, for whoever has it; the officer let in for one screen lands
  // on it.
  const isShown = (id: AdminTab) => shown.some((entry) => entry.id === id);
  const landing: AdminTab = settingsIncomplete && isShown("tenantSettings") ? "tenantSettings" : "members";
  const current: AdminTab =
    tab && isShown(tab) ? tab : isShown(landing) ? landing : (shown[0]?.id ?? "members");

  return (
    <div className={`admin-console${embedded ? " admin-console--embedded" : ""}`}>
      <div className="admin-console__frame">
        <header className="admin-console__header">
          <div className="admin-console__identity">
            {t("adminConsole.tenant")}{tenant}
            {isPlatformAdmin ? t("adminConsole.platformScope") : ""}
          </div>
          <div className="admin-console__identity admin-console__identity--muted">
            {t("adminConsole.realm")}{realm}
          </div>
        </header>

        <nav className="admin-console__tabs" aria-label={t("adminConsole.adminSections")}>
          {shown.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-current={current === entry.id ? "page" : undefined}
              className={`admin-console__tab${
                current === entry.id ? " admin-console__tab--active" : ""
              }`}
              onClick={() => setTab(entry.id)}
            >
              {t(`adminConsole.${entry.labelKey}`)}
            </button>
          ))}
        </nav>

        <div className="admin-console__body">
          {!administers && current !== "approvals" ? null : current === "approvals" ? (
            <ApprovalsSection />
          ) : current === "tenants" ? (
            <TenantsSection />
          ) : current === "tenantSettings" ? (
            <TenantSettingsSection tenant={tenant} />
          ) : current === "members" ? (
            <MembersSection onOpenSecurity={() => setTab("security")} />
          ) : current === "signUp" ? (
            <SignUpSection tenant={tenant} />
          ) : current === "positions" ? (
            <PositionsSection />
          ) : current === "teams" ? (
            <TeamsSection />
          ) : current === "access" ? (
            <AccessSection />
          ) : current === "apps" ? (
            <AppsSection tenant={tenant} onOpenIntegrations={() => setTab("integrations")} />
          ) : current === "security" ? (
            <SecurityPoliciesSection tenant={tenant} />
          ) : current === "integrations" ? (
            <IntegrationsSection tenant={tenant} />
          ) : current === "catalogue" ? (
            <CatalogueSection tenant={tenant} />
          ) : current === "resources" ? (
            <ResourcesSection tenant={tenant} isPlatformAdmin={isPlatformAdmin} />
          ) : current === "settings" ? (
            <ClusterSettingsSection />
          ) : current === "models" ? (
            <>
              {isPlatformAdmin && <ModelsSection />}
              <ModelAccessSection tenant={tenant} isClusterAdmin={isPlatformAdmin} />
            </>
          ) : current === "platform" ? (
            <PlatformSecuritySection />
          ) : current === "clusterRoles" ? (
            <RoleHoldersSection canEdit={isPlatformAdmin} />
          ) : current === "customization" ? (
            <CustomizationDebtSection />
          ) : current === "release" ? (
            <ReleaseSection />
          ) : current === "updates" ? (
            <UpdatesSection />
          ) : current === "usageStatistics" ? (
            <UsageStatisticsSection />
          ) : current === "credentials" ? (
            <CredentialsSection />
          ) : current === "perimeter" ? (
            <PerimeterSection />
          ) : current === "notifications" ? (
            <NotificationsSection tenant={tenant} isPlatformAdmin={isPlatformAdmin} />
          ) : current === "export" ? (
            <>
              <ExportSection tenant={tenant} />
              {isPlatformAdmin && <OperationsPromo />}
            </>
          ) : (
            <AuditSection tenant={tenant} />
          )}
        </div>
      </div>
    </div>
  );
}
