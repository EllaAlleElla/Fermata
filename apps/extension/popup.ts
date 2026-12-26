const info = document.getElementById("message")!;
async function collect() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab.id || !tab.url) throw Error("请先打开视频或收藏夹");
  const page = new URL(tab.url);
  const single =
    page.hostname === "www.bilibili.com" && page.pathname.startsWith("/video/");
  const list =
    page.hostname === "space.bilibili.com" &&
    /^\/\d+(?:\/favlist)?\/?$/.test(page.pathname) &&
    page.searchParams.getAll("fid").length === 1 &&
    /^\d+$/.test(page.searchParams.get("fid") ?? "");
  if (!single && !list) throw Error("请打开 B 站视频或指定收藏夹。");
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [single],
    func: (one: boolean) => {
      const links = new Map<string, string>();
      const pick = (s: string, t: string) => {
        const u = new URL(s, location.href);
        const id =
          u.hostname === "www.bilibili.com" &&
          u.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})(?:\/|$)/)?.[1];
        if (id && (!links.has(id) || !links.get(id)))
          links.set(id, t.trim().slice(0, 256));
      };
      if (one)
        pick(
          location.href,
          document.querySelector("h1")?.textContent || document.title,
        );
      else {
        const root = document.querySelector(
          ".favlist-main,.favlist-content,.fav-list-main,.fav-video-list,.favlist-list,.favlist-container,.fav-main,.favList-container",
        );
        if (root)
          root
            .querySelectorAll<HTMLAnchorElement>('a[href*="/video/BV"]')
            .forEach((a) =>
              pick(
                a.href,
                a.title || a.querySelector("img")?.alt || a.innerText,
              ),
            );
      }
      return [...links].map(([bvid, title]) => ({ bvid, title }));
    },
  });
  if (!result?.length)
    throw Error("没有读到收藏条目，请确认权限或直接复制单个视频链接。");
  return result;
}
async function submit(copy: boolean) {
  try {
    const items = await collect();
    if (copy) {
      await navigator.clipboard.writeText(
        items.map((i) => "https://www.bilibili.com/video/" + i.bvid).join("\n"),
      );
      info.textContent = "已复制 " + items.length + " 条链接";
      return;
    }
    const res = await chrome.runtime.sendMessage({ op: "import", items });
    info.textContent =
      res?.error || "已送入 " + res.queued + " 条。在桌面端导入页接收。";
  } catch (e) {
    info.textContent = String(e);
  }
}
document.getElementById("send")!.onclick = () => submit(false);
document.getElementById("copy")!.onclick = () => submit(true);
type Caption = {
  id: string;
  name: string;
  body?: { from: number; to: number; content: string }[];
};
type PageCC = { bvid: string; title: string; list: Caption[] };

// Runs only after the user clicks the CC action on a video page. The browser
// handles session permissions, and no cookies or signed URLs leave the page.
async function readPageCC(selected: string, bv: string): Promise<PageCC> {
  const empty = { bvid: bv, title: "", list: [] };
  if (
    location.origin !== "https://www.bilibili.com" ||
    location.pathname.split("/")[2] !== bv
  )
    return empty;
  const api = async (path: string) => {
    const res = await fetch("https://api.bilibili.com/" + path, {
      credentials: "include",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const response = await res.json();
    return response.code === 0 ? response.data : null;
  };
  const meta = await api("x/web-interface/view?bvid=" + bv);
  if (meta?.bvid !== bv) return empty;
  const cid = meta.pages?.[0]?.cid ?? meta.cid;
  if (!Number.isSafeInteger(cid) || cid <= 0) return empty;
  const data = await api("x/player/v2?bvid=" + bv + "&cid=" + cid).catch(
    () => null,
  );
  const items = [
    ...(data?.subtitle?.subtitles ?? []),
    ...(meta.subtitle?.list ?? []),
  ];
  const list: Caption[] = [];
  for (const sub of items.slice(0, 80)) {
    if (!sub?.subtitle_url) continue;
    const id = cid + "-" + (sub.id_str || sub.id || sub.lan);
    if (list.some((t) => t.id === id) || (selected && selected !== id))
      continue;
    let url;
    try {
      url = new URL(sub.subtitle_url, location.origin);
    } catch {
      continue;
    }
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !(
        url.hostname.endsWith(".hdslb.com") ||
        [
          "subtitle.bilibili.com",
          "aisubtitle.bilibili.com",
          "i0.biliimg.com",
        ].includes(url.hostname)
      )
    )
      continue;
    const choice: Caption = {
      id,
      name: String(sub.lan_doc || sub.lan || "CC").slice(0, 60),
    };
    if (selected) {
      const res = await fetch(url, {
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const body = (await res.json()).body;
      if (!Array.isArray(body)) continue;
      choice.body = body.flatMap((v) =>
        Number.isFinite(v?.from) &&
        Number.isFinite(v?.to) &&
        v.from >= 0 &&
        v.to > v.from &&
        typeof v.content === "string" &&
        v.content.trim()
          ? [{ from: v.from, to: v.to, content: v.content.trim() }]
          : [],
      );
      if (!choice.body?.length) continue;
    }
    list.push(choice);
  }
  return { bvid: bv, title: String(meta.title || "").slice(0, 256), list };
}
const languages = document.getElementById("languages") as HTMLSelectElement;
let currentVideo = "";
async function captionAction(action: "read" | "save" | "send") {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = new URL(tab.url || "about:blank");
  const bv = url.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})(?:\/|$)/)?.[1];
  if (!tab.id || url.origin !== "https://www.bilibili.com" || !bv)
    throw Error("请打开 B 站视频页");
  if (Number(url.searchParams.get("p") || 1) !== 1)
    throw Error("暂时仅支持第一分 P");
  if (action !== "read" && (bv !== currentVideo || !languages.value))
    throw Error("页面已变化，请重新读取 CC");
  if (action === "read") document.getElementById("tracks")!.hidden = true;
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: readPageCC,
    args: [action === "read" ? "" : languages.value, bv],
  });
  if (!result?.list.length)
    throw Error("此页面没有提供可读的 CC，请确认视频和页面权限。");
  const { title, list } = result;
  if (action === "read") {
    currentVideo = bv;
    languages.replaceChildren(...list.map((t) => new Option(t.name, t.id)));
    document.getElementById("tracks")!.hidden = false;
    return "找到 " + list.length + " 条可读字幕";
  }
  const cc = list[0];
  if (!cc.body?.length) throw Error("未取得字幕正文");
  if (action === "save") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ body: cc.body })], {
        type: "application/json",
      }),
    );
    a.download = bv + "-" + cc.name.replace(/[\\/:*?"<>|]/g, "_") + ".bcc";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return "在 Fermata 的「歌词对轴」中选择「导入字幕」。";
  }
  const message = { op: "import", items: [{ bvid: bv, title, cc }] };
  if (new TextEncoder().encode(JSON.stringify(message)).length > 500000)
    throw Error("轨道过大，请保存 BCC 文件再导入。");
  const res = await chrome.runtime.sendMessage(message);
  if (!res?.queued) throw Error("桌面通信未连接，请改用保存 BCC。");
  return "已发送 " + cc.name + "。在桌面端导入页接收。";
}
for (const action of ["read", "send", "save"] as const) {
  const button = document.getElementById(
    action + "CC",
  ) as HTMLButtonElement | null;
  if (button)
    button.onclick = async () => {
      button.disabled = true;
      info.textContent = "正在读取字幕…";
      try {
        info.textContent = await captionAction(action);
      } catch (e) {
        info.textContent = String(e);
      } finally {
        button.disabled = false;
      }
    };
}
