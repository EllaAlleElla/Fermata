import { useEffect, useRef, useState, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Plus, Scissors, Undo2, Trash2, Play, Check, X } from "lucide-react";
import { fmt, type Track, type Cut } from "./model";
import type { Playback } from "./native";
import { normalizeCuts } from "./session";

type Props = {
  track: Track;
  path: string;
  pos: Playback;
  save: (cuts: Cut[], bypass: boolean) => void;
  listen: (at: number) => void;
  seek: (at: number) => void;
};
const round = (n: number) => Math.round(n * 100) / 100;
export function Clip({ track, path, pos, save, listen, seek }: Props) {
  const duration = pos.duration || track.media[0]?.duration || 0;
  const cuts = track.cuts ?? [];
  const [peaks, setPeaks] = useState<number[]>([]);
  const [selected, edit] = useState(-1),
    [draft, setDraft] = useState<Cut>({
      start: round(pos.time),
      end: round(Math.min(duration, pos.time + 3)),
    });
  const [hint, report] = useState("");
  const [undo, record] = useState<Cut[][]>([]);
  const drag = useRef<{
    anchor: number;
    x: number;
    edge?: keyof Cut;
    cut: Cut;
  } | null>(null);
  const ready = duration > 0;
  const pct = (n: number) =>
    Math.min(100, Math.max(0, (n * 100) / (duration || 1))) + "%";
  const skipped = cuts.reduce(
    (n, c) => n + Math.max(0, Math.min(c.end, duration) - c.start),
    0,
  );
  const local =
    track.media.find((a) => a.path === path) ??
    track.media.find((a) => a.cached);
  useEffect(() => {
    let active = true;
    setPeaks([]);
    if (local?.audio && duration)
      invoke<number[]>("waveform", { path: local.path, duration })
        .then((p) => {
          if (active) setPeaks(p);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [local?.path, duration]);
  function reset() {
    edit(-1);
    setDraft({ start: NaN, end: NaN });
  }
  function commit(next: Cut[]) {
    try {
      const merged = normalizeCuts(next, duration);
      record((prev) => [...prev.slice(-29), cuts]);
      save(merged, !!track.bypassCuts);
      reset();
      report(merged.length < next.length ? "已合并重叠区间" : "");
    } catch (e) {
      report((e as Error).message);
    }
  }
  function time(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return round(
      Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * duration,
    );
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (!ready || e.button !== 0) return;
    const node = e.target as HTMLElement,
      edge = node.dataset.edge as keyof Cut | undefined;
    if (node.closest(".cutBand")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { anchor: time(e), x: e.clientX, edge, cut: draft };
    report("");
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || Math.abs(d.x - e.clientX) < 2) return;
    const n = time(e);
    if (d.edge) setDraft({ ...d.cut, [d.edge]: n });
    else {
      edit(-1);
      setDraft({ start: Math.min(d.anchor, n), end: Math.max(d.anchor, n) });
    }
  }
  if (!ready)
    return <div className="note">播放这首歌，取得时长后即可拖选跳过区间。</div>;
  const valid =
    draft.start >= 0 &&
    draft.end - draft.start >= 0.09999 &&
    draft.end <= duration + 0.005;
  return (
    <div className="clipView scroll">
      <div className="flow clipHead">
        <div className="spacer min-w-0">
          <small>无损剪辑　/　原曲 {fmt(duration, true)}</small>
          <h1 className="truncate">{track.title}</h1>
        </div>
        <label className="flow">
          <input
            type="checkbox"
            checked={!track.bypassCuts}
            onChange={(e) => save(cuts, !e.target.checked)}
          />
          启用跳过
        </label>
        <button
          className="ghost"
          disabled={!undo.length}
          onClick={() => {
            save(undo.at(-1)!, !!track.bypassCuts);
            record(undo.slice(0, -1));
            reset();
            report("");
          }}
        >
          <Undo2 />
          撤销
        </button>
      </div>
      <div className="cutPanel">
        <div className="flow rulerTop">
          <b className="mono">{fmt(pos.time, true)}</b>
          <small className="spacer">
            拖动选区，单击定位{!peaks.length ? " · 时间刻度" : ""}
          </small>
          <span className="legend">跳过 {fmt(skipped, true)}</span>
          <span>保留 {fmt(Math.max(0, duration - skipped), true)}</span>
        </div>
        <div
          className="cutWave"
          aria-label="跳过区间时间轴"
          onPointerDown={down}
          onPointerMove={move}
          onPointerCancel={() => (drag.current = null)}
          onPointerUp={(e) => {
            const d = drag.current;
            if (!d) return;
            if (!d.edge && Math.abs(e.clientX - d.x) < 2) seek(d.anchor);
            else move(e);
            drag.current = null;
          }}
        >
          <svg
            viewBox="0 0 1280 126"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {Array.from({ length: 61 }, (_, i) => (
              <path
                key={i}
                d={"M" + (i * 1280) / 60 + " 0v" + (i % 10 === 0 ? 126 : 7)}
                stroke="var(--dim)"
                opacity=".48"
              />
            ))}
            <path d="M0 63H1280" stroke="var(--dim)" />
            {peaks.map((p, i) => (
              <rect
                key={i}
                x={i * 2}
                y={63 - p * 53}
                height={Math.max(1, p * 106)}
                width="1.5"
                fill="var(--accent)"
                opacity=".75"
              />
            ))}
          </svg>
          {cuts.map((c, i) => (
            <button
              key={i}
              className={"cutBand " + (track.bypassCuts ? "muted" : "")}
              aria-label={"选择区间 " + (i + 1)}
              style={{ left: pct(c.start), width: pct(c.end - c.start) }}
              onClick={() => {
                setDraft(c);
                edit(i);
                report("");
              }}
            >
              {c.end - c.start > duration / 24 ? i + 1 : ""}
            </button>
          ))}
          {valid && (
            <div
              className="cutDraft"
              style={{
                left: pct(draft.start),
                width: pct(draft.end - draft.start),
              }}
            >
              <span data-edge="start" />
              <span data-edge="end" />
            </div>
          )}
          <i className="cutNeedle" style={{ left: pct(pos.time) }} />
        </div>
        <div className="rulerText mono">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{fmt((i * duration) / 6)}</span>
          ))}
        </div>
        <div className="flow cutInputs">
          {(["start", "end"] as const).map((key) => (
            <label className="flow" key={key}>
              <button
                type="button"
                className="plain"
                title="使用当前播放位置"
                onClick={() => setDraft({ ...draft, [key]: round(pos.time) })}
              >
                {key === "start" ? "设起点" : "设终点"}
              </button>
              <input
                type="number"
                min="0"
                max={round(duration)}
                step="0.01"
                placeholder={key === "start" ? "起点" : "终点"}
                aria-label={key === "start" ? "起点秒数" : "终点秒数"}
                value={Number.isNaN(draft[key]) ? "" : draft[key]}
                onChange={(e) => {
                  report("");
                  setDraft({ ...draft, [key]: e.target.valueAsNumber });
                }}
              />{" "}
              秒
            </label>
          ))}
          <div className="spacer" />
          {selected >= 0 && (
            <button className="icon" title="取消编辑" onClick={reset}>
              <X />
            </button>
          )}
          <button
            className="primary"
            disabled={!valid}
            onClick={() =>
              commit(
                selected < 0
                  ? [...cuts, draft]
                  : cuts.map((c, i) => (i === selected ? draft : c)),
              )
            }
          >
            {selected < 0 ? <Plus /> : <Check />}
            {selected < 0 ? "添加跳过区间" : "更新区间"}
          </button>
        </div>
        <small className={hint ? "danger" : ""}>
          {hint ||
            (!valid &&
            Number.isFinite(draft.start) &&
            Number.isFinite(draft.end)
              ? "终点须晚于起点至少 0.1 秒，且不超过曲目时长。"
              : "拖动绿色边界微调，点击橙色区间可编辑。只保存跳过规则，原文件和歌词时间不变。")}
        </small>
      </div>
      <div className="flow cutHeader">
        <Scissors />
        <b className="spacer">跳过区间 · {cuts.length}</b>
        <small>
          {track.bypassCuts ? "已停用，播放原曲" : "按原曲时间排列"}
        </small>
      </div>
      {cuts.map((c, i) => (
        <div
          key={i}
          className={"flow cutItem " + (i === selected ? "selected" : "")}
        >
          <small>{String(i + 1).padStart(2, "0")}</small>
          <button
            className="mono"
            title="编辑区间"
            onClick={() => {
              edit(i);
              setDraft(c);
              report("");
            }}
          >
            {fmt(c.start, true)}　→　{fmt(c.end, true)}
          </button>
          <small className="spacer">{round(c.end - c.start)} 秒</small>
          <button
            className="plain"
            disabled={!path}
            onClick={() => listen(Math.max(0, c.start - 2))}
          >
            <Play />
            试听衔接
          </button>
          <button
            className="icon danger"
            aria-label={"移除区间 " + (i + 1)}
            onClick={() => commit(cuts.filter((_, j) => j !== i))}
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </div>
  );
}
