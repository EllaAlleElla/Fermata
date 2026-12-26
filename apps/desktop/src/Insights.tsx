import { useState } from "react";
import { Headphones, Play, Search, HardDrive } from "lucide-react";
import type { Track, Daily } from "./model";
import { dayKey, durationText } from "./session";
import { TrackList } from "./TrackList";

export function Insights({
  tracks,
  rows,
  play,
}: {
  tracks: Track[];
  rows: Daily[];
  play: (t: Track) => void;
}) {
  const [days, period] = useState(7);
  const [channel, choose] = useState("all");
  if (channel !== "all")
    rows = rows.filter((r) => r.id.startsWith("web:") === (channel === "web"));
  const now = new Date(),
    today = dayKey(now);
  function previous(n: number) {
    const d = new Date(now);
    d.setDate(now.getDate() - n);
    return dayKey(d);
  }
  const start = days ? previous(days - 1) : "";
  const map = new Map(tracks.map((t) => [t.id, t]));
  const totals = new Map<string, Daily>();
  const dates = new Map<string, number>();
  let time = 0,
    count = 0;
  for (const row of rows) {
    if (row.day < start || row.day > today) continue;
    time += row.ms;
    count += row.plays;
    const prev = totals.get(row.trackId);
    totals.set(row.trackId, {
      ...row,
      ms: row.ms + (prev?.ms ?? 0),
      plays: row.plays + (prev?.plays ?? 0),
      last: Math.max(prev?.last || 0, row.last),
    });
    dates.set(row.day, (dates.get(row.day) || 0) + row.ms);
  }
  const list = [...totals.values()].sort((a, b) => b.ms - a.ms);
  const bars = Array.from({ length: 7 }, (_, i) => {
    const date = previous(6 - i);
    return {
      date,
      ms: rows.filter((r) => r.day === date).reduce((v, r) => v + r.ms, 0),
    };
  });
  const max = Math.max(1, ...bars.map((b) => b.ms));
  return (
    <div className="stack insights">
      <div className="flow">
        <div className="seg">
          {[1, 7, 30, 0].map((d) => (
            <button
              key={d}
              className={days === d ? "chosen" : ""}
              onClick={() => period(d)}
            >
              {d === 0 ? "全部时间" : d === 1 ? "今天" : "近 " + d + " 天"}
            </button>
          ))}
        </div>
        <div className="spacer" />
        <select
          style={{ width: 130 }}
          aria-label="统计来源"
          value={channel}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="all">全部来源</option>
          <option value="desktop">仅桌面</option>
          <option value="web">仅网页</option>
        </select>
      </div>
      <div className="compare">
        <div>
          <small>收听时长</small>
          <h2>{durationText(time)}</h2>
          <small>
            {count} 次播放　·　{totals.size} 首曲目
          </small>
        </div>
        <div className="daily">
          <small>最近七天</small>
          <div className="bars">
            {bars.map((b) => (
              <div key={b.date} title={b.date + " · " + durationText(b.ms)}>
                <div
                  style={{
                    height: Math.max(2, (57 * b.ms) / max),
                    opacity: b.ms ? 1 : 0.2,
                  }}
                />
                <small>
                  {b.date === today
                    ? "今天"
                    : b.date.slice(5).replace("-", "/")}
                </small>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flow">
        <b>收听排行</b>
        <small className="spacer">
          按实际播放时间，满 1 秒计 1 次。暂停与跳转不累计。
        </small>
      </div>
      <div className="scroll sessionRows">
        {list.length === 0 ? (
          <div className="note">这段时间没有收听记录</div>
        ) : (
          list.map((stat, i) => {
            const t = map.get(stat.trackId);
            return (
              <div key={stat.trackId} className="flow qRow">
                <small>{String(i + 1).padStart(2, "0")}</small>
                <button
                  className="qTitle"
                  disabled={!t}
                  onClick={() => t && play(t)}
                >
                  <Play />
                  <b className="truncate">{t?.title ?? "已移除的曲目"}</b>
                </button>
                <small>{stat.plays} 次</small>
                <div className="meterBar">
                  <i style={{ width: (100 * stat.ms) / list[0].ms + "%" }} />
                </div>
                <b>{durationText(stat.ms)}</b>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function CacheShelf({
  tracks,
  open,
  progress,
}: {
  tracks: Track[];
  open: (t: Track) => void;
  progress: Record<string, number>;
}) {
  const [query, search] = useState(""),
    [only, filter] = useState(false);
  const cached = tracks.flatMap((t) => t.media.filter((a) => a.cached));
  const total = cached.reduce((n, a) => n + (a.bytes || 0), 0);
  const size = (n: number) => (n / 1048576).toFixed(2) + " MiB";
  const rows = tracks.filter(
    (t) =>
      (!only || t.media.some((a) => a.cached)) &&
      [t.title, t.artist, t.source, t.bvid]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="stack">
      <div className="flow">
        <HardDrive />
        <b className="spacer">
          {cached.length} 首离线音频　·　{size(total)}
        </b>
        <label className="flow">
          <input
            type="checkbox"
            checked={only}
            onChange={(e) => filter(e.target.checked)}
          />
          仅看已缓存
        </label>
      </div>
      <label className="flow">
        <Search />
        <input
          type="search"
          aria-label="搜索缓存"
          className="spacer"
          placeholder="歌曲、艺术家或来源"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <TrackList
        className="scroll sessionRows"
        height={51}
        rows={rows}
        empty={<div className="note">未找到曲目</div>}
      >
        {(t) => {
          const item = t.media.find((a) => a.cached),
            percent = progress[t.bvid || t.id];
          return (
            <div key={t.id} className="flow qRow">
              <small>{t.source}</small>
              <b className="truncate spacer">{t.title}</b>
              <small>
                {item
                  ? size(item.bytes || 0)
                  : percent != null
                    ? percent + "%"
                    : "未缓存"}
              </small>
              <button className="plain" onClick={() => open(t)}>
                <Headphones />
                管理音频
              </button>
            </div>
          );
        }}
      </TrackList>
      <small>
        本地文件、B 站与音频直链均可单曲管理。清除缓存会保留原始文件。
      </small>
    </div>
  );
}
