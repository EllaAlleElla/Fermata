import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rules,
  defaults,
  route,
  parseLyrics,
  mark,
  mergeAI,
  normalizeLinks,
  webTrack,
  review,
  activeLine,
  addLyrics,
  lyricPair,
  setPrimary,
  setSecondary,
  addUnique,
  type List,
} from "../apps/desktop/src/model";
const t = webTrack({ title: "test", bvid: "BV17x411w7KC" });
const list: List = {
  id: "l",
  name: "One",
  ids: [t.id],
  position: 2,
  rule: { video: "video", channel: "local" },
};
test("each field inherits independently", () => {
  t.rule = { video: "audio" };
  const s = {
    ...defaults,
    sources: { "B 站": { channel: "online" as const } },
  };
  const a = rules(s, t, list);
  assert.equal(a.value.channel, "online");
  assert.equal(a.why("video"), "单曲");
  assert.equal(rules(s, t, { ...list, position: 0 }).value.video, "video");
  assert.equal(rules(s, t, { ...list, position: 1 }).value.channel, "local");
  assert.equal(rules(s, t, { ...list, position: 3 }).value.video, "audio");
});
test("offline and channels", () => {
  const f = { path: "a", audio: true, video: false, duration: 6, cover: false };
  assert.equal(route({ channel: "online" }, [f], "id", true).web, "id");
  assert.equal(
    route({ channel: "online", offline: "local" }, [f], "id", false).asset
      ?.path,
    "a",
  );
  assert.equal(route({ offline: "skip" }, [f], "id", false).skip, true);
  assert.ok(route({ channel: "onlyLocal" }, [], "id", true).reason);
});
test("LRC, SRT, VTT and mark boundaries", () => {
  const lines = parseLyrics("[00:01.1][00:03.25]abc\n[00:02]def");
  assert.deepEqual(
    lines.map((x) => x.t),
    [1.1, 2, 3.25],
  );
  assert.throws(() => mark(lines, 1, 3.3));
  assert.equal(mark(lines, 1, 2.1)[1].t, 2.1);
  const cc = parseLyrics("1\n00:00:01,000 --> 00:00:02,000\n字幕");
  assert.equal(activeLine(cc, 1.4), 0);
  assert.equal(activeLine(cc, 2.1), -1);
  assert.equal(
    parseLyrics("WEBVTT\n\n00:02.300 --> 00:04.000\n<b>Text</b>")[0].text,
    "Text",
  );
});
test("manual fields win and repeated imports do not duplicate", () => {
  assert.equal(addUnique([t], [t]).length, 0);
  assert.ok(review(t));
  assert.equal(
    mergeAI({ ...t, locked: true }, { title: "ignore", evidence: "abc" }).title,
    "test",
  );
  assert.equal(mergeAI(t, { artist: "ignore" }).artist, "");
  assert.equal(
    mergeAI(t, { artist: "singer", evidence: "singer" }).artist,
    "singer",
  );
});
import { changes } from "../apps/desktop/src/model";
test("changing one of 1000 tracks sends one record, volume changes send none", () => {
  const tracks = Array.from({ length: 1000 }, (_, i) => ({
    ...t,
    id: String(i),
  }));
  const state = { tracks, lists: [list], settings: defaults };
  const next = tracks.slice();
  next[319] = { ...tracks[319], title: "修订" };
  const delta = changes(state, { ...state, tracks: next });
  assert.deepEqual(delta.tracks, [next[319]]);
  assert.equal(delta.trackOrder, undefined);
  assert.equal(
    changes(state, { ...state, settings: { ...defaults, volume: 20 } }).tracks
      .length,
    0,
  );
  const cut = changes(state, { ...state, tracks: tracks.slice(1) });
  assert.deepEqual(cut.removedTracks, ["0"]);
  assert.equal(cut.trackOrder?.length, 999);
});
test("normalize Bilibili share URLs without touching song titles or ambiguous links", () => {
  const folder = "https://space.bilibili.com/123456789/favlist?fid=987654321";
  for (const link of [
    folder,
    folder + "&ftype=create",
    folder + "\\&ftype=create",
    folder.replace("fid=", "spm_id_from=abc&amp;fid=") + "#part",
    folder.replace("/favlist", ""),
  ]) {
    assert.equal(normalizeLinks(link), folder);
  }
  const video = "https://www.bilibili.com/video/BV17x411w7KC";
  assert.equal(
    normalizeLinks(
      video +
        "/?spm_id_from=abc&p=3&vd_source=private Song A & B\r\nBV1xx411c7FS X",
    ),
    video + "?p=3 Song A & B\nBV1xx411c7FS X",
  );
  for (const link of [
    folder + "&fid=1",
    folder.replace(".com/", ".com.example/"),
    "file:///x",
  ]) {
    assert.equal(normalizeLinks(link), link);
  }
});
test("Bilibili CC timing and independent lyric roles", () => {
  const lines = parseLyrics(
    JSON.stringify({
      body: [
        { from: 2, to: 4, content: "中文" },
        { from: -1, to: 2, content: "invalid" },
      ],
    }),
  );
  assert.deepEqual(lines, [{ text: "中文", t: 2, end: 4 }]);
  const en = {
    name: "EN",
    ccId: "en",
    lines: [{ t: 1, end: 3, text: "English" }],
  };
  const pair = addLyrics([], [{ name: "中", ccId: "zh", lines }, en, en]);
  assert.equal(pair.length, 2);
  assert.equal(lyricPair(pair, 1.5).sub, "English");
  assert.equal(lyricPair(pair, 2.1).line, "中文");
  assert.equal(lyricPair(pair, 3).sub, "");
  assert.equal(lyricPair(pair, 4).line, "");
  const swap = setPrimary(pair, 1);
  assert.equal(lyricPair(swap, 2.5).sub, "中文");
  assert.equal(lyricPair(setSecondary(swap, -1), 2.5).sub, "");
  assert.equal(lyricPair(addLyrics(swap, [en]), 2.5).line, "English");
});
test("audio cache is available offline and never overrides an explicit online video choice", () => {
  const asset = {
    path: "cached.m4a",
    cached: true,
    video: false,
    audio: true,
    cover: false,
    duration: 30,
  };
  const rule = defaults.global;
  assert.equal(route(rule, [asset], t.bvid, true).asset, asset);
  assert.equal(
    route({ ...rule, video: "video" }, [asset], t.bvid, true).web,
    t.bvid,
  );
  assert.equal(
    route({ ...rule, video: "video" }, [asset], t.bvid, false).asset,
    asset,
  );
  assert.equal(
    route({ ...rule, channel: "onlyOnline" }, [asset], t.bvid, true).web,
    t.bvid,
  );
  assert.equal(
    route({ ...rule, channel: "onlyLocal" }, [], t.bvid, true).web,
    undefined,
  );
});
