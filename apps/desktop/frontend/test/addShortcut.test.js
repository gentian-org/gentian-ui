// Which messages from a window the desktop answers by offering a shortcut
// tile, and where such a tile is put.
//
//   node --test test/*.test.js

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ADD_SHORTCUT,
  MAX_SHORTCUT_TITLE,
  addShortcutRequest,
  freeTilePosition,
  hasLinkTile,
  shortcutTitle,
} from "../src/lib/addShortcut.js";

const NOTES = "https://notes.acme.example";
const FRAME = { name: "notes window" };
const APPS = [
  { id: "acme/notes/web", title: "Notes", icon: "notes", launchUrl: `${NOTES}/start` },
  { id: "acme/files/web", title: "Files", icon: "files", launchUrl: "https://files.acme.example/" },
  { id: "acme/plain/web", title: "Plain", icon: "app", launchUrl: "http://plain.acme.example/" },
  { id: "acme/none/web", title: "None", icon: "app", launchUrl: null },
];
const message = (over = {}) => ({ type: ADD_SHORTCUT, title: "Minutes", url: `${NOTES}/n/42?view=read#top`, ...over });
const ask = (data, { origin = NOTES, source = FRAME, apps = APPS, frames = [FRAME] } = {}) =>
  addShortcutRequest({ origin, source, data }, apps, frames);

test("an app's page asks for a shortcut to one of its own pages", () => {
  const got = ask(message());
  assert.equal(got.app.id, "acme/notes/web");
  assert.equal(got.title, "Minutes");
  assert.equal(got.url, `${NOTES}/n/42?view=read#top`);
  assert.equal(got.path, "/n/42?view=read#top");
});

test("a message from an origin that is no tile's is ignored", () => {
  assert.equal(ask(message({ url: "https://evil.example/" }), { origin: "https://evil.example" }), null);
  assert.equal(ask(message(), { origin: "null" }), null);
  assert.equal(ask(message(), { apps: [] }), null);
  assert.equal(ask(message(), { apps: null }), null);
});

test("a message from a window the desktop did not open is ignored", () => {
  assert.equal(ask(message(), { source: { name: "another window" } }), null);
  assert.equal(ask(message(), { source: null }), null);
  assert.equal(ask(message(), { frames: [] }), null);
  assert.equal(ask(message(), { frames: null }), null);
});

test("a tile that is not served over https asks for nothing", () => {
  const origin = "http://plain.acme.example";
  assert.equal(ask(message({ url: `${origin}/a` }), { origin }), null);
  assert.equal(ask(message({ url: "https://plain.acme.example/a" }), { origin }), null);
});

test("only an absolute https address on the asking origin is taken", () => {
  for (const url of [
    "https://files.acme.example/",
    "https://evil.example/",
    "https://notes.acme.example.evil.example/",
    "https://notes.acme.example:8443/",
    "https://user:secret@notes.acme.example/",
    "https://user@notes.acme.example/",
    "https://notes.acme.example\\@evil.example/",
    "http://notes.acme.example/",
    "//notes.acme.example/n/42",
    "/n/42",
    "n/42",
    "javascript:alert(1)",
    "data:text/html,hello",
    " https://notes.acme.example/",
    "https://notes.acme.example/a b",
    "https://notes.acme.example/\n",
    `https://notes.acme.example/${"a".repeat(2001)}`,
    "",
    42,
    null,
    undefined,
  ]) {
    assert.equal(ask(message({ url })), null, String(url));
  }
});

test("the address is kept as the browser reads it", () => {
  assert.equal(ask(message({ url: "https://NOTES.acme.example" })).url, `${NOTES}/`);
  assert.equal(ask(message({ url: "https://notes.acme.example:443/a/../b" })).url, `${NOTES}/b`);
});

test("the title is trimmed, and has 1 to 80 characters", () => {
  assert.equal(ask(message({ title: "  Minutes \n" })).title, "Minutes");
  assert.equal(ask(message({ title: "x".repeat(MAX_SHORTCUT_TITLE) })).title.length, MAX_SHORTCUT_TITLE);
  assert.equal([...ask(message({ title: "ü".repeat(MAX_SHORTCUT_TITLE) })).title].length, MAX_SHORTCUT_TITLE);
  for (const title of ["", "   ", "x".repeat(MAX_SHORTCUT_TITLE + 1), "a\nb", "a\u0000b", "a\u009bb", 42, null, undefined, ["a"]]) {
    assert.equal(ask(message({ title })), null, String(title));
  }
});

test("a picture the message names is not taken", () => {
  const got = ask(message({ icon: "https://evil.example/x.svg" }));
  assert.equal(got.app.icon, "notes");
  assert.equal("icon" in got, false);
});

test("anything that is not the message is ignored", () => {
  assert.equal(ask(null), null);
  assert.equal(ask(ADD_SHORTCUT), null);
  assert.equal(ask({ type: "gentian:open-app", title: "Minutes", url: `${NOTES}/` }), null);
  assert.equal(ask({ title: "Minutes", url: `${NOTES}/` }), null);
  assert.equal(addShortcutRequest(null, APPS, [FRAME]), null);
});

test("a link tile to the same address is found", () => {
  const tiles = [
    { type: "app", appId: "acme/notes/web", url: `${NOTES}/n/42` },
    { type: "link", url: `${NOTES}/n/41` },
    { type: "link", url: "not an address" },
    { type: "link" },
  ];
  assert.equal(hasLinkTile(tiles, `${NOTES}/n/41`), true);
  assert.equal(hasLinkTile(tiles, "https://NOTES.acme.example/n/41"), true);
  assert.equal(hasLinkTile(tiles, `${NOTES}/n/42`), false);
  assert.equal(hasLinkTile(tiles, `${NOTES}/n/41?x=1`), false);
  assert.equal(hasLinkTile(undefined, `${NOTES}/n/41`), false);
});

test("a tile is put in the first free place, down each column from the left", () => {
  const area = { width: 330, height: 250 };
  const at = (x, y) => ({ position: { x, y } });
  assert.deepEqual(freeTilePosition([], area), { x: 20, y: 20 });
  assert.deepEqual(freeTilePosition(undefined, area), { x: 20, y: 20 });
  assert.deepEqual(freeTilePosition([at(20, 20)], area), { x: 20, y: 130 });
  assert.deepEqual(freeTilePosition([at(20, 20), at(20, 130)], area), { x: 120, y: 20 });
  assert.deepEqual(freeTilePosition([at(120, 20)], area), { x: 20, y: 20 });
});

test("a full or tiny desktop still gets a place", () => {
  const at = (x, y) => ({ position: { x, y } });
  const full = [at(20, 20), at(20, 130), at(120, 20), at(120, 130), at(220, 20), at(220, 130)];
  assert.deepEqual(freeTilePosition(full, { width: 330, height: 250 }), { x: 20, y: 20 });
  assert.deepEqual(freeTilePosition([], { width: 0, height: 0 }), { x: 20, y: 20 });
  assert.deepEqual(freeTilePosition([at(20, 20), {}], { width: 0, height: 0 }), { x: 20, y: 20 });
});

test("a title the person writes is held to the rule of a requested one", () => {
  assert.equal(shortcutTitle("  Unread mail  "), "Unread mail");
  assert.equal(shortcutTitle("x".repeat(MAX_SHORTCUT_TITLE)), "x".repeat(MAX_SHORTCUT_TITLE));
  assert.equal(shortcutTitle("x".repeat(MAX_SHORTCUT_TITLE + 1)), null);
  assert.equal(shortcutTitle("   "), null);
  assert.equal(shortcutTitle("two\nlines"), null);
  assert.equal(shortcutTitle(undefined), null);
});
