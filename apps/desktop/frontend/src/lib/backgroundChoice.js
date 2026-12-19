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
// for the person's own background, the tenant's, or the cluster's.
const ADDRESS =
  /^\/api\/v1\/(?:(?:prefs\/background|tenant-background)\?v=[0-9a-f]{16}|cluster-background\?v=[0-9a-f]{64})$/;

// The types a cluster's background is served as; brand.json naming another
// names none the desktop paints.
const CLUSTER_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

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
 * The address of the cluster's default background, as brand.json names it
 * ({sha256, type}), or null when it names none the desktop paints.
 */
export function clusterBackgroundAddress(background) {
  if (!background || typeof background !== "object") return null;
  const { sha256, type } = background;
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  if (!CLUSTER_TYPES.has(type)) return null;
  return `/api/v1/cluster-background?v=${sha256}`;
}

/**
 * What to paint: the person's own background, else the workspace's (both as
 * the preferences name them), else the cluster's, else DEFAULT_BACKGROUND; or
 * null for nothing yet.
 *
 * `cluster` is the cluster's address, null when the cluster has none, and
 * undefined while brand.json has not answered. The preferences and the brand
 * decide once both have answered; until then the remembered choice stands,
 * so that a load does not paint the default and then the cluster's. When the
 * preferences cannot be had and nothing is remembered, the cluster's or the
 * default.
 */
export function chosenBackground(prefs, remembered, failed, cluster) {
  if (prefs) {
    if (prefs.backgroundUrl) return prefs.backgroundUrl;
    if (cluster === undefined) return remembered;
    return cluster || DEFAULT_BACKGROUND;
  }
  if (remembered) return remembered;
  return failed ? cluster || DEFAULT_BACKGROUND : null;
}
