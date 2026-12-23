import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ShellApp } from "@/api/client";
import { companionSize } from "@/lib/companion";
import { APP_MENU_HEIGHT } from "@/lib/windows";
import { WindowCloseIcon } from "@/windows/WindowChromeIcons";

/**
 * The companion's frame (src/lib/companion.js says what one is). It may play
 * sound and nothing else a window's frame may ask for.
 *
 * The button that hides it is the desktop's own, outside the frame, so it is
 * there whatever the app draws.
 */
export function Companion({ app, onHide }: { app: ShellApp; onHide: () => void }) {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    let asked: MessageEvent | null = null;
    function take(event: MessageEvent) {
      const next = companionSize(event, app, frame.current?.contentWindow, {
        width: window.innerWidth,
        height: window.innerHeight - APP_MENU_HEIGHT,
      });
      if (!next) return;
      asked = event;
      setSize(next);
    }
    // The same request again, held to the room there is now.
    function onResize() {
      if (asked) take(asked);
    }
    window.addEventListener("message", take);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("message", take);
      window.removeEventListener("resize", onResize);
    };
  }, [app.id, app.launchUrl]);

  return (
    <aside
      className={`shell-companion${size ? "" : " shell-companion--waiting"}`}
      style={size ?? undefined}
      aria-label={app.title}
      aria-hidden={size ? undefined : true}
    >
      <iframe ref={frame} title={app.title} src={app.launchUrl ?? undefined} allow="autoplay" />
      <button
        type="button"
        className="shell-companion__hide"
        aria-label={t("companion.hide", { app: app.title })}
        title={t("companion.hide", { app: app.title })}
        onClick={onHide}
      >
        <WindowCloseIcon className="shell-window__control-icon" />
      </button>
    </aside>
  );
}
