import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FolderOpen, Monitor } from "lucide-react";

export type Wall = {
  project: string;
  title: string;
  file: string;
  kind: string;
  live: boolean;
};
type Entry = Pick<Wall, "project" | "title" | "kind">;
export function Wallpapers({
  current,
  choose,
}: {
  current?: Wall;
  choose: (v: Wall) => void;
}) {
  const [items, setItems] = useState<Entry[]>([]),
    [busy, working] = useState(false),
    [note, setNote] = useState(""),
    [confirm, ask] = useState(false);
  async function act(action: string, path?: string) {
    if (busy) return;
    working(true);
    ask(false);
    setNote("");
    try {
      if (action === "list") {
        const found = await invoke<Entry[]>("wallpaper", { action });
        setItems(found);
        if (!found.length)
          setNote("未发现兼容项目。也可以直接选择 project.json。");
      } else {
        const result = await invoke<Wall | null>("wallpaper", { action, path });
        if (!result) return;
        if (action === "apply")
          setNote("已发送桌面切换指令，请查看 Wallpaper Engine。");
        else choose(result);
      }
    } catch (e) {
      setNote(String(e));
    } finally {
      working(false);
    }
  }
  return (
    <fieldset className="walls stack" disabled={busy}>
      <div className="flow">
        <button className="ghost" onClick={() => act("list")}>
          <Monitor />
          读取壁纸库
        </button>
        <button className="plain" onClick={() => act("choose")}>
          <FolderOpen />
          选择项目
        </button>
      </div>
      {!!items.length && (
        <select
          aria-label="已安装壁纸"
          value={
            current && items.some((i) => i.project === current.project)
              ? current.project
              : ""
          }
          onChange={(e) => act("preview", e.target.value)}
        >
          <option value="" disabled>
            选择壁纸 · {items.length} 项
          </option>
          {items.map(({ project, title, kind }) => (
            <option key={project} value={project}>
              {title} · {kind}
            </option>
          ))}
        </select>
      )}
      {current ? (
        <>
          <b className="truncate">{current.title}</b>
          <small>
            {current.live
              ? "播放器使用本地画面，视频静音循环。"
              : "播放器显示项目预览，完整场景由 Wallpaper Engine 渲染。"}
          </small>
          {current.kind !== "web" && (
            <button
              className={confirm ? "ghost" : "plain"}
              onClick={() =>
                confirm ? act("apply", current.project) : ask(true)
              }
            >
              {confirm
                ? "确认立即更改 Windows 桌面壁纸"
                : "同时应用到系统桌面…"}
            </button>
          )}
        </>
      ) : (
        <small>
          从正在运行的 Wallpaper Engine 读取项目，或选择壁纸文件夹中的
          project.json。只保存外观不会改变系统桌面。
        </small>
      )}
      {(note || busy) && (
        <small role="status">{busy ? "正在读取…" : note}</small>
      )}
    </fieldset>
  );
}
