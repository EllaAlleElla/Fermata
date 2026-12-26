import { useEffect, useState, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Undo2, Trash2, MonitorUp, Plus, Download } from "lucide-react";
import {
  activeLine,
  addLyrics,
  setPrimary,
  setSecondary,
  fmt,
  mark,
  parseLyrics,
  type Track,
  type Lyric,
  type Line,
} from "./model";
import { control, type Playback } from "./native";
type Props = {
  track: Track;
  resources: () => void;
  pos: Playback;
  path: string;
  save: (t: Track) => void;
  seek: (t: number) => void;
  notify: (s: string) => void;
};
export function Lyrics({
  track,
  pos,
  path,
  save,
  seek,
  notify,
  resources,
}: Props) {
  const [peaks, setPeaks] = useState<number[]>([]),
    [idx, setIdx] = useState(0),
    [target, setTarget] = useState(0),
    [pasting, setPaste] = useState(false),
    [speed, setSpeed] = useState(1);
  const undo = useRef<{ lyrics: Lyric[]; target: number; idx: number }[]>([]);
  const rows = track.lyrics[idx]?.lines ?? [];
  const playing = activeLine(rows, pos.time);
  useEffect(() => {
    if (idx >= track.lyrics.length) {
      setIdx(0);
      setTarget(0);
    }
  }, [track.lyrics.length, idx]);
  const duration = pos.duration || track.media[0]?.duration || 0;
  useEffect(() => {
    let alive = true;
    setPeaks([]);
    if (
      path &&
      !path.startsWith("bili:") &&
      !path.startsWith("audio:") &&
      duration
    )
      invoke<number[]>("waveform", { path, duration })
        .then((p) => {
          if (alive) setPeaks(p);
        })
        .catch((e) => {
          if (alive) notify(String(e));
        });
    return () => {
      alive = false;
    };
  }, [path, duration]);
  useEffect(
    () => () => {
      control("speed", 1).catch(() => {});
    },
    [],
  );
  function write(lyrics: Lyric[], record = true) {
    if (record) {
      undo.current.push({ lyrics: track.lyrics, target, idx });
      if (undo.current.length > 50) undo.current.shift();
    }
    save({ ...track, lyrics, autoCC: false });
  }
  function lines(next: Line[], record = true) {
    const arr = track.lyrics.slice();
    arr[idx] = { ...arr[idx], name: arr[idx]?.name || "手写歌词", lines: next };
    write(arr, record);
  }
  function stamp(t: number, advance: boolean) {
    if (!rows.length || !path) return;
    try {
      if (t > duration) throw Error("时间超出歌曲时长");
      lines(mark(rows, target, t));
      if (advance) {
        const n = Math.min(target + 1, rows.length - 1);
        setTarget(n);
        const input = document.getElementById("lyric-" + n);
        input?.scrollIntoView({ block: "nearest" });
        if (
          document.activeElement?.tagName === "INPUT" &&
          input instanceof HTMLInputElement
        )
          input.focus();
      }
    } catch (e) {
      notify(String(e));
    }
  }
  async function now() {
    try {
      stamp((await control("status")).time, true);
    } catch (e) {
      notify(String(e));
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.key === "Enter" &&
        !e.isComposing &&
        !e.repeat &&
        !pasting &&
        !document.querySelector("[role=dialog]") &&
        !(e.target instanceof HTMLButtonElement) &&
        !(e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault();
        void now();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function add(items: { name: string; text: string }[]) {
    const added = items
      .map((x) => ({ name: x.name, lines: parseLyrics(x.text) }))
      .filter((x) => x.lines.length);
    if (!added.length) {
      if (items.length) notify("未识别到歌词");
      return;
    }
    write(addLyrics(track.lyrics, added));
    setIdx(track.lyrics.length);
    setTarget(0);
    setPaste(false);
  }
  return (
    <div className="editor flex flex-col gap-3">
      <div className="flow">
        <h2>歌词对轴</h2>
        {track.bvid && (
          <button className="ghost" onClick={resources}>
            原站 CC
          </button>
        )}
        <div className="spacer" />
        <button
          className="ghost"
          onClick={() =>
            invoke<{ text: string; name: string }[]>("subtitle_files")
              .then(add)
              .catch((e) => notify(String(e)))
          }
        >
          <Download />
          导入字幕
        </button>
        <button className="ghost" onClick={() => setPaste(!pasting)}>
          粘贴歌词
        </button>
        <button
          className="ghost"
          onClick={() => invoke("floating").catch((e) => notify(String(e)))}
        >
          <MonitorUp />
          桌面歌词
        </button>
      </div>
      <div className="flow">
        <strong className="truncate">{track.title}</strong>
        {track.lyrics.length > 0 && (
          <>
            <select
              aria-label="歌词轨道"
              value={idx}
              onChange={(e) => {
                setIdx(+e.target.value);
                setTarget(0);
              }}
            >
              {track.lyrics.map((l, i) => (
                <option key={i} value={i}>
                  {i === 0 ? "主歌词 · " : l.secondary ? "副歌词 · " : ""}
                  {l.name}
                </option>
              ))}
            </select>
            {idx !== 0 && (
              <button
                className="plain"
                onClick={() => {
                  write(setPrimary(track.lyrics, idx));
                  setIdx(0);
                }}
              >
                设为主歌词
              </button>
            )}
            {idx !== 0 && (
              <button
                className="plain"
                onClick={() =>
                  write(
                    setSecondary(
                      track.lyrics,
                      track.lyrics[idx]?.secondary ? -1 : idx,
                    ),
                  )
                }
              >
                {track.lyrics[idx]?.secondary ? "隐藏副歌词" : "设为副歌词"}
              </button>
            )}
            <button
              className="icon"
              title="移除本轨，可撤销"
              onClick={() => {
                write(
                  track.lyrics
                    .filter((_, i) => i !== idx)
                    .map((l, i) => (i === 0 ? { ...l, secondary: false } : l)),
                );
                setIdx(0);
                setTarget(0);
              }}
            >
              <Trash2 />
            </button>
          </>
        )}
        <div className="spacer" />
        <small>
          {rows.filter((r) => r.t !== null).length} / {rows.length} 已标记
        </small>
      </div>
      {pasting ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            add([
              {
                name: "手写歌词",
                text: String(new FormData(e.currentTarget).get("lyrics")),
              },
            ]);
          }}
        >
          <textarea
            autoFocus
            rows={6}
            placeholder="每句一行，也可以粘贴 LRC 或 SRT"
            name="lyrics"
          />
          <div className="flow">
            <button className="primary">新建歌词轨道</button>
            <button type="button" onClick={() => setPaste(false)}>
              取消
            </button>
          </div>
        </form>
      ) : (
        <div className="lineScroll">
          {rows.length === 0 && (
            <div className="note">
              导入 BCC、JSON、LRC、SRT、VTT、TXT，或点击「添加一句」开始录入。
            </div>
          )}
          {rows.map((r, i) => (
            <div
              key={i}
              className={
                "line " +
                (target === i ? "selected " : "") +
                (playing === i ? "singing" : "")
              }
            >
              <button onClick={() => setTarget(i)}>
                {i === playing ? "♪" : String(i + 1).padStart(2, "0")}
              </button>
              <input
                id={"lyric-" + i}
                aria-label={"第 " + (i + 1) + " 句"}
                value={r.text}
                placeholder="输入歌词"
                onFocus={() => setTarget(i)}
                onChange={(e) =>
                  lines(
                    rows.map((x, j) =>
                      i === j ? { ...x, text: e.target.value } : x,
                    ),
                    false,
                  )
                }
              />
              <button
                className="mono"
                onClick={() => {
                  setTarget(i);
                  if (r.t !== null) seek(r.t);
                }}
              >
                {r.t === null ? "--:--.--" : fmt(r.t, true)}
              </button>
              <button
                className="icon"
                title="删除此行"
                onClick={() => {
                  lines(rows.filter((_, j) => i !== j));
                  setTarget(Math.max(0, Math.min(target, rows.length - 2)));
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            className="plain"
            onClick={() => {
              lines([...rows, { text: "", t: null }]);
              setTarget(rows.length);
              setTimeout(
                () => document.getElementById("lyric-" + rows.length)?.focus(),
                10,
              );
            }}
          >
            <Plus />
            添加一句
          </button>
        </div>
      )}
      <div className="flow edittools">
        <button
          className="icon"
          title="撤销"
          disabled={!undo.current.length}
          onClick={() => {
            const h = undo.current.pop()!;
            setIdx(h.idx);
            setTarget(h.target);
            write(h.lyrics, false);
          }}
        >
          <Undo2 />
        </button>
        {[-50, 50].map((n) => (
          <button
            key={n}
            className="ghost"
            disabled={rows[target]?.t == null || !path}
            onClick={() => stamp(rows[target].t! + n / 1000, false)}
          >
            {n > 0 ? "+" : ""}
            {n} ms
          </button>
        ))}
        <button
          className="ghost"
          disabled={!path}
          onClick={() => seek(Math.max(pos.time - 3, 0))}
        >
          回听 3 秒
        </button>
        <select
          aria-label="速度"
          disabled={!path}
          value={speed}
          onChange={(e) => {
            setSpeed(+e.target.value);
            void control("speed", +e.target.value);
          }}
        >
          {[0.5, 0.75, 1, 1.25, 1.5].map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </select>
        <div className="spacer" />
        <button
          className="primary"
          disabled={!path || !rows.length}
          onClick={now}
        >
          标记本句 <kbd>Enter</kbd>
        </button>
      </div>
      <div className="wave">
        <svg preserveAspectRatio="none" viewBox="0 0 1280 100">
          {peaks.map((h, i) => (
            <rect
              key={i}
              x={i * 2}
              y={50 - h * 44}
              height={Math.max(1, h * 88)}
              width={1.4}
              fill={
                i / 640 < pos.time / duration ? "var(--accent)" : "var(--dim)"
              }
            />
          ))}
          {rows.map(
            (r, i) =>
              r.t !== null &&
              duration > 0 && (
                <rect
                  key={"t" + i}
                  x={(1280 * r.t) / duration}
                  y="0"
                  width="2"
                  height="100"
                  fill="var(--accent)"
                />
              ),
          )}
          <rect
            x={(1280 * pos.time) / (duration || 1)}
            width="4"
            height="100"
            fill="var(--hot)"
          />
        </svg>
        <input
          type="range"
          min="0"
          max={duration || 1}
          step=".01"
          value={pos.time}
          onChange={(e) => seek(+e.target.value)}
          aria-label="波形定位"
        />
      </div>
    </div>
  );
}
