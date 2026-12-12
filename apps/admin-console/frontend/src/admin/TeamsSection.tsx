import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  fetchPeople,
  fetchTeamMembers,
  fetchTeams,
  removeTeam,
  setAssignment,
  setTeam,
  type Person,
  type TeamPerson,
  type TeamRole,
  type TenantTeam,
} from "@/api/admin";
import { roleLabel } from "./positionLabels";
import { RoleMatrix, useMatrixRows, type GridRow } from "./RoleMatrix";
import { sortedTeams, teamLabel } from "./teamLabels";
import "./admin.css";

/**
 * The tenant's teams: people who work together, whatever position each holds.
 *
 * A team's members hold the roles declared for it here, in addition to what
 * their positions hold, so two people with one position differ by their
 * teams. A team holds User or a role an app declares, on apps; it never
 * administers and holds nothing on the tenant itself. A team may have leads,
 * who add and remove its members and hold nothing the team holds.
 *
 * What a team is, is declared and takes a moment to arrive: the director
 * commits it and the cluster follows. Who is in one is written at once.
 */
export function TeamsSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const query = useQuery({ queryKey: ["admin", "teams"], queryFn: () => fetchTeams() });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "teams"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "access"] });
  };

  const create = useMutation({
    mutationFn: () => setTeam({ name: name.trim(), title: title.trim() }),
    onSuccess: () => {
      setOpen(name.trim());
      setName("");
      setTitle("");
      refresh();
    },
  });

  if (query.isLoading) return <p className="admin-console__loading">{t("teams.loading")}</p>;
  if (query.isError || !query.data) {
    return (
      <p className="admin-console__error">
        {t("teams.cannotBeRead")} {query.error ? String(query.error) : ""}
      </p>
    );
  }
  const teams = sortedTeams(query.data.teams);
  const taken = teams.some((team) => team.name === name.trim());

  return (
    <section>
      <header className="admin-console__section-head">
        <div>
          <h2 className="admin-console__section-title">{t("teams.title")}</h2>
          <p className="admin-console__lead">{t("teams.lead")}</p>
        </div>
      </header>

      <div className="admin-console__cards">
        <div className="admin-console__card">
          <form
            className="admin-console__card-main admin-console__form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && !taken) create.mutate();
            }}
          >
            <h3 className="admin-console__card-title">{t("teams.createTitle")}</h3>
            <p className="admin-console__card-desc">{t("teams.createLead")}</p>
            <div className="admin-console__field-row">
              <div className="admin-console__field">
                <label htmlFor="team-title">{t("teams.titleField")}</label>
                <input
                  id="team-title"
                  value={title}
                  maxLength={80}
                  placeholder={t("teams.titlePlaceholder")}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="admin-console__field">
                <label htmlFor="team-name">{t("teams.name")}</label>
                <input
                  id="team-name"
                  value={name}
                  maxLength={63}
                  placeholder={t("teams.namePlaceholder")}
                  onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                />
              </div>
            </div>
            <p className="admin-console__hint">{t("teams.nameHint")}</p>
            {taken ? <p className="admin-console__error">{t("teams.nameTaken")}</p> : null}
            {create.isError && <p className="admin-console__error">{String(create.error)}</p>}
            <div className="admin-console__form-footer">
              <button
                className="admin-console__btn admin-console__btn--primary"
                type="submit"
                disabled={!name.trim() || taken || create.isPending}
              >
                {t("teams.create")}
              </button>
            </div>
          </form>
        </div>

        <div className="admin-console__card">
          <div className="admin-console__card-main">
            {teams.length === 0 ? (
              <p className="admin-console__empty">{t("teams.none")}</p>
            ) : (
              <table className="admin-console__table">
                <thead>
                  <tr>
                    <th>{t("teams.team")}</th>
                    <th>{t("teams.name")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {teams.map((team) => (
                    <TeamRow
                      key={team.name}
                      team={team}
                      open={open === team.name}
                      onToggle={() => setOpen(open === team.name ? null : team.name)}
                      onChanged={(removed) => {
                        if (removed) setOpen(null);
                        refresh();
                      }}
                    />
                  ))}
                </tbody>
              </table>
            )}
            <p className="admin-console__hint">{t("teams.declaredHint")}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function TeamRow({
  team,
  open,
  onToggle,
  onChanged,
}: {
  team: TenantTeam;
  open: boolean;
  onToggle: () => void;
  /** After a change; true when the team was removed. */
  onChanged: (removed?: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <tr className={open ? "admin-console__row--editing" : undefined}>
        <td>{team.title || team.name}</td>
        <td className="admin-console__mono">{team.name}</td>
        <td>
          <button className="admin-console__btn admin-console__btn--quiet" type="button" onClick={onToggle}>
            {open ? t("teams.close") : t("teams.open")}
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={3}>
            <div className="admin-console__editor">
              <TeamDeclaration key={team.name} team={team} onChanged={onChanged} />
              <TeamPeopleEditor team={team} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/** Whether the team declares the role on the app. */
export function teamHolds(roles: TeamRole[], app: string, role: string) {
  return roles.some((r) => r.app === app && r.role === role);
}

/** The team's roles with one role ticked or unticked. */
export function toggleTeamRole(roles: TeamRole[], app: string, role: string, checked: boolean): TeamRole[] {
  const rest = roles.filter((r) => !(r.app === app && r.role === role));
  return checked ? [...rest, { app, role }] : rest;
}

/** The team's roles on an app the grid has no row for: one no longer installed, or one the platform places. */
export function strayTeamRoles(roles: TeamRole[], rows: GridRow[]) {
  const shown = new Set(rows.map((row) => row.profile));
  return roles.filter((r) => !shown.has(r.app));
}

/**
 * A team's roles as a grid: one row per app, its add-ons under it, a column
 * for User and the roles an app declares in its own cell. No row for the
 * tenant and no Admin column: a team holds neither.
 */
function TeamRoleGrid({ roles, onChange }: { roles: TeamRole[]; onChange: (roles: TeamRole[]) => void }) {
  const { t } = useTranslation();
  const matrix = useMatrixRows();
  const rows = matrix.rows.filter((row) => row.profile !== "");
  const strays = strayTeamRoles(roles, rows);
  if (matrix.loading) return <p className="admin-console__loading">{t("teams.loading")}</p>;
  return (
    <div className="admin-console__subsection">
      <h4 className="admin-console__subsection-title">{t("teams.roles")}</h4>
      <p className="admin-console__hint">{t("teams.gridHint")}</p>
      <RoleMatrix
        rows={rows}
        declaredOf={matrix.declaredOf}
        withoutAdmin
        cell={(row, role) => ({ kind: teamHolds(roles, row.profile, role) ? "own" : "free" })}
        onToggle={(row, role, checked) => onChange(toggleTeamRole(roles, row.profile, role, checked))}
        legend={{ own: t("teams.givenToThisTeam") }}
      />
      {matrix.loaded && strays.length > 0 ? (
        <>
          <p className="admin-console__hint">{t("teams.gridStrays")}</p>
          <ul className="admin-console__access-list">
            {strays.map((r) => (
              <li key={`${r.app}/${r.role}`}>
                {roleLabel(t, "app", r.role)} <code>{r.app}</code>{" "}
                <button
                  className="admin-console__btn admin-console__btn--quiet"
                  type="button"
                  onClick={() => onChange(toggleTeamRole(roles, r.app, r.role, false))}
                >
                  {t("teams.removeRole")}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** What one team is: its title, who it is for and the roles its members hold. Saved whole, as one commit. */
function TeamDeclaration({ team, onChanged }: { team: TenantTeam; onChanged: (removed?: boolean) => void }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(team.title ?? "");
  const [description, setDescription] = useState(team.description ?? "");
  const [roles, setRoles] = useState<TeamRole[]>(team.roles ?? []);
  const name = team.name;

  const save = useMutation({
    mutationFn: () => setTeam({ name, title: title.trim(), description: description.trim(), roles }),
    onSuccess: () => onChanged(),
  });
  const remove = useMutation({
    mutationFn: () => removeTeam(name),
    onSuccess: () => onChanged(true),
  });
  const failure = [save, remove].find((m) => m.isError)?.error;

  return (
    <>
      <div className="admin-console__field-row">
        <div className="admin-console__field">
          <label htmlFor={`t-title-${name}`}>{t("teams.titleField")}</label>
          <input id={`t-title-${name}`} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="admin-console__field">
          <label htmlFor={`t-description-${name}`}>{t("teams.description")}</label>
          <input
            id={`t-description-${name}`}
            value={description}
            maxLength={400}
            placeholder={t("teams.descriptionPlaceholder")}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </div>

      <TeamRoleGrid roles={roles} onChange={setRoles} />

      {failure && <p className="admin-console__error">{String(failure)}</p>}
      {save.isSuccess ? <p className="admin-console__hint">{t("teams.saved")}</p> : null}

      <div className="admin-console__editor-footer">
        <button
          className="admin-console__btn admin-console__btn--danger"
          type="button"
          disabled={remove.isPending}
          onClick={() => {
            if (window.confirm(t("teams.removeConfirm", { name: team.title || name }))) remove.mutate();
          }}
        >
          {t("teams.remove")}
        </button>
        <button
          className="admin-console__btn admin-console__btn--primary"
          type="button"
          disabled={save.isPending}
          onClick={() => save.mutate()}
        >
          {t("teams.save")}
        </button>
      </div>
    </>
  );
}

function personName(person: { username?: string; name?: string; id: string }) {
  if (!person.username) return person.name || person.id;
  return person.name ? `${person.name} (${person.username})` : person.username;
}

/** The people who are not on a list yet, by name. */
export function notListed(people: Person[], listed: TeamPerson[]) {
  const have = new Set(listed.map((person) => person.id));
  return people.filter((person) => !have.has(person.id)).sort((a, b) => personName(a).localeCompare(personName(b)));
}

/**
 * Who is in a team and who leads it, and adding and removing them. Written
 * at once: the person is in the team, or no longer is, as soon as the answer
 * is back.
 */
function TeamPeopleEditor({ team }: { team: TenantTeam }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const name = team.name;
  const label = teamLabel(name, [team]);
  const members = useQuery({
    queryKey: ["admin", "teams", "members", name],
    queryFn: () => fetchTeamMembers(name),
    retry: false,
  });
  const people = useQuery({ queryKey: ["admin", "people", ""], queryFn: () => fetchPeople() });
  const change = useMutation({
    mutationFn: (input: { person: string; lead: boolean; holds: boolean }) =>
      setAssignment({
        person: input.person,
        assignment: input.lead ? { team: name, lead: true } : { team: name },
        holds: input.holds,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "teams", "members", name] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "access"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "people"] });
    },
  });

  if (members.isLoading) return <p className="admin-console__loading">{t("teams.loading")}</p>;
  if (members.isError || !members.data) {
    return <p className="admin-console__error">{t("teams.membersCannotBeRead")}</p>;
  }
  const everyone = people.data?.people ?? [];
  const list = (lead: boolean) => (
    <TeamPeopleList
      key={lead ? "leads" : "members"}
      heading={lead ? t("teams.leads") : t("teams.members")}
      hint={lead ? t("teams.leadsHint") : t("teams.membersHint")}
      listed={lead ? members.data.leads : members.data.members}
      candidates={notListed(everyone, lead ? members.data.leads : members.data.members)}
      busy={change.isPending || people.isLoading}
      addLabel={lead ? t("teams.addLead") : t("teams.addMember")}
      onAdd={(person) => change.mutate({ person, lead, holds: true })}
      onRemove={(person) => {
        const text = lead ? "teams.removeLeadConfirm" : "teams.removeMemberConfirm";
        if (window.confirm(t(text, { person: personName(person), team: label }))) {
          change.mutate({ person: person.id, lead, holds: false });
        }
      }}
    />
  );
  return (
    <>
      {list(false)}
      {list(true)}
      {change.isError && <p className="admin-console__error">{String(change.error)}</p>}
      {change.data?.warning ? <p className="admin-console__error">{change.data.warning}</p> : null}
    </>
  );
}

function TeamPeopleList({
  heading,
  hint,
  listed,
  candidates,
  busy,
  addLabel,
  onAdd,
  onRemove,
}: {
  heading: string;
  hint: string;
  listed: TeamPerson[];
  candidates: Person[];
  busy: boolean;
  addLabel: string;
  onAdd: (person: string) => void;
  onRemove: (person: TeamPerson) => void;
}) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState("");
  return (
    <div className="admin-console__field">
      <h3 className="admin-console__subsection-title">{heading}</h3>
      <p className="admin-console__hint">{hint}</p>
      {listed.length === 0 ? (
        <p className="admin-console__empty">{t("teams.nobody")}</p>
      ) : (
        <table className="admin-console__table">
          <tbody>
            {listed.map((person) => (
              <tr key={person.id}>
                <td>{person.username || person.name ? personName(person) : <code>{person.id}</code>}</td>
                <td>
                  <button
                    className="admin-console__btn admin-console__btn--quiet"
                    type="button"
                    disabled={busy}
                    onClick={() => onRemove(person)}
                  >
                    {t("teams.removePerson")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="admin-console__field-row">
        <label className="admin-console__field">
          <span className="admin-console__label-text">{addLabel}</span>
          <select value={adding} disabled={busy} onChange={(e) => setAdding(e.target.value)}>
            <option value="">{t("teams.choosePerson")}</option>
            {candidates.map((person) => (
              <option key={person.id} value={person.id}>
                {personName(person)}
              </option>
            ))}
          </select>
        </label>
        <div className="admin-console__field">
          <button
            className="admin-console__btn admin-console__btn--primary"
            type="button"
            disabled={!adding || busy}
            onClick={() => {
              onAdd(adding);
              setAdding("");
            }}
          >
            {t("teams.add")}
          </button>
        </div>
      </div>
    </div>
  );
}
