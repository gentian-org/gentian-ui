// Which app the desktop draws as its companion, and the size it gives it.
//
//   node --test test/*.test.js

import assert from "node:assert/strict";
import { test } from "node:test";
import { COMPANION_SIZE, companionSize, companionToDraw } from "../src/lib/companion.js";

const GUIDE = { id: "kernel-acme/guide/web", title: "Guide", launchUrl: "https://guide.acme.example/", companion: true };
const OTHER = { id: "kernel-acme/other/web", title: "Other", launchUrl: "https://other.acme.example/", companion: true };
const STORE = { id: "kernel-acme/store/web", title: "Store", launchUrl: "https://store.acme.example/" };
const FRAME = {};
const ROOM = { width: 1360, height: 764 };
const ask = (data, { origin = "https://guide.acme.example", source = FRAME, room = ROOM } = {}) =>
  companionSize({ origin, source, data: { type: COMPANION_SIZE, ...data } }, GUIDE, FRAME, room);

test("the companion is the first app marked as one that is not hidden", () => {
  assert.equal(companionToDraw([STORE, GUIDE, OTHER], undefined), GUIDE);
  assert.equal(companionToDraw([STORE, GUIDE, OTHER], [GUIDE.id]), OTHER);
  assert.equal(companionToDraw([STORE, GUIDE], [GUIDE.id]), null);
  assert.equal(companionToDraw([STORE], []), null);
});

test("a companion without a web address is not drawn", () => {
  assert.equal(companionToDraw([{ ...GUIDE, launchUrl: null }], []), null);
  assert.equal(companionToDraw([{ ...GUIDE, launchUrl: "javascript:alert(1)" }], []), null);
});

test("the companion's frame gets the size it asks for", () => {
  assert.deepEqual(ask({ width: 340, height: 420.4 }), { width: 340, height: 420 });
});

test("a size is held to the limits and to the screen", () => {
  assert.deepEqual(ask({ width: 9000, height: 9000 }), { width: 420, height: 640 });
  assert.deepEqual(ask({ width: -5, height: 0 }), { width: 80, height: 80 });
  assert.deepEqual(ask({ width: 420, height: 640 }, { room: { width: 400, height: 500 } }), { width: 376, height: 476 });
});

test("a size from another frame or another origin is ignored", () => {
  assert.equal(ask({ width: 340, height: 420 }, { source: {} }), null);
  assert.equal(ask({ width: 340, height: 420 }, { origin: "https://store.acme.example" }), null);
  assert.equal(companionSize({ origin: "https://guide.acme.example", source: null, data: { type: COMPANION_SIZE, width: 340, height: 420 } }, GUIDE, null, ROOM), null);
});

test("what is not a size is ignored", () => {
  assert.equal(ask({ width: "340", height: 420 }), null);
  assert.equal(ask({ width: NaN, height: 420 }), null);
  assert.equal(ask({ width: 340 }), null);
  assert.equal(ask({ type: "other", width: 340, height: 420 }), null);
  assert.equal(companionSize({ origin: "https://guide.acme.example", source: FRAME, data: null }, GUIDE, FRAME, ROOM), null);
});
