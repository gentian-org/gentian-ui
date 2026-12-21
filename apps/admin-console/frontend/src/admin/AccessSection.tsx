import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  fetchAppAccess,
  fetchAppStates,
  fetchPeople,
  fetchPersonAccess,
  fetchPositionAccess,
  fetchPositions,
  fetchTeams,
  type AccessPermission,
  type AppHold,
  type HeldRole,
  type Holder,
  type ObjectAccess,
  type Person,
  type PersonAccess,
  type PositionHold,
  type TenantPosition,
  type TenantTeam,
} from "@/api/admin";
import { allPositions, positionLabel, roleLabel } from "@/admin/positionLabels";
import { teamLabel } from "@/admin/teamLabels";
import type { MembershipDraft } from "./membershipDraft";
import { draftGains, draftLosses, pendingCell } from "./personMatrix";
import { RoleMatrix, useMatrixRows, type Cell, type GridRow } from "./RoleMatrix";

/**
 * Who may do what in the tenant, and why.
 *
 * Read-only, and answered by the rights store, not worked out here: the usher
 * says which roles a person was given, through which position, and what is in
 * effect for them, and this screen puts that into sentences. More is in
 * effect than is held -- an app's administrator holds every role the app
 * declares, a role on an add-on lets a person into its base, and some things
 * follow from the tenant or the cluster -- and the screen says where each
 * comes from, since those are the cases nobody can guess from a list.
 *
 * Nothing is given or taken here. People are given positions on People and
 * Positions.
 */

export type AccessKind = "person" | "position" | "app";

const KINDS: AccessKind[] = ["person", "position", "app"];

/** The kind of thing an object of the rights store is: tenant, app. */
function typeOf(object: string) {
  return object.split(":")[0];
}

/** A permission in words; one this console does not know stays as the model names it. */
function permissionLabel(t: TFunction, object: string, name: string) {
  return t(`access.permission_${typeOf(object)}_${name}`, { defaultValue: name });
}

/** The permissions of an object that are in effect and come from `from`. */
export function inEffectFrom(access: ObjectAccess, from: string): AccessPermission[] {
  return access.permissions.filter((p) => p.inEffect && p.from === from);
}

/** Whether a person holds or may do anything at all on an object. */
export function holdsAnything(access: ObjectAccess) {
  return access.held.length > 0 || access.permissions.some((p) => p.inEffect);
}

/** The roles in effect on an object that the person was not given there: they follow from something else. */
export function rolesThatFollow(access: ObjectAccess) {
  const given = new Set(access.held.map((held) => held.role));
  return access.roles.filter((role) => !given.has(role));
}

function Permissions({ object, names }: { object: string; names: string[] }) {
  const { t } = useTranslation();
  return (
    <ul className="admin-console__access-list">
      {names.map((name) => (
        <li key={name}>{permissionLabel(t, object, name)}</li>
      ))}
    </ul>
  );
}

/** One role a person was given, how, and what it lets them do. */
function HeldRoleRow({
  access,
  held,
  own,
  teams,
}: {
  access: ObjectAccess;
  held: HeldRole;
  own: TenantPosition[];
  teams: TenantTeam[];
}) {
  const { t } = useTranslation();
  const answer = new Map(access.permissions.map((p) => [p.name, p.inEffect]));
  const inEffect = held.carries.filter((name) => answer.get(name));
  return (
    <div className="admin-console__access-role">
      <div>
        <strong>{roleLabel(t, typeOf(access.object), held.role)}</strong>{" "}
        {held.declared ? <span className="admin-console__badge">{t("access.declaredRole")}</span> : null}{" "}
        <span className="admin-console__hint">
          {held.position
            ? t("access.throughPosition", { position: positionLabel(t, held.position, own) })
            : held.team
              ? t("access.throughTeam", { team: teamLabel(held.team, teams) })
              : t("access.givenDirectly")}
        </span>
        {held.direct ? (
          <>
            {" "}
            <span className="admin-console__badge admin-console__badge--warn">{t("access.exception")}</span>
          </>
        ) : null}
      </div>
      {inEffect.length > 0 ? <Permissions object={access.object} names={inEffect} /> : null}
    </div>
  );
}

/** Everything a person holds on one object: the tenant, or one app. */
function ObjectRights({ access, own, teams }: { access: ObjectAccess; own: TenantPosition[]; teams: TenantTeam[] }) {
  const { t } = useTranslation();
  const follows = rolesThatFollow(access);
  const groups: { from: string; hint: string }[] = [
    { from: "tenant", hint: t("access.fromTenant") },
    { from: "app", hint: t("access.fromApp") },
  ];
  const elsewhere = inEffectFrom(access, "elsewhere");
  return (
    <>
      {access.held.map((held) => (
        <HeldRoleRow
          key={`${held.role}/${held.position ?? ""}/${held.team ?? ""}`}
          access={access}
          held={held}
          own={own}
          teams={teams}
        />
      ))}
      {follows.length > 0 ? (
        <div className="admin-console__access-role">
          <div>
            <span className="admin-console__hint">{t("access.rolesThatFollow")}</span>{" "}
            {follows.map((role) => (
              <span key={role} className="admin-console__badge">
                {roleLabel(t, typeOf(access.object), role)}
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {groups.map(({ from, hint }) => {
        const names = inEffectFrom(access, from).map((p) => p.name);
        return names.length > 0 ? (
          <div key={from} className="admin-console__access-role">
            <div>
              <span className="admin-console__hint">{hint}</span>
            </div>
            <Permissions object={access.object} names={names} />
          </div>
        ) : null;
      })}
      {elsewhere.length > 0 ? (
        <div className="admin-console__access-role">
          <div>
            <span className="admin-console__badge">{t("access.fromElsewhere")}</span>{" "}
            <span className="admin-console__hint">{t("access.fromElsewhereHint")}</span>
          </div>
          <Permissions object={access.object} names={elsewhere.map((p) => p.name)} />
        </div>
      ) : null}
    </>
  );
}

/** The tenant's own positions, for their titles; none while they are being read. */
function useOwnPositions() {
  const query = useQuery({ queryKey: ["admin", "positions"], queryFn: () => fetchPositions() });
  return query.data?.positions ?? [];
}

/** The tenant's teams, for their titles; none while they are being read or where they cannot be. */
function useTeams() {
  const query = useQuery({ queryKey: ["admin", "teams"], queryFn: () => fetchTeams(), retry: false });
  return query.data?.teams ?? [];
}

/**
 * What a person holds, as a matrix: green where it was given to them
 * themselves, iris where it comes through a position or a team (the title names it),
 * gray where it follows from another role. With `onToggle` the roles given to
 * the person themselves can be ticked and unticked. With `pending`, the
 * positions ticked and unticked and not saved yet, orange marks what saving
 * them would give (ticked) and take (unticked).
 */
export function PersonRoleMatrix({
  access,
  own,
  onToggle,
  busy,
  pending,
}: {
  access: PersonAccess | undefined;
  own: TenantPosition[];
  onToggle?: (app: string, role: string, checked: boolean) => void;
  busy?: boolean;
  pending?: MembershipDraft;
}) {
  const { t } = useTranslation();
  const { rows, declaredOf, loading } = useMatrixRows();
  const draft = Object.entries(pending ?? {});
  const ticked = draft.filter(([, on]) => on).map(([name]) => name);
  const unticked = draft.filter(([, on]) => !on).map(([name]) => name);
  const tickedAccess = useQueries({
    queries: ticked.map((name) => ({
      queryKey: ["admin", "access", "position", name],
      queryFn: () => fetchPositionAccess(name),
      retry: false,
    })),
  });
  // Before the early return: a hook called only once the rows are read is one
  // more hook than the render before, which React refuses.
  const teams = useTeams();
  if (loading) return <p className="admin-console__loading">{t("access.reading")}</p>;
  const gains = draftGains(tickedAccess.flatMap((q) => (q.data ? [q.data] : [])));
  const lost = draftLosses(access, unticked);
  const names = (positions: string[]) => positions.map((p) => positionLabel(t, p, own)).join(", ");
  const through = (state: { positions: string[]; teams: string[] }) =>
    [
      ...(state.positions.length > 0 ? [t("access.throughPosition", { position: names(state.positions) })] : []),
      ...state.teams.map((team) => t("access.throughTeam", { team: teamLabel(team, teams) })),
    ].join(", ");
  const cell = (row: GridRow, role: string): Cell => {
    const state = pendingCell(access, gains, lost, row.profile, role);
    if (state.kind === "pendingGain") {
      return { kind: state.kind, title: t("access.gridPendingGain", { positions: names(state.positions) }) };
    }
    if (state.kind === "pendingLoss") {
      return { kind: state.kind, title: t("access.gridPendingLoss", { positions: names(state.positions) }) };
    }
    if (state.kind === "inherited") {
      return { kind: state.kind, title: through(state) };
    }
    if (state.kind === "implied") return { kind: state.kind, title: t("access.gridFollows") };
    if (state.kind === "own") return { kind: state.kind, title: t("access.givenDirectly") };
    return { kind: state.kind };
  };
  const anyPending = rows.some((row) =>
    ["user", "admin", ...(declaredOf.get(row.profile) ?? [])].some((role) => {
      const kind = pendingCell(access, gains, lost, row.profile, role).kind;
      return kind === "pendingGain" || kind === "pendingLoss";
    }),
  );
  return (
    <RoleMatrix
      rows={rows}
      declaredOf={declaredOf}
      cell={cell}
      busy={busy}
      onToggle={onToggle ? (row, role, checked) => onToggle(row.profile, role, checked) : undefined}
      legend={{
        own: t("access.givenToThePerson"),
        inherited: t("access.throughAPosition"),
        implied: t("access.gridFollows"),
        pending: anyPending ? t("access.gridPending") : undefined,
      }}
    />
  );
}

export function PersonAccessView({ id }: { id: string }) {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ["admin", "access", "person", id],
    queryFn: () => fetchPersonAccess(id),
    retry: false,
  });
  const own = useOwnPositions();
  const teams = useTeams();
  if (query.isLoading) return <p className="admin-console__loading">{t("access.reading")}</p>;
  if (query.isError || !query.data) return <p className="admin-console__error">{t("access.cannotBeRead")}</p>;
  const access = query.data;
  const inTeams = access.teams ?? [];
  const withAccess = access.apps.filter(holdsAnything);
  return (
    <>
      <h3 className="admin-console__subsection-title">{t("access.positionsOfPerson")}</h3>
      {access.positions.length === 0 ? (
        <p className="admin-console__empty">{t("access.noPositions")}</p>
      ) : (
        <ul className="admin-console__access-list">
          {access.positions.map((position) => (
            <li key={position.name}>
              <strong>{positionLabel(t, position.name, own)}</strong>
              {position.through ? (
                <>
                  {" "}
                  <span className="admin-console__hint">
                    {t("access.includedBy", { position: positionLabel(t, position.through, own) })}
                  </span>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {inTeams.length > 0 ? (
        <>
          <h3 className="admin-console__subsection-title">{t("access.teamsOfPerson")}</h3>
          <ul className="admin-console__access-list">
            {inTeams.map((team) => (
              <li key={team.name}>
                <strong>{teamLabel(team.name, teams)}</strong>{" "}
                <span className="admin-console__hint">
                  {team.member && team.lead
                    ? t("access.teamMemberAndLead")
                    : team.lead
                      ? t("access.teamLead")
                      : t("access.teamMember")}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h3 className="admin-console__subsection-title">{t("access.whatThePersonHolds")}</h3>
      <PersonRoleMatrix access={access} own={own} />

      <details className="admin-console__access-details">
        <summary>{t("access.permissionsInDetail")}</summary>
        <h4 className="admin-console__subsection-title">{t("access.inTheTenant")}</h4>
        {holdsAnything(access.onTenant) ? (
          <ObjectRights access={access.onTenant} own={own} teams={teams} />
        ) : (
          <p className="admin-console__empty">{t("access.nothingInTheTenant")}</p>
        )}
        <h4 className="admin-console__subsection-title">{t("access.inTheApps")}</h4>
        {withAccess.length === 0 ? (
          <p className="admin-console__empty">{t("access.noApps")}</p>
        ) : (
          withAccess.map((app) => (
            <div key={app.object} className="admin-console__access-detail-app">
              <code>{app.app}</code>
              <ObjectRights access={app} own={own} teams={teams} />
            </div>
          ))
        )}
      </details>
    </>
  );
}

function personName(person: Person) {
  return person.name ? `${person.name} (${person.username})` : person.username;
}

/** The people of the tenant by account id, for naming who holds something. */
function usePeopleById() {
  const people = useQuery({ queryKey: ["admin", "people", ""], queryFn: () => fetchPeople() });
  return new Map((people.data?.people ?? []).map((person) => [person.id, person]));
}

/** A holder as a person reading the screen knows them. */
function HolderBadge({
  holder,
  own,
  teams,
  people,
}: {
  holder: Holder;
  own: TenantPosition[];
  teams: TenantTeam[];
  people: Map<string, Person>;
}) {
  const { t } = useTranslation();
  if (holder.kind === "position") {
    return <span className="admin-console__badge">{positionLabel(t, holder.name, own)}</span>;
  }
  if (holder.kind === "team") {
    return (
      <span className="admin-console__badge">{t("access.teamHolder", { team: teamLabel(holder.name, teams) })}</span>
    );
  }
  if (holder.kind === "person") {
    const person = people.get(holder.name);
    return (
      <span className="admin-console__badge admin-console__badge--warn">{person ? personName(person) : holder.name}</span>
    );
  }
  return (
    <span className="admin-console__badge">
      <code>{holder.name}</code>
    </span>
  );
}

/**
 * Where an inherited role comes from, as a sentence: the position holding it,
 * and the ones it comes through on the way. Empty for a role given to the
 * position itself.
 */
export function inheritedFrom(t: TFunction, through: string[] | undefined, label: (name: string) => string) {
  if (!through || through.length === 0) return "";
  const from = label(through[through.length - 1]);
  if (through.length === 1) return t("access.inheritedFromPosition", { position: from });
  const via = through.slice(0, -1).map(label).join(" → ");
  return t("access.inheritedFromPositionVia", { position: from, via });
}

/** One role a position holds, colored by whether it was given to it or inherited. */
function PositionHoldRow({ hold, own }: { hold: PositionHold; own: ReturnType<typeof useOwnPositions> }) {
  const { t } = useTranslation();
  const from = inheritedFrom(t, hold.through, (name) => positionLabel(t, name, own));
  const inherited = from !== "";
  return (
    <div
      className={`admin-console__access-role admin-console__access-role--${inherited ? "inherited" : "own"}`}
      title={inherited ? from : t("access.givenToThisPosition")}
    >
      <div>
        <strong>{roleLabel(t, typeOf(hold.object), hold.role)}</strong>{" "}
        {hold.declared ? <span className="admin-console__badge">{t("access.declaredRole")}</span> : null}{" "}
        {hold.app ? (
          <span className="admin-console__hint">
            {t("access.onApp")} <code>{hold.app}</code>
          </span>
        ) : (
          <span className="admin-console__hint">{t("access.onTheTenant")}</span>
        )}
        {inherited ? <span className="admin-console__hint admin-console__access-from"> · {from}</span> : null}
      </div>
      <Permissions object={hold.object} names={hold.carries} />
    </div>
  );
}

/**
 * What one position is. `withoutHolders` leaves out who holds it, for a screen
 * that lists them itself.
 */
export function PositionAccessView({ name, withoutHolders }: { name: string; withoutHolders?: boolean }) {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ["admin", "access", "position", name],
    queryFn: () => fetchPositionAccess(name),
    retry: false,
  });
  const own = useOwnPositions();
  const people = usePeopleById();
  if (query.isLoading) return <p className="admin-console__loading">{t("access.reading")}</p>;
  if (query.isError || !query.data) return <p className="admin-console__error">{t("access.cannotBeRead")}</p>;
  const position = query.data;
  const inherited = position.inherited ?? [];
  const description = own.find((p) => p.name === name)?.description;
  return (
    <>
      {description ? <p className="admin-console__lead">{description}</p> : null}
      <h3 className="admin-console__subsection-title">{t("access.whatThePositionHolds")}</h3>
      {position.holds.length === 0 && inherited.length === 0 ? (
        <p className="admin-console__empty">{t("access.positionHoldsNothing")}</p>
      ) : (
        <>
          {inherited.length > 0 ? (
            <p className="admin-console__access-legend">
              <span className="admin-console__access-swatch admin-console__access-swatch--own" />{" "}
              {t("access.givenToThisPosition")}{" "}
              <span className="admin-console__access-swatch admin-console__access-swatch--inherited" />{" "}
              {t("access.inheritedFromIncluded")}
            </p>
          ) : null}
          {[...position.holds, ...inherited].map((hold) => (
            <PositionHoldRow key={`${hold.object}/${hold.role}`} hold={hold} own={own} />
          ))}
        </>
      )}
      {position.includes.length > 0 ? (
        <p>
          <span className="admin-console__hint">{t("access.includes")}</span>{" "}
          {position.includes.map((included) => (
            <span key={included} className="admin-console__badge">
              {positionLabel(t, included, own)}
            </span>
          ))}
        </p>
      ) : null}
      {position.includedIn.length > 0 ? (
        <p>
          <span className="admin-console__hint">{t("access.includedIn")}</span>{" "}
          {position.includedIn.map((including) => (
            <span key={including} className="admin-console__badge">
              {positionLabel(t, including, own)}
            </span>
          ))}
        </p>
      ) : null}

      {withoutHolders ? null : (
        <>
          <h3 className="admin-console__subsection-title">{t("access.whoHoldsThePosition")}</h3>
          {position.holders.length === 0 ? (
            <p className="admin-console__empty">{t("access.nobody")}</p>
          ) : (
            <ul className="admin-console__access-list">
              {position.holders.map((id) => {
                const person = people.get(id);
                return <li key={id}>{person ? personName(person) : <code>{id}</code>}</li>;
              })}
            </ul>
          )}
        </>
      )}
      {position.includedIn.length > 0 ? (
        <p className="admin-console__hint">{t("access.holdersThroughInclusionHint")}</p>
      ) : null}
    </>
  );
}

/** What one hold says, as a sentence. One this console does not know is named as it came. */
export function holdSentence(t: TFunction, hold: AppHold) {
  const names = (hold.names ?? []).join(", ");
  const presence = hold.presence === "away" ? "away" : "present";
  const keys = [
    hold.names?.length ? `access.hold_${hold.kind}_${presence}_named` : "",
    `access.hold_${hold.kind}_${presence}`,
    hold.names?.length ? `access.hold_${hold.kind}_named` : "",
    `access.hold_${hold.kind}`,
  ].filter(Boolean);
  return t(keys, { names, defaultValue: names ? `${hold.kind}: ${names}` : hold.kind });
}

function Holds({ holds, trustTier }: { holds?: AppHold[]; trustTier?: string }) {
  const { t } = useTranslation();
  return (
    <>
      {trustTier ? (
        <p className="admin-console__hint">
          {t("access.trustTier")} <code>{trustTier}</code>
        </p>
      ) : null}
      {!holds || holds.length === 0 ? (
        <p className="admin-console__empty">{t("access.holdsNothing")}</p>
      ) : (
        <ul className="admin-console__access-list">
          {holds.map((hold) => (
            <li key={`${hold.kind}/${hold.presence ?? ""}`}>{holdSentence(t, hold)}</li>
          ))}
        </ul>
      )}
    </>
  );
}

export function AppAccessView({ profile }: { profile: string }) {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ["admin", "access", "app", profile],
    queryFn: () => fetchAppAccess(profile),
    retry: false,
  });
  const states = useQuery({ queryKey: ["admin", "apps", "status"], queryFn: fetchAppStates });
  const own = useOwnPositions();
  const teams = useTeams();
  const people = usePeopleById();
  if (query.isLoading) return <p className="admin-console__loading">{t("access.reading")}</p>;
  if (query.isError || !query.data) return <p className="admin-console__error">{t("access.cannotBeRead")}</p>;
  const view = query.data;
  const state = states.data?.apps.find((app) => app.profile === profile);
  return (
    <>
      <h3 className="admin-console__subsection-title">{t("access.whoOnTheApp")}</h3>
      <div className="admin-console__table-wrap">
        <table className="admin-console__table">
          <thead>
            <tr>
              <th>{t("access.role")}</th>
              <th>{t("access.heldBy")}</th>
              <th>{t("access.gives")}</th>
            </tr>
          </thead>
          <tbody>
            {view.bindings.map((binding) => (
              <tr key={binding.relation}>
                <td>
                  {roleLabel(t, typeOf(view.object), binding.relation)}{" "}
                  {binding.declared ? <span className="admin-console__badge">{t("access.declaredRole")}</span> : null}
                </td>
                <td>
                  {binding.holders.length === 0 ? (
                    <span className="admin-console__empty">{t("access.nobody")}</span>
                  ) : (
                    <span className="admin-console__badges">
                      {binding.holders.map((holder) => (
                        <HolderBadge
                          key={`${holder.kind}/${holder.name}`}
                          holder={holder}
                          own={own}
                          teams={teams}
                          people={people}
                        />
                      ))}
                    </span>
                  )}
                </td>
                <td>
                  <Permissions object={view.object} names={binding.grants} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="admin-console__hint">{t("access.whoOnTheAppHint")}</p>

      <h3 className="admin-console__subsection-title">{t("access.whatTheAppHolds")}</h3>
      <p className="admin-console__hint">{t("access.whatTheAppHoldsHint")}</p>
      {states.isLoading ? (
        <p className="admin-console__loading">{t("access.reading")}</p>
      ) : !state ? (
        <p className="admin-console__empty">{t("access.appStateUnknown")}</p>
      ) : (
        <>
          <Holds holds={state.holds} trustTier={state.trustTier} />
          {(state.addons ?? []).map((addon) => (
            <div key={addon.profile}>
              <h4 className="admin-console__subsection-title">
                {t("access.addon")} <code>{addon.profile}</code>
              </h4>
              <Holds holds={addon.holds} trustTier={addon.trustTier} />
            </div>
          ))}
        </>
      )}
    </>
  );
}

export function AccessSection() {
  const { t } = useTranslation();
  const [kind, setKind] = useState<AccessKind>("person");
  const [chosen, setChosen] = useState<Record<AccessKind, string>>({ person: "", position: "", app: "" });

  const people = useQuery({ queryKey: ["admin", "people", ""], queryFn: () => fetchPeople() });
  const positions = useQuery({ queryKey: ["admin", "positions"], queryFn: () => fetchPositions() });
  const apps = useQuery({ queryKey: ["admin", "apps", "status"], queryFn: fetchAppStates });

  const options: Record<AccessKind, { value: string; label: string }[]> = {
    person: (people.data?.people ?? [])
      .map((person) => ({ value: person.id, label: personName(person) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    position: allPositions(t, positions.data?.shipped ?? [], positions.data?.positions ?? []).map((position) => ({
      value: position.name,
      label: position.label,
    })),
    app: (apps.data?.apps ?? [])
      .flatMap((app) => [app.profile, ...(app.addons ?? []).map((addon) => addon.profile)])
      .map((profile) => ({ value: profile, label: profile }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
  const source = { person: people, position: positions, app: apps }[kind];
  const selected = chosen[kind];

  return (
    <section>
      <header className="admin-console__section-head">
        <div>
          <h2 className="admin-console__section-title">{t("access.title")}</h2>
          <p className="admin-console__lead">{t("access.lead")}</p>
        </div>
      </header>

      <div className="admin-console__field-row">
        <label className="admin-console__field">
          <span className="admin-console__label-text">{t("access.show")}</span>
          <select id="access-kind" value={kind} onChange={(e) => setKind(e.target.value as AccessKind)}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`access.kind_${k}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="admin-console__field">
          <span className="admin-console__label-text">{t(`access.which_${kind}`)}</span>
          <select
            id="access-which"
            value={selected}
            disabled={source.isLoading}
            onChange={(e) => setChosen({ ...chosen, [kind]: e.target.value })}
          >
            <option value="">{t("access.choose")}</option>
            {options[kind].map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {source.isError ? (
        <p className="admin-console__error">{t("access.listCannotBeRead")}</p>
      ) : !selected ? (
        <p className="admin-console__empty">{t(`access.pick_${kind}`)}</p>
      ) : kind === "person" ? (
        <PersonAccessView key={selected} id={selected} />
      ) : kind === "position" ? (
        <PositionAccessView key={selected} name={selected} />
      ) : (
        <AppAccessView key={selected} profile={selected} />
      )}
    </section>
  );
}
