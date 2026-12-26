import { useState, useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen, emitTo } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import {
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat1,
  ListMusic,
  MonitorUp,
  SquareArrowOutUpRight,
  GripHorizontal,
} from "lucide-react";
import type { Settings } from "./model";
import { modes } from "./QueuePanel";
import { base, colors, type Palette } from "./appearance";

export type WheelState = {
  title: string;
  active: boolean;
  mode: Settings["mode"];
  lists: { id: string; name: string }[];
  context: string;
  theme: Palette;
  accent: string;
};
export type WheelCommand = {
  op: "toggle" | "next" | "back" | "mode" | "playlist" | "float";
  id?: string;
};
export function Wheel() {
  const [state, update] = useState<WheelState>({
    title: "Fermata",
    active: false,
    mode: "order",
    lists: [],
    context: "",
    theme: "pine",
    accent: "",
  });
  useEffect(() => {
    const off = listen<WheelState>("wheel-state", (e) => update(e.payload));
    void off.then(() => emitTo("main", "wheel-ready"));
    return () => {
      void off.then((f) => f());
    };
  }, []);
  const action = (op: WheelCommand["op"], id?: string) =>
    void emitTo("main", "wheel-command", { op, id });
  const { style, dark } = colors({
    ...base,
    theme: state.theme,
    accent: state.accent,
  });
  return (
    <div className={"wheelBox " + (dark ? "dark" : "")} style={style}>
      <div className="wheelDisc">
        <button
          className="orbit modeKey"
          aria-label={modes[state.mode]}
          title={modes[state.mode]}
          onClick={() => action("mode")}
        >
          {state.mode === "random" ? (
            <Shuffle />
          ) : state.mode === "one" ? (
            <Repeat1 />
          ) : state.mode === "order" ? (
            <ListMusic />
          ) : (
            <Pause />
          )}
          <small>{modes[state.mode]}</small>
        </button>
        <button
          className="orbit prevKey"
          title="上一首"
          onClick={() => action("back")}
        >
          <SkipBack fill="currentColor" />
        </button>
        <button
          className="orbit nextKey"
          title="下一首"
          onClick={() => action("next")}
        >
          <SkipForward fill="currentColor" />
        </button>
        <button
          className="orbit toggleKey"
          title={state.active ? "暂停" : "播放"}
          onClick={() => action("toggle")}
        >
          {state.active ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </button>
        <button
          className="orbit expandKey"
          title="显示主窗口"
          onClick={() => invoke("window_action", { action: "show" })}
        >
          <SquareArrowOutUpRight />
        </button>
        <button
          className="orbit lyricsKey"
          title="桌面歌词"
          onClick={() => action("float")}
        >
          <MonitorUp />
        </button>
        <button
          className="orbit closeKey"
          title="关闭轮盘"
          onClick={() => getCurrentWindow().close()}
        >
          <X />
        </button>
        <div className="grip" data-tauri-drag-region>
          <GripHorizontal />
        </div>
        <div
          className="wheelTitle truncate"
          data-tauri-drag-region
          title={state.title}
        >
          {state.title}
        </div>
      </div>
      <select
        aria-label="切换歌单"
        value={
          state.lists.some((l) => l.id === state.context) ? state.context : ""
        }
        onChange={(e) => action("playlist", e.target.value)}
      >
        <option disabled value="">
          切换歌单
        </option>
        <option value="all">全部音乐</option>
        {state.lists.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </div>
  );
}
