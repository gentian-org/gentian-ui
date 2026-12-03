// What the desktop remembers of the last tile list, so a reload draws the
// tiles at once instead of after the two answers they are made from
// (`/session/me` and `/cluster/tiles`). The answers correct it when they
// arrive.
//
// Kept in the tab's session storage, never across tabs or after the tab is
// closed: the list says which apps a person has, and the next person at a
// shared browser is not shown it. It is forgotten at sign-out as well.

const KEY = "gentian.desktop.shell";

function isAnswer(value, list) {
  return Boolean(value) && typeof value === "object" && Array.isArray(value[list] ?? []);
}

/** The last answers this tab kept, or null for each it has none of. */
export function recallShell(storage) {
  try {
    const kept = JSON.parse(storage.getItem(KEY) ?? "null");
    if (!kept || typeof kept !== "object") return { me: null, tiles: null };
    return {
      me: isAnswer(kept.me, "shellApps") ? kept.me : null,
      tiles: isAnswer(kept.tiles, "tiles") && Array.isArray(kept.tiles.tiles) ? kept.tiles : null,
    };
  } catch {
    return { me: null, tiles: null };
  }
}

/** Keeps one answer for the next load, beside the other one kept. */
export function rememberShell(storage, part, answer) {
  try {
    const kept = recallShell(storage);
    kept[part] = answer ?? null;
    storage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // A tab that keeps nothing waits for the answers, as before.
  }
}

export function forgetShell(storage) {
  try {
    storage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}
