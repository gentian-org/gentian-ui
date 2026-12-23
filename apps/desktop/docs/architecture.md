# Gentian Shell — architecture (greenfield)

Kernel UI for Gentian OS: login hub, desktop/mobile bases, app launcher, iframe host.

## Routes

| Path | Surface |
|------|---------|
| `/login` | OIDC login hub |
| `/desktop` | Background + app menu + floating windows |
| `/mobile` | Background + bottom dock + fullscreen app |

## API (`shell-api`)

| Endpoint | Purpose |
|----------|---------|
| `GET /api/v1/session/me` | Current user |
| `GET /api/v1/apps/` | Installed apps + built-ins for launcher |
| `GET /api/v1/prefs/` | Shell preferences |

## Frontend layout

```
frontend/src/
  pages/          LoginPage, DesktopPage, MobilePage
  shell/          AppMenu, Background, MobileAppLayer, UserMenu
  windows/        WindowManager, iframe body, chrome icons, drag/resize hooks
  settings/       SettingsPanel
  stores/         Zustand — windows, apps
  api/            fetch client
  lib/            device detection
```

## Messages from app windows

An app's page runs in an iframe of the desktop page, on the app's own origin.
It talks to the desktop with `window.parent.postMessage`, and the desktop
answers the asking window with the asker's origin as the target origin. The
desktop page (`/desktop`) listens; a message that does not hold to every rule
of its kind is ignored in silence, with no answer and no dialog.

| Message | Asks for | Rules and answer |
|---------|----------|------------------|
| `gentian:open-app` | Another of the person's apps in a window of its own | `frontend/src/lib/openApp.js` |
| `gentian:companion-size` | The room the companion's frame needs | below, and `frontend/src/lib/companion.js` |
| `gentian:add-shortcut` | A shortcut tile to one of the asking app's own pages | below, and `frontend/src/lib/addShortcut.js` |

### `gentian:add-shortcut`

```js
window.parent.postMessage(
  { type: "gentian:add-shortcut", title: "Quarterly report", url: "https://app.example/reports/42" },
  "*",
);
```

| Field | Rule |
|-------|------|
| `title` | A string; trimmed, it has 1 to 80 characters and no control character. |
| `url` | An absolute `https:` address of at most 2000 printable ASCII characters, without credentials, on the origin the message comes from. An app asks for a shortcut to itself only. |

The desktop takes the message only from an iframe of its own page whose
origin is the `https:` origin of one of the person's app tiles. Any other
field is ignored: the tile is drawn with the asking app's icon, and a message
cannot name a picture.

The desktop then asks the person in a dialog of its own, which names the
asking app, the title and the address's path, with **Add** and **Cancel**.
The title is a field the person may change before adding, held to the same
rule as the requested one; the address stays as the app asked. Only **Add**
stores the tile. When the person has a link tile to that address
already, the dialog says so and offers **Close** only. One dialog is open at a
time: a valid request that arrives while one is open is answered
`added: false` and not shown.

The answer goes to the asking window once the person has decided:

```js
{ type: "gentian:add-shortcut:result", added: true } // false: declined, there already, or not shown
```

A page that gets no answer was not heard: it runs outside the desktop, or its
message broke a rule. A page waits for the answer with a timeout:

```js
function addShortcut({ title, url }, timeoutMs = 120000) {
  return new Promise((resolve) => {
    if (window.parent === window) return resolve(false);
    const done = (added) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(added);
    };
    const onMessage = (event) => {
      if (event.source !== window.parent) return;
      if (event.data?.type === "gentian:add-shortcut:result") done(event.data.added === true);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "gentian:add-shortcut", title, url }, "*");
  });
}
```

The stored tile is an ordinary link tile (`addLinkTile` in
`frontend/src/stores/prefs.ts`, which the hand-made link tile uses too): it
opens the address in a desktop window, and the person moves, edits and deletes
it like any other.

### The companion

A tile marked `companion` (gentian-os sets it for platform apps only, from
`gentianos.io/portal-companion`) is drawn as one small floating frame at the
bottom right of `/desktop`, above the windows: `frontend/src/shell/Companion.tsx`.

- Its page has a transparent background and sets no `color-scheme`: a browser
  gives a frame whose scheme differs from its page a solid background.
- Nothing is drawn until the page has sent
  `{ type: "gentian:companion-size", width, height }`. The desktop takes it from
  the companion's own frame and origin only, and holds it to 420 by 640 pixels
  and to the screen. The page sends it again whenever its size changes.
- The frame may play sound. It is sent nothing about the person or their apps;
  it opens another app with `gentian:open-app` like any window.
- The person hides it with the desktop's own button, which is kept in their
  preferences (`hiddenCompanionIds`); opening its tile brings it back.
- `/mobile` draws no companion and leaves its tile out.

## Milestones

- **M1** — scaffold (this commit): routes, stub API, basic launcher + windows
- **M2** — Keycloak OIDC, K8s app list, WinBox.js wrapper
- **M3** — Postgres prefs, wallpaper upload, theme tokens

