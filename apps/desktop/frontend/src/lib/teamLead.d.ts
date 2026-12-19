/** The types of `teamLead.js`; the reasons are written there. */

export type TeamPerson = { id: string; username?: string; name?: string };
export type LedTeam = { name: string; title?: string };

export const MIN_SEARCH: number;
export function searchable(text: unknown): boolean;
export function teamLabel(team: LedTeam | null | undefined): string;
export function personLabel(person: TeamPerson | null | undefined): string;
export function toOffer<P extends TeamPerson>(found: P[] | undefined, members: TeamPerson[] | undefined): P[];
