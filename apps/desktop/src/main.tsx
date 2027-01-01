import { useEffect, useState, useRef, useMemo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { emitTo, listen } from "@tauri-apps/api/event";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Pin,
  PinOff,
  Aperture,
  Palette,
  Scissors,
  ChartColumn,
  ListStart,
  ListEnd,
  HardDrive,
  AudioLines,
  Disc3,
  ChevronUp,
  ChevronDown,
  Plus,
  FileMusic,
  FolderOpen,
  LibraryBig,
  Music2,
  Languages,
  Play,
  Pause,
  Settings2,
  SlidersHorizontal,
  MonitorPlay,
  MonitorUp,
  SkipForward,
  SkipBack,
  Shuffle,
  Repeat1,
  ListMusic,
  Volume2,
  VolumeX,
  Sun,
  Moon,
  X,
  Sparkles,
  Search,
  Inbox,
  FolderPlus,
  FilePenLine,
  Link2,
  ArrowLeft,
  Radio,
  Check,
  CloudOff,
  ExternalLink,
  Headphones,
} from "lucide-react";
import {
  lyricPair,
  addLyrics,
  type Asset,
  type Lyric,
  addUnique,
  fileTrack,
  fmt,
  mergeAI,
  normalizeLinks,
  review,
  route,
  rules,
  uid,
  webTrack,
  newTrack,
  type Queue,
  type Track,
  type List,
  type Imported,
  type WebItem,
  type Settings,
  type Profile,
  type Metadata,
} from "./model";
import { useLibrary, idle, control, changeSource } from "./native";
import { Profiles, Details, Policies } from "./Settings";
import { TrackList } from "./TrackList";
import { Resources, subtitles } from "./Resources";
import { Lyrics } from "./Lyrics";
import { cover } from "./cover";
import { QueuePanel, modes } from "./QueuePanel";
import { Insights, CacheShelf } from "./Insights";
import { Clip } from "./Clip";
import {
  ListenMeter,
  accumulate,
  advance,
  enqueue,
  repeatsCurrent,
  skipAt,
} from "./session";
import "./styles.css";
import "./session.css";
import "./appearance.css";
import {
  base,
  captionStyle,
  colors,
  keys,
  resolveLook,
  shortcuts,
  type Look,
  type Action,
} from "./appearance";
import "./integrations.css";
import { batches } from "./recipes";
import { Backdrop } from "./Backdrop";
import { Studio } from "./Studio";
import { Wheel, type WheelCommand } from "./Wheel";
import { normalizeCuts } from "./session";
import type { Cut, Daily } from "./model";
const titles = {
  style: "外观与联动",
  queue: "播放队列",
  stats: "收听统计",
  shelf: "离线缓存",
  direct: "导入音频直链",
  resources: "音频缓存与字幕",
  import: "导入音乐",
  create: "新建歌单",
  edit: "歌曲资料",
  rules: "播放规则",
  ai: "AI 整理",
  collect: "收藏到歌单",
};
type Modal = keyof typeof titles;

function Icon({
  text,
  children,
  act,
  off = false,
}: {
  text: string;
  children: ReactNode;
  act: () => void;
  off?: boolean;
}) {
  return (
    <button
      type="button"
      className="icon"
      disabled={off}
      title={text}
      aria-label={text}
      onClick={act}
    >
      {children}
    </button>
  );
}
function Logo() {
  return (
    <div className="brand">
      <svg width="34" height="27" viewBox="0 0 32 24">
        <path
          d="M2 19a14 14 0 0 1 28 0C25 3 7 3 2 19Z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <circle cx="16" cy="17" r="4.4" fill="var(--hot)" />
      </svg>
      Fermata
    </div>
  );
}
function Float() {
  const [{ line, sub, look }, set] = useState({
    line: "Fermata",
    sub: "",
    look: base,
  });
  useEffect(() => {
    const f = listen<{ line: string; sub: string; look: Look }>(
      "current-lyric",
      (e) => set(e.payload),
    );
    return () => {
      f.then((stop) => stop());
    };
  }, []);
  return (
    <div className="floating" style={captionStyle(look)} data-tauri-drag-region>
      <span data-tauri-drag-region>
        {line}
        {sub && (
          <small
            style={{ color: look.subtitle, fontSize: "0.74em" }}
            data-tauri-drag-region
          >
            {sub}
          </small>
        )}
      </span>
      <Icon text="关闭" act={() => getCurrentWindow().close()}>
        <X />
      </Icon>
    </div>
  );
}
function Video({ active }: { active: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const place = () => {
      const rect = ref.current?.getBoundingClientRect();
      const a =
        rect && active
          ? [rect.left, rect.top, rect.width, rect.height].map((n) =>
              Math.round(n * devicePixelRatio),
            )
          : [0, 0, 0, 0];
      control("rect", 0, a).catch(() => {});
    };
    const observer = new ResizeObserver(place);
    observer.observe(ref.current!);
    place();
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      control("rect", 0, [0, 0, 0, 0]).catch(() => {});
    };
  }, [active]);
  return <div ref={ref} className="video" />;
}
function App() {
  const lib = useLibrary(),
    { data, update, current } = lib,
    { tracks, settings: s, lists } = data;
  const [loc, go] = useState("all"),
    [view, show] = useState<"list" | "now" | "editor" | "clip">("list");
  const [search, query] = useState(""),
    [modal, open] = useState<Modal>(),
    [focus, select] = useState(""),
    [msg, message] = useState(""),
    [busy, work] = useState(""),
    [links, urls] = useState("");
  const q: Queue = s.queue ?? { ids: [], context: "", selected: "" };
  const playing = q.selected,
    context = q.context;
  const meter = useRef<ListenMeter | null>(null);
  if (!meter.current)
    meter.current = new ListenMeter((delta) =>
      update((l) => accumulate(l, delta)),
    );
  lib.beforeClose.current = () => meter.current?.flush();
  const [epoch, setEpoch] = useState(0),
    [path, setPath] = useState(""),
    [video, display] = useState(false),
    [art, image] = useState(""),
    [pos, tick] = useState(idle);
  const [online, net] = useState(navigator.onLine);
  const seeking = useRef(0),
    pendingSeek = useRef(0),
    timer = useRef(0),
    serial = useRef(0),
    finished = useRef(false);
  const list = lists.find((l) => l.id === loc);
  const track = tracks.find((t) => t.id === playing),
    target = tracks.find((t) => t.id === focus) ?? track;
  const pending = useMemo(() => tracks.filter(review).length, [tracks]);
  const visible = useMemo(() => {
    const map = new Map(tracks.map((t) => [t.id, t]));
    const rows = list
      ? list.ids.map((id) => map.get(id)!).filter(Boolean)
      : tracks.filter((t) =>
          loc === "pending"
            ? review(t)
            : loc === "video"
              ? t.media.some((a) => a.video) || t.bvid
              : true,
        );
    const q = search.trim().toLowerCase();
    return q
      ? rows.filter((t) =>
          [t.title, t.artist, t.album, t.author, t.bvid, t.original]
            .join(" ")
            .toLowerCase()
            .includes(q),
        )
      : rows;
  }, [tracks, list, loc, search]);
  const name =
    list?.name ??
    (loc === "pending"
      ? "待整理"
      : loc === "video"
        ? "视频与原站"
        : "全部音乐");
  const aiRows = useMemo(
    () => tracks.filter((t) => review(t) && !t.locked),
    [tracks],
  );
  const loading = useRef("");
  const lastPlay = useRef({ id: "", at: 0 });
  const lastFloat = useRef(-Infinity);
  const [opening, setOpening] = useState(false);
  const isWeb = path.startsWith("bili:"),
    streamed = path.startsWith("audio:");
  const [progress, report] = useState<Record<string, number>>({});
  const [readCC, setReadCC] = useState(true);
  const requesting = useRef(new Set<string>());
  useEffect(() => {
    const off = listen<{ bvid: string; percent: number }>(
      "audio-progress",
      ({ payload: p }) =>
        report((prev) =>
          p.bvid in prev ? { ...prev, [p.bvid]: p.percent } : prev,
        ),
    );
    return () => {
      void off.then((fn) => fn());
    };
  }, []);
  function patchTrack(id: string, patch: (track: Track) => Track) {
    update((l) => ({
      ...l,
      tracks: l.tracks.map((t) => (t.id === id ? patch(t) : t)),
    }));
  }
  function attach(id: string, items: Lyric[]) {
    patchTrack(id, (t) => ({
      ...t,
      autoCC: false,
      lyrics: addLyrics(t.lyrics, items),
    }));
  }
  async function firstCC(t: Track) {
    if (
      !t.bvid ||
      !t.autoCC ||
      !navigator.onLine ||
      requesting.current.has(t.id)
    )
      return;
    requesting.current.add(t.id);
    try {
      const result = await subtitles(t.bvid, ["*"]);
      if (current.current.tracks.find((x) => x.id === t.id)?.autoCC)
        attach(t.id, result.lyrics);
    } catch {
      /* Retry on the next play if the public endpoint is offline. */
    } finally {
      requesting.current.delete(t.id);
    }
  }
  async function cacheTrack(t: Track, remove: boolean) {
    const bvid = t.bvid || t.id;
    if (progress[bvid] != null) return;
    report((p) => ({ ...p, [bvid]: 0 }));
    try {
      if (remove && t.media.some((a) => a.cached && a.path === path)) stop();
      const asset = await invoke<Asset | null>("audio_cache", {
        bvid,
        remove,
        local: t.media.find((a) => !a.cached && a.audio)?.path,
        url: t.direct,
      });
      patchTrack(t.id, (latest) => ({
        ...latest,
        media: [
          ...(asset ? [asset] : []),
          ...latest.media.filter((x) => !x.cached && x.path !== asset?.path),
        ],
      }));
      await lib.flush();
    } finally {
      report((prev) => {
        const next = { ...prev };
        delete next[bvid];
        return next;
      });
    }
  }
  function importDirect(raw: string, title: string) {
    try {
      const u = new URL(raw.trim());
      if (
        u.protocol !== "https:" ||
        u.username ||
        u.password ||
        u.search ||
        u.port ||
        u.hash ||
        raw.length > 2048
      )
        throw Error("请使用不带账号和查询参数的公开 HTTPS 直链");
      const t = newTrack("音频直链");
      t.direct = u.href;
      t.title = t.original =
        title.trim() ||
        decodeURIComponent(u.pathname.split("/").pop() || u.hostname);
      if (ingest([t]).length) pop("resources", t.id);
      else notify("已在音乐库中");
    } catch (e) {
      error(e);
    }
  }
  const error = (e: unknown) => notify(String(e));
  function notify(text: string) {
    message(text);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => message(""),
      text.length > 22 ? 6000 : 2200,
    );
  }
  function set(patch: Partial<Settings>) {
    update((l) => ({ ...l, settings: { ...l.settings, ...patch } }));
  }
  function save(t: Track) {
    update((l) => ({
      ...l,
      tracks: l.tracks.map((x) => (x.id === t.id ? t : x)),
    }));
  }
  function setList(a: List) {
    update((l) => ({
      ...l,
      lists: l.lists.map((x) => (x.id === a.id ? a : x)),
    }));
  }
  function pop(k: Modal, id = "") {
    message("");
    select(id);
    open(k);
  }
  function browse(next: string) {
    go(next);
    query("");
    show("list");
  }
  function remove(t: Track) {
    if (progress[t.bvid || t.id] != null) {
      notify("缓存操作进行中，请稍后再移除");
      return;
    }
    if (t.media.some((a) => a.cached)) {
      pop("resources", t.id);
      notify("请先清除本首的离线缓存，再移出音乐库。原始媒体保留。");
      return;
    }
    if (playing === t.id) {
      stop();
      show("list");
    }
    if (q.ids.includes(t.id))
      set({
        queue: {
          ...q,
          ids: q.ids.filter((id) => id !== t.id),
          selected: playing === t.id ? "" : playing,
          next: undefined,
          remaining: undefined,
          history: undefined,
        },
      });
    update((l) => ({
      ...l,
      tracks: l.tracks.filter((x) => x.id !== t.id),
      lists: l.lists.map((a) => ({
        ...a,
        ids: a.ids.filter((i) => i !== t.id),
      })),
    }));
    open(undefined);
  }
  function toggleList(a: List, t: Track) {
    setList({
      ...a,
      ids: a.ids.includes(t.id)
        ? a.ids.filter((id) => id !== t.id)
        : [...a.ids, t.id],
    });
  }
  function move(t: Track, offset: number) {
    if (!list) return;
    const ids = list.ids.slice(),
      i = ids.indexOf(t.id);
    if (i + offset < 0 || i + offset >= ids.length) return;
    ids.splice(i, 1);
    ids.splice(i + offset, 0, t.id);
    setList({ ...list, ids });
  }
  function ingest(rows: Track[], errs: string[] = []) {
    const added = addUnique(current.current.tracks, rows);
    if (added.length) {
      update((l) => ({
        ...l,
        tracks: [...added, ...l.tracks],
        lists: l.lists.map((a) =>
          a.id === loc
            ? { ...a, ids: [...a.ids, ...added.map((x) => x.id)] }
            : a,
        ),
      }));
      browse(list?.id ?? "all");
      open(undefined);
      urls("");
    }
    notify(
      "已导入 " +
        added.length +
        " 首" +
        (rows.length > added.length
          ? "，重复 " + (rows.length - added.length) + " 首"
          : "") +
        (errs.length ? "，失败 " + errs.length + " 项 · " + errs[0] : ""),
    );
    return added;
  }
  async function local(kind: string, paths: string[] = [], link?: Track) {
    if (busy || lib.status === "读取中") return;
    work("正在读取文件…");
    try {
      const { rows, errors } = await invoke<{
        rows: Imported[];
        errors: string[];
      }>("pick_media", { kind, paths });
      if (link) {
        const extra = rows.filter(
          (x) => x.asset && !link.media.some((a) => a.path === x.asset?.path),
        );
        if (!extra.length) {
          if (errors.length) notify(errors[0]);
          return;
        }
        save({
          ...link,
          media: [...extra.map((x) => x.asset!), ...link.media],
          lyrics: [
            ...link.lyrics,
            ...extra.flatMap((x) => fileTrack(x).lyrics),
          ],
        });
        open(undefined);
        notify(errors[0] || "新增本地资源 " + extra.length + " 个");
      } else if (
        rows.length ||
        errors.length ||
        kind === "folder" ||
        kind === "drop"
      ) {
        ingest(
          rows.map((x) => fileTrack(x, kind === "demo")),
          errors,
        );
      }
    } catch (e) {
      error(e);
    } finally {
      work("");
    }
  }
  const drop = useRef(local);
  drop.current = local;
  useEffect(() => {
    const sub = getCurrentWindow().onDragDropEvent((e) => {
      if (e.payload.type === "drop") void drop.current("drop", e.payload.paths);
    });
    const change = () => net(navigator.onLine);
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => {
      sub.then((stop) => stop());
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
    };
  }, []);
  async function web(inbox = false) {
    const cleaned = normalizeLinks(links);
    if (!inbox) urls(cleaned);
    work("正在读取链接…");
    try {
      const batch = inbox
        ? await invoke<{ items: WebItem[]; files: string[] }>("inbox", {
            ack: [],
          })
        : {
            items: await invoke<WebItem[]>("bilibili", { input: cleaned }),
            files: [],
          };
      if (!batch.items.length) throw Error("尚未收到扩展发送的视频");
      if (batch.items.some((item) => !/^BV[a-zA-Z0-9]{10}$/.test(item.bvid)))
        throw Error("清单中有无效编号");
      const supplied = new Map<string, Lyric[]>();
      const additions = new Map<string, Cut[]>();
      for (const item of batch.items) {
        if (inbox && item.skip) {
          const { start, end, duration } = item.skip;
          const known = current.current.tracks.find(
            (t) => t.bvid === item.bvid,
          );
          const prior = additions.get(item.bvid) ?? known?.cuts ?? [];
          additions.set(
            item.bvid,
            normalizeCuts([...prior, { start, end }], duration),
          );
        }
        const cc = item.caption;
        if (!cc) continue;
        if (
          !inbox ||
          !cc.ccId ||
          typeof cc.name !== "string" ||
          !Array.isArray(cc.lines) ||
          !cc.lines.length ||
          cc.lines.some(
            (l) =>
              typeof l.text !== "string" ||
              !Number.isFinite(l.t) ||
              l.t! < 0 ||
              !Number.isFinite(l.end) ||
              l.end! <= l.t!,
          )
        )
          throw Error("扩展字幕格式错误");
        supplied.set(item.bvid, addLyrics(supplied.get(item.bvid) ?? [], [cc]));
      }
      const rows = ingest(
        batch.items.map((item) => ({
          ...webTrack(item),
          autoCC: readCC && !supplied.has(item.bvid),
        })),
      );
      if (supplied.size) {
        update((l) => ({
          ...l,
          tracks: l.tracks.map((t) => {
            const items = t.bvid ? supplied.get(t.bvid) : undefined;
            return items
              ? { ...t, autoCC: false, lyrics: addLyrics(t.lyrics, items) }
              : t;
          }),
        }));
        notify("已合并扩展字幕，已有轨道与手动编辑保留");
        open(undefined);
      }
      if (additions.size) {
        update((l) => ({
          ...l,
          tracks: l.tracks.map((t) =>
            t.bvid && additions.has(t.bvid)
              ? { ...t, cuts: additions.get(t.bvid) }
              : t,
          ),
        }));
        open(undefined);
        notify("已合并扩展跳过区间，原文件和歌词保持不变");
      }
      if (rows.length === 1) void firstCC(rows[0]);
      if (rows.length && batch.items.some((t) => !t.title))
        notify("已保存原站链接，部分标题待读取或手动补全");
      if (inbox) {
        await lib.flush();
        // Acknowledge only IDs already committed on disk.
        const persisted = await invoke<{ tracks: Track[] }>("load_library");
        if (
          batch.items.every((i) =>
            persisted.tracks.some(
              (t) =>
                t.bvid === i.bvid &&
                (!i.skip ||
                  t.cuts?.some(
                    (c) =>
                      c.start <= i.skip!.start && c.end >= i.skip!.end - 0.005,
                  )) &&
                (!i.caption ||
                  t.lyrics.some((l) => l.ccId === i.caption?.ccId)),
            ),
          )
        )
          await invoke("inbox", { ack: batch.files });
      }
    } catch (e) {
      error(e);
    } finally {
      work("");
    }
  }
  async function analyze(
    profile: Profile,
    selected: string[],
    supplement: boolean,
  ) {
    const ids = new Set(selected);
    let missing = 0,
      done = 0;
    try {
      for (const extended of supplement ? [false, true] : [false]) {
        const pool = current.current.tracks.filter(
          (t) =>
            ids.has(t.id) && !t.locked && review(t) && (!extended || !!t.bvid),
        );
        let i = 0;
        for (const { recipe, rows: batch } of batches(
          s,
          pool,
          profile.size,
          extended,
        )) {
          work(
            (extended ? "补充资料 " : "分析标题 ") +
              (i + 1) +
              " / " +
              pool.length,
          );
          const res = await invoke<{
            result: ({ id: string; evidence: string } & Partial<Metadata>)[];
            unavailable: number;
          }>("analyze", {
            profile,
            recipe,
            extended,
            rows: batch.map(
              ({ id, bvid, original, description, owner, ownerId }) => ({
                ownerId,
                id,
                bvid,
                original,
                description,
                owner,
              }),
            ),
          });
          i += batch.length;
          missing += res.unavailable;
          update((l) => ({
            ...l,
            tracks: l.tracks.map((t) => {
              const patch = res.result.find((r) => r.id === t.id);
              if (!patch || t.locked) return t;
              const n = mergeAI(t, patch);
              if (!review(n) && review(t)) done++;
              return n;
            }),
          }));
        }
      }
      open(undefined);
      notify(
        "已补齐 " +
          done +
          " 首，仍有疑问的歌曲保留在「待整理」" +
          (missing ? "，" + missing + " 项无补充资料" : ""),
      );
    } catch (e) {
      error(e);
    } finally {
      work("");
    }
  }
  function stop() {
    meter.current!.interrupt(true);
    ++seeking.current;
    ++serial.current;
    loading.current = "";
    setOpening(false);
    setPath("");
    display(false);
    tick(idle);
    control("stop").catch(error);
  }
  const active = !!path && !pos.paused && !pos.ended;
  async function play(
    t: Track,
    ctx = loc,
    ids = visible.map((x) => x.id),
    tried = 0,
    switching?: { video: boolean; at: number; paused: boolean },
  ): Promise<void> {
    const order = ids.includes(t.id) ? ids : [t.id];
    function remember() {
      const old = current.current.settings.queue;
      if (old?.ids === order && old.selected === t.id && old.context === ctx)
        return;
      set({
        queue: { ids: order, selected: t.id, context: ctx, loop: old?.loop },
      });
    }
    const a = current.current.lists.find((l) => l.id === ctx);
    const { value } = rules(current.current.settings, t, a);
    if (switching) value.video = switching.video ? "video" : "audio";
    const chosen = route(value, t.media, t.bvid, online);
    if (switching?.video && chosen.asset && !chosen.asset.video) {
      notify("没有可用的视频，请检查播放规则或网络");
      return;
    }
    if (chosen.skip && tried < order.length - 1) {
      const next = tracks.find(
        (x) => x.id === order[(order.indexOf(t.id) + 1) % order.length],
      );
      if (next) return play(next, ctx, order, tried + 1);
    }
    if (!chosen.asset && !chosen.web) {
      stop();
      remember();
      if (t.project && !t.media.length) {
        pop("edit", t.id);
        return;
      }
      if (t.direct && !t.media.length) {
        pop("resources", t.id);
        return;
      }
      notify(chosen.reason || "暂无播放资源");
      return;
    }
    const now = performance.now();
    if (
      (!switching && t.id === playing && isWeb && pos.idle && !pos.ended) ||
      loading.current === t.id ||
      (!switching &&
        !tried &&
        lastPlay.current.id === t.id &&
        now - lastPlay.current.at < 550)
    )
      return;
    lastPlay.current = { id: t.id, at: now };
    loading.current = t.id;
    setOpening(true);
    const id = ++serial.current;
    meter.current!.interrupt(!switching);
    ++seeking.current;
    const initial = switching?.at ?? 0;
    const start = skipAt(t, initial, chosen.asset?.duration ?? 0) ?? initial,
      paused = switching?.paused ?? false;
    const asset = chosen.asset,
      bv = chosen.web,
      vid = asset
        ? asset.video && (!asset.audio || value.video === "video")
        : value.video === "video";
    try {
      finished.current = true;
      remember();
      setPath("");
      tick(idle);
      display(false);
      if (t.autoCC) void firstCC(t);
      await changeSource(vid ? bv : undefined, s.volume, start, paused);
      if (id !== serial.current) return;
      if (asset || !vid) {
        await control("volume", s.volume);
        if (id !== serial.current) return;
        if (asset) {
          await invoke("play_file", {
            path: asset.path,
            video: vid,
            at: start,
            paused,
          });
        } else {
          await control("stop");
          if (id !== serial.current) return;
          const ticket = await invoke<number>("prepare_audio", { bvid: bv });
          if (id !== serial.current) return;
          await invoke("start_audio", { ticket, at: start, paused });
        }
        if (id !== serial.current) return;
      }
      setEpoch(id);
      setPath(asset?.path ?? (vid ? "bili:" : "audio:") + bv);
      display(vid);
      tick({
        ...idle,
        duration: asset?.duration ?? 0,
        idle: !!bv,
        time: start,
        paused: !!bv || paused,
      });
      if (vid && view !== "editor" && view !== "clip") show("now");
      setTimeout(() => {
        if (id === serial.current) finished.current = false;
      }, 160);
    } catch (e) {
      if (id !== serial.current) return;
      if (!asset) {
        if (
          !vid &&
          value.channel === "online" &&
          t.media.some((a) => a.audio)
        ) {
          loading.current = "";
          notify("原站独立音轨暂不可用，改播本地音频");
          return play(
            { ...t, rule: { ...t.rule, channel: "onlyLocal" } },
            ctx,
            order,
            tried + 1,
            switching,
          );
        }
        stop();
        error(e);
        return;
      }
      const rest = t.media.filter((a) => a.path !== asset.path);
      if (rest.length || (online && t.bvid && value.channel === "local")) {
        notify("本地文件不可用，正在尝试其他资源");
        loading.current = "";
        return play({ ...t, media: rest }, ctx, order, tried + 1, switching);
      }
      stop();
      error(e);
    } finally {
      if (id === serial.current) {
        loading.current = "";
        setOpening(false);
      }
    }
  }
  function startQueue(next: Queue, close = true) {
    const t = current.current.tracks.find((t) => t.id === next.selected);
    if (!t) return;
    if (close) open(undefined);
    if (loading.current === t.id) return;
    set({ queue: next });
    lastPlay.current = { id: "", at: 0 };
    void play(t, next.context, next.ids);
  }
  function step(delta: number, auto = false) {
    const { queue, mode } = current.current.settings;
    if (!queue) return;
    const next = advance(queue, mode, delta, auto);
    if (next) startQueue(next, false);
  }
  function playNext(t: Track) {
    if (t.id === playing) return;
    set({
      queue: enqueue(
        { ...q, context: q.ids.length ? context : loc },
        [t.id],
        true,
      ),
    });
    notify(playing ? "已设为下一首" : "已加入播放队列");
  }
  const nextRef = useRef(step);
  nextRef.current = step;
  // Let mpv loop the open file even when Windows throttles a hidden webview.
  // Edited tracks still need the original time line for skips at either end.
  const nativeRepeat =
    repeatsCurrent(s.mode, s.queue) &&
    (!track?.cuts?.length || !!track.bypassCuts);
  useEffect(() => {
    if (!path || isWeb) return;
    const generation = serial.current;
    invoke("control", {
      op: "repeat",
      value: Number(nativeRepeat),
      expected: path,
    }).catch((e) => {
      if (generation === serial.current) error(e);
    });
  }, [path, epoch, nativeRepeat]);
  useEffect(() => {
    if (!path) return;
    let checking = false,
      closed = false;
    let start = performance.now();
    const generation = serial.current;
    let lastTime = 0,
      lastSeek = seeking.current,
      rewindAt = 0;
    async function finish(t: Track, duration: number, sequence: number) {
      meter.current!.interrupt(true);
      const { mode, queue } = current.current.settings;
      if (!isWeb && repeatsCurrent(mode, queue) && !rewindAt) {
        // Tail cuts and late mode changes can still reach EOF. Rewind the
        // existing source first, without resolving another signed audio URL.
        const at = skipAt(t, 0, duration) ?? 0;
        try {
          await invoke("control", { op: "restart", value: at, expected: path });
          rewindAt = performance.now();
          lastTime = at;
          return;
        } catch {
          // An expired or non-seekable source needs the ordinary load path.
        }
      }
      if (
        closed ||
        generation !== serial.current ||
        sequence !== seeking.current
      )
        return;
      finished.current = true;
      nextRef.current(1, true);
    }
    const id = setInterval(
      async () => {
        if (
          checking ||
          closed ||
          finished.current ||
          (pendingSeek.current && pendingSeek.current === seeking.current)
        )
          return;
        checking = true;
        try {
          const sequence = seeking.current;
          const snapshot = await control("status");
          if (
            closed ||
            finished.current ||
            generation !== serial.current ||
            sequence !== seeking.current
          )
            return;
          const library = current.current,
            nowTrack = library.tracks.find((t) => t.id === playing);
          if (!nowTrack) return;
          if (sequence !== lastSeek) {
            lastSeek = sequence;
            lastTime = rewindAt = 0;
          }
          if (rewindAt && (snapshot.ended || snapshot.idle)) {
            if (performance.now() - rewindAt < 1500) return;
            await finish(nowTrack, snapshot.duration, sequence);
            return;
          }
          if (!snapshot.idle && !snapshot.ended) {
            rewindAt = 0;
            if (
              snapshot.time + 0.25 < lastTime &&
              !isWeb &&
              repeatsCurrent(library.settings.mode, library.settings.queue)
            )
              meter.current!.interrupt(true);
            lastTime = snapshot.time;
          }
          meter.current!.sample(playing, snapshot);
          if (!snapshot.idle && !snapshot.paused && !snapshot.ended) {
            const until = skipAt(nowTrack, snapshot.time, snapshot.duration);
            if (until != null) {
              meter.current!.interrupt();
              if (snapshot.duration && until >= snapshot.duration - 0.005) {
                await control("pause", 1);
                if (
                  closed ||
                  generation !== serial.current ||
                  sequence !== seeking.current
                )
                  return;
                tick({
                  ...snapshot,
                  time: snapshot.duration,
                  paused: true,
                  ended: true,
                });
                await finish(nowTrack, snapshot.duration, sequence);
              } else {
                await control("seek", until);
                if (
                  !closed &&
                  generation === serial.current &&
                  sequence === seeking.current
                )
                  tick({ ...snapshot, time: until });
              }
              return;
            }
          }
          tick(snapshot);
          if (!snapshot.idle) start = performance.now();
          if (snapshot.ended) {
            await finish(nowTrack, snapshot.duration, sequence);
          } else if (
            snapshot.idle &&
            performance.now() - start > (isWeb || streamed ? 18000 : 2000)
          ) {
            stop();
            notify(
              isWeb
                ? "原站播放超时，可重试或在歌曲页手动打开原站"
                : streamed
                  ? "独立音轨不可用，未加载视频。可重试或手动切换视频模式。"
                  : "无法解码该文件，请重新关联媒体",
            );
          }
        } catch (e) {
          if (!closed && !finished.current) {
            stop();
            error(e);
            clearInterval(id);
          }
        } finally {
          checking = false;
        }
      },
      track?.cuts?.length && !track.bypassCuts
        ? isWeb
          ? 75
          : 45
        : isWeb
          ? 260
          : 145,
    );
    return () => {
      closed = true;
      clearInterval(id);
    };
  }, [path, playing, epoch, !!track?.cuts?.length, track?.bypassCuts]);
  function toggle() {
    if (loading.current || (isWeb && pos.idle)) return;
    if (!track) {
      if (q.ids.length) startQueue({ ...q, selected: q.ids[0] });
      else if (visible[0]) void play(visible[0]);
      return;
    }
    if (!path || pos.ended) {
      lastPlay.current = { id: "", at: 0 };
      void play(track, context, q.ids);
      return;
    }
    meter.current!.interrupt();
    const seq = ++seeking.current;
    control("pause", active ? 1 : 0)
      .then((v) => {
        if (seq === seeking.current) tick(v);
      })
      .catch(error);
  }
  function seek(t: number, resume = false) {
    if (!path) return;
    finished.current = false;
    meter.current!.interrupt();
    const seq = ++seeking.current;
    pendingSeek.current = seq;
    tick((v) => ({ ...v, time: t, ended: false }));
    control("seek", t)
      .then(async (v) => {
        if (seq !== seeking.current) return;
        // Wait for the new position before starting a splice preview.
        const status = resume ? await control("pause", 0) : v;
        if (seq === seeking.current) tick({ ...status, time: t, ended: false });
      })
      .catch((e) => {
        if (seq === seeking.current) error(e);
      })
      .finally(() => {
        if (pendingSeek.current === seq) pendingSeek.current = 0;
      });
  }
  function switchVideo() {
    if (
      track &&
      ((track.bvid &&
        (!path ||
          isWeb ||
          streamed ||
          asset?.cached ||
          (!asset?.video && online))) ||
        (!asset?.video && track.media.some((a) => a.video)))
    ) {
      void play(track, context, q.ids, 0, {
        video: !video,
        at: pos.ended ? 0 : pos.time,
        paused: !!path && pos.paused && !pos.ended && !pos.idle,
      });
      return;
    }
    if (!path) return;
    const next = !video;
    control("video", next ? 1 : 0)
      .then(() => {
        display(next);
        if (next) show("now");
      })
      .catch(error);
  }
  const asset = track?.media.find((x) => x.path === path);
  useEffect(() => {
    let alive = true;
    image("");
    if (asset?.cover || asset?.video)
      invoke<string>("artwork", { path })
        .then((src) => {
          if (alive) image(src);
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [path]);
  const rows = track?.lyrics[0]?.lines ?? [];
  const { index: n, line, sub } = lyricPair(track?.lyrics ?? [], pos.time);
  const currentList = lists.find((a) => a.id === context);
  const scopeList = view === "list" ? list : currentList;
  const scopeIds = keys(scopeList?.id, view === "list" ? undefined : track?.id);
  const look = resolveLook(s, scopeIds);
  const playingLook = useMemo(
    () => resolveLook(s, keys(context, playing)),
    [context, playing, s.looks, s.dark],
  );
  const paint = colors(look);
  const [browserTime, webTime] = useState<Daily[]>([]);
  useEffect(() => {
    if (modal !== "stats") return;
    let current = true;
    function read() {
      invoke<Daily[]>("browser_stats")
        .then((rows) => {
          if (current) webTime(rows);
        })
        .catch(error);
    }
    read();
    const timer = window.setInterval(read, 4500);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [modal]);
  useEffect(() => {
    if (s.pinned == null) return;
    let alive = true;
    invoke("window_action", { action: "pin", enabled: s.pinned }).catch((e) => {
      if (alive) {
        set({ pinned: undefined });
        error(e);
      }
    });
    return () => {
      alive = false;
    };
  }, [s.pinned]);
  function toggleTone() {
    const k =
      [...scopeIds].reverse().find((k) => s.looks?.[k]?.theme) ?? "global";
    const theme = paint.dark ? "paper" : "pine";
    set({
      ...(k === "global" ? { dark: !paint.dark } : {}),
      looks: {
        ...s.looks,
        [k]: { ...s.looks?.[k], theme, accent: "", ink: "", paper: "" },
      },
    });
  }
  const text = line || (!sub ? track?.title || "Fermata" : "");
  useEffect(() => {
    const send = () =>
      emitTo("lyrics", "current-lyric", {
        line: text,
        sub,
        look: { ...playingLook, file: "" },
      }).catch(() => {});
    void send();
    const id = setInterval(send, 1100);
    return () => clearInterval(id);
  }, [text, sub, playingLook]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        modal ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (
        e.code === "Space" &&
        !e.repeat &&
        !(e.target instanceof HTMLButtonElement)
      ) {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const shown = tracks.length > 0;
  const mode = () =>
    set({
      mode:
        s.mode === "order"
          ? "random"
          : s.mode === "random"
            ? "one"
            : s.mode === "one"
              ? "stop"
              : "order",
    });
  const nav = (id: string, title: string, icon: ReactNode, count: number) => (
    <button
      key={id}
      className={"nav " + (loc === id && view === "list" ? "selected" : "")}
      onClick={() => browse(id)}
    >
      {icon}
      <span className="truncate">{title}</span>
      <small>{count}</small>
    </button>
  );
  const toggleWheel = () =>
    invoke("window_action", { action: "wheel" }).catch(error);
  const wheelRef = useRef<(a: WheelCommand) => void>(() => {});
  wheelRef.current = ({ op, id }) => {
    if (op === "toggle") toggle();
    if (op === "next") step(1);
    if (op === "back") step(-1);
    if (op === "mode") mode();
    if (op === "float") void invoke("floating").catch(error);
    if (op === "playlist" && id) {
      const ids =
        id === "all"
          ? tracks.map((t) => t.id)
          : lists.find((a) => a.id === id)?.ids;
      if (ids?.length)
        startQueue({ ids, selected: ids[0], context: id, loop: q.loop }, false);
    }
  };
  const broadcast = useRef<() => void>(() => {});
  broadcast.current = () => {
    void emitTo("wheel", "wheel-state", {
      title: track?.title || "Fermata",
      active,
      mode: s.mode,
      lists: lists
        .filter((l) => l.ids.length)
        .map(({ id, name }) => ({ id, name })),
      context,
      theme: playingLook.theme,
      accent: playingLook.accent,
    }).catch(() => {});
  };
  useEffect(() => {
    broadcast.current();
  }, [track?.title, active, s.mode, lists, context, playingLook]);
  useEffect(() => {
    const a = listen<WheelCommand>("wheel-command", (e) =>
        wheelRef.current(e.payload),
      ),
      b = listen("wheel-ready", () => broadcast.current());
    return () => {
      void a.then((f) => f());
      void b.then((f) => f());
    };
  }, []);
  function shortcut(a: Action) {
    if (!track) return;
    if (a.startsWith("list:")) {
      const l = lists.find((l) => l.id === a.slice(5));
      return l ? (
        <Icon key={a} text={"前往歌单 · " + l.name} act={() => browse(l.id)}>
          <ListMusic />
        </Icon>
      ) : null;
    }
    if (a === "original" && !track.bvid) return;
    const icons = {
      edit: FilePenLine,
      rules: SlidersHorizontal,
      collect: FolderPlus,
      resources: Headphones,
      original: ExternalLink,
      clip: Scissors,
      editor: Languages,
      queue: ListEnd,
      stats: ChartColumn,
      shelf: HardDrive,
      wheel: Aperture,
      float: MonitorUp,
      style: Palette,
    };
    const code = a as keyof typeof icons;
    const Glyph = icons[code];
    if (!Glyph) return;
    const act = () => {
      if (code === "original")
        void invoke("original", { bvid: track.bvid }).catch(error);
      else if (code === "wheel") void toggleWheel();
      else if (code === "float") void invoke("floating").catch(error);
      else if (code === "clip" || code === "editor") show(code);
      else {
        if (code === "stats") meter.current!.flush();
        pop(code, track.id);
      }
    };
    return (
      <Icon key={a} text={shortcuts[code]} act={act}>
        <Glyph />
      </Icon>
    );
  }
  const artSrc = art || cover();
  const dialog = (
    <Dialog.Root
      open={!!modal}
      onOpenChange={(on) => {
        if (!on) open(undefined);
      }}
    >
      {modal && (
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content
            aria-describedby={undefined}
            style={paint.style}
            className={
              "dialog " +
              (modal === "style"
                ? "styleDialog "
                : ["queue", "stats", "shelf"].includes(modal)
                  ? "sessionDialog "
                  : modal === "ai"
                    ? "aiDialog "
                    : modal === "resources"
                      ? "resourceDialog "
                      : "") +
              (paint.dark ? "dark" : "")
            }
          >
            <div className="flow heading">
              <Dialog.Title>{titles[modal]}</Dialog.Title>
              <div className="spacer" />
              <Dialog.Close asChild>
                <button className="icon" aria-label="关闭">
                  <X />
                </button>
              </Dialog.Close>
            </div>
            {modal === "style" && (
              <Studio
                settings={s}
                track={track}
                list={scopeList ?? currentList}
                lists={lists}
                art={artSrc}
                asset={asset}
                pos={pos}
                video={video}
                save={(patch) => {
                  set(patch);
                  open(undefined);
                  notify("已保存外观与联动设置");
                }}
              />
            )}
            {modal === "direct" && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  importDirect(String(f.get("url")), String(f.get("title")));
                }}
              >
                <label>
                  公开 HTTPS 音频文件地址
                  <input
                    type="url"
                    required
                    autoFocus
                    name="url"
                    maxLength={2048}
                    placeholder="https://example.org/audio.flac"
                  />
                </label>
                <label>
                  曲名（可留空）
                  <input name="title" maxLength={240} />
                </label>
                <small>
                  仅限你有权保存的音频。只保存不带参数的原始地址，支持
                  MP3、FLAC、WAV、M4A、OGG 和
                  AAC。加入后点击「缓存音频」即可离线播放。
                </small>
                <button className="primary">加入音乐库</button>
              </form>
            )}
            {modal === "queue" && (
              <QueuePanel
                q={q}
                tracks={tracks}
                visible={visible}
                context={loc}
                mode={s.mode}
                set={set}
                start={startQueue}
                saveList={(name, ids) => {
                  const id = uid();
                  update((l) => ({
                    ...l,
                    lists: [
                      ...l.lists,
                      { id, name, ids, rule: {}, position: 2 },
                    ],
                  }));
                  open(undefined);
                  browse(id);
                }}
              />
            )}
            {modal === "stats" && (
              <Insights
                rows={[...(data.listening ?? []), ...browserTime]}
                tracks={tracks}
                play={(t) => {
                  open(undefined);
                  void play(
                    t,
                    "all",
                    tracks.map((x) => x.id),
                  );
                }}
              />
            )}
            {modal === "shelf" && (
              <CacheShelf
                tracks={tracks}
                progress={progress}
                open={(t) => pop("resources", t.id)}
              />
            )}
            {modal === "import" && (
              <div className="stack">
                <div className="pair">
                  <button
                    disabled={!!busy}
                    className="ghost"
                    onClick={() => local("files")}
                  >
                    <FileMusic />
                    选择音视频
                  </button>
                  <button
                    disabled={!!busy}
                    className="ghost"
                    onClick={() => local("folder")}
                  >
                    <FolderOpen />
                    扫描文件夹
                  </button>
                </div>
                <button
                  className="ghost projectImport"
                  disabled={!!busy}
                  onClick={() => local("projects")}
                >
                  <SlidersHorizontal />
                  <span>
                    导入音乐工程
                    <small>
                      FLP · ALS · RPP · CPR · AUP3 等，自动匹配同名导出音频
                    </small>
                  </span>
                </button>
                <button
                  className="plain"
                  disabled={!!busy}
                  onClick={() => pop("direct")}
                >
                  <Link2 />
                  导入音频直链
                </button>
                <label>
                  B 站收藏夹、视频链接或 BV 号
                  <textarea
                    rows={5}
                    placeholder="每行一个视频链接，可在链接后加空格和标题"
                    value={links}
                    onBlur={(e) => urls(normalizeLinks(e.target.value))}
                    onChange={(e) => urls(e.target.value)}
                  />
                </label>
                <label className="flow">
                  <input
                    type="checkbox"
                    checked={readCC}
                    onChange={(e) => setReadCC(e.target.checked)}
                  />
                  自动导入可读 CC 字幕（前两轨）
                </label>
                <small>
                  自动清除分享参数。单条立即读取字幕，批量导入时在首次播放每首歌时读取。
                </small>
                <div className="flow">
                  <button
                    disabled={!!busy}
                    className="ghost"
                    onClick={() => web(true)}
                  >
                    <Inbox />
                    接收扩展清单
                  </button>
                  <div className="spacer" />
                  <button
                    className="primary"
                    disabled={!links.trim() || !!busy}
                    onClick={() => web()}
                  >
                    <Link2 />
                    导入链接
                  </button>
                </div>
                <button
                  disabled={!!busy}
                  className="plain"
                  onClick={() => local("demo")}
                >
                  添加 20 秒示例旋律《潮汐来信》
                </button>
                {busy && <div role="status">{busy}</div>}
              </div>
            )}
            {modal === "create" && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = String(
                    new FormData(e.currentTarget).get("name"),
                  ).trim();
                  if (!name) return;
                  const id = uid();
                  update((l) => ({
                    ...l,
                    lists: [
                      ...l.lists,
                      {
                        id,
                        name,
                        ids: focus ? [focus] : [],
                        rule: {},
                        position: 2,
                      },
                    ],
                  }));
                  open(undefined);
                  browse(id);
                }}
              >
                <input
                  name="name"
                  aria-label="歌单名称"
                  placeholder="歌单名称"
                  required
                  autoFocus
                  maxLength={60}
                />
                <button className="primary">创建{focus ? "并收藏" : ""}</button>
              </form>
            )}
            {target && modal === "collect" && (
              <div className="stack">
                <strong>{target.title}</strong>
                {lists.map((a) => (
                  <button
                    key={a.id}
                    className="ghost"
                    onClick={() => toggleList(a, target)}
                  >
                    <ListMusic />
                    {a.name}
                    <div className="spacer" />
                    {a.ids.includes(target.id) ? <Check /> : <Plus />}
                  </button>
                ))}
                <button
                  className="primary"
                  onClick={() => pop("create", target.id)}
                >
                  新建歌单并收藏
                </button>
              </div>
            )}
            {target && modal === "resources" && (
              <Resources
                key={target.id}
                track={target}
                percent={progress[target.bvid || target.id]}
                cache={(remove) => cacheTrack(target, remove)}
                attach={(items) => attach(target.id, items)}
                roles={(lyrics) =>
                  patchTrack(target.id, (t) => ({
                    ...t,
                    lyrics,
                    autoCC: false,
                  }))
                }
              />
            )}
            {target && modal === "edit" && (
              <Details
                track={target}
                save={(t) => {
                  save(t);
                  open(undefined);
                }}
                link={(draft) => local("files", [], draft)}
                remove={() => remove(target)}
              />
            )}
            {target && modal === "rules" && (
              <Policies
                track={target}
                list={
                  view === "list" ? list : lists.find((a) => a.id === context)
                }
                settings={s}
                set={set}
                save={save}
                setList={setList}
                notify={notify}
              />
            )}
            {modal === "ai" && (
              <Profiles
                settings={s}
                set={set}
                notify={notify}
                busy={busy}
                analyze={analyze}
                rows={aiRows}
                visible={visible}
              />
            )}
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  );

  return (
    <div className={"app " + (paint.dark ? "dark" : "")} style={paint.style}>
      <aside>
        <Logo />
        <div className="sideHead">音乐库</div>
        {nav("all", "全部音乐", <LibraryBig />, tracks.length)}
        {nav(
          "video",
          "视频与原站",
          <MonitorPlay />,
          tracks.filter((t) => t.media.some((a) => a.video) || t.bvid).length,
        )}
        {nav("pending", "待整理", <Inbox />, pending)}
        <div className="sideHead flow">
          我的歌单
          <div className="spacer" />
          <Icon text="新建歌单" act={() => pop("create")}>
            <Plus />
          </Icon>
        </div>
        <div className="scroll">
          {lists.map((l) => nav(l.id, l.name, <ListMusic />, l.ids.length))}
          {!lists.length && (
            <button className="plain new" onClick={() => pop("create")}>
              <FolderPlus />
              创建第一张歌单
            </button>
          )}
        </div>
        <div className="spacer" />
        <button
          className="nav"
          onClick={() => {
            meter.current!.flush();
            pop("stats");
          }}
        >
          <ChartColumn />
          收听统计
        </button>
        <button className="nav" onClick={() => pop("shelf")}>
          <HardDrive />
          离线缓存
        </button>
        <button className="nav" onClick={() => pop("ai")}>
          <Sparkles />
          AI 整理
        </button>
        <button className="nav" onClick={() => pop("style")}>
          <Palette />
          外观与联动
        </button>
        <div className="flow sidebarFoot">
          <small>
            {!online ? "离线 · " : ""}
            {lib.status}
          </small>
          <div className="spacer" />
          <Icon text="桌面轮盘" act={toggleWheel}>
            <Aperture />
          </Icon>
          <Icon
            text={s.pinned ? "取消置顶" : "窗口置顶"}
            act={() => set({ pinned: !s.pinned })}
          >
            {s.pinned ? <PinOff /> : <Pin />}
          </Icon>
          <Icon text="切换主题" act={toggleTone}>
            {paint.dark ? <Sun /> : <Moon />}
          </Icon>
        </div>
      </aside>
      <main>
        {modal !== "style" && (view === "now" || look.library) && (
          <Backdrop
            look={look}
            video={video}
            asset={asset}
            art={artSrc}
            pos={pos}
          />
        )}
        <div className="flow top">
          {view === "list" ? (
            <div className="search">
              <Search />
              <input
                placeholder="搜索歌曲、艺术家、专辑"
                value={search}
                onChange={(e) => query(e.target.value)}
              />
              {search && (
                <Icon text="清除搜索" act={() => query("")}>
                  <X />
                </Icon>
              )}
            </div>
          ) : (
            <button className="plain" onClick={() => show("list")}>
              <ArrowLeft />
              {name}
            </button>
          )}
          <div className="spacer" />
          {busy && <small>{busy}</small>}
          {track && view !== "list" && (
            <button
              className="plain"
              onClick={() => show(view === "clip" ? "now" : "clip")}
            >
              <Scissors />
              {view === "clip" ? "返回播放" : "剪辑"}
            </button>
          )}
          {track && view !== "list" && (
            <button
              className="plain"
              onClick={() => show(view === "editor" ? "now" : "editor")}
            >
              {view === "editor" ? <Disc3 /> : <Languages />}
              {view === "editor" ? "正在播放" : "歌词对轴"}
            </button>
          )}
          <button
            className="primary"
            disabled={!!busy || lib.status === "读取中"}
            onClick={() => pop("import")}
          >
            <Plus />
            导入音乐
          </button>
        </div>
        {view === "list" && (
          <>
            {!shown ? (
              <div className="startWrap">
                <div className="start">
                  <div className="poster">
                    <div className="disc" />
                    <img src={cover()} alt="潮汐来信" />
                  </div>
                  <div className="startInfo">
                    <div className="tag">
                      <Headphones />
                      本地音乐库
                    </div>
                    <h1>从第一首歌开始</h1>
                    <p>
                      拖入音频、视频或整个文件夹。
                      <br />
                      也可以从 B 站链接收录喜欢的作品。
                    </p>
                    <div className="flow">
                      <button
                        className="primary"
                        disabled={!!busy}
                        onClick={() => local("files")}
                      >
                        <FolderOpen />
                        选择文件
                      </button>
                      <button className="ghost" onClick={() => pop("import")}>
                        <Link2 />
                        粘贴链接
                      </button>
                    </div>
                    <button
                      className="plain demo"
                      disabled={!!busy}
                      onClick={() => local("demo")}
                    >
                      <AudioLines />
                      试用示例旋律《潮汐来信》
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="libraryHead flow">
                  <h1 className="truncate">{name}</h1>
                  <small>{visible.length} 首</small>
                  <div className="spacer" />
                  {list && visible[0] && (
                    <Icon
                      act={() => pop("rules", visible[0].id)}
                      text="歌单播放规则"
                    >
                      <SlidersHorizontal />
                    </Icon>
                  )}
                  <button
                    className="plain"
                    disabled={!visible.length}
                    onClick={() => pop("queue")}
                  >
                    <ListEnd />
                    播放队列
                  </button>
                  <button
                    disabled={!visible.length}
                    className="ghost"
                    onClick={() => play(visible[0])}
                  >
                    <Play fill="currentColor" />
                    播放全部
                  </button>
                </div>
                <div className="tableHead trackRow">
                  <span>#</span>
                  <span>歌曲</span>
                  <span>艺术家</span>
                  <span>来源</span>
                  <span>时长</span>
                </div>
                <TrackList
                  key={loc + ":" + search}
                  rows={visible}
                  height={62}
                  className="scroll songs"
                  empty={
                    <div className="note">
                      {search
                        ? "没有匹配的歌曲"
                        : list
                          ? "在「全部音乐」点击歌曲右侧的收藏按钮，或直接导入。"
                          : "这里暂时没有歌曲。"}
                    </div>
                  }
                >
                  {(t, i) => (
                    <div
                      key={t.id}
                      onDoubleClick={() => play(t)}
                      className={
                        "trackRow " + (playing === t.id ? "selected" : "")
                      }
                    >
                      <button
                        className="number"
                        onDoubleClick={(e) => e.stopPropagation()}
                        aria-label={"播放 " + t.title}
                        onClick={() => play(t)}
                      >
                        {playing === t.id && active ? (
                          <AudioLines />
                        ) : (
                          <>
                            <span>{String(i + 1).padStart(2, "0")}</span>
                            <Play fill="currentColor" />
                          </>
                        )}
                      </button>
                      <button
                        className="songTitle"
                        onDoubleClick={(e) => e.stopPropagation()}
                        onClick={() => play(t)}
                      >
                        <div className={"mini tone" + (i % 5)}>
                          {t.id === playing || t.artist === "Fermata" ? (
                            <img
                              alt=""
                              src={t.id === playing ? artSrc : cover()}
                            />
                          ) : t.media.some((x) => x.video) ? (
                            <MonitorPlay />
                          ) : t.bvid ? (
                            <Radio />
                          ) : (
                            <Music2 />
                          )}
                        </div>
                        <div className="min-w-0 text-left">
                          <b className="truncate block" title={t.title}>
                            {t.title}
                          </b>
                          {(t.album || t.version !== "原版") && (
                            <small className="truncate block">
                              {t.album || t.version}
                            </small>
                          )}
                        </div>
                      </button>
                      <span className="truncate" title={t.artist}>
                        {t.artist || "待补全"}
                      </span>
                      {t.bvid ? (
                        <button
                          title="音频缓存与字幕"
                          aria-label="音频缓存与字幕"
                          className="sourceChip"
                          onDoubleClick={(e) => e.stopPropagation()}
                          onClick={() => pop("resources", t.id)}
                        >
                          {progress[t.bvid] != null
                            ? progress[t.bvid] + "%"
                            : t.media.some((a) => a.cached)
                              ? "已缓存"
                              : t.media.length
                                ? "B 站 + 本地"
                                : "B 站"}{" "}
                          <Headphones />
                        </button>
                      ) : (
                        <button
                          className="sourceChip"
                          title={
                            t.project && !t.media.length
                              ? "关联工程音频"
                              : "管理离线音频"
                          }
                          aria-label={
                            t.project && !t.media.length
                              ? "关联工程音频"
                              : "管理离线音频"
                          }
                          onDoubleClick={(e) => e.stopPropagation()}
                          onClick={() =>
                            pop(
                              t.project && !t.media.length
                                ? "edit"
                                : "resources",
                              t.id,
                            )
                          }
                        >
                          {t.project && !t.media.length
                            ? "待关联"
                            : progress[t.id] != null
                              ? progress[t.id] + "%"
                              : t.media.some((a) => a.cached)
                                ? "已缓存"
                                : t.source}
                          <Headphones />
                        </button>
                      )}
                      <span className="mono">
                        {t.media.length ? fmt(t.media[0].duration) : "—"}
                      </span>
                      <div
                        className="actions"
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        <Icon
                          text="下一首播放"
                          act={() => playNext(t)}
                          off={t.id === playing}
                        >
                          <ListStart />
                        </Icon>
                        {list && (
                          <>
                            <Icon
                              text="上移"
                              off={t.id === list.ids[0] || !!search}
                              act={() => move(t, -1)}
                            >
                              <ChevronUp />
                            </Icon>
                            <Icon
                              text="下移"
                              off={t.id === list.ids.at(-1) || !!search}
                              act={() => move(t, 1)}
                            >
                              <ChevronDown />
                            </Icon>
                          </>
                        )}
                        <Icon
                          text="收藏到歌单"
                          act={() => pop("collect", t.id)}
                        >
                          <FolderPlus />
                        </Icon>
                        <Icon text="播放规则" act={() => pop("rules", t.id)}>
                          <SlidersHorizontal />
                        </Icon>
                        <Icon text="编辑资料" act={() => pop("edit", t.id)}>
                          <FilePenLine />
                        </Icon>
                      </div>
                    </div>
                  )}
                </TrackList>
              </>
            )}
          </>
        )}
        {view === "now" && track && (
          <div
            className={"now " + (video ? "hasVideo" : "layout-" + look.layout)}
          >
            {video ? (
              <Video key={path} active={!modal} />
            ) : (
              <div className="sleeve">
                <img src={artSrc} alt="专辑封面" />
              </div>
            )}
            <div className={"nowInfo tools-" + look.toolbar}>
              <small>
                {track.source}　·　{track.version}
              </small>
              <h1 title={track.title}>{track.title}</h1>
              <p>{track.artist || "待补全"}</p>
              <div className="flow nowTools">{look.actions.map(shortcut)}</div>
              {rows.length ? (
                <div className="sing">
                  {[n - 1, n, n + 1].map((i) => (
                    <button
                      key={i}
                      className={i === n ? "current" : ""}
                      onClick={() => {
                        if (rows[i]?.t != null) seek(rows[i].t!);
                      }}
                    >
                      <span>{rows[i]?.text || " "}</span>
                      {i === n && sub && (
                        <small className="subLine">{sub}</small>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <button className="plain" onClick={() => show("editor")}>
                  添加歌词
                </button>
              )}
            </div>
          </div>
        )}
        {view === "clip" && track && (
          <Clip
            key={track.id}
            track={track}
            pos={pos}
            path={path}
            seek={seek}
            save={(cuts, bypassCuts) =>
              patchTrack(track.id, (t) => ({ ...t, cuts, bypassCuts }))
            }
            listen={(at) => seek(at, true)}
          />
        )}
        {view === "editor" && track && (
          <Lyrics
            key={track.id}
            resources={() => pop("resources", track.id)}
            track={track}
            save={save}
            pos={pos}
            path={path}
            seek={seek}
            notify={notify}
          />
        )}
      </main>
      <footer>
        <button
          disabled={!track}
          className="footerTrack"
          onClick={() => show(view === "now" ? "list" : "now")}
        >
          <div className="thumb">
            {track ? <img src={artSrc} alt="" /> : <Disc3 />}
          </div>
          <div className="min-w-0 text-left">
            <b className="block truncate">{track?.title || "尚未播放"}</b>
            <small className="truncate block">
              {opening || (isWeb && pos.idle)
                ? "正在连接播放器…"
                : streamed
                  ? "B 站 · 独立音轨"
                  : asset?.cached
                    ? "离线音频 · 已缓存"
                    : track?.artist || "Fermata"}
            </small>
          </div>
        </button>
        <div className="transport">
          <div className="flow">
            <Icon text={modes[s.mode]} act={mode}>
              {s.mode === "order" ? (
                <ListMusic />
              ) : s.mode === "stop" ? (
                <Pause />
              ) : s.mode === "one" ? (
                <Repeat1 />
              ) : (
                <Shuffle />
              )}
            </Icon>
            <Icon text="上一首" off={!track} act={() => step(-1)}>
              <SkipBack fill="currentColor" />
            </Icon>
            <button
              className="play"
              title={active ? "暂停" : "播放"}
              disabled={
                opening ||
                (isWeb && pos.idle) ||
                (!track && !visible.length && !q.ids.length)
              }
              onClick={(e) => {
                if (e.detail) e.currentTarget.blur();
                toggle();
              }}
            >
              {active ? (
                <Pause fill="currentColor" />
              ) : (
                <Play fill="currentColor" />
              )}
            </button>
            <Icon text="下一首" off={!track} act={() => step(1)}>
              <SkipForward fill="currentColor" />
            </Icon>
            <Icon
              text="歌词对轴"
              off={!track}
              act={() => show(view === "editor" ? "now" : "editor")}
            >
              <Languages />
            </Icon>
          </div>
          <div className="flow timeline">
            <small className="mono">{fmt(pos.time)}</small>
            <input
              type="range"
              min={0}
              max={pos.duration || 1}
              step=".01"
              value={pos.time}
              disabled={!path}
              aria-label="播放进度"
              onChange={(e) => seek(+e.target.value)}
            />
            <small className="mono">{fmt(pos.duration)}</small>
          </div>
        </div>
        <div className="flow right">
          <Icon
            text="剪辑时间轴"
            off={!track}
            act={() => show(view === "clip" ? "now" : "clip")}
          >
            <Scissors />
          </Icon>
          <Icon text="查看播放队列" act={() => pop("queue")}>
            <ListEnd />
          </Icon>
          {(track?.media.some((a) => a.video) || track?.bvid) && (
            <Icon
              off={opening}
              text={video ? "切换为音频" : "显示视频"}
              act={switchVideo}
            >
              <MonitorPlay />
            </Icon>
          )}
          <Icon
            text="桌面歌词"
            act={() => {
              const now = performance.now();
              if (now - lastFloat.current < 500) return;
              lastFloat.current = now;
              void invoke("floating").catch(error);
            }}
          >
            <MonitorUp />
          </Icon>
          <Icon
            text="静音或恢复"
            act={() => {
              const volume = s.volume ? 0 : 65;
              set({ volume });
              control("volume", volume).catch(error);
            }}
          >
            {s.volume ? <Volume2 /> : <VolumeX />}
          </Icon>
          <input
            type="range"
            min="0"
            max="100"
            aria-label="音量"
            value={s.volume}
            onChange={(e) => {
              const volume = +e.target.value;
              set({ volume });
              control("volume", volume).catch(error);
            }}
          />
        </div>
      </footer>
      {dialog}
      {(msg || lib.error) && (
        <div className="toast" role="status">
          {lib.error || msg}
          {lib.error && <button onClick={lib.flush}>重试</button>}
        </div>
      )}
    </div>
  );
}
const float = location.search.includes("float");
const wheel = location.search.includes("wheel");
if (float || wheel) document.body.className = "float";
createRoot(document.getElementById("root")!).render(
  wheel ? <Wheel /> : float ? <Float /> : <App />,
);
