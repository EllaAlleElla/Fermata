import { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  ListEnd,
  ListStart,
  Play,
  Shuffle,
  X,
  AudioLines,
  Plus,
  Save,
} from "lucide-react";
import type { Queue, Track, Settings } from "./model";
import { enqueue, shuffled } from "./session";
import { TrackList } from "./TrackList";

type Props = {
  q: Queue;
  tracks: Track[];
  visible: Track[];
  context: string;
  mode: Settings["mode"];
  set: (p: Partial<Settings>) => void;
  start: (q: Queue) => void;
  saveList: (name: string, ids: string[]) => void;
};
export const modes = {
  order: "顺序播放",
  one: "单曲循环",
  random: "随机播放",
  stop: "播完暂停",
};
export function QueuePanel({
  q,
  tracks,
  visible,
  context,
  mode,
  set,
  start,
  saveList,
}: Props) {
  const [pick, show] = useState(!q.ids.length),
    [marks, select] = useState<Set<string>>(new Set());
  const [lo, lower] = useState(1),
    [hi, upper] = useState(visible.length);
  const [name, rename] = useState(""),
    [naming, ask] = useState(false);
  const drag = useRef("");
  const [landing, hover] = useState(-1);
  const map = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const rows = useMemo(
    () => q.ids.map((i) => map.get(i)!).filter(Boolean),
    [map, q.ids],
  );
  const ids = rows.map((t) => t.id);
  const at = ids.indexOf(q.selected);
  const picked = visible.filter((t) => marks.has(t.id)).map((t) => t.id);
  function replace(next: string[]) {
    set({
      queue: {
        ...q,
        ids: next,
        remaining: undefined,
        history: undefined,
        next: undefined,
      },
    });
  }
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    const next = ids.slice();
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    replace(next);
  }
  function add(next: boolean) {
    const queue = enqueue(
      { ...q, context: ids.length ? q.context : context },
      picked,
      next,
    );
    set({ queue });
    select(new Set());
    show(false);
  }
  return (
    <div className="stack queuePanel">
      <div className="flow">
        <div className="seg">
          <button className={!pick ? "chosen" : ""} onClick={() => show(false)}>
            播放队列 · {ids.length}
          </button>
          <button className={pick ? "chosen" : ""} onClick={() => show(true)}>
            <Plus />
            从当前列表选曲
          </button>
        </div>
        <div className="spacer" />
        {pick ? (
          <small>
            已选 {picked.length} / {visible.length}
          </small>
        ) : (
          <select
            aria-label="队列播放模式"
            value={mode}
            onChange={(e) =>
              set({
                mode: e.target.value as Settings["mode"],
                queue: { ...q, history: undefined, remaining: undefined },
              })
            }
          >
            {Object.entries(modes).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        )}
      </div>
      {pick ? (
        <div className="flow qActions">
          <small>按序号选取</small>
          <input
            aria-label="范围起始"
            type="number"
            min={1}
            max={visible.length}
            value={lo || ""}
            onChange={(e) => lower(+e.target.value)}
          />
          至
          <input
            aria-label="范围结束"
            type="number"
            min={1}
            max={visible.length}
            value={hi || ""}
            onChange={(e) => upper(+e.target.value)}
          />
          <button
            className="ghost"
            disabled={
              !Number.isInteger(lo) ||
              !Number.isInteger(hi) ||
              lo < 1 ||
              hi < lo ||
              hi > visible.length
            }
            onClick={() =>
              select(new Set(visible.slice(lo - 1, hi).map((t) => t.id)))
            }
          >
            选中范围
          </button>
          <button className="plain" onClick={() => select(new Set())}>
            取消全选
          </button>
        </div>
      ) : (
        <div className="flow qActions">
          <label className="flow">
            <input
              type="checkbox"
              checked={!!q.loop}
              onChange={(e) =>
                set({ mode: "order", queue: { ...q, loop: e.target.checked } })
              }
            />
            顺序循环
          </label>
          <div className="spacer" />
          <button
            className="plain"
            disabled={ids.length - at <= 2}
            onClick={() => {
              replace([
                ...ids.slice(0, at + 1),
                ...shuffled(ids.slice(at + 1)),
              ]);
              set({ mode: "order" });
            }}
          >
            <Shuffle />
            打乱后续
          </button>
          <button
            className="plain"
            disabled={at === ids.length - 1}
            onClick={() => replace(ids.slice(0, at + 1))}
          >
            清空后续
          </button>
        </div>
      )}
      <TrackList
        key={String(pick)}
        rows={pick ? visible : rows}
        height={51}
        className="scroll sessionRows"
        empty={
          <div className="note">
            {pick ? "当前列表没有曲目" : "从当前列表选曲，或直接点播一首歌。"}
          </div>
        }
      >
        {(t, i) =>
          pick ? (
            <label
              key={t.id}
              className={"flow qRow " + (marks.has(t.id) ? "selected" : "")}
            >
              <input
                type="checkbox"
                checked={marks.has(t.id)}
                onChange={(e) => {
                  const m = new Set(marks);
                  if (e.target.checked) m.add(t.id);
                  else m.delete(t.id);
                  select(m);
                }}
              />
              <small>{i + 1}</small>
              <b className="truncate spacer">{t.title}</b>
              <small className="truncate">{t.artist || t.source}</small>
            </label>
          ) : (
            <div
              key={t.id}
              data-queue-index={i}
              className={
                "flow qRow " +
                (i === at ? "selected " : "") +
                (i === landing ? "landing" : "")
              }
            >
              <GripVertical
                className="handle"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  drag.current = t.id;
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!drag.current) return;
                  const row = document
                    .elementFromPoint(e.clientX, e.clientY)
                    ?.closest<HTMLElement>("[data-queue-index]");
                  hover(row ? Number(row.dataset.queueIndex) : -1);
                }}
                onPointerUp={(e) => {
                  const row = document
                    .elementFromPoint(e.clientX, e.clientY)
                    ?.closest<HTMLElement>("[data-queue-index]");
                  if (row)
                    move(
                      ids.indexOf(drag.current),
                      Number(row.dataset.queueIndex),
                    );
                  drag.current = "";
                  hover(-1);
                }}
                onPointerCancel={() => {
                  drag.current = "";
                  hover(-1);
                }}
              />
              <small>{i + 1}</small>
              <button
                className="qTitle"
                onClick={() =>
                  start({
                    ...q,
                    selected: t.id,
                    next: undefined,
                    history: undefined,
                    remaining: undefined,
                  })
                }
              >
                {i === at ? <AudioLines /> : <Play />}
                <b className="truncate">{t.title}</b>
              </button>
              {t.id === q.next?.[0] && <small>下一首</small>}
              <button
                className="icon"
                title="设为下一首"
                disabled={i === at || at < 0}
                onClick={() => set({ queue: enqueue(q, [t.id], true) })}
              >
                <ListStart />
              </button>
              <button
                className="icon"
                title="队列上移"
                disabled={!i}
                onClick={() => move(i, i - 1)}
              >
                <ArrowUp />
              </button>
              <button
                className="icon"
                title="队列下移"
                disabled={i === ids.length - 1}
                onClick={() => move(i, i + 1)}
              >
                <ArrowDown />
              </button>
              <button
                className="icon"
                title="移出队列"
                disabled={i === at}
                onClick={() => replace(ids.filter((id) => id !== t.id))}
              >
                <X />
              </button>
            </div>
          )
        }
      </TrackList>
      {pick ? (
        <div className="flow">
          <button
            className="ghost"
            disabled={!picked.length}
            onClick={() => add(false)}
          >
            <ListEnd />
            追加到末尾
          </button>
          <button
            className="ghost"
            disabled={!picked.length || at < 0}
            onClick={() => add(true)}
          >
            <ListStart />
            插到当前之后
          </button>
          <div className="spacer" />
          <button
            className="primary"
            disabled={!picked.length}
            onClick={() => {
              set({ mode: "order" });
              start({ ids: picked, context, selected: picked[0] });
            }}
          >
            <Play />
            仅播放所选
          </button>
        </div>
      ) : naming ? (
        <form
          className="flow"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) saveList(name.trim(), ids);
          }}
        >
          <input
            aria-label="新歌单名称"
            value={name}
            onChange={(e) => rename(e.target.value)}
            maxLength={60}
            autoFocus
          />
          <button type="button" className="plain" onClick={() => ask(false)}>
            取消
          </button>
          <button className="primary" disabled={!name.trim()}>
            保存歌单
          </button>
        </form>
      ) : (
        <div className="flow">
          <small className="spacer">
            可拖动排序。队列独立保存，重复添加会移动已有曲目。
          </small>
          <button
            className="ghost"
            disabled={!ids.length}
            onClick={() => ask(true)}
          >
            <Save />
            另存为歌单
          </button>
          {!!ids.length && at < 0 && (
            <button
              className="primary"
              onClick={() => start({ ...q, selected: ids[0] })}
            >
              开始播放
            </button>
          )}
        </div>
      )}
    </div>
  );
}
