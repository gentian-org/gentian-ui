/** The types of `companion.js`; the reasons are written there. */

export const COMPANION_SIZE: string;
export const COMPANION_MIN: number;
export const COMPANION_MAX_WIDTH: number;
export const COMPANION_MAX_HEIGHT: number;
export const COMPANION_MARGIN: number;
export function companionToDraw<A extends { id: string; launchUrl?: string | null; companion?: boolean }>(
  apps: A[],
  hiddenIds: string[] | undefined,
): A | null;
export function companionSize(
  event: { origin: string; source: unknown; data: unknown },
  companion: { launchUrl?: string | null },
  frame: unknown,
  room: { width: number; height: number },
): { width: number; height: number } | null;
