/** The types of `addShortcut.js`; the reasons are written there. */

export const ADD_SHORTCUT: string;
export const ADD_SHORTCUT_RESULT: string;
export const MAX_SHORTCUT_TITLE: number;
export function shortcutTitle(text: unknown): string | null;
export function addShortcutRequest<A extends { id: string; title: string; icon?: string; launchUrl?: string | null }>(
  event: { origin: string; source?: unknown; data: unknown },
  apps: A[],
  frames: unknown[],
): { app: A; title: string; url: string; path: string } | null;
export function hasLinkTile(tiles: { type: string; url?: string }[] | undefined, url: string): boolean;
export function freeTilePosition(
  tiles: { position?: { x: number; y: number } }[] | undefined,
  area: { width: number; height: number },
): { x: number; y: number };
