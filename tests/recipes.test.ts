import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  newTrack,
  addUnique,
  fileTrack,
} from "../apps/desktop/src/model";
import {
  batches,
  recipeFor,
  sourceKey,
  type Recipe,
} from "../apps/desktop/src/recipes";

test("project identity survives exports and separates distinct project files", () => {
  const f = {
    title: "Draft",
    original: "Draft",
    album: "",
    author: "",
    artist: "",
    subtitles: [],
    project: { path: "C:/Mix.flp", app: "FL Studio", modified: 2 },
  };
  const t = fileTrack(f);
  assert.equal(t.media.length, 0);
  assert.equal(t.source, "工程");
  const asset = {
    path: "C:/Mix.wav",
    audio: true,
    video: false,
    cover: false,
    duration: 5,
  };
  const updated = fileTrack({ ...f, asset });
  const other = fileTrack({
    ...f,
    project: { ...f.project, path: "C:/Mix.als" },
    asset,
  });
  assert.deepEqual(addUnique([t], [updated, other]), [other]);
  assert.deepEqual(
    addUnique([updated], [fileTrack({ ...f, project: undefined, asset })]),
    [],
  );
});

test("direct URL recipes inherit the generic source and can override by host", () => {
  const direct = {
    ...newTrack("音频直链"),
    direct: "https://Music.Example.com/foo.wav",
  };
  const key = sourceKey(direct);
  assert.equal(key, "直链 · music.example.com");
  const standard: Recipe = {
    layout: "artistFirst",
    fields: ["title", "artist"],
    extras: [],
  };
  const custom: Recipe = {
    layout: "titleFirst",
    fields: ["author"],
    extras: [],
  };
  const s = { ...defaults, recipes: { 音频直链: standard } };
  assert.deepEqual(recipeFor(s, key), standard);
  assert.deepEqual(
    recipeFor({ ...s, recipes: { ...s.recipes, [key]: custom } }, key),
    custom,
  );
});

test("mixed batches separate sources and respect the optional second pass", () => {
  const bili = { ...newTrack("B 站"), bvid: "BV1a12345678" };
  const rows = [
    bili,
    newTrack("工程"),
    newTrack("本地"),
    { ...bili, id: "other" },
    { ...bili, id: "third" },
  ];
  const parts = batches(defaults, rows, 2, false);
  assert.deepEqual(
    parts.map((g) => [g.key, g.rows.length]),
    [
      ["B 站", 2],
      ["B 站", 1],
      ["工程", 1],
      ["本地", 1],
    ],
  );
  assert.equal(batches(defaults, rows, 10, true)[0].rows.length, 3);
  const settings = {
    ...defaults,
    recipes: { "B 站": { ...recipeFor(defaults, "B 站"), extras: [] } },
  };
  assert.deepEqual(batches(settings, rows, 1, true), []);
});
