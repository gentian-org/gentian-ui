// A companion: an app the desktop draws as one small floating figure at the
// bottom right, above the windows, instead of in a window. A guide is one.
// Which app is one is the platform's to say (`companion` on its tile, set only
// for platform apps); the desktop knows it by that mark and never by its name.
//
// The frame's page says how much room it needs:
//
//   window.parent.postMessage({type: "gentian:companion-size",
//                              width: 340, height: 420}, "*")
//
// The desktop takes that from the companion's own frame and origin only, and
// holds it to the limits below. Until the first such message nothing is drawn,
// so a page that is not the companion's (a sign-in page, an error) never
// floats over the desktop. Nothing about the person is sent to the frame.

export const COMPANION_SIZE = "gentian:companion-size";

export const COMPANION_MIN = 80;
export const COMPANION_MAX_WIDTH = 420;
export const COMPANION_MAX_HEIGHT = 640;
/** Kept free on each side of the frame. */
export const COMPANION_MARGIN = 12;

function originOf(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.origin : null;
  } catch {
    return null;
  }
}

/**
 * The companion to draw, or null: the first the person has and has not hidden.
 * One at a time.
 */
export function companionToDraw(apps, hiddenIds) {
  const hidden = Array.isArray(hiddenIds) ? hiddenIds : [];
  return apps.find((app) => app.companion && originOf(app.launchUrl) && !hidden.includes(app.id)) ?? null;
}

/**
 * The size a message asks for, held to the limits and to the room there is, or
 * null to ignore the message.
 */
export function companionSize(event, companion, frame, room) {
  const data = event && event.data;
  if (!data || typeof data !== "object" || data.type !== COMPANION_SIZE) return null;
  if (!frame || event.source !== frame || event.origin !== originOf(companion.launchUrl)) return null;
  if (!Number.isFinite(data.width) || !Number.isFinite(data.height)) return null;
  const hold = (value, max) => Math.round(Math.max(COMPANION_MIN, Math.min(value, max)));
  return {
    width: hold(data.width, Math.min(COMPANION_MAX_WIDTH, room.width - 2 * COMPANION_MARGIN)),
    height: hold(data.height, Math.min(COMPANION_MAX_HEIGHT, room.height - 2 * COMPANION_MARGIN)),
  };
}
