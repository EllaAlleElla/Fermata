import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  Download,
  Trash2,
  Headphones,
  Languages,
  RefreshCw,
} from "lucide-react";
import { fmt, type Track, type Lyric, setPrimary, setSecondary } from "./model";

type Choice = { id: string; name: string; readable: boolean };
type Reply = { available: Choice[]; lyrics: Lyric[]; errors: string[] };
export const subtitles = (bvid: string, ids?: string[]) =>
  invoke<Reply>("bili_cc", { bvid, ids });

type Props = {
  track: Track;
  percent?: number;
  cache: (remove: boolean) => Promise<void>;
  attach: (items: Lyric[]) => void;
  roles: (lyrics: Lyric[]) => void;
};
export function Resources({ track, percent, cache, attach, roles }: Props) {
  const [choices, show] = useState<Choice[]>(),
    [selected, choose] = useState<string[]>([]),
    [loading, busy] = useState(false),
    [message, say] = useState(""),
    [confirm, ask] = useState(false),
    [problem, report] = useState("");
  const item = track.media.find((a) => a.cached);
  const existing = new Set(track.lyrics.map((l) => l.ccId));
  const queued = selected.filter((id) => !existing.has(id));
  async function lookup(ids?: string[]) {
    busy(true);
    say("");
    try {
      const r = await subtitles(track.bvid!, ids);
      show(r.available);
      if (ids) {
        if (r.lyrics.length) attach(r.lyrics);
        say(
          [
            r.lyrics.length
              ? "已导入 " + r.lyrics.length + " 轨"
              : "未取得可导入的字幕",
            ...r.errors,
          ].join(" · "),
        );
        choose([]);
      } else
        choose(
          r.available
            .filter((c) => c.readable && !existing.has(c.id))
            .slice(0, 2)
            .map((c) => c.id),
        );
    } catch (e) {
      say(String(e));
    } finally {
      busy(false);
    }
  }
  async function store(remove: boolean) {
    report("");
    ask(false);
    try {
      await cache(remove);
    } catch (e) {
      report(String(e));
    }
  }
  const secondary = track.lyrics.findIndex((l, i) => i > 0 && l.secondary);
  return (
    <div className="stack resources">
      <div>
        <h3 className="truncate">{track.title}</h3>
        <small>
          {track.bvid || track.source}　·　
          {track.artist || track.owner || track.source}
        </small>
      </div>
      <section className="cachePanel stack">
        <div className="flow">
          <Headphones />
          <div className="spacer">
            <b>
              {item
                ? "音频已缓存"
                : percent != null
                  ? "缓存音频 " + percent + "%"
                  : "离线音频"}
            </b>
            <small>
              {item
                ? fmt(item.duration) +
                  "　·　" +
                  ((item.bytes || 0) / 1048576).toFixed(2) +
                  " MiB　·　仅音频"
                : track.bvid
                  ? "独立音轨，不请求视频流"
                  : track.direct
                    ? "保存公开直链的音频副本"
                    : "无损复制第一条音轨，保留原始文件"}
            </small>
          </div>
          {item ? (
            <button
              className="ghost"
              disabled={percent != null}
              onClick={() => ask(!confirm)}
            >
              <Trash2 />
              清除缓存
            </button>
          ) : (
            <button
              className="primary"
              disabled={percent != null}
              onClick={() => store(false)}
            >
              <Download />
              {percent != null ? "缓存中…" : "缓存音频"}
            </button>
          )}
        </div>
        {percent != null && <progress max={100} value={percent} />}
        {confirm && (
          <div className="flow">
            <small className="spacer">
              会停止本首缓存播放，保留歌曲、歌词和原文件。
            </small>
            <button className="plain danger" onClick={() => store(true)}>
              确认清除
            </button>
          </div>
        )}
        {problem && (
          <small className="danger" role="alert">
            {problem}
          </small>
        )}
        <small>
          {item
            ? "「本地优先」可直接播放缓存，断网时按播放规则处理。"
            : "仅缓存你有权保存且原站允许下载的内容，单首上限 512 MiB。"}
        </small>
      </section>
      {track.bvid && (
        <section className="stack">
          <div className="flow">
            <Languages />
            <b className="spacer">原站 CC 字幕</b>
            <button
              className="ghost"
              onClick={() => lookup()}
              disabled={loading}
            >
              <RefreshCw />
              {loading ? "读取中…" : choices ? "重新读取" : "读取字幕"}
            </button>
          </div>
          {choices && (
            <div className="ccChoices">
              {choices.length ? (
                choices.map((c) => (
                  <label className="flow" key={c.id}>
                    <input
                      type="checkbox"
                      disabled={!c.readable || existing.has(c.id) || loading}
                      checked={existing.has(c.id) || selected.includes(c.id)}
                      onChange={(e) =>
                        choose(
                          e.target.checked
                            ? [...selected, c.id]
                            : selected.filter((id) => id !== c.id),
                        )
                      }
                    />
                    <span className="spacer">{c.name}</span>
                    {existing.has(c.id) ? (
                      <small>已导入</small>
                    ) : !c.readable ? (
                      <small>原站未提供正文</small>
                    ) : null}
                  </label>
                ))
              ) : (
                <small>本次未读到字幕，可能没有 CC 或需要登录。</small>
              )}
            </div>
          )}
          {choices?.some((c) => !c.readable) && (
            <small>
              可用浏览器扩展读取当前视频页开放的 CC，或在「歌词对轴 →
              导入字幕」选择 BCC、JSON、SRT 等 文件。
            </small>
          )}
          {queued.length > 0 && (
            <button
              className="primary"
              disabled={loading}
              onClick={() => lookup(queued)}
            >
              <Check />
              导入所选 {queued.length} 轨
            </button>
          )}
          {message && <small role="status">{message}</small>}
        </section>
      )}
      {track.lyrics.length > 0 && (
        <section className="stack trackRoles">
          <b>
            歌词显示　<small>共 {track.lyrics.length} 轨</small>
          </b>
          <div className="pair">
            <label>
              主歌词
              <select
                value={0}
                onChange={(e) =>
                  roles(setPrimary(track.lyrics, +e.target.value))
                }
              >
                {track.lyrics.map((l, i) => (
                  <option key={i} value={i}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              副歌词
              <select
                value={secondary}
                onChange={(e) =>
                  roles(setSecondary(track.lyrics, +e.target.value))
                }
              >
                <option value={-1}>关闭</option>
                {track.lyrics.map(
                  (l, i) =>
                    i > 0 && (
                      <option key={i} value={i}>
                        {l.name}
                      </option>
                    ),
                )}
              </select>
            </label>
          </div>
          <small>
            主副轨独立计时，同步显示在播放页和桌面歌词。可在「歌词对轴」逐轨编辑和移除。
          </small>
        </section>
      )}
    </div>
  );
}
