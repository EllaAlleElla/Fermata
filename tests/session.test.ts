import test from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  enqueue,
  normalizeCuts,
  repeatsCurrent,
  skipAt,
  ListenMeter,
  accumulate,
  dayKey,
} from "../apps/desktop/src/session";
import {
  newTrack,
  defaults,
  changes,
  type Queue,
  type Library,
} from "../apps/desktop/src/model";
const q: Queue = { ids: ["a", "b", "c", "d"], selected: "a", context: "list" };
test("time ranges combine, preserve input, reject a whole-track skip", () => {
  const draft = [
    { start: 2, end: 5 },
    { start: 0, end: 1 },
    { start: 1, end: 3 },
    { start: 8, end: 10 },
  ];
  const cuts = normalizeCuts(draft, 10);
  assert.deepEqual(cuts, [
    { start: 0, end: 5 },
    { start: 8, end: 10 },
  ]);
  assert.equal(draft[1].end, 1);
  assert.throws(() => normalizeCuts([...draft, { start: 4, end: 9 }], 10));
  for (const [start, end] of [
    [NaN, 1],
    [-1, 2],
    [4, 4],
    [3, 11],
    [4, 2],
  ])
    assert.throws(() => normalizeCuts([{ start, end }], 10));
  const t = { ...newTrack("本地"), cuts };
  assert.equal(skipAt(t, 0, 10), 5);
  assert.equal(skipAt(t, 5, 10), undefined);
  assert.equal(skipAt(t, 9, 10), 10);
  assert.equal(skipAt({ ...t, bypassCuts: true }, 9, 10), undefined);
  assert.equal(skipAt(t, 0, 3), undefined);
});
test("native repeat follows the same queue rules as an automatic end", () => {
  for (const mode of ["one", "order", "random", "stop"] as const) {
    for (const next of [undefined, ["b"], ["a", "removed"]]) {
      const queue = { ...q, next };
      const repeat = mode === "one" && next?.[0] !== "b";
      assert.equal(repeatsCurrent(mode, queue), repeat);
      assert.equal(advance(queue, mode, 1, true) === queue, repeat);
      assert.equal(advance(queue, "one", 1, false)?.selected, "b");
    }
  }
});
test("up next has priority and is consumed once, stop mode wins, loop is bounded", () => {
  const next = enqueue(q, ["c", "e", "c"], true);
  assert.deepEqual(next.ids, ["a", "c", "e", "b", "d"]);
  assert.equal(advance(next, "stop", 1, true), undefined);
  assert.equal(advance(next, "random", 1, true)?.selected, "c");
  const inserted = advance(next, "one", 1, true)!;
  assert.deepEqual(inserted.next, ["e"]);
  assert.equal(advance(inserted, "random", 1, true)?.selected, "e");
  assert.equal(advance(inserted, "random", 1, true)?.next, undefined);
  assert.equal(advance({ ...q, selected: "d" }, "order", 1, true), undefined);
  assert.equal(
    advance({ ...q, selected: "d", loop: true }, "order", 1, true)?.selected,
    "a",
  );
  assert.deepEqual(enqueue(q, ["b"], false).ids, ["a", "c", "d", "b"]);
});
test("shuffle consumes all candidates before repeating and previous uses actual history", () => {
  let next = q;
  const ids = [q.selected];
  for (let i = 1; i < 4; i++) {
    next = advance(next, "random", 1, true, () => 0.42)!;
    ids.push(next.selected);
  }
  assert.equal(new Set(ids).size, 4);
  const before = advance(next, "random", -1, false)!;
  assert.equal(before.selected, ids[2]);
  assert.equal(advance(before, "random", 1, false)?.selected, ids[3]);
});
test("listening ignores seeks, pause, buffering and sleep, tracks time across midnight", () => {
  const init: Library = { lists: [], tracks: [], settings: defaults };
  let state = init;
  const meter = new ListenMeter((row) => {
    state = accumulate(state, row);
  });
  let date = new Date(2026, 11, 25, 23, 59, 58);
  const point = (at: number, time: number, paused = false) =>
    meter.sample(
      "song",
      {
        time,
        duration: 400,
        paused,
        idle: false,
        ended: false,
        volume: 40,
        width: 0,
      },
      at,
      date,
    );
  point(0, 0);
  point(600, 0.6);
  point(900, 12);
  point(1300, 12.4);
  point(1400, 12.4, true);
  point(2600, 12.4, true);
  point(3000, 12.4);
  point(4000, 12.4);
  meter.interrupt();
  point(4500, 60);
  point(5000, 60.5);
  point(16000, 71.5);
  meter.flush();
  meter.flush();
  assert.equal(state.listening?.[0].ms, 1500);
  assert.equal(state.listening?.[0].plays, 1);
  const last = state;
  date = new Date(2026, 11, 26, 0, 0, 1);
  point(16500, 72);
  meter.interrupt(true);
  point(17000, 0);
  point(18000, 1);
  meter.flush();
  const delta = changes(last, state);
  assert.equal(delta.listening.length, 1);
  assert.equal(delta.listening[0].day, dayKey(date));
  assert.equal(delta.listening[0].ms, 1500);
  assert.equal(delta.listening[0].plays, 1);
  assert.deepEqual(delta.tracks, []);
});
