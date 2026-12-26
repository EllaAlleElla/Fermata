import test from "node:test";
import assert from "node:assert/strict";
import {
  keys,
  base,
  resolveLook,
  colors,
  captionStyle,
  onColor,
} from "../apps/desktop/src/appearance";
test("appearance resolution keeps overrides independent and scoped to the active list", () => {
  const s = {
    dark: false,
    looks: {
      global: { theme: "coast" as const, blur: 14, captionSize: 26 },
      "p:x": { blur: 22, accent: "#926239" },
      "t:s": { blur: 7 },
    },
  };
  assert.equal(resolveLook(s, keys()).theme, "coast");
  assert.equal(resolveLook(s, keys("x")).blur, 22);
  assert.equal(resolveLook(s, keys("x", "s")).blur, 7);
  assert.equal(resolveLook(s, keys("y", "s")).accent, "");
  assert.equal(resolveLook(s, keys("x", "s")).captionSize, 26);
  assert.equal(resolveLook(s, keys("x", "y")).accent, "#926239");
  assert.equal(resolveLook({ dark: true }, keys()).theme, "pine");
});
test("custom caption alpha, quick action slots and theme colors", () => {
  assert.equal(
    captionStyle({ ...base, captionAlpha: 0 }).backgroundColor,
    "#112c2900",
  );
  assert.equal(
    captionStyle({ ...base, captionAlpha: 100 }).backgroundColor,
    "#112c29ff",
  );
  assert.equal(colors({ ...base, theme: "midnight" }).dark, true);
  assert.equal(onColor("#000000"), "#ffffff");
  assert.notEqual(onColor("#ffffff"), "#ffffff");
  const v = resolveLook(
    {
      dark: false,
      looks: {
        global: { actions: ["editor", "stats"] },
        "t:a": { actions: [] },
      },
    },
    keys("l", "a"),
  );
  assert.equal(v.actions.length, 0);
});
