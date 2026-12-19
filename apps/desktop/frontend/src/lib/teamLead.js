// What a team's lead sees of a team, in the Account panel's Teams tab.
//
// A lead adds and removes the team's members and nothing else. The registrar
// decides what they may; these only shape what it answered.

/** The fewest characters a search for a person needs; the registrar asks the same. */
export const MIN_SEARCH = 2;

/** Whether a search is long enough to be asked at all. */
export function searchable(text) {
  return typeof text === "string" && Array.from(text.trim()).length >= MIN_SEARCH;
}

/** A team as the lead reads it: its title, or its name where it has none. */
export function teamLabel(team) {
  return (team && (team.title || team.name)) || "";
}

/** A person as the lead reads them: name and login, or whichever there is, or the id. */
export function personLabel(person) {
  if (!person) return "";
  if (person.name && person.username) return `${person.name} (${person.username})`;
  return person.name || person.username || person.id;
}

/** The people a search found who are not in the team yet, by how they read. */
export function toOffer(found, members) {
  const inTeam = new Set((members || []).map((m) => m.id));
  return (found || [])
    .filter((p) => !inTeam.has(p.id))
    .sort((a, b) => personLabel(a).localeCompare(personLabel(b)));
}
