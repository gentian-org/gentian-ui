// What the desktop remembers of the last tile list.
//
//   node --test test/*.test.js

import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetShell, recallShell, rememberShell } from "../src/lib/shellMemory.js";

function storage(initial = {}) {
  const kept = new Map(Object.entries(initial));
  return {
    getItem: (key) => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  };
}

const ME = { sub: "a", username: "a", shellApps: [{ id: "x" }] };
const TILES = { tiles: [{ name: "acme/nextcloud/web" }] };

test("nothing is recalled before anything was kept", () => {
  assert.deepEqual(recallShell(storage()), { me: null, tiles: null });
});

test("both answers are kept beside each other", () => {
  const s = storage();
  rememberShell(s, "me", ME);
  rememberShell(s, "tiles", TILES);
  assert.deepEqual(recallShell(s), { me: ME, tiles: TILES });
});

test("what is not an answer is not recalled", () => {
  const s = storage({ "gentian.desktop.shell": JSON.stringify({ me: "x", tiles: { tiles: "y" } }) });
  assert.deepEqual(recallShell(s), { me: null, tiles: null });
  assert.deepEqual(recallShell(storage({ "gentian.desktop.shell": "{" })), { me: null, tiles: null });
});

test("sign-out forgets the list", () => {
  const s = storage();
  rememberShell(s, "tiles", TILES);
  forgetShell(s);
  assert.deepEqual(recallShell(s), { me: null, tiles: null });
});

test("a browser that keeps nothing is no failure", () => {
  const refusing = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
    removeItem: () => {
      throw new Error("denied");
    },
  };
  rememberShell(refusing, "me", ME);
  forgetShell(refusing);
  assert.deepEqual(recallShell(refusing), { me: null, tiles: null });
});
