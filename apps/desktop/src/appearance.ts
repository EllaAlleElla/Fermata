import type { CSSProperties } from "react";
import type { Settings } from "./model";
export const palettes = {
  paper: [
    "暖纸",
    "light",
    "#f9f9f5",
    "#eef1ea",
    "#fffffb",
    "#183433",
    "#526966",
    "#07675d",
    "#bd4b2a",
  ],
  pine: [
    "松夜",
    "dark",
    "#192120",
    "#202b29",
    "#293634",
    "#edf3e9",
    "#afc2bd",
    "#7bdbca",
    "#ffaa75",
  ],
  coast: [
    "浅湾",
    "light",
    "#eff6fa",
    "#e1edf4",
    "#fbfdff",
    "#122e49",
    "#415d73",
    "#1d5b97",
    "#a85837",
  ],
  dusk: [
    "暮紫",
    "dark",
    "#201d30",
    "#292438",
    "#332e48",
    "#f7efff",
    "#c2b8d8",
    "#d6b5ff",
    "#ffb18d",
  ],
  apricot: [
    "杏桃",
    "light",
    "#fff6eb",
    "#f8e9dc",
    "#fffdf8",
    "#452e29",
    "#78534e",
    "#963d37",
    "#a45621",
  ],
  midnight: [
    "深海",
    "dark",
    "#0e192a",
    "#142236",
    "#1a2b44",
    "#f1f7ff",
    "#afc6db",
    "#92d7fc",
    "#ffb899",
  ],
} as const;
export type Palette = keyof typeof palettes;
export const shortcuts = {
  edit: "编辑资料",
  rules: "播放规则",
  collect: "收藏到歌单",
  resources: "音频缓存与字幕",
  original: "打开原站",
  clip: "剪辑",
  editor: "歌词对轴",
  queue: "队列",
  stats: "统计",
  shelf: "缓存",
  wheel: "轮盘",
  float: "桌面歌词",
  style: "外观",
};
export type Action = keyof typeof shortcuts | `list:${string}`;
export type Look = {
  theme: Palette;
  accent: string;
  paper: string;
  ink: string;
  layout: "left" | "right" | "lyrics";
  size: number;
  radius: number;
  backdrop: "solid" | "cover" | "mv" | "custom" | "wallpaper";
  wallpaper?: import("./Wallpapers").Wall;
  file: string;
  blur: number;
  strength: number;
  library: boolean;
  wave: "off" | "wave" | "bars";
  front: boolean;
  toolbar: "top" | "middle" | "bottom";
  level: number;
  actions: Action[];
  caption: string;
  subtitle: string;
  captionBg: string;
  captionAlpha: number;
  captionSize: number;
};
export type Looks = Record<string, Partial<Look>>;
export const base: Look = {
  theme: "paper",
  paper: "",
  accent: "",
  ink: "",
  layout: "left",
  size: 20,
  radius: 8,
  backdrop: "solid",
  file: "",
  blur: 22,
  strength: 34,
  library: false,
  wave: "off",
  front: false,
  toolbar: "middle",
  level: 0,
  actions: ["edit", "rules", "collect", "resources", "original"],
  caption: "#fffdf0",
  subtitle: "#badfd8",
  captionBg: "#112c29",
  captionAlpha: 84,
  captionSize: 23,
};
export function keys(playlist?: string, song?: string) {
  return [
    "global",
    ...(playlist ? ["p:" + playlist] : []),
    ...(song ? ["t:" + song] : []),
  ];
}
export function resolveLook(
  s: Pick<Settings, "dark" | "looks">,
  scopes: string[],
): Look {
  const result = {
    ...base,
    theme: s.dark ? ("pine" as const) : ("paper" as const),
  };
  for (const key of scopes) Object.assign(result, s.looks?.[key]);
  return result;
}
export function onColor(hex: string) {
  const l = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) =>
      v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4),
    );
  return l[0] * 0.2126 + l[1] * 0.7152 + l[2] * 0.0722 > 0.18
    ? "#0c181a"
    : "#ffffff";
}
export function colors(v: Look) {
  const [, tone, bg, panel, raised, ink, mid, accent, hot] = palettes[v.theme];
  const dark = tone === "dark",
    a = v.accent || accent;
  const style = {
    "--paper": v.paper || bg,
    "--panel": panel,
    "--raised": raised,
    "--ink": v.ink || ink,
    "--mid": mid,
    "--accent": a,
    "--on": onColor(a),
    "--hot": hot,
    "--dim": "color-mix(in srgb,var(--mid) 60%,var(--panel))",
    "--tint": "color-mix(in srgb,var(--accent) 12%,var(--paper))",
    "--line": "color-mix(in srgb,var(--mid) 17%,var(--paper))",
    "--lyric": v.size + "px",
    "--curve": v.radius + "px",
  } as CSSProperties;
  return { dark, style };
}
export function captionStyle(v: Look): CSSProperties {
  return {
    color: v.caption,
    fontSize: v.captionSize,
    backgroundColor:
      v.captionBg +
      Math.round((255 * v.captionAlpha) / 100)
        .toString(16)
        .padStart(2, "0"),
  };
}
