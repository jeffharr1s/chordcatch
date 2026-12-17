import assert from "node:assert/strict";
import test from "node:test";

import { goBack } from "./navigation.ts";

function fakeRouter(canGoBack) {
  const calls = [];
  return {
    calls,
    canGoBack: () => canGoBack,
    back: () => calls.push(["back"]),
    replace: (href) => calls.push(["replace", href]),
  };
}

test("goes back normally when there is an earlier screen", () => {
  const router = fakeRouter(true);
  goBack(router, "/");
  assert.deepEqual(router.calls, [["back"]]);
});

test("goes to the fallback screen after a reload left no history", () => {
  const router = fakeRouter(false);
  goBack(router, "/sessions");
  assert.deepEqual(router.calls, [["replace", "/sessions"]]);
});
