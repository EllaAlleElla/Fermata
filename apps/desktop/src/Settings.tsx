import { RecipeEditor } from "./RecipeEditor";
import { extras, recipeFor } from "./recipes";
import { TrackList } from "./TrackList";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import {
  rules,
  route,
  uid,
  type Track,
  type Rule,
  type List,
  type Settings,
  type Profile,
  type Metadata,
  type Imported,
} from "./model";
type Base = {
  settings: Settings;
  set: (s: Partial<Settings>) => void;
  notify: (s: string) => void;
};
export function Policies({
  track,
  list,
  save,
  setList,
  settings,
  set,
}: Base & {
  track: Track;
  list?: List;
  save: (t: Track) => void;
  setList: (l: List) => void;
}) {
  const [net, network] = useState(navigator.onLine);
  const { order, value, why } = rules(settings, track, list);
  const active = route(value, track.media, track.bvid, net);
  const options = {
    channel: {
      local: "本地优先",
      online: "原站优先",
      onlyLocal: "仅本地",
      onlyOnline: "仅原站",
    },
    video: { audio: "纯音频", video: "带视频" },
    offline: { local: "使用本地", stop: "停止", skip: "跳过" },
  };
  function change(level: string, key: keyof Rule, s: string) {
    const next = { ...order.find((o) => o.name === level)?.value } as Rule;
    if (s) Object.assign(next, { [key]: s });
    else delete next[key];
    if (level === "单曲") save({ ...track, rule: next });
    else if (level === "全局") set({ global: next });
    else if (level.startsWith("来源"))
      set({ sources: { ...settings.sources, [track.source]: next } });
    else if (list) setList({ ...list, rule: next });
  }
  return (
    <div className="stack">
      <strong>{track.title}</strong>
      {list ? (
        <label className="flow">
          歌单「{list.name}」位置
          <select
            value={list.position}
            onChange={(e) => setList({ ...list, position: +e.target.value })}
          >
            {["单曲之前", "来源之前", "全局之前", "全局之后"].map((v, i) => (
              <option key={v} value={i}>
                {v}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <small>从歌单进入可设置该歌单的优先级。</small>
      )}
      <div className="policies">
        <div>优先级从高到低</div>
        <div>首选渠道</div>
        <div>画面</div>
        <div>无网络时</div>
        {order.flatMap((o) => [
          <strong key={o.name} className="truncate">
            {o.name}
          </strong>,
          ...(["channel", "video", "offline"] as const).map((key) => (
            <select
              key={o.name + key}
              aria-label={o.name + " " + key}
              className={why(key) === o.name ? "winner" : ""}
              value={o.value[key] || ""}
              onChange={(e) => change(o.name, key, e.target.value)}
            >
              {o.name !== "全局" && <option value="">继承</option>}
              {Object.entries(options[key]).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          )),
        ])}
      </div>
      <label className="flow">
        <input
          type="checkbox"
          checked={net}
          onChange={(e) => network(e.target.checked)}
        />
        模拟联网
      </label>
      <div className="note">
        <b>
          试算结果　
          {active.web
            ? value.video === "video"
              ? "内嵌原站播放器"
              : "原站独立音轨 · 不加载视频"
            : active.asset
              ? "本地播放 · " +
                (value.video === "video" && active.asset.video
                  ? "带视频"
                  : "纯音频")
              : active.reason + (active.skip ? " · 跳过" : "")}
        </b>
        <p>
          渠道来自「{why("channel")}」，画面来自「{why("video")}
          」。修改在下次点播时生效。纯音频模式不请求视频流，原站未提供独立音轨时会提示。
        </p>
      </div>
    </div>
  );
}
export function Profiles({
  settings,
  set,
  notify,
  analyze,
  rows,
  visible,
  busy,
}: Base & {
  analyze: (p: Profile, ids: string[], supplement: boolean) => void;
  rows: Track[];
  visible: Track[];
  busy: string;
}) {
  const fresh = (): Profile => ({
    id: uid(),
    name: "新预设",
    url: "",
    model: "",
    size: 10,
  });
  const [design, designing] = useState(false);
  const saved = settings.profiles.find((p) => p.id === settings.active);
  const [draft, edit] = useState<Profile>(saved ?? fresh()),
    [key, secret] = useState(""),
    [scope, range] = useState("custom"),
    [query, search] = useState(""),
    [checked, check] = useState(
      new Set(rows.length === 1 ? rows.map((t) => t.id) : []),
    ),
    [supplement, more] = useState(false),
    [models, listModels] = useState<string[]>([]),
    [loading, load] = useState(false),
    [editing, configure] = useState(!saved);
  const visibleIds = new Set(visible.map((t) => t.id));
  const filtered = rows.filter((t) =>
    [t.title, t.original, t.bvid, t.artist, t.owner]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const here = rows.filter((t) => visibleIds.has(t.id));
  const selection =
    scope === "all"
      ? rows
      : scope === "here"
        ? here
        : rows.filter((t) => checked.has(t.id));
  const total = selection.length;
  const local = (() => {
    try {
      return ["localhost", "127.0.0.1", "[::1]"].includes(
        new URL(draft.url).hostname,
      );
    } catch {
      return false;
    }
  })();
  function select(id: string, preset?: Profile) {
    edit(preset ?? settings.profiles.find((x) => x.id === id) ?? fresh());
    listModels([]);
    configure(!id);
    secret("");
    set({ active: id });
  }
  async function discover() {
    load(true);
    try {
      const ids = await invoke<string[]>("models", { profile: draft });
      listModels(ids);
      edit({
        ...draft,
        model: ids.includes(draft.model) ? draft.model : ids[0],
      });
    } catch (e) {
      notify(String(e));
    } finally {
      load(false);
    }
  }
  async function persist() {
    const url = new URL(draft.url);
    if (
      !(url.protocol === "https:" || (url.protocol === "http:" && local)) ||
      url.search ||
      url.password ||
      url.username ||
      url.hash
    )
      throw Error("需要 HTTPS 或本地 HTTP 服务，请勿在地址中加入密钥");
    if (!draft.model.trim() || !draft.name.trim())
      throw Error("请填写名称和模型");
    if (key) await invoke("secret", { profile: draft, token: key });
    secret("");
    set({
      active: draft.id,
      profiles: [...settings.profiles.filter((x) => x.id !== draft.id), draft],
    });
    configure(false);
    // The collapsed profile summary confirms the save without covering the action.
  }
  if (design)
    return (
      <RecipeEditor
        settings={settings}
        set={set}
        tracks={visible}
        profile={saved}
        close={() => designing(false)}
      />
    );
  const extra = recipeFor(settings, "B 站").extras;
  return (
    <div className="stack">
      <fieldset className="stack" disabled={!!busy || loading}>
        <div className="flow">
          <label className="spacer">
            选择预设
            <select
              value={saved?.id ?? ""}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">＋ 新预设</option>
              {settings.profiles.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button className="plain" onClick={() => designing(true)}>
            来源流程
          </button>
          <button className="ghost" onClick={() => configure(!editing)}>
            {editing ? "收起配置" : "配置模型"}
          </button>
        </div>
        {editing && (
          <div className="stack aiConfig">
            <div className="flow">
              <small>新建本机预设</small>
              <button
                className="ghost"
                onClick={() =>
                  select("", {
                    ...fresh(),
                    name: "Ollama",
                    url: "http://127.0.0.1:11434/v1",
                    fast: true,
                    size: 3,
                  })
                }
              >
                Ollama
              </button>
              <button
                className="ghost"
                onClick={() =>
                  select("", {
                    ...fresh(),
                    name: "LM Studio",
                    url: "http://127.0.0.1:1234/v1",
                    size: 3,
                  })
                }
              >
                LM Studio
              </button>
            </div>
            <div className="pair">
              <label>
                预设名称
                <input
                  value={draft.name}
                  onChange={(e) => edit({ ...draft, name: e.target.value })}
                />
              </label>
              <label>
                模型
                <input
                  value={draft.model}
                  placeholder="模型 ID"
                  list="local-models"
                  onChange={(e) => edit({ ...draft, model: e.target.value })}
                />
              </label>
            </div>
            <label>
              兼容 OpenAI 的 API 地址
              <input
                placeholder="https://…/v1"
                value={draft.url}
                onChange={(e) => {
                  listModels([]);
                  edit({ ...draft, url: e.target.value });
                }}
              />
            </label>
            {local && (
              <div className="flow">
                <button className="ghost" onClick={discover}>
                  {loading ? "读取中…" : "读取本机模型"}
                </button>
                {models.length ? (
                  <select
                    aria-label="本机模型列表"
                    className="min-w-0 spacer"
                    value={draft.model}
                    onChange={(e) => edit({ ...draft, model: e.target.value })}
                  >
                    {models.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                ) : (
                  <small>请先启动服务。无需认证时可留空密钥。</small>
                )}
                <datalist id="local-models">
                  {models.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </datalist>
              </div>
            )}
            {local && (
              <label className="flow">
                <input
                  type="checkbox"
                  checked={draft.fast ?? false}
                  onChange={(e) => edit({ ...draft, fast: e.target.checked })}
                />
                快速整理 · 直接生成歌曲字段（仅 Ollama）
              </label>
            )}
            <div className="pair">
              <label>
                密钥
                <input
                  autoComplete="off"
                  type="password"
                  value={key}
                  placeholder="保留已有密钥或不使用"
                  onChange={(e) => secret(e.target.value)}
                />
              </label>
              <label>
                每批条数
                <input
                  type="number"
                  value={draft.size}
                  min={1}
                  max={30}
                  onChange={(e) =>
                    edit({
                      ...draft,
                      size: Math.max(
                        1,
                        Math.min(30, Math.round(+e.target.value)),
                      ),
                    })
                  }
                />
              </label>
            </div>
            <div className="flow">
              <button
                className="ghost"
                onClick={() => persist().catch((e) => notify(String(e)))}
              >
                保存预设
              </button>
              {saved && (
                <button
                  className="plain"
                  onClick={() =>
                    invoke("secret", { profile: saved, token: "" })
                      .then(() => notify("已清除当前预设密钥"))
                      .catch((e) => notify(String(e)))
                  }
                >
                  清除密钥
                </button>
              )}
            </div>
          </div>
        )}
        {saved && !editing && (
          <small className="truncate" title={saved.url}>
            {local ? "本机服务" : "远程服务"}　·　{saved.model}　·　每批{" "}
            {saved.size} 首
          </small>
        )}
        <label>
          整理范围
          <select value={scope} onChange={(e) => range(e.target.value)}>
            <option value="custom">手动多选 · 已选 {checked.size} 首</option>
            <option value="here">当前列表待整理 · {here.length} 首</option>
            <option value="all">全部待整理 · {rows.length} 首</option>
          </select>
        </label>
        {scope === "custom" && (
          <div className="aiPick">
            <div className="flow">
              <input
                className="min-w-0 spacer"
                placeholder="搜索歌名、UP 主或 BV 号"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <button
                className="plain"
                disabled={!filtered.length}
                onClick={() => check(new Set([filtered[0].id]))}
              >
                只选第一首
              </button>
              <button className="plain" onClick={() => check(new Set())}>
                清空
              </button>
            </div>
            <TrackList
              key={query}
              rows={filtered}
              height={40}
              className="aiList"
              empty={
                <small>
                  {rows.length ? "没有匹配的歌曲" : "没有待整理的未锁定歌曲"}
                </small>
              }
            >
              {(t) => (
                <label key={t.id} className="flow">
                  <input
                    type="checkbox"
                    checked={checked.has(t.id)}
                    onChange={(e) => {
                      const next = new Set(checked);
                      if (e.target.checked) next.add(t.id);
                      else next.delete(t.id);
                      check(next);
                    }}
                  />
                  <span className="truncate spacer" title={t.original}>
                    {t.title || t.original}
                  </span>
                  <small>{t.bvid || t.source}</small>
                </label>
              )}
            </TrackList>
          </div>
        )}
        <label className="flow">
          <input
            type="checkbox"
            disabled={!extra.length}
            checked={supplement && !!extra.length}
            onChange={(e) => more(e.target.checked)}
          />
          标题信息不足时，联网补查 B 站资料
        </label>
        <div className="note">
          仅向{local ? "本机接口" : "所选服务（可能收费）"}
          发送选中歌曲的编号和标题。
          {supplement && !!extra.length
            ? "仍不完整的 B 站歌曲会追加" +
              extra.map((k) => extras[k]).join("、") +
              "。"
            : ""}
          跳过已锁定歌曲，音视频文件留在本机。
        </div>
      </fieldset>
      <button
        className="primary"
        disabled={
          !saved ||
          loading ||
          !!key ||
          !!busy ||
          !total ||
          JSON.stringify(saved) !== JSON.stringify(draft)
        }
        onClick={() =>
          saved &&
          analyze(
            saved,
            selection.map((t) => t.id),
            supplement,
          )
        }
      >
        {busy || "确认发送并整理 " + total + " 首"}
      </button>
    </div>
  );
}
export function Details({
  track,
  save,
  link,
  remove,
}: {
  track: Track;
  save: (t: Track) => void;
  link: (t: Track) => void;
  remove: () => void;
}) {
  const [draft, edit] = useState(track),
    [confirm, setConfirm] = useState(false);
  const [matching, match] = useState(false),
    [hint, hintText] = useState("");
  async function refresh() {
    if (!draft.project) return;
    match(true);
    try {
      const { project, asset } = await invoke<Imported>("refresh_project", {
        path: draft.project.path,
      });
      if (!project) return;
      edit({
        ...draft,
        project,
        media: asset
          ? [
              asset,
              ...draft.media.filter(
                (a) => a.path.toLowerCase() !== asset.path.toLowerCase(),
              ),
            ]
          : draft.media,
      });
      hintText(
        asset
          ? "已匹配，保存资料后优先使用新导出。"
          : "没找到同名音频，已保留原关联。",
      );
    } catch (e) {
      hintText(String(e));
    } finally {
      match(false);
    }
  }
  const keys: Record<keyof Metadata, string> = {
    title: "歌名",
    artist: "演唱者",
    author: "词曲作者",
    album: "专辑",
  };
  return (
    <div className="stack">
      <div className="pair">
        {(Object.keys(keys) as (keyof Metadata)[]).map((k) => (
          <label key={k}>
            {keys[k]}
            <input
              value={draft[k]}
              onChange={(e) =>
                edit({ ...draft, [k]: e.target.value, locked: true })
              }
            />
          </label>
        ))}
      </div>
      <label>
        版本
        <input
          value={draft.version}
          onChange={(e) => edit({ ...draft, version: e.target.value })}
        />
      </label>
      <label className="flow">
        <input
          type="checkbox"
          checked={!!draft.locked}
          onChange={(e) => edit({ ...draft, locked: e.target.checked })}
        />
        锁定资料，跳过 AI 整理
      </label>
      {draft.project && (
        <section className="note projectCard">
          <div className="flow">
            <b className="spacer">
              {draft.project.app} ·{" "}
              {draft.media.length ? "已关联音频" : "等待导出音频"}
            </b>
            <button disabled={matching} className="plain" onClick={refresh}>
              {matching ? "正在检查" : "重新匹配"}
            </button>
          </div>
          <div className="break-all">{draft.project.path}</div>
          {draft.project.exported &&
            draft.project.exported < draft.project.modified && (
              <p>工程修改时间晚于同名导出，请确认音频版本。</p>
            )}
          <small>
            {hint ||
              "在工程旁导出同名音频后重新匹配，或手动关联其他文件。原工程保持不变。"}
          </small>
        </section>
      )}
      <div className="note break-all">
        原始标题　{track.original}
        {track.bvid && (
          <p>
            {track.bvid}　{track.owner}
          </p>
        )}
        {track.evidence && <p>AI 依据　{track.evidence}</p>}
        {draft.media.map((a) => (
          <p key={a.path}>{a.path}</p>
        ))}
      </div>
      <div className="flow">
        <button
          className="ghost"
          disabled={matching}
          onClick={() => link(draft)}
        >
          关联本地音视频
        </button>
        <button
          className="plain danger"
          onClick={() => (confirm ? remove() : setConfirm(true))}
        >
          {confirm ? "确认移出音乐库，保留文件" : "移出音乐库"}
        </button>
        <div className="spacer" />
        <button
          className="primary"
          disabled={matching || !draft.title.trim()}
          onClick={() =>
            save({
              ...draft,
              media: draft.project ? draft.media : track.media,
              lyrics: track.lyrics,
            })
          }
        >
          保存资料
        </button>
      </div>
    </div>
  );
}
