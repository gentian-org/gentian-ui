// Which background the desktop paints before and after the preferences answer.
//
//   node --test test/*.test.js

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_BACKGROUND,
  chosenBackground,
  clusterBackgroundAddress,
  forgetBackground,
  recallBackground,
  rememberBackground,
} from "../src/lib/backgroundChoice.js";

const OWN = "/api/v1/prefs/background?v=0123456789abcdef";
const TENANTS = "/api/v1/tenant-background?v=fedcba9876543210";
const SHA = "0123456789abcdef".repeat(4);
const CLUSTERS = `/api/v1/cluster-background?v=${SHA}`;

function storage(initial = {}) {
  const kept = new Map(Object.entries(initial));
  return {
    getItem: (key) => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  };
}

test("nothing is painted before the first answer", () => {
  assert.equal(chosenBackground(undefined, null, false, undefined), null);
  assert.equal(chosenBackground(undefined, null, false, CLUSTERS), null);
});

test("the remembered choice stands until the preferences answer", () => {
  assert.equal(chosenBackground(undefined, OWN, false, null), OWN);
  assert.equal(chosenBackground(undefined, DEFAULT_BACKGROUND, false, null), DEFAULT_BACKGROUND);
  assert.equal(chosenBackground(undefined, CLUSTERS, false, undefined), CLUSTERS);
});

test("the preferences decide once they answer", () => {
  assert.equal(chosenBackground({ backgroundUrl: OWN }, DEFAULT_BACKGROUND, false, null), OWN);
  assert.equal(chosenBackground({ backgroundUrl: null }, OWN, false, null), DEFAULT_BACKGROUND);
});

test("the order is person, then workspace, then cluster, then built-in", () => {
  // The preferences name the person's own before the workspace's (GET /prefs/).
  assert.equal(chosenBackground({ backgroundUrl: OWN }, null, false, CLUSTERS), OWN);
  assert.equal(chosenBackground({ backgroundUrl: TENANTS }, null, false, CLUSTERS), TENANTS);
  assert.equal(chosenBackground({ backgroundUrl: null }, null, false, CLUSTERS), CLUSTERS);
  assert.equal(chosenBackground({ backgroundUrl: null }, null, false, null), DEFAULT_BACKGROUND);
});

test("the built-in background waits for the brand, so the cluster's is not painted after it", () => {
  assert.equal(chosenBackground({ backgroundUrl: null }, null, false, undefined), null);
  assert.equal(chosenBackground({ backgroundUrl: null }, CLUSTERS, false, undefined), CLUSTERS);
  // A person's own or the workspace's does not wait.
  assert.equal(chosenBackground({ backgroundUrl: OWN }, null, false, undefined), OWN);
});

test("without preferences and without memory the cluster's or the default is painted", () => {
  assert.equal(chosenBackground(undefined, null, true, null), DEFAULT_BACKGROUND);
  assert.equal(chosenBackground(undefined, null, true, undefined), DEFAULT_BACKGROUND);
  assert.equal(chosenBackground(undefined, null, true, CLUSTERS), CLUSTERS);
  assert.equal(chosenBackground(undefined, OWN, true, CLUSTERS), OWN);
});

test("the cluster's background is addressed by what brand.json names", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp"]) {
    assert.equal(clusterBackgroundAddress({ sha256: SHA, type }), CLUSTERS);
  }
  for (const named of [
    undefined,
    null,
    "nope",
    {},
    { sha256: SHA },
    { sha256: SHA, type: "image/svg+xml" },
    { sha256: SHA, type: "image/gif" },
    { sha256: SHA.toUpperCase(), type: "image/png" },
    { sha256: SHA.slice(1), type: "image/png" },
    { sha256: `${SHA}&x=1`, type: "image/png" },
  ]) {
    assert.equal(clusterBackgroundAddress(named), null);
  }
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

test("the tenant's and the cluster's backgrounds are remembered like a person's own", () => {
  for (const address of [TENANTS, CLUSTERS]) {
    const kept = storage();
    rememberBackground(kept, address);
    assert.equal(recallBackground(kept), address);
  }
});

test("only an address this API names is taken back from memory", () => {
  for (const value of [
    "https://elsewhere.example/a.png",
    "/api/v1/prefs/background?v=0123456789abcdef') , url('https://elsewhere.example/a.png",
    "/api/v1/prefs/background",
    "/api/v1/cluster-background?v=0123456789abcdef",
    `/api/v1/prefs/background?v=${SHA}`,
    `/api/v1/cluster-background?v=${SHA}&x=1`,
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
