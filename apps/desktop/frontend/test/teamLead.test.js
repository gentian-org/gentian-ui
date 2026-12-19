// What a team's lead sees of a team.
//
//   node --test test/*.test.js

import assert from "node:assert/strict";
import { test } from "node:test";
import { personLabel, searchable, teamLabel, toOffer } from "../src/lib/teamLead.js";

test("a search is asked from two characters on, spaces not counted", () => {
  assert.equal(searchable(""), false);
  assert.equal(searchable(" a "), false);
  assert.equal(searchable("ad"), true);
  assert.equal(searchable("Zoë"), true);
  assert.equal(searchable(undefined), false);
});

test("a team reads by its title, and by its name where it has none", () => {
  assert.equal(teamLabel({ name: "crm", title: "CRM" }), "CRM");
  assert.equal(teamLabel({ name: "project-x" }), "project-x");
});

test("a person reads by name and login, or what there is", () => {
  assert.equal(personLabel({ id: "u1", username: "ada@acme.example", name: "Ada" }), "Ada (ada@acme.example)");
  assert.equal(personLabel({ id: "u1", username: "ada@acme.example" }), "ada@acme.example");
  assert.equal(personLabel({ id: "u1" }), "u1");
});

test("the people offered are the ones not in the team yet, by name", () => {
  const found = [
    { id: "u3", username: "zoe@acme.example" },
    { id: "u1", username: "ada@acme.example", name: "Ada" },
    { id: "u2", username: "bo@acme.example", name: "Bo" },
  ];
  assert.deepEqual(
    toOffer(found, [{ id: "u2" }]).map((p) => p.id),
    ["u1", "u3"],
  );
  assert.deepEqual(toOffer(undefined, undefined), []);
});
