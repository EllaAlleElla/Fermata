import type { Settings, Track, Metadata } from "./model";
export const targets = {
  title: "歌名",
  artist: "演唱者",
  author: "词曲作者",
  album: "专辑",
};
export const extras = {
  description: "视频简介",
  owner: "UP 主名称和 ID",
  profile: "个人介绍",
  pinned: "置顶评论",
};
export const layouts = {
  auto: "按语义判断",
  artistFirst: "演唱者在前",
  titleFirst: "歌名在前",
};
export type Recipe = {
  layout: keyof typeof layouts;
  fields: (keyof Metadata)[];
  extras: (keyof typeof extras)[];
};
export function sourceKey(t: Track) {
  if (t.direct) {
    try {
      return "直链 · " + new URL(t.direct).hostname;
    } catch {
      return t.source;
    }
  }
  return t.source;
}
export function recipeFor(s: Settings, key: string): Recipe {
  return (
    s.recipes?.[key] ??
    (key.startsWith("直链 · ") ? s.recipes?.["音频直链"] : undefined) ?? {
      layout: "auto",
      fields: ["title", "artist", "author", "album"],
      extras:
        key === "B 站" ? ["description", "owner", "profile", "pinned"] : [],
    }
  );
}
export function batches(
  s: Settings,
  tracks: Track[],
  size: number,
  extended: boolean,
) {
  const groups = new Map<string, Track[]>();
  for (const track of tracks) {
    const key = sourceKey(track);
    if (
      extended &&
      (key !== "B 站" || !track.bvid || !recipeFor(s, key).extras.length)
    )
      continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(track);
  }
  return Array.from(groups).flatMap(([key, group]) => {
    const n = Math.max(1, Math.min(size || 1, 30));
    return Array.from({ length: Math.ceil(group.length / n) }, (_, i) => ({
      key,
      recipe: recipeFor(s, key),
      rows: group.slice(i * n, (i + 1) * n),
    }));
  });
}
