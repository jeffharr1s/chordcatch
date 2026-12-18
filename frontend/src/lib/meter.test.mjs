import { test } from "node:test";
import assert from "node:assert/strict";

import { meterLevel } from "./meter.ts";

test("silence and missing readings are flat", () => {
  assert.equal(meterLevel(undefined), 0);
  assert.equal(meterLevel(-160), 0);
  assert.equal(meterLevel(-60), 0);
});

test("full scale is full height", () => {
  assert.equal(meterLevel(0), 1);
  assert.equal(meterLevel(3), 1);
});

test("in between scales evenly", () => {
  assert.equal(meterLevel(-30), 0.5);
});
