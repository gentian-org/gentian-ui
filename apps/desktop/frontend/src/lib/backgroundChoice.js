// Which background the desktop paints, and what it remembers of the last one.
//
// A person's own background is named by their preferences, which are an
// answer the desktop waits for on every load. So that a load does not paint
// one background and then another, the browser keeps the last choice, and the
// desktop paints it at once; the preferences correct it when they arrive.
// With nothing kept and no answer yet, nothing is painted over the plain
// color the desktop lies on.
//
// What is kept is the choice, never the image: the image is the browser
// cache's, under an address versioned by its bytes. The choice is forgotten
// at sign-out.

/** The choice that stands for the desktop's own default image. */
export const DEFAULT_BACKGROUND = "default";

const KEY = "gentian.desktop.background";

// The only addresses painted from memory: what is kept goes into a
// stylesheet value, so it is taken back only in the form this API names it,
// for the person's own background or for the tenant's.
const ADDRESS = /^\/api\/v1\/(prefs\/background|tenant-background)\?v=[0-9a-f]{16}$/;

function admitted(value) {
  return value === DEFAULT_BACKGROUND || (typeof value === "string" && ADDRESS.test(value));
}

/** The last choice this browser kept, or null. */
export function recallBackground(storage) {
  try {
    const value = storage.getItem(KEY);
    return admitted(value) ? value : null;
  } catch {
    return null;
  }
}

/** Keeps a choice for the next load; one that is not admitted is not kept. */
export function rememberBackground(storage, choice) {
  try {
    if (admitted(choice)) storage.setItem(KEY, choice);
    else storage.removeItem(KEY);
  } catch {
    // A browser that keeps nothing paints the plain color first, as before.
  }
}

export function forgetBackground(storage) {
  try {
    storage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}

/**
 * What to paint: the address the preferences name (the person's own background,
 * else the tenant's), DEFAULT_BACKGROUND, or null for nothing yet. The preferences decide once they have answered;
 * until then the remembered choice stands, and when they cannot be had and
 * nothing is remembered, the default.
 */
export function chosenBackground(prefs, remembered, failed) {
  if (prefs) return prefs.backgroundUrl || DEFAULT_BACKGROUND;
  if (remembered) return remembered;
  return failed ? DEFAULT_BACKGROUND : null;
}
