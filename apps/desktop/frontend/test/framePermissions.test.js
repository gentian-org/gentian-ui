// What an app framed by the desktop may ask the browser for, and that every
// frame uses the one list.
//
//   node --test test/*.test.js

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FRAME_PERMISSIONS } from "../src/lib/framePermissions.js";

const FRAMES = [
  "src/windows/WindowBody.tsx",
  "src/windows/IframeContent.tsx",
  "src/shell/MobileAppLayer.tsx",
];

test("a framed app may copy to the clipboard, share the screen and go full screen", () => {
  const granted = FRAME_PERMISSIONS.split("; ");
  for (const p of ["clipboard-write", "display-capture", "fullscreen", "microphone", "camera"]) {
    assert.ok(granted.includes(p), `${p} is missing from ${FRAME_PERMISSIONS}`);
  }
});

test("every frame the desktop opens an app in uses the one list", () => {
  for (const file of FRAMES) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(source, /allow=\{FRAME_PERMISSIONS\}/, `${file} does not use FRAME_PERMISSIONS`);
    assert.doesNotMatch(source, /allow="/, `${file} has a list of its own`);
  }
});
