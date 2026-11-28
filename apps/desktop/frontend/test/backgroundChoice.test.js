// Which background the desktop paints before and after the preferences answer.
//
//   node --test test/*.test.js

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_BACKGROUND,
  chosenBackground,
  forgetBackground,
  recallBackground,
  rememberBackground,
} from "../src/lib/backgroundChoice.js";

const OWN = "/api/v1/prefs/background?v=0123456789abcdef";

function storage(initial = {}) {
  const kept = new Map(Object.entries(initial));
  return {
    getItem: (key) => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  };
}

test("nothing is painted before the first answer", () => {
  assert.equal(chosenBackground(undefined, null, false), null);
});

test("the remembered choice stands until the preferences answer", () => {
  assert.equal(chosenBackground(undefined, OWN, false), OWN);
  assert.equal(chosenBackground(undefined, DEFAULT_BACKGROUND, false), DEFAULT_BACKGROUND);
});

test("the preferences decide once they answer", () => {
  assert.equal(chosenBackground({ backgroundUrl: OWN }, DEFAULT_BACKGROUND, false), OWN);
  assert.equal(chosenBackground({ backgroundUrl: null }, OWN, false), DEFAULT_BACKGROUND);
});

test("without preferences and without memory the default is painted", () => {
  assert.equal(chosenBackground(undefined, null, true), DEFAULT_BACKGROUND);
  assert.equal(chosenBackground(undefined, OWN, true), OWN);
});

test("a choice is kept, recalled and forgotten", () => {
  const kept = storage();
  assert.equal(recallBackground(kept), null);
  rememberBackground(kept, OWN);
  assert.equal(recallBackground(kept), OWN);
  rememberBackground(kept, DEFAULT_BACKGROUND);
  assert.equal(recallBackground(kept), DEFAULT_BACKGROUND);
  forgetBackground(kept);
  assert.equal(recallBackground(kept), null);
});

test("the tenant's background is remembered like a person's own", () => {
  const tenants = "/api/v1/tenant-background?v=fedcba9876543210";
  const kept = storage();
  rememberBackground(kept, tenants);
  assert.equal(recallBackground(kept), tenants);
  assert.equal(chosenBackground({ backgroundUrl: tenants }, null, false), tenants);
});

test("only an address this API names is taken back from memory", () => {
  for (const value of [
    "https://elsewhere.example/a.png",
    "/api/v1/prefs/background?v=0123456789abcdef') , url('https://elsewhere.example/a.png",
    "/api/v1/prefs/background",
    "",
  ]) {
    assert.equal(recallBackground(storage({ "gentian.desktop.background": value })), null);
  }
  const kept = storage({ "gentian.desktop.background": OWN });
  rememberBackground(kept, "https://elsewhere.example/a.png");
  assert.equal(recallBackground(kept), null);
});

test("a browser that refuses storage keeps nothing and fails nothing", () => {
  const refusing = {
    getItem: () => {
      throw new Error("refused");
    },
    setItem: () => {
      throw new Error("refused");
    },
    removeItem: () => {
      throw new Error("refused");
    },
  };
  assert.equal(recallBackground(refusing), null);
  rememberBackground(refusing, OWN);
  forgetBackground(refusing);
});
