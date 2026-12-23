import { useEffect } from "react";
import { AppMenu } from "@/shell/AppMenu";
import { Background } from "@/shell/Background";
import { Companion } from "@/shell/Companion";
import { useShellApps } from "@/shell/useShellApps";
import { useShellBackgroundUrl } from "@/shell/useShellBackground";
import { useAppsStore } from "@/stores/apps";
import { useWindowsStore } from "@/stores/windows";
import { usePrefsStore, type DesktopTile } from "@/stores/prefs";
import { buildAppLaunchUrl } from "@/lib/appLaunchUrl";
import { WindowManager } from "@/windows/WindowManager";
import { DesktopShortcuts } from "@/shell/DesktopShortcuts";
import { ShortcutRequests } from "@/shell/ShortcutRequests";
import { OPENED, openAppRequest } from "@/lib/openApp";
import { companionToDraw } from "@/lib/companion";
import { arriveFromAddress } from "@/account/arrival";

const GRID_X = 100;
const GRID_Y = 110;

function snapToGrid(x: number, y: number) {
  const minX = 20;
  const minY = 20;
  const snappedX = Math.max(minX, Math.round((x - minX) / GRID_X) * GRID_X + minX);
  const snappedY = Math.max(minY, Math.round((y - minY) / GRID_Y) * GRID_Y + minY);
  return { x: snappedX, y: snappedY };
}

export function DesktopPage() {
  const { me, apps, loadFailed, reload, isKept } = useShellApps();
  const backgroundUrl = useShellBackgroundUrl();

  const activeAppId = useAppsStore((s) => s.activeAppId);
  const setActiveAppId = useAppsStore((s) => s.setActiveAppId);
  const windows = useWindowsStore((s) => s.windows);
  const openOrFocusWindow = useWindowsStore((s) => s.openOrFocusWindow);
  const focusWindow = useWindowsStore((s) => s.focusWindow);
  const openWindow = useWindowsStore((s) => s.openWindow);
  const setWindowUrl = useWindowsStore((s) => s.setWindowUrl);

  const loadPrefs = usePrefsStore((s) => s.loadPrefs);
  const customPrefs = usePrefsStore((s) => s.customPrefs);
  const updateCustomPrefs = usePrefsStore((s) => s.updateCustomPrefs);
  const prefsLoaded = usePrefsStore((s) => s.isLoaded);
  // Not from the list this tab kept, like an app opened in the background, and
  // not before it is known whether the person hid it.
  const companion = isKept || !prefsLoaded ? null : companionToDraw(apps, customPrefs.hiddenCompanionIds);

  function setCompanionHidden(id: string, hidden: boolean) {
    void updateCustomPrefs((prev) => {
      const others = (prev.hiddenCompanionIds || []).filter((other) => other !== id);
      return { ...prev, hiddenCompanionIds: hidden ? [...others, id] : others };
    });
  }

  useEffect(() => {
    void loadPrefs();
  }, []);

  // Back from an outside service's sign-in: the account panel, at Connections.
  useEffect(() => {
    if (arriveFromAddress()) {
      openBuiltinPanel("account", "Account", "account");
    }
  }, []);

  useEffect(() => {
    const builtinIds = ["account", "settings"] as const;
    if (
      activeAppId &&
      (builtinIds as readonly string[]).includes(activeAppId) &&
      !windows.some((win) => win.appId === activeAppId)
    ) {
      setActiveAppId(null);
    }
  }, [activeAppId, setActiveAppId, windows]);

  // Some apps need a live session before their tile is ever clicked -- the AI
  // widget queries its backing app in the background, and a cold app answers with
  // a login redirect. Those apps say so themselves, via the profile annotation
  // gentianos.io/portal-preopen; the shell must not know which app it is.
  //
  // This used to need a first-party-cookie bootstrap first (a hidden iframe on
  // load, a 1x1 off-screen popup per tile click) because portal sign-in used a
  // password grant that never took the browser to Keycloak as a top-level page.
  // Sign-in is a real Keycloak redirect now and visits id.<kernel-domain> before
  // the user reaches the desktop, so the cookie exists by construction.
  useEffect(() => {
    // Not from the list this tab kept: an app opened in the background is
    // one the person has now.
    if (isKept) return;
    for (const app of apps) {
      if (!app.preopen || !app.launchUrl) continue;
      if (windows.some((w) => w.appId === app.id)) continue;
      openWindow({
        id: app.id,
        appId: app.id,
        title: app.title,
        url: app.launchUrl,
        isHidden: true,
        keepAlive: true,
        state: "minimized",
      });
    }
  }, [apps, isKept, windows, openWindow]);

  // A page in one of the windows asks for another of the person's apps in a
  // window of its own (src/lib/openApp.js says which messages are taken).
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const request = openAppRequest(event, apps);
      // A companion has no window to be opened in.
      if (!request || request.app.companion) return;
      setActiveAppId(request.app.id);
      openWindow({ id: crypto.randomUUID(), appId: request.app.id, title: request.app.title, url: request.url });
      // Told, so the page does not open a browser tab as well.
      (event.source as WindowProxy | null)?.postMessage({ type: OPENED }, event.origin);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [apps, openWindow, setActiveAppId]);

  function openBuiltinPanel(
    id: "account" | "settings",
    title: string,
    builtinComponent: "account" | "settings",
  ) {
    setActiveAppId(id);
    openOrFocusWindow({
      id,
      appId: id,
      title,
      builtinComponent,
    });
  }

  function handleSelect(
    app: (typeof apps)[number],
    options?: { forceLogin?: boolean; forceNewWindow?: boolean },
  ) {
    // A companion's tile brings it back; it has no window.
    if (app.companion) {
      setCompanionHidden(app.id, false);
      return;
    }
    // Check if there is already an open window for this app, unless Ctrl+Click forces new tab
    if (!options?.forceNewWindow) {
      const existingWindow = windows.find((w) => w.appId === app.id);
      if (existingWindow) {
        if (app.launchUrl) {
          const hasQuery = app.launchUrl.includes("?q=") || app.launchUrl.includes("&q=");
          if (hasQuery) {
            setWindowUrl(existingWindow.id, app.launchUrl);
          }
        }
        focusWindow(existingWindow.id);
        setActiveAppId(app.id);
        return;
      }
    }

    setActiveAppId(app.id);
    // No branch for the administration console. It is a component with a URL
    // of its own now, so it opens through the ordinary tile path below.
    if (!app.launchUrl) {
      return;
    }
    const appLaunchBase = app.launchUrl;
    // No bridge tickets.
    //
    // Two app kinds used to open through one: this page asked the backend to
    // mint a one-time ticket, and the app redeemed it on its own origin into a
    // session. That made the desktop a minter of credentials and put it in the
    // trust path of those apps. Behind the edge it is also unnecessary -- the
    // zone's session covers every host in the zone, so the app completes its
    // own sign-in silently on first open (gentian-os S7A.6).

    void (async () => {
      const linkTarget = (options?.forceLogin || options?.forceNewWindow) ? "newwindow" : app.linkTarget;
      const appUrl = buildAppLaunchUrl(appLaunchBase, {
        username: me?.username,
        linkTarget,
        authMode: app.authMode,
        forceLogin: options?.forceLogin,
      });

      const openInNewTab = options?.forceNewWindow || linkTarget === "newwindow";
      if (openInNewTab) {
        window.open(appUrl, "_blank");
        return;
      }

      document.body.style.cursor = "wait";
      try {
        openWindow({
          id: crypto.randomUUID(),
          appId: app.id,
          title: app.title,
          url: appUrl,
        });
      } finally {
        document.body.style.cursor = "";
      }
    })();
  }

  function handleOpenLinkWindow(tile: DesktopTile) {
    if (!tile.url) return;
    openOrFocusWindow({
      id: `link-${tile.id}`,
      appId: `link-${tile.id}`,
      title: tile.title,
      url: tile.url,
    });
  }

  function handleDesktopDrop(e: React.DragEvent) {
    e.preventDefault();
    const containerRect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - containerRect.left;
    const y = e.clientY - containerRect.top;

    try {
      let rawData = e.dataTransfer.getData("application/json");
      if (!rawData) {
        rawData = e.dataTransfer.getData("text/plain");
      }
      if (!rawData) return;
      const data = JSON.parse(rawData);


      if (data.type === "app") {
        // Drag from app launcher → desktop: COPY (app stays in launcher and quick bar)
        const app = apps.find((a) => a.id === data.id);
        if (!app) return;
        const snapped = snapToGrid(x - 46, y - 49);
        const existing = (customPrefs.desktopTiles || []).find((t) => t.appId === app.id);
        if (existing) {
          void updateCustomPrefs((prev) => ({
            ...prev,
            desktopTiles: (prev.desktopTiles || []).map((t) =>
              t.id === existing.id ? { ...t, position: snapped } : t
            ),
          }));
        } else {
          const newTile: DesktopTile = {
            id: crypto.randomUUID(),
            appId: app.id,
            type: "app",
            title: app.title,
            icon: app.icon,
            position: snapped,
          };
          void updateCustomPrefs((prev) => ({
            ...prev,
            desktopTiles: [...(prev.desktopTiles || []), newTile],
          }));
        }
      } else if (data.type === "menu-app") {
        // Drag from quick bar → desktop: MOVE (remove from bar, add/move desktop tile)
        const snapped = snapToGrid(x - 46, y - 49);

        if (data.id.startsWith("link:")) {
          // Link tile: move its desktop position and remove from bar
          const tileId = data.id.substring(5);
          void updateCustomPrefs((prev) => ({
            ...prev,
            desktopTiles: (prev.desktopTiles || []).map((t) =>
              t.id === tileId ? { ...t, position: snapped } : t
            ),
            menuAppIds: (prev.menuAppIds || []).filter((id) => id !== data.id),
              menuRemovedAppIds: [...(prev.menuRemovedAppIds || []), data.id],
          }));
        } else {
          const app = apps.find((a) => a.id === data.id);
          if (!app) return;
          const existing = (customPrefs.desktopTiles || []).find((t) => t.appId === app.id);
          if (existing) {
            void updateCustomPrefs((prev) => ({
              ...prev,
              desktopTiles: (prev.desktopTiles || []).map((t) =>
                t.id === existing.id ? { ...t, position: snapped } : t
              ),
              menuAppIds: (prev.menuAppIds || []).filter((id) => id !== app.id),
              menuRemovedAppIds: [...(prev.menuRemovedAppIds || []), app.id],
            }));
          } else {
            const newTile: DesktopTile = {
              id: crypto.randomUUID(),
              appId: app.id,
              type: "app",
              title: app.title,
              icon: app.icon,
              position: snapped,
            };
            void updateCustomPrefs((prev) => ({
              ...prev,
              desktopTiles: [...(prev.desktopTiles || []), newTile],
              menuAppIds: (prev.menuAppIds || []).filter((id) => id !== app.id),
              menuRemovedAppIds: [...(prev.menuRemovedAppIds || []), app.id],
            }));
          }
        }
      } else if (data.type === "existing") {
        // Drag within desktop → reposition (MOVE position only)
        const snapped = snapToGrid(x - 46, y - 49);
        void updateCustomPrefs((prev) => ({
          ...prev,
          desktopTiles: (prev.desktopTiles || []).map((t) =>
            t.id === data.id ? { ...t, position: snapped } : t
          ),
        }));
      }
    } catch (err) {
      console.error("Failed to parse drag data:", err);
    }
  }

  return (
    <div
      className="gentian-shell shell-surface relative min-h-full"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDesktopDrop}
    >
      <Background imageUrl={backgroundUrl} />
      <DesktopShortcuts
        apps={apps}
        onSelectApp={handleSelect}
        onOpenLinkWindow={handleOpenLinkWindow}
      />


      <WindowManager />
      {companion && (
        <Companion key={companion.id} app={companion} onHide={() => setCompanionHidden(companion.id, true)} />
      )}
      <ShortcutRequests apps={apps} />
      <AppMenu
        apps={apps}
        loadFailed={loadFailed}
        onReload={reload}
        activeAppId={activeAppId}
        username={me?.username}
        onSelect={handleSelect}
        onOpenLinkWindow={handleOpenLinkWindow}
        onOpenAccount={() => openBuiltinPanel("account", "Account", "account")}
        onOpenSettings={() => openBuiltinPanel("settings", "Settings", "settings")}
      />
    </div>
  );
}
