import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  changeTeamMember,
  fetchTeamPeople,
  searchTeamCandidates,
  type LedTeam,
  type TeamPerson,
} from "@/api/account";
import { personLabel, searchable, teamLabel, toOffer } from "@/lib/teamLead";

/**
 * The teams a person leads, and each one's members. A lead adds one of the
 * workspace's people, found by name, and removes a member; nothing else of a
 * team is changed here. Shown only to a person who leads a team.
 */
export function TeamsTab({ teams }: { teams: LedTeam[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string>(teams[0]?.name ?? "");
  const current = teams.find((team) => team.name === open) ?? teams[0];

  return (
    <section>
      <p className="shell-panel__hint" style={{ marginBottom: "1rem" }}>
        {t("account.teamsIntro")}
      </p>
      {teams.length > 1 && (
        <div className="shell-panel__field">
          <label htmlFor="lead-team">{t("account.teamsTeam")}</label>
          <select id="lead-team" value={current?.name ?? ""} onChange={(e) => setOpen(e.target.value)}>
            {teams.map((team) => (
              <option key={team.name} value={team.name}>
                {teamLabel(team)}
              </option>
            ))}
          </select>
        </div>
      )}
      {current && <LedTeamView key={current.name} team={current} />}
    </section>
  );
}

function LedTeamView({ team }: { team: LedTeam }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [asked, setAsked] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  // Asked once typing pauses, not on every key.
  useEffect(() => {
    const timer = window.setTimeout(() => setAsked(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const people = useQuery({
    queryKey: ["account", "teams", team.name, "people"],
    queryFn: () => fetchTeamPeople(team.name),
  });
  const found = useQuery({
    queryKey: ["account", "teams", team.name, "candidates", asked],
    queryFn: () => searchTeamCandidates(team.name, asked),
    enabled: searchable(asked),
  });
  const change = useMutation({
    mutationFn: (input: { person: TeamPerson; add: boolean }) =>
      changeTeamMember(team.name, input.person.id, input.add),
    onSuccess: async (_answer, input) => {
      const name = personLabel(input.person);
      setNotice(input.add ? t("account.teamsAdded", { name }) : t("account.teamsRemoved", { name }));
      if (input.add) {
        setSearch("");
        setAsked("");
      }
      await queryClient.invalidateQueries({ queryKey: ["account", "teams", team.name, "people"] });
    },
    onError: () => setNotice(null),
  });

  const members = people.data?.members ?? [];
  const leads = people.data?.leads ?? [];
  const offer = toOffer(found.data?.people, members);
  const label = teamLabel(team);

  return (
    <div>
      <h2 className="shell-panel__section-title">{label}</h2>
      {notice && (
        <p className="shell-panel__success" role="status">
          {notice}
        </p>
      )}
      {change.isError && (
        <p className="shell-panel__error" role="alert">
          {change.error instanceof Error ? change.error.message : t("account.teamsUnavailable")}
        </p>
      )}

      {people.isLoading && <p>{t("account.loading")}</p>}
      {people.isError && <p className="shell-panel__error">{t("account.teamsUnavailable")}</p>}
      {people.data && (
        <>
          <h3 className="shell-panel__subsection-title">{t("account.teamsMembers")}</h3>
          {members.length === 0 ? (
            <p className="shell-panel__hint">{t("account.teamsNoMembers")}</p>
          ) : (
            <table className="shell-panel__table">
              <tbody>
                {members.map((person) => (
                  <tr key={person.id}>
                    <td>{personLabel(person)}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="shell-panel__btn"
                        disabled={change.isPending}
                        onClick={() => {
                          const name = personLabel(person);
                          if (window.confirm(t("account.teamsRemoveConfirm", { name, team: label }))) {
                            change.mutate({ person, add: false });
                          }
                        }}
                      >
                        {t("account.teamsRemove")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h3 className="shell-panel__subsection-title">{t("account.teamsAddTitle")}</h3>
          <div className="shell-panel__field">
            <label htmlFor={`lead-search-${team.name}`}>{t("account.teamsSearch")}</label>
            <input
              id={`lead-search-${team.name}`}
              type="search"
              maxLength={100}
              autoComplete="off"
              placeholder={t("account.teamsSearchPlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <p className="shell-panel__hint">{t("account.teamsSearchHint")}</p>
          </div>
          {searchable(asked) && found.isLoading && <p>{t("account.loading")}</p>}
          {searchable(asked) && found.isError && (
            <p className="shell-panel__error">{t("account.teamsUnavailable")}</p>
          )}
          {searchable(asked) && found.data && offer.length === 0 && (
            <p className="shell-panel__hint">{t("account.teamsNobodyFound")}</p>
          )}
          {offer.length > 0 && (
            <table className="shell-panel__table">
              <tbody>
                {offer.map((person) => (
                  <tr key={person.id}>
                    <td>{personLabel(person)}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="shell-panel__btn shell-panel__btn--primary"
                        disabled={change.isPending}
                        onClick={() => change.mutate({ person, add: true })}
                      >
                        {t("account.teamsAdd")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <h3 className="shell-panel__subsection-title">{t("account.teamsLeads")}</h3>
          <p className="shell-panel__hint">{leads.map(personLabel).join(", ") || "—"}</p>
          <p className="shell-panel__hint">{t("account.teamsLeadHint")}</p>
        </>
      )}
    </div>
  );
}
