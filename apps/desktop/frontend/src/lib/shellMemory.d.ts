/** The types of `shellMemory.js`; the reasons are written there. */

import type { ClusterTilesResponse, MeResponse } from "@/api/client";

type Kept = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function recallShell(storage: Kept): { me: MeResponse | null; tiles: ClusterTilesResponse | null };
export function rememberShell(storage: Kept, part: "me", answer: MeResponse | undefined): void;
export function rememberShell(storage: Kept, part: "tiles", answer: ClusterTilesResponse | undefined): void;
export function forgetShell(storage: Kept): void;
