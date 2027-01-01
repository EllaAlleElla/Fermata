export type Rule = {
  channel?: "local" | "online" | "onlyLocal" | "onlyOnline";
  video?: "audio" | "video";
  offline?: "local" | "stop" | "skip";
};
export type Line = { text: string; t: number | null; end?: number };
export type Lyric = {
  name: string;
  lines: Line[];
  ccId?: string;
  secondary?: boolean;
};
export function setPrimary(lyrics: Lyric[], index: number) {
  if (!lyrics[index] || index === 0) return lyrics;
  const next = lyrics.slice(),
    current = next[0];
  next[0] = { ...next[index], secondary: false };
  next[index] = { ...current, secondary: !!lyrics[index].secondary };
  return next;
}
export function setSecondary(lyrics: Lyric[], index: number) {
  return lyrics.map((l, i) => ({ ...l, secondary: i > 0 && index === i }));
}
export function addLyrics(existing: Lyric[], incoming: Lyric[]) {
  const seen = new Set(existing.map((l) => l.ccId).filter(Boolean));
  const next = existing.slice();
  for (const track of incoming) {
    if (!track.lines.length || (track.ccId && seen.has(track.ccId))) continue;
    if (track.ccId) seen.add(track.ccId);
    next.push({ ...track, secondary: next.length === 1 });
  }
  return next;
}
export function lyricPair(lyrics: Lyric[], time: number) {
  const primary = lyrics[0]?.lines ?? [];
  const secondary = lyrics.find((l, i) => i > 0 && l.secondary)?.lines ?? [];
  const index = activeLine(primary, time);
  return {
    index,
    line: primary[index]?.text || "",
    sub: secondary[activeLine(secondary, time)]?.text || "",
  };
}
export type Asset = {
  path: string;
  duration: number;
  video: boolean;
  audio: boolean;
  cover: boolean;
  cached?: boolean;
  bytes?: number;
};
export type Metadata = {
  title: string;
  artist: string;
  author: string;
  album: string;
};
export type ProjectRef = {
  path: string;
  app: string;
  modified: number;
  export?: string;
  exported?: number;
};
export type Track = Metadata & {
  project?: ProjectRef;
  id: string;
  song: string;
  version: string;
  original: string;
  locked?: boolean;
  evidence?: string;
  source: "本地" | "B 站" | "音频直链" | "工程";
  direct?: string;
  cuts?: Cut[];
  bypassCuts?: boolean;
  bvid?: string;
  description?: string;
  owner?: string;
  ownerId?: number;
  media: Asset[];
  lyrics: Lyric[];
  rule: Rule;
  reviewed?: boolean;
  autoCC?: boolean;
};
export type List = {
  id: string;
  name: string;
  ids: string[];
  position: number;
  rule: Rule;
};
export type Profile = {
  id: string;
  name: string;
  url: string;
  model: string;
  size: number;
  fast?: boolean;
};
export type Cut = { start: number; end: number };
export type Daily = {
  id: string;
  trackId: string;
  day: string;
  ms: number;
  plays: number;
  last: number;
};
export type Queue = {
  ids: string[];
  context: string;
  selected: string;
  next?: string[];
  loop?: boolean;
  history?: string[];
  remaining?: string[];
};
export type Settings = {
  recipes?: Record<string, import("./recipes").Recipe>;
  looks?: import("./appearance").Looks;
  browserLink?: boolean;
  pinned?: boolean;
  closeToTray?: boolean;
  queue?: Queue;
  global: Rule;
  sources: Record<string, Rule>;
  profiles: Profile[];
  active: string;
  mode: "order" | "one" | "random" | "stop";
  dark: boolean;
  volume: number;
};
export type Library = {
  listening?: Daily[];
  tracks: Track[];
  lists: List[];
  settings: Settings;
};
export const defaults: Settings = {
  global: { channel: "local", video: "audio", offline: "local" },
  sources: {},
  profiles: [],
  active: "",
  mode: "order",
  dark: false,
  volume: 70,
};
export const uid = () => crypto.randomUUID();
export const fmt = (n: number, dec = false) => {
  const s = Math.round(Math.max(0, n || 0) * 100);
  return (
    String(Math.floor(s / 6000)).padStart(2, "0") +
    ":" +
    String(Math.floor(s / 100) % 60).padStart(2, "0") +
    (dec ? "." + String(s % 100).padStart(2, "0") : "")
  );
};
export function parseLyrics(input: string): Line[] {
  const raw = input
    .replace(/\r/g, "")
    .replace(/^\uFEFF/, "")
    .trim();
  if (raw.startsWith("{") || raw.startsWith("[{")) {
    try {
      const parsed = JSON.parse(raw);
      const body: unknown[] = Array.isArray(parsed) ? parsed : parsed.body;
      if (!Array.isArray(body)) return [];
      return body
        .flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const {
            from: t,
            to: end,
            content,
          } = item as { from: number; to: number; content: string };
          return typeof content === "string" &&
            content.trim() &&
            Number.isFinite(t) &&
            Number.isFinite(end) &&
            t >= 0 &&
            end > t
            ? [{ t, end, text: content.trim() }]
            : [];
        })
        .sort((a, b) => a.t - b.t);
    } catch {
      return [];
    }
  }
  if (raw.includes("-->")) {
    const time = (s: string) =>
      s
        .replace(",", ".")
        .split(":")
        .reduce((n, v) => 60 * n + Number(v), 0);
    return raw
      .split(/\n\s*\n/)
      .flatMap((block) => {
        const lines = block.split("\n"),
          i = lines.findIndex((v) => v.includes("-->"));
        if (i < 0) return [];
        const [a, b] = lines[i]
          .split(/\s*-->\s*/)
          .map((s) => s.trim().split(/\s/)[0]);
        const t = time(a),
          end = time(b),
          text = lines
            .slice(i + 1)
            .join(" ")
            .replace(/<[^>]*>/g, "")
            .trim();
        return text && isFinite(t) && isFinite(end) && end > t
          ? [{ text, t, end }]
          : [];
      })
      .sort((a, b) => a.t - b.t);
  }
  const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0) / 1000;
  const rows: Line[] = [];
  for (const line of raw.split("\n")) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    const text = line.replace(/\[[^\]]+\]/g, "").trim();
    if (!text) continue;
    if (!stamps.length) rows.push({ text, t: null });
    for (const [, m, s] of stamps)
      rows.push({
        text,
        t: Math.max(0, Number(m) * 60 + Number(s.replace(":", ".")) + offset),
      });
  }
  if (rows.every((x) => x.t !== null)) rows.sort((a, b) => a.t! - b.t!);
  return rows;
}
export function activeLine(lines: Line[], pos: number) {
  let n = -1;
  for (const [i, row] of lines.entries())
    if (row.t !== null && row.t <= pos) n = i;
  return n >= 0 && lines[n].end !== undefined && pos >= lines[n].end! ? -1 : n;
}
export function mark(lines: Line[], i: number, t: number) {
  const before =
    lines
      .slice(0, i)
      .reverse()
      .find((x) => x.t !== null)?.t ?? -1;
  const after = lines.slice(i + 1).find((x) => x.t !== null)?.t ?? Infinity;
  t = Math.round(t * 1000) / 1000;
  if (!Number.isFinite(t) || t < 0 || t <= before || t >= after)
    throw Error("请把播放位置移到相邻两句之间");
  return lines.map((row, j) => (j === i ? { text: row.text, t } : row));
}
export function rules(s: Settings, t: Track, list?: List) {
  const order = [
    { name: "单曲", value: t.rule },
    { name: "来源 · " + t.source, value: s.sources[t.source] ?? {} },
    { name: "全局", value: s.global },
  ];
  if (list)
    order.splice(list.position, 0, {
      name: "歌单 · " + list.name,
      value: list.rule,
    });
  const value = { ...defaults.global };
  for (const o of [...order].reverse()) Object.assign(value, o.value);
  const why = (key: keyof Rule) =>
    order.find((o) => o.value[key])?.name ?? "默认";
  return { value, why, order };
}
// Only normalize known Bilibili links. Leave titles and unrecognized input intact.
export function normalizeLinks(input: string) {
  return input
    .split(/\r?\n/)
    .map((raw) => {
      const line = raw.trim(),
        match = line.match(/^(\S+)(.*)$/);
      if (!match) return line;
      try {
        const url = new URL(match[1].replace(/&amp;|\\&/g, "&"));
        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.port
        )
          return line;
        const folder = url.pathname.match(/^\/(\d+)(?:\/favlist)?\/?$/);
        const fid = url.searchParams.getAll("fid");
        if (
          url.hostname === "space.bilibili.com" &&
          folder &&
          fid.length === 1 &&
          /^\d+$/.test(fid[0])
        ) {
          return (
            "https://space.bilibili.com/" +
            folder[1] +
            "/favlist?fid=" +
            fid[0] +
            match[2]
          );
        }
        const bv = url.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})\/?$/)?.[1];
        if (
          ["www.bilibili.com", "bilibili.com", "m.bilibili.com"].includes(
            url.hostname,
          ) &&
          bv
        ) {
          const p = url.searchParams.get("p");
          return (
            "https://www.bilibili.com/video/" +
            bv +
            (p && /^[1-9]\d*$/.test(p) ? "?p=" + p : "") +
            match[2]
          );
        }
      } catch {
        /* A bare BV number is also valid. */
      }
      return line;
    })
    .join("\n");
}
export function route(
  r: Rule,
  media: Asset[],
  bvid: string | undefined,
  online: boolean,
) {
  const local =
    media.find((a) => (r.video === "video" ? a.video : a.audio && !a.video)) ??
    media.find((a) => a.audio) ??
    media[0];
  if (!online && bvid && r.offline !== "local")
    return { reason: "当前离线", skip: r.offline === "skip" };
  if (!online && r.channel === "onlyOnline" && bvid && r.offline === "local")
    return local ? { asset: local } : { reason: "已离线且没有本地资源" };
  if (
    online &&
    bvid &&
    (r.channel === "online" ||
      r.channel === "onlyOnline" ||
      ((!local || (r.video === "video" && !local.video && local.cached)) &&
        r.channel !== "onlyLocal"))
  )
    return { web: bvid };
  if (local && (r.channel !== "onlyOnline" || !online)) return { asset: local };
  return {
    reason: online ? "没有符合播放规则的资源" : "已离线且没有可用的本地资源",
  };
}
export function review(t: Track) {
  return !(t.title && t.artist) || (!!t.bvid && t.title === t.bvid);
}
export function mergeAI(
  t: Track,
  patch: Partial<Metadata> & { evidence?: string },
) {
  if (t.locked || !patch.evidence) return t;
  const next = { ...t, evidence: patch.evidence };
  for (const k of ["title", "artist", "author", "album"] as const)
    if (patch[k] && (!t[k] || (k === "title" && t.title === t.original)))
      next[k] = patch[k]!;
  return next;
}
export type Imported = {
  title: string;
  original: string;
  asset?: Asset;
  project?: ProjectRef;
  album: string;
  author: string;
  artist: string;
  subtitles: { text: string; name: string }[];
};
export type WebItem = {
  skip?: Cut & { duration: number };
  caption?: Lyric;
  title: string;
  bvid: string;
  description?: string;
  owner?: string;
  ownerId?: number;
};
export function newTrack(source: Track["source"]): Track {
  const id = uid();
  return {
    id,
    song: id,
    version: "原版",
    title: "",
    original: "",
    artist: "",
    album: "",
    author: "",
    rule: {},
    source,
    media: [],
    lyrics: [],
  };
}
export function fileTrack(f: Imported, demo = false) {
  const t = newTrack(f.project ? "工程" : "本地");
  if (f.project) {
    t.project = f.project;
    t.version = f.project.app;
  }
  t.media = f.asset ? [f.asset] : [];
  t.title = f.title;
  t.original = f.original;
  t.artist = f.artist;
  t.album = f.album;
  t.author = f.author;
  t.lyrics = f.subtitles
    .map((s) => ({ name: s.name, lines: parseLyrics(s.text) }))
    .filter((x) => x.lines.length);
  if (demo) {
    t.artist = "Fermata";
    t.album = "示例旋律";
    t.lyrics = [
      {
        name: "中文",
        lines: [
          "潮水刚刚退去",
          "你寄的信还在路上",
          "灯塔在雾中眨眼",
          "我把回音装进口袋",
          "等下一班浪靠岸",
        ].map((text, i) => ({ t: 4 * i, text })),
      },
    ];
  }
  return t;
}
export function webTrack(item: WebItem): Track {
  const t = newTrack("B 站");
  t.bvid = item.bvid;
  t.original = t.title = item.title || item.bvid;
  t.description = item.description;
  t.owner = item.owner;
  t.ownerId = item.ownerId;
  return t;
}
export function addUnique(existing: Track[], extra: Track[]) {
  const seen = new Set(
    existing.flatMap((t) => [
      ...t.media.map((a) => a.path.toLowerCase()),
      t.bvid || t.direct || t.project?.path.toLowerCase() || "",
    ]),
  );
  return extra.filter((t) => {
    const id =
      t.bvid ||
      t.direct ||
      t.project?.path.toLowerCase() ||
      t.media[0]?.path.toLowerCase();
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

// Library objects are immutable. Diff against the last committed snapshot, including
// edits made during an in-flight save. Transmit order only when membership changes.
export function changes(previous: Library, current: Library) {
  function diff<T extends { id: string }>(before: T[], after: T[]) {
    if (before === after)
      return { rows: [] as T[], removed: [] as string[], order: undefined };
    const old = new Map(before.map((x) => [x.id, x]));
    let reorder = before.length !== after.length;
    const rows = after.filter((row, i) => {
      const changed = old.get(row.id) !== row;
      old.delete(row.id);
      if (before[i]?.id !== row.id) reorder = true;
      return changed;
    });
    return {
      rows,
      removed: [...old.keys()],
      order: reorder ? after.map((x) => x.id) : undefined,
    };
  }
  const t = diff(previous.tracks, current.tracks),
    l = diff(previous.lists, current.lists);
  return {
    listening: diff(previous.listening ?? [], current.listening ?? []).rows,
    tracks: t.rows,
    lists: l.rows,
    settings: current.settings,
    removedTracks: t.removed,
    removedLists: l.removed,
    trackOrder: t.order,
    listOrder: l.order,
  };
}
