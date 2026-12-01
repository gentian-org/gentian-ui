import { QueryClient } from "@tanstack/react-query";

/**
 * The desktop's one query client. Code outside a component (the preferences
 * store) asks through it too, so an answer two parts of the desktop need is
 * fetched once.
 */
export const queryClient = new QueryClient();

/** How long the preferences one part fetched serve another part that asks. */
export const PREFS_FRESH_MS = 5_000;
