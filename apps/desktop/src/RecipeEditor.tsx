import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, Sparkles, ArrowRight } from "lucide-react";
import type { Settings, Track, Profile } from "./model";
import {
  sourceKey,
  recipeFor,
  extras,
  layouts,
  targets,
  type Recipe,
} from "./recipes";

export function RecipeEditor({
  settings,
  set,
  tracks,
  profile,
  close,
}: {
  settings: Settings;
  set: (s: Partial<Settings>) => void;
  tracks: Track[];
  profile?: Profile;
  close: () => void;
}) {
  const sources = [
    ...new Set([
      "B 站",
      "本地",
      "工程",
      "音频直链",
      ...tracks.map(sourceKey),
      ...Object.keys(settings.recipes ?? {}),
    ]),
  ];
  const [key, select] = useState("B 站"),
    [draft, edit] = useState(recipeFor(settings, "B 站")),
    [sample, input] = useState(""),
    [note, report] = useState(""),
    [busy, wait] = useState(false);
  function save(reset = false) {
    const recipes = { ...settings.recipes };
    if (reset) delete recipes[key];
    else recipes[key] = draft;
    set({ recipes });
    close();
  }
  async function propose() {
    wait(true);
    report("");
    try {
      const next = await invoke<Recipe>("propose_recipe", {
        profile,
        source: key,
        sample,
      });
      edit(next);
      report("建议已填入。检查下方步骤后，保存到当前来源。");
    } catch (e) {
      report(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="stack recipeEditor">
      <div className="flow">
        <button className="plain" disabled={busy} onClick={close}>
          <ArrowLeft />
          返回整理
        </button>
        <b className="spacer">来源流程</b>
        <select
          aria-label="歌曲资料来源"
          value={key}
          disabled={busy}
          onChange={(e) => {
            const k = e.target.value;
            select(k);
            edit(recipeFor(settings, k));
            input("");
            report("");
          }}
        >
          {sources.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <fieldset disabled={busy} className="stack">
        <div className="recipePrompt stack">
          <label>
            给 AI 的样例或整理要求
            <textarea
              rows={2}
              maxLength={800}
              value={sample}
              onChange={(e) => input(e.target.value)}
              placeholder="例：歌手 - 曲名（翻唱），优先信任视频简介中的署名"
            />
          </label>
          <div className="flow">
            <small className="spacer">
              {profile
                ? "仅向「" +
                  profile.name +
                  "」发送来源名称和上方文字。远程接口可能收费。"
                : "保存模型预设后可生成建议。也可以手动设置。"}
            </small>
            <button
              className="ghost"
              disabled={!profile || !sample.trim()}
              onClick={propose}
            >
              <Sparkles />
              {busy ? "生成中…" : "AI 设计流程"}
            </button>
          </div>
          {note && <small role="status">{note}</small>}
        </div>
        <div className="flow stage">
          <i>1</i>
          <b className="spacer">解析原始标题</b>
          <select
            aria-label="标题格式"
            value={draft.layout}
            onChange={(e) =>
              edit({ ...draft, layout: e.target.value as Recipe["layout"] })
            }
          >
            {Object.entries(layouts).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        {key === "B 站" && (
          <>
            <div className="flow stage">
              <i>2</i>
              <b>资料不全时可补查</b>
            </div>
            <div className="recipeFields">
              {(Object.keys(extras) as Recipe["extras"]).map((k) => (
                <label className="flow" key={k}>
                  <input
                    type="checkbox"
                    checked={draft.extras.includes(k)}
                    onChange={(e) =>
                      edit({
                        ...draft,
                        extras: e.target.checked
                          ? [...draft.extras, k]
                          : draft.extras.filter((v) => v !== k),
                      })
                    }
                  />
                  {extras[k]}
                </label>
              ))}
            </div>
          </>
        )}
        <div className="flow stage">
          <i>{key === "B 站" ? 3 : 2}</i>
          <b>允许填写的字段</b>
        </div>
        <div className="recipeFields">
          {(Object.keys(targets) as Recipe["fields"]).map((k) => (
            <label className="flow" key={k}>
              <input
                type="checkbox"
                checked={draft.fields.includes(k)}
                onChange={(e) =>
                  edit({
                    ...draft,
                    fields: e.target.checked
                      ? [...draft.fields, k]
                      : draft.fields.filter((v) => v !== k),
                  })
                }
              />
              {targets[k]}
            </label>
          ))}
        </div>
        <small>
          保留已有署名和锁定资料。
          {key === "B 站"
            ? "每次整理仍需单独勾选联网补查。"
            : "只分析标题，不发送文件、路径或完整链接。"}
        </small>
        <div className="flow">
          <button className="plain" onClick={() => save(true)}>
            恢复默认流程
          </button>
          <span className="spacer" />
          <button
            className="primary"
            disabled={!draft.fields.length}
            onClick={() => save()}
          >
            保存来源流程
            <ArrowRight />
          </button>
        </div>
      </fieldset>
    </div>
  );
}
