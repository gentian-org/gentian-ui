/** The types of `backgroundChoice.js`; the reasons are written there. */

type Kept = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const DEFAULT_BACKGROUND: "default";
export function recallBackground(storage: Kept): string | null;
export function rememberBackground(storage: Kept, choice: string | null): void;
export function forgetBackground(storage: Kept): void;
export function chosenBackground(
  prefs: { backgroundUrl: string | null } | undefined,
  remembered: string | null,
  failed: boolean,
): string | null;
