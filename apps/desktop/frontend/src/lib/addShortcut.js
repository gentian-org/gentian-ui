// A page in one of the desktop's windows asks the desktop for a shortcut tile
// to one of its own pages:
//
//   window.parent.postMessage({type: "gentian:add-shortcut",
//                              title: "Quarterly report",
//                              url: "https://app.example/reports/42"}, "*")
//
// The desktop asks the person, and stores the tile only when they say so. It
// answers the asking window with {type: "gentian:add-shortcut:result",
// added: true | false}. It takes only a message that holds to all of these,
// and ignores any other in silence:
//
// * it comes from a window the desktop itself opened;
// * it comes from the origin of one of the person's own tiles, over https;
// * its url is an absolute https address on that same origin, with no
//   credentials: a page asks for a shortcut to its own app and to nothing else;
// * its title, trimmed, has 1 to 80 characters and no control character.
//
// The tile is drawn with the asking app's icon. A message names no picture.

export const ADD_SHORTCUT = "gentian:add-shortcut";
export const ADD_SHORTCUT_RESULT = "gentian:add-shortcut:result";

/** The most characters a shortcut's title may have. */
export const MAX_SHORTCUT_TITLE = 80;

// Printable ASCII, with no space and nothing a browser strips or rewrites
// before it reads the address.
const HTTPS_URL = /^https:\/\/[\x21-\x7e]{1,2000}$/;
const CONTROL = /\p{Cc}/u;

const GRID_X = 100;
const GRID_Y = 110;
const GRID_MIN = 20;

function httpsOrigin(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.origin : null;
  } catch {
    return null;
  }
}

function sameAddress(a, b) {
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return a === b;
  }
}

/**
 * A shortcut's title as it is kept: trimmed, 1 to 80 characters, no control
 * character. Null where the text is not one. The same rule holds for the
 * title an app asks for and for the one the person writes in its place.
 * @param {unknown} text
 */
export function shortcutTitle(text) {
  if (typeof text !== "string") return null;
  const title = text.trim();
  if (!title || [...title].length > MAX_SHORTCUT_TITLE || CONTROL.test(title)) return null;
  return title;
}

/**
 * The shortcut a message asks for, or null to ignore it.
 * @param {{origin: string, source?: unknown, data: unknown}} event
 * @param {{id: string, title: string, icon?: string, launchUrl?: string | null}[]} apps the person's tiles
 * @param {unknown[]} frames the windows the desktop opened
 */
export function addShortcutRequest(event, apps, frames) {
  const data = event && event.data;
  if (!data || typeof data !== "object" || data.type !== ADD_SHORTCUT) return null;
  if (!event.source || !Array.isArray(frames) || !frames.includes(event.source)) return null;
  const list = Array.isArray(apps) ? apps : [];
  const app = list.find((a) => a.launchUrl && httpsOrigin(a.launchUrl) === event.origin);
  if (!app) return null;

  const title = shortcutTitle(data.title);
  if (!title) return null;

  if (typeof data.url !== "string" || !HTTPS_URL.test(data.url) || data.url.includes("\\")) return null;
  let url;
  try {
    url = new URL(data.url);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.origin !== event.origin) return null;
  if (url.username || url.password) return null;

  return { app, title, url: url.href, path: `${url.pathname}${url.search}${url.hash}` };
}

/** Whether the person has a link tile to this address already. */
export function hasLinkTile(tiles, url) {
  return (Array.isArray(tiles) ? tiles : []).some(
    (tile) => tile && tile.type === "link" && typeof tile.url === "string" && sameAddress(tile.url, url),
  );
}

/**
 * The first place on the desktop's grid that holds no tile, going down each
 * column from the left. The first place of all when every one is taken.
 * @param {{position?: {x: number, y: number}}[]} tiles
 * @param {{width: number, height: number}} area the room the tiles have
 */
export function freeTilePosition(tiles, area) {
  const taken = new Set(
    (Array.isArray(tiles) ? tiles : [])
      .filter((tile) => tile && tile.position)
      .map((tile) => `${tile.position.x}:${tile.position.y}`),
  );
  const columns = Math.max(1, Math.floor((area.width - GRID_MIN) / GRID_X));
  const rows = Math.max(1, Math.floor((area.height - GRID_MIN) / GRID_Y));
  for (let column = 0; column < columns; column += 1) {
    for (let row = 0; row < rows; row += 1) {
      const x = GRID_MIN + column * GRID_X;
      const y = GRID_MIN + row * GRID_Y;
      if (!taken.has(`${x}:${y}`)) return { x, y };
    }
  }
  return { x: GRID_MIN, y: GRID_MIN };
}
