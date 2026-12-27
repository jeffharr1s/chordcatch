import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_LAYOUT, getPanelLayout, parseLayout, setPanelLayout, subscribePanelLayout } from "./panel-layout.ts";

test("reads a saved layout and ignores junk", () => {
  assert.deepEqual(parseLayout('{"mode":"chords","split":0.4}'), { mode: "chords", split: 0.4 });
  assert.deepEqual(parseLayout('{"mode":"huge","split":9}'), { mode: "both", split: 0.58 });
  assert.deepEqual(parseLayout("not json"), DEFAULT_LAYOUT);
  assert.deepEqual(parseLayout(null), DEFAULT_LAYOUT);
});

test("changes apply and tell every panel, even without storage", () => {
  let told = 0;
  const stop = subscribePanelLayout(() => (told += 1));
  setPanelLayout({ mode: "lyrics" });
  setPanelLayout({ split: 0.1 });
  stop();
  setPanelLayout({ mode: "both" });
  assert.equal(told, 2);
  assert.deepEqual(getPanelLayout(), { mode: "both", split: 0.25 });
});
