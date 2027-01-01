import type { Cut, Daily, Library, Queue, Settings, Track } from "./model";
import type { Playback } from "./native";

export function normalizeCuts(cuts: Cut[], duration: number) {
  if (!Number.isFinite(duration) || duration <= 0) throw Error("尚未取得时长");
  const sorted = cuts
    .map(({ start, end }) => {
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end > duration + 0.005 ||
        end - start < 0.09999
      )
        throw Error("请在曲目范围内选择至少 0.1 秒");
      return { start, end: Math.min(end, duration) };
    })
    .sort((a, b) => a.start - b.start);
  const out: Cut[] = [];
  for (const cut of sorted) {
    const prev = out.at(-1);
    if (prev && prev.end >= cut.start) prev.end = Math.max(prev.end, cut.end);
    else out.push(cut);
  }
  if (duration - out.reduce((n, c) => n + c.end - c.start, 0) < 0.1)
    throw Error("至少保留 0.1 秒用于播放");
  return out;
}
export function skipAt(t: Track, at: number, duration: number) {
  if (t.bypassCuts || !t.cuts?.length) return;
  const c = t.cuts.find((c) => at >= c.start && at < c.end);
  // A linked file may be shorter than the source used to create its edits.
  if (c && !(duration && c.start === 0 && c.end >= duration)) return c.end;
}

export function enqueue(q: Queue, incoming: string[], next: boolean): Queue {
  const batch = new Set(incoming.filter((id) => id !== q.selected));
  const additions = [...batch];
  if (!additions.length) return q;
  const ids = q.ids.filter((id) => !batch.has(id));
  const at = next ? ids.indexOf(q.selected) + 1 : ids.length;
  ids.splice(at, 0, ...additions);
  return {
    ...q,
    ids,
    next:
      next && q.selected ? additions : q.next?.filter((id) => !batch.has(id)),
    remaining: q.remaining
      ? [...q.remaining.filter((id) => !batch.has(id)), ...additions]
      : undefined,
  };
}
export function shuffled(ids: string[], random = Math.random) {
  const out = ids.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export function repeatsCurrent(mode: Settings["mode"], q?: Queue) {
  return (
    !!q?.selected &&
    mode === "one" &&
    !q.next?.some((id) => id !== q.selected && q.ids.includes(id))
  );
}
export function advance(
  q: Queue,
  mode: Settings["mode"],
  delta: number,
  auto: boolean,
  random = Math.random,
): Queue | undefined {
  const ids = q.ids,
    at = ids.indexOf(q.selected);
  if (!ids.length || (auto && mode === "stop")) return;
  if (auto && repeatsCurrent(mode, q)) return q;
  const forward = delta > 0;
  const pending = q.next?.filter((id) => ids.includes(id) && id !== q.selected);
  if (forward && pending?.length) {
    const [first, ...rest] = pending;
    const pool = q.remaining?.length
      ? q.remaining
      : shuffled(
          ids.filter((id) => id !== q.selected),
          random,
        );
    return {
      ...q,
      selected: first,
      next: rest.length ? rest : undefined,
      remaining: pool.filter((id) => id !== first),
      history: [...(q.history ?? []), q.selected].slice(-ids.length),
    };
  }
  if (mode === "random" && ids.length > 1) {
    const history = (q.history ?? []).filter((i) => ids.includes(i));
    const pool =
      q.remaining?.filter((i) => ids.includes(i) && i !== q.selected) ?? [];
    if (!forward && history.length) {
      return {
        ...q,
        selected: history.pop()!,
        history,
        remaining: [q.selected, ...pool],
      };
    }
    const remaining = pool.length
      ? pool
      : shuffled(
          ids.filter((i) => i !== q.selected),
          random,
        );
    return {
      ...q,
      selected: remaining.shift()!,
      remaining,
      history: [...history, q.selected].slice(-ids.length),
    };
  }
  if (auto && !q.loop && at + delta >= ids.length) return;
  return {
    ...q,
    selected: ids[(at + delta + ids.length) % ids.length],
    history: undefined,
    remaining: undefined,
  };
}

export function dayKey(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export function durationText(ms: number) {
  const s = Math.floor(ms / 1000),
    h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60;
  return (
    (h ? h + " 小时 " : "") + (m || h ? m + " 分 " : "") + (s % 60) + " 秒"
  );
}
export function accumulate(l: Library, delta: Daily): Library {
  const rows = [...(l.listening ?? [])],
    i = rows.findIndex((row) => row.id === delta.id);
  if (i < 0) rows.push(delta);
  else
    rows[i] = {
      ...delta,
      ms: rows[i].ms + delta.ms,
      plays: rows[i].plays + delta.plays,
    };
  return { ...l, listening: rows };
}

// Time is measured against a monotonic clock, and only while media advances.
// Track a single play across pauses, seeks, and audio/video handoffs.
export class ListenMeter {
  private prev?: { at: number; pos: number };
  private span = 0;
  private pending?: Daily;
  constructor(private write: (row: Daily) => void) {}
  flush() {
    if (this.pending?.ms) this.write({ ...this.pending });
    this.pending = undefined;
  }
  interrupt(newPlay = false) {
    this.prev = undefined;
    if (newPlay) this.span = 0;
    this.flush();
  }
  sample(
    trackId: string,
    s: Playback,
    at = performance.now(),
    date = new Date(),
  ) {
    const prev = this.prev;
    const running = !s.paused && !s.idle && !s.ended;
    this.prev = running ? { at, pos: s.time } : undefined;
    if (!prev || s.idle) return;
    const elapsed = at - prev.at,
      progress = (s.time - prev.pos) * 1000;
    if (
      elapsed <= 0 ||
      elapsed > 3000 ||
      progress <= 0 ||
      progress > elapsed * 2.1 + 90
    )
      return;
    const ms = Math.round(Math.min(elapsed, progress * 2));
    if (!ms) return;
    const day = dayKey(date),
      id = day + ":" + trackId;
    if (this.pending?.id !== id) this.flush();
    const row = (this.pending ??= {
      id,
      day,
      trackId,
      ms: 0,
      plays: 0,
      last: date.getTime(),
    });
    row.ms += ms;
    row.last = date.getTime();
    if (this.span < 1000 && this.span + ms >= 1000) row.plays++;
    this.span += ms;
    if (!running || row.ms >= 5000) this.flush();
  }
}
