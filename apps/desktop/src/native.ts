import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { changes, defaults, type Library } from "./model";
export type Playback = {
  time: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  volume: number;
  width: number;
  idle: boolean;
};
export const idle: Playback = {
  time: 0,
  duration: 0,
  paused: true,
  ended: false,
  volume: 70,
  width: 0,
  idle: true,
};
let web = false;
let transition = Promise.resolve();
export function changeSource(
  bvid?: string,
  volume = 70,
  at = 0,
  paused = false,
) {
  const next = transition.then(async () => {
    if (web) {
      await invoke("web_control", { op: "stop" });
      web = false;
    }
    if (bvid) {
      await invoke("control", { op: "stop" }).catch(() => {});
      await invoke("web_control", {
        op: "open",
        bvid,
        value: volume,
        at,
        paused,
      });
      web = true;
    }
  });
  transition = next.catch(() => {});
  return next;
}
export const control = (op: string, value?: number, rect?: number[]) => {
  if (op === "stop")
    return changeSource().then(() => invoke<Playback>("control", { op }));
  return invoke<Playback>(web ? "web_control" : "control", { op, value, rect });
};
export function useLibrary() {
  const beforeClose = useRef<() => void>(() => {});
  const [data, set] = useState<Library>({
    tracks: [],
    lists: [],
    settings: defaults,
  });
  const [status, setStatus] = useState("读取中");
  const [error, setError] = useState("");
  const current = useRef(data),
    rev = useRef(-1),
    writing = useRef(false),
    last = useRef<Library | null>(null);
  const flush = async () => {
    if (rev.current < 0) return;
    if (writing.current) {
      while (writing.current)
        await new Promise((resolve) => setTimeout(resolve, 30));
      return;
    }
    writing.current = true;
    try {
      while (last.current !== current.current) {
        const snap = current.current;
        setStatus("保存中");
        rev.current = await invoke<number>("save_library", {
          data: changes(last.current!, snap),
          revision: rev.current,
        });
        last.current = snap;
      }
      setStatus("已保存");
      setError("");
    } catch (e) {
      setError(String(e));
      setStatus("保存失败");
    } finally {
      writing.current = false;
    }
  };
  const update = (fn: (l: Library) => Library) => {
    if (rev.current < 0) throw Error("尚未载入资料库");
    const next = fn(current.current);
    current.current = next;
    set(next);
    void flush();
  };
  useEffect(() => {
    invoke<Library & { rev: number }>("load_library")
      .then(({ tracks, lists, settings, listening, rev: r }) => {
        const initial = {
          tracks,
          listening,
          lists,
          settings: { ...defaults, ...settings },
        };
        last.current = current.current = initial;
        rev.current = r;
        set(initial);
        setStatus("已保存");
      })
      .catch((e) => {
        setError(String(e));
        setStatus("打开失败");
      });
  }, []);
  useEffect(() => {
    const win = getCurrentWindow();
    let closing = false,
      warned = false;
    async function close(quit: boolean) {
      if (closing) return;
      closing = true;
      try {
        if (!warned) beforeClose.current();
        if (!warned && rev.current >= 0) {
          await flush();
          if (last.current !== current.current) {
            warned = true;
            await invoke("window_action", { action: "show" });
            setError("数据未能保存。再次关闭将丢失未保存内容。");
            return;
          }
        }
        if (!quit && !warned && current.current.settings.closeToTray) {
          await invoke("window_action", { action: "tray" });
          return;
        }
        await win.destroy();
      } catch (e) {
        setError(String(e));
      } finally {
        closing = false;
      }
    }
    const stop = win.onCloseRequested((event) => {
      event.preventDefault();
      return close(false);
    });
    const quit = win.listen("tray-quit", () => close(true));
    return () => {
      stop.then((off) => off());
      quit.then((off) => off());
    };
  }, []);
  return { data, current, update, status, error, flush, beforeClose };
}
