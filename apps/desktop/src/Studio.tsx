import { Wallpapers } from "./Wallpapers";
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowUp,
  ArrowDown,
  Check,
  FolderOpen,
  RotateCcw,
  Plus,
  X,
  Play,
  SkipForward,
  SkipBack,
  Palette,
  AudioLines,
} from "lucide-react";
import {
  type Action,
  type Palette as PaletteName,
  type Look,
  resolveLook,
  keys,
  colors,
  captionStyle,
  palettes,
  shortcuts,
} from "./appearance";
import { Backdrop } from "./Backdrop";
import type { Asset, List, Settings, Track } from "./model";
import type { Playback } from "./native";

type Props = {
  settings: Settings;
  track?: Track;
  list?: List;
  lists: List[];
  art: string;
  asset?: Asset;
  pos: Playback;
  video: boolean;
  save: (v: Partial<Settings>) => void;
};
export function Studio({
  settings,
  track,
  list,
  lists,
  art,
  asset,
  pos,
  video,
  save,
}: Props) {
  const [draft, change] = useState(settings.looks ?? {}),
    [scope, select] = useState("global");
  const [link, connect] = useState(!!settings.browserLink);
  const [closeToTray, setCloseToTray] = useState(!!settings.closeToTray);
  const [tab, view] = useState(0),
    [chosen, allow] = useState(""),
    [error, report] = useState("");
  const options = keys(list?.id, track?.id);
  const field = draft[scope] ?? {};
  const v = resolveLook(
    { ...settings, looks: draft },
    options.slice(0, options.indexOf(scope) + 1),
  );
  const { dark, style } = colors(v);
  function patch(p: Partial<Look>) {
    const copy = { ...field, ...p };
    for (const k of Object.keys(copy) as (keyof Look)[])
      if (copy[k] === undefined) delete copy[k];
    change({ ...draft, [scope]: copy });
  }
  function reset() {
    const copy = { ...draft };
    delete copy[scope];
    change(copy);
  }
  const names: Record<string, string> = {
    ...shortcuts,
    ...Object.fromEntries(
      lists.map((l) => ["list:" + l.id, "歌单 · " + l.name]),
    ),
  };
  const [next, add] = useState<Action>();
  const available = Object.keys(names).filter(
    (k) => !v.actions.includes(k as Action),
  ) as Action[];
  const pick = next && available.includes(next) ? next : available[0];
  function shift(i: number, delta: number) {
    const actions = v.actions.slice();
    const [a] = actions.splice(i, 1);
    if (delta) actions.splice(i + delta, 0, a);
    patch({ actions });
  }
  function slider(
    k:
      | "size"
      | "radius"
      | "strength"
      | "blur"
      | "captionSize"
      | "captionAlpha"
      | "level",
    label: string,
    min: number,
    max: number,
    unit = "px",
  ) {
    return (
      <label className="sliderLine">
        <span>{label}</span>
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          value={v[k]}
          onChange={(e) => patch({ [k]: +e.target.value })}
        />
        <small>
          {v[k]} {unit}
        </small>
      </label>
    );
  }
  function tint(
    k: "paper" | "ink" | "accent" | "caption" | "subtitle" | "captionBg",
    label: string,
  ) {
    const color = v[k] || String((style as Record<string, string>)["--" + k]);
    return (
      <div className="flow colorWell">
        <label className="flow">
          <input
            type="color"
            aria-label={label}
            value={color}
            onChange={(e) => patch({ [k]: e.target.value })}
          />
          {label}
        </label>
        <small className="mono">{color}</small>
        <button
          className="icon"
          disabled={field[k] === undefined}
          title={"还原" + label}
          onClick={() => patch({ [k]: undefined })}
        >
          <RotateCcw />
        </button>
      </div>
    );
  }
  async function file() {
    try {
      const path = await invoke<string | null>("background_file");
      if (path) {
        allow(path);
        patch({ file: path, backdrop: "custom" });
        report("");
      }
    } catch (e) {
      report(String(e));
    }
  }
  return (
    <div className="studio">
      <div className="flow scopeLine">
        <select
          aria-label="外观应用范围"
          value={scope}
          onChange={(e) => select(e.target.value)}
        >
          <option value="global">全局外观</option>
          {list && <option value={"p:" + list.id}>歌单 · {list.name}</option>}
          {track && (
            <option value={"t:" + track.id}>单曲 · {track.title}</option>
          )}
        </select>
        <small className="spacer">
          单曲优先，其次是播放歌单和全局。未改的项目沿用上层设置。
        </small>
        <button className="plain" onClick={reset}>
          <RotateCcw />
          重置此范围
        </button>
      </div>
      <div className="studioGrid">
        <section className={"styleDemo " + (dark ? "dark" : "")} style={style}>
          <Backdrop
            look={v}
            art={art}
            asset={asset}
            video={video}
            pos={pos}
            sample
            chosen={chosen}
          />
          <div className="flow">
            <Palette />
            <small className="spacer">播放页预览</small>
            <AudioLines />
          </div>
          <div className={"sampleNow layout-" + v.layout}>
            {v.layout !== "lyrics" && (
              <img alt="" src={art} style={{ borderRadius: v.radius * 0.55 }} />
            )}
            <div className="min-w-0">
              <b className="truncate block">{track?.title || "潮汐来信"}</b>
              <small>{track?.artist || "Fermata"}</small>
              <p style={{ fontSize: Math.max(13, v.size * 0.65) }}>
                {track?.lyrics[0]?.lines[0]?.text || "潮水刚刚退去"}
              </p>
            </div>
          </div>
          {tab === 2 && (
            <div className="sampleActions">
              {v.actions.map((a) => (
                <small key={a}>{names[a]}</small>
              ))}
            </div>
          )}
          {tab === 3 && (
            <div className="sampleCaption" style={captionStyle(v)}>
              主歌词预览
              <small style={{ color: v.subtitle }}>副歌词 · Translation</small>
            </div>
          )}
          <div className="sampleTransport flow">
            <SkipBack />
            <span>
              <Play fill="currentColor" />
            </span>
            <SkipForward />
          </div>
        </section>
        <section className="styleTools">
          <div className="seg">
            {["主题", "背景", "布局", "字幕联动"].map((label, i) => (
              <button
                key={label}
                className={tab === i ? "chosen" : ""}
                onClick={() => view(i)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="scroll toolBody" key={tab}>
            {tab === 0 && (
              <>
                <div className="presetGrid">
                  {Object.entries(palettes).map(([id, p]) => (
                    <button
                      key={id}
                      className={"swatch " + (id === v.theme ? "current" : "")}
                      onClick={() =>
                        patch({
                          theme: id as PaletteName,
                          accent: "",
                          ink: "",
                          paper: "",
                        })
                      }
                      style={{ background: p[2], color: p[5] }}
                    >
                      <i style={{ background: p[7] }} />
                      {p[0]}
                      {id === v.theme && <Check />}
                    </button>
                  ))}
                </div>
                <b>自定义配色</b>
                {tint("accent", "强调色")}
                {tint("paper", "页面底色")}
                {tint("ink", "正文")}
              </>
            )}
            {tab === 1 && (
              <>
                <label className="flow">
                  背景图层
                  <select
                    aria-label="背景图层"
                    value={v.backdrop}
                    onChange={(e) =>
                      patch({ backdrop: e.target.value as Look["backdrop"] })
                    }
                  >
                    <option value="solid">纯色</option>
                    <option value="cover">当前封面</option>
                    <option value="mv">本地 MV 同步</option>
                    <option value="custom">自定义图片或视频</option>
                    <option value="wallpaper">Wallpaper Engine</option>
                  </select>
                </label>
                {v.backdrop === "wallpaper" && (
                  <Wallpapers
                    key={scope}
                    current={v.wallpaper}
                    choose={(wallpaper) => {
                      allow(wallpaper.file);
                      patch({ wallpaper });
                      report("");
                    }}
                  />
                )}
                {v.backdrop === "custom" && (
                  <>
                    <button className="ghost" onClick={file}>
                      <FolderOpen />
                      选择背景文件
                    </button>
                    <small className="truncate block">
                      {v.file.split(/[\\/]/).pop() ||
                        "请选择本机图片、MP4 或 WebM 视频"}
                    </small>
                  </>
                )}
                {v.backdrop === "mv" && (
                  <small>
                    仅在播放兼容的本地视频时同步，其余使用封面。不会请求站点视频。
                  </small>
                )}
                {v.backdrop !== "solid" && (
                  <>
                    {slider("blur", "背景模糊", 0, 55)}
                    {slider("strength", "图层不透明度", 0, 100, "%")}
                  </>
                )}
                <label className="flow">
                  <input
                    type="checkbox"
                    checked={v.library}
                    onChange={(e) => patch({ library: e.target.checked })}
                  />
                  同时用于曲库和编辑页
                </label>
                <label className="flow">
                  波形图层
                  <select
                    aria-label="波形图层"
                    value={v.wave}
                    onChange={(e) =>
                      patch({ wave: e.target.value as Look["wave"] })
                    }
                  >
                    <option value="off">关闭</option>
                    <option value="wave">旋律线</option>
                    <option value="bars">波峰</option>
                  </select>
                </label>
                {v.wave !== "off" && (
                  <>
                    {slider("level", "波形位置", 0, 80, "%")}
                    <label className="flow">
                      <input
                        type="checkbox"
                        checked={v.front}
                        onChange={(e) => patch({ front: e.target.checked })}
                      />
                      加强波形对比
                    </label>
                    <small>
                      波形跟随本地或缓存音频的播放位置。纯在线时显示进度线。
                    </small>
                  </>
                )}
                {error && <small className="danger">{error}</small>}
              </>
            )}
            {tab === 2 && (
              <>
                <label className="flow">
                  <input
                    type="checkbox"
                    checked={closeToTray}
                    onChange={(e) => setCloseToTray(e.target.checked)}
                  />
                  关闭主窗口时最小化到系统托盘（全局）
                </label>
                <small>
                  音乐和桌面歌词继续运行。单击任务栏右侧的 Fermata 图标恢复窗口，右键可退出。
                </small>
                <label className="flow">
                  播放页布局
                  <select
                    aria-label="播放页布局"
                    value={v.layout}
                    onChange={(e) =>
                      patch({ layout: e.target.value as Look["layout"] })
                    }
                  >
                    <option value="left">封面靠左</option>
                    <option value="right">封面靠右</option>
                    <option value="lyrics">歌词居中</option>
                  </select>
                </label>
                {slider("radius", "封面圆角", 0, 75)}
                {slider("size", "当前歌词字号", 15, 38)}
                <label className="flow">
                  快捷入口位置
                  <select
                    aria-label="快捷入口位置"
                    value={v.toolbar}
                    onChange={(e) =>
                      patch({ toolbar: e.target.value as Look["toolbar"] })
                    }
                  >
                    <option value="top">曲名上方</option>
                    <option value="middle">曲名下方</option>
                    <option value="bottom">歌词下方</option>
                  </select>
                </label>
                <b>播放页快捷入口</b>
                {v.actions.map((a, i) => (
                  <div className="flow shortcut" key={a}>
                    <span className="spacer truncate">
                      {names[a] || "已移除的歌单"}
                    </span>
                    <button
                      className="icon"
                      disabled={!i}
                      title="入口上移"
                      onClick={() => shift(i, -1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      className="icon"
                      disabled={i === v.actions.length - 1}
                      title="入口下移"
                      onClick={() => shift(i, 1)}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      className="icon"
                      title={"隐藏" + names[a]}
                      onClick={() => shift(i, 0)}
                    >
                      <X />
                    </button>
                  </div>
                ))}
                {!!pick && (
                  <div className="flow">
                    <select
                      className="spacer"
                      aria-label="选择快捷入口"
                      value={pick}
                      onChange={(e) => add(e.target.value as Action)}
                    >
                      {available.map((k) => (
                        <option key={k} value={k}>
                          {names[k]}
                        </option>
                      ))}
                    </select>
                    <button
                      className="ghost"
                      onClick={() => patch({ actions: [...v.actions, pick] })}
                    >
                      <Plus />
                      添加入口
                    </button>
                  </div>
                )}
              </>
            )}
            {tab === 3 && (
              <>
                <label className="flow">
                  <input
                    type="checkbox"
                    checked={link}
                    onChange={(e) => connect(e.target.checked)}
                  />
                  开启浏览器联动（全局）
                </label>
                <small>
                  安装并连接扩展后，匹配已收录的 B
                  站视频，同步双轨歌词与跳过区间，记录网页收听时长。关闭后停止新同步。
                </small>
                {slider("captionSize", "浮窗字号", 15, 34)}
                {slider("captionAlpha", "字幕底板", 0, 100, "%")}
                {tint("caption", "主歌词")}
                {tint("subtitle", "副歌词")}
                {tint("captionBg", "底板颜色")}
              </>
            )}
          </div>
        </section>
      </div>
      <div className="flow studioEnd">
        <small className="spacer">关闭窗口放弃本次更改</small>
        <button
          className="primary"
          onClick={() => save({ looks: draft, browserLink: link, closeToTray })}
        >
          <Check />
          保存外观
        </button>
      </div>
    </div>
  );
}
