import { test } from "node:test";
import assert from "node:assert/strict";
import { pinCheckOutcome, pinFromSearch, searchWithoutPin } from "./linkPin.ts";

test("pinFromSearch reads the pin", () => assert.equal(pinFromSearch("?pin=1234"), "1234"));

test("pinFromSearch is null when missing", () => {
  assert.equal(pinFromSearch(""), null);
  assert.equal(pinFromSearch("?src=qr"), null);
});

test("pinFromSearch is null when blank", () => {
  assert.equal(pinFromSearch("?pin="), null);
  assert.equal(pinFromSearch("?pin=%20%20"), null);
});

test("pinFromSearch trims padding", () => assert.equal(pinFromSearch("?pin=%201234%20"), "1234"));

test("pinFromSearch takes the first of duplicates", () =>
  assert.equal(pinFromSearch("?pin=0000&pin=1234"), "0000"));

test("pinFromSearch ignores other params", () =>
  assert.equal(pinFromSearch("?src=qr&pin=1234"), "1234"));

test("searchWithoutPin drops pin only", () => {
  assert.equal(searchWithoutPin("?pin=1234"), "");
  assert.equal(searchWithoutPin("?pin=1234&src=qr"), "?src=qr");
  assert.equal(searchWithoutPin("?a=1&pin=1&pin=2&b=2"), "?a=1&b=2");
  assert.equal(searchWithoutPin(""), "");
});

test("pinCheckOutcome unlocks on a correct PIN", () =>
  assert.deepEqual(pinCheckOutcome({ data: true, error: null }, true), {
    unlock: true,
    clearPin: false,
    message: null,
  }));

test("pinCheckOutcome keeps the PIN when the server can't be reached", () =>
  assert.deepEqual(pinCheckOutcome({ data: null, error: { message: "Failed to fetch" } }, true), {
    unlock: false,
    clearPin: false,
    message: "Couldn't reach the server — check your connection and reload.",
  }));

test("pinCheckOutcome flags a wrong link PIN", () =>
  assert.deepEqual(pinCheckOutcome({ data: false, error: null }, true), {
    unlock: false,
    clearPin: true,
    message: "This link's PIN isn't right — check with the organiser.",
  }));

test("pinCheckOutcome is silent for a stale typed PIN", () =>
  assert.deepEqual(pinCheckOutcome({ data: false, error: null }, false), {
    unlock: false,
    clearPin: true,
    message: null,
  }));
