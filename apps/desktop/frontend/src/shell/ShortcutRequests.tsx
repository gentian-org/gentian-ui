import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ShellApp } from "@/api/client";
import {
  ADD_SHORTCUT_RESULT,
  MAX_SHORTCUT_TITLE,
  addShortcutRequest,
  freeTilePosition,
  hasLinkTile,
  shortcutTitle,
} from "@/lib/addShortcut";
import { APP_MENU_HEIGHT } from "@/lib/windows";
import { addLinkTile, usePrefsStore } from "@/stores/prefs";
import { TileImage } from "@/shell/TileImage";

type ShortcutRequest = {
  app: ShellApp;
  title: string;
  url: string;
  path: string;
  /** Tells the asking window what came of it. */
  answer: (added: boolean) => void;
};

/** The windows the desktop itself opened: the frames of its own page. */
function desktopFrames(): unknown[] {
  return Array.from(document.querySelectorAll("iframe"), (frame) => frame.contentWindow);
}

/**
 * A page in one of the windows asks for a shortcut tile to one of its own
 * pages (src/lib/addShortcut.js says which messages are taken), and the person
 * is asked here. They may change the name the app proposed; the address stays
 * as the app asked. One question at a time: a request that arrives while one is
 * open is answered "not added" and not shown.
 */
export function ShortcutRequests({ apps }: { apps: ShellApp[] }) {
  const { t } = useTranslation();
  const tiles = usePrefsStore((s) => s.customPrefs.desktopTiles);
  const [request, setRequest] = useState<ShortcutRequest | null>(null);
  const [name, setName] = useState("");
  const open = useRef(false);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const asked = addShortcutRequest(event, apps, desktopFrames());
      if (!asked) return;
      const source = event.source as WindowProxy;
      const origin = event.origin;
      const answer = (added: boolean) => {
        try {
          source.postMessage({ type: ADD_SHORTCUT_RESULT, added }, origin);
        } catch {
          // The window is gone, or is on another origin by now.
        }
      };
      if (open.current) {
        answer(false);
        return;
      }
      open.current = true;
      setName(asked.title);
      setRequest({ ...asked, answer });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [apps]);

  if (!request) return null;

  const exists = hasLinkTile(tiles, request.url);
  const title = shortcutTitle(name);

  function finish(added: boolean) {
    request?.answer(added);
    open.current = false;
    setRequest(null);
  }

  function add() {
    if (!request || exists || !title) return;
    void addLinkTile({
      id: crypto.randomUUID(),
      title,
      icon: request.app.icon,
      url: request.url,
      openMode: "iframe",
      position: freeTilePosition(tiles, {
        width: window.innerWidth,
        height: window.innerHeight - APP_MENU_HEIGHT,
      }),
    });
    finish(true);
  }

  return (
    <div
      className="customize-modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) finish(false);
      }}
    >
      <div className="customize-modal-panel" role="dialog" aria-modal="true" aria-labelledby="shortcut-request-heading">
        <header className="customize-modal-header">
          <h2 className="customize-modal-title" id="shortcut-request-heading">
            {t("tile.request.heading")}
          </h2>
          <button type="button" className="customize-modal-close" onClick={() => finish(false)}>
            &times;
          </button>
        </header>

        <form
          className="customize-modal-form"
          id="shortcut-request-form"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <p className="shortcut-request-app">
            <TileImage icon={request.app.icon} />
            <span>{t("tile.request.intro", { app: request.app.title })}</span>
          </p>
          <div className="customize-modal-field">
            <label className="customize-modal-label" htmlFor="shortcut-request-name">
              {t("tile.request.name")}
            </label>
            {exists ? (
              <p className="shortcut-request-value">{request.title}</p>
            ) : (
              <input
                id="shortcut-request-name"
                type="text"
                className="customize-modal-input"
                value={name}
                maxLength={MAX_SHORTCUT_TITLE}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                required
              />
            )}
          </div>
          <div className="customize-modal-field">
            <span className="customize-modal-label">{t("tile.request.opens")}</span>
            <p className="shortcut-request-value shortcut-request-value--path" title={request.url}>
              {request.path}
            </p>
          </div>
          {exists && <p className="shortcut-request-value">{t("tile.request.exists")}</p>}
        </form>

        <footer className="customize-modal-footer">
          <div style={{ marginLeft: "auto", display: "flex", gap: "0.5rem" }}>
            {exists ? (
              <button type="button" className="customize-modal-btn customize-modal-btn--primary" onClick={() => finish(false)}>
                {t("tile.request.close")}
              </button>
            ) : (
              <>
                <button type="button" className="customize-modal-btn" onClick={() => finish(false)}>
                  {t("tile.request.cancel")}
                </button>
                <button
                  type="submit"
                  form="shortcut-request-form"
                  className="customize-modal-btn customize-modal-btn--primary"
                  disabled={!title}
                >
                  {t("tile.request.add")}
                </button>
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
