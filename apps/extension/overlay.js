// Runs in the extension's isolated world, with no scripts or credentials from the page.
(() => {
  if (globalThis.__fermataLinked) return;
  globalThis.__fermataLinked = true;
  const id = () =>
    location.origin === "https://www.bilibili.com" &&
    Number(new URLSearchParams(location.search).get("p") || 1) === 1
      ? location.pathname.match(/^\/video\/(BV[A-Za-z0-9]{10})(?:\/|$)/)?.[1] ||
        ""
      : "";
  const find = () =>
    document.querySelector(
      ".bpx-player-video-wrap video, #bilibili-player video",
    ) || document.querySelector("video");
  let bv = "",
    enabled = false,
    settings = { lyrics: true, cuts: true, count: true },
    profile = null,
    loading = null,
    rev,
    refresh = 0;
  let video,
    segment,
    custom = [],
    timer,
    prev,
    span = 0,
    ms = 0,
    plays = 0,
    session = crypto.randomUUID(),
    day = "",
    sent = 0;
  let begin = 0,
    end = 0;
  const root = document.createElement("div");
  root.id = "fermata-overlay";
  root.style.cssText =
    "position:fixed;z-index:2147483647;left:50%;top:79%;transform:translate(-50%,-50%);max-width:84vw;width:max-content;display:none;user-select:none;touch-action:none;";
  const shadow = root.attachShadow({ mode: "closed" });
  const main = document.createElement("div"),
    sub = document.createElement("div"),
    box = document.createElement("div");
  box.style.cssText =
    "text-align:center;white-space:pre-wrap;overflow-wrap:anywhere;font:600 23px/1.38 system-ui,sans-serif;text-shadow:0 2px 5px #000b;cursor:move;padding:8px 21px;border-radius:13px;max-height:42vh;overflow:hidden;";
  sub.style.cssText = "font-size:.74em;font-weight:400;";
  box.append(main, sub);
  shadow.append(box);
  function mount() {
    const dest = document.fullscreenElement || document.body;
    if (dest && dest !== root.parentNode) dest.append(root);
  }
  let point;
  root.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const r = root.getBoundingClientRect();
    point = [
      e.clientX - r.left - r.width / 2,
      e.clientY - r.top - r.height / 2,
    ];
    root.setPointerCapture(e.pointerId);
  };
  root.onpointermove = (e) => {
    if (!point) return;
    root.style.left =
      Math.max(36, Math.min(innerWidth - 36, e.clientX - point[0])) + "px";
    root.style.top =
      Math.max(24, Math.min(innerHeight - 24, e.clientY - point[1])) + "px";
  };
  root.onlostpointercapture = () => (point = null);
  const message = (m) =>
    chrome.runtime
      .sendMessage(m)
      .catch(() => ({ error: "请重新连接 Fermata" }));
  const hex = (v, def) => (/^#[0-9a-f]{6}$/i.test(v) ? v : def);
  function paint(s) {
    main.style.color = hex(s.caption, "#fffdf0");
    sub.style.color = hex(s.subtitle, "#badfd8");
    box.style.backgroundColor =
      hex(s.captionBg, "#112c29") +
      Math.round(Math.min(100, Math.max(0, s.captionAlpha ?? 84)) * 2.55)
        .toString(16)
        .padStart(2, "0");
    box.style.fontSize = Math.min(34, Math.max(15, s.captionSize || 23)) + "px";
  }
  function text(rows, t) {
    if (!rows) return "";
    for (let i = rows.length - 1; i >= 0; i--) {
      const [from, to, line] = rows[i];
      if (from <= t) return to == null || t < to ? line : "";
    }
    return "";
  }
  function clock() {
    const d = new Date();
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
  }
  function flush() {
    const total = Math.round(ms);
    if (!bv || !total || sent >= total) return;
    const key = session,
      stamp = day;
    sent = total;
    void message({
      op: "listen",
      bvid: bv,
      ms: total,
      day: stamp,
      session: key,
      plays,
    }).then((r) => {
      if (!r?.ok && session === key && day === stamp && sent === total)
        sent = 0;
    });
  }
  function interrupt() {
    prev = null;
    flush();
  }
  function reset() {
    interrupt();
    ms = 0;
    plays = 0;
    span = 0;
    sent = 0;
    day = clock();
    session = crypto.randomUUID();
  }
  function stop() {
    reset();
    profile = null;
    enabled = false;
    rev = undefined;
    loading = null;
    segment = null;
    custom = [];
    begin = end = 0;
    clearInterval(timer);
    root.remove();
    root.style.display = "none";
    if (video) {
      video.removeEventListener("pause", interrupt);
      video.removeEventListener("seeking", interrupt);
      video.removeEventListener("ended", reset);
    }
    video = null;
  }
  async function lookup() {
    if (!enabled || bv !== id()) return "视频已切换";
    if (loading) return loading;
    const current = bv;
    const pending = message({ op: "lookup", bvid: bv, revision: rev }).then(
      (r) => {
        if (loading !== pending || current !== bv || !enabled) return "已停止";
        loading = null;
        refresh = Date.now() + 12000;
        if (!r?.ok) {
          stop();
          return r?.error || "无法连接桌面端";
        }
        if (!r.same) {
          profile = r;
          rev = r.revision;
          paint(r.style || {});
        }
        tick();
        return (
          "已联动 · " +
          (profile?.lyrics?.length || 0) +
          " 轨歌词 · " +
          (profile?.cuts?.length || 0) +
          " 个跳过区间"
        );
      },
    );
    loading = pending;
    return pending;
  }
  function tick() {
    if (!enabled) return;
    if (!chrome.runtime.id || id() !== bv) {
      stop();
      return;
    }
    if (!loading && Date.now() >= refresh) void lookup();
    if (!profile) return;
    const el = find();
    if (video !== el) {
      interrupt();
      if (video) {
        video.removeEventListener("pause", interrupt);
        video.removeEventListener("seeking", interrupt);
        video.removeEventListener("ended", reset);
      }
      video = el;
      if (el) {
        el.addEventListener("pause", interrupt);
        el.addEventListener("seeking", interrupt);
        el.addEventListener("ended", reset);
      }
    }
    if (!el) {
      root.style.display = "none";
      return;
    }
    const t = el.currentTime,
      now = performance.now();
    if (!el.paused && !el.ended && !el.seeking && el.readyState >= 2) {
      if (segment && t >= segment.end) {
        interrupt();
        if (segment.mode === "loop") {
          el.currentTime = segment.start;
          return;
        }
        el.pause();
        segment = null;
        return;
      }
      if (settings.cuts) {
        const cut = [...profile.cuts, ...custom].find(
          ([a, b]) => a <= t && t < b,
        );
        if (cut) {
          interrupt();
          if (cut[1] >= el.duration) {
            el.pause();
            el.currentTime = el.duration;
          } else el.currentTime = cut[1];
          return;
        }
      }
      if (settings.count) {
        if (clock() !== day) {
          flush();
          day = clock();
          ms = sent = plays = 0;
        }
        if (prev) {
          const dt = now - prev.at,
            advance = (t - prev.t) * 1000;
          if (
            dt > 0 &&
            dt < 3000 &&
            advance > 0 &&
            advance < dt * Math.max(1, el.playbackRate) * 1.5 + 160
          ) {
            const n = Math.min(dt, advance / Math.max(0.1, el.playbackRate));
            if (span < 1000 && span + n >= 1000) plays = 1;
            ms += n;
            span += n;
            if (ms - sent >= 5000) flush();
          }
        }
        prev = { at: now, t };
      }
    } else if (prev) interrupt();
    const a = settings.lyrics ? text(profile.lyrics[0], t) : "",
      b = settings.lyrics ? text(profile.lyrics[1], t) : "";
    if (main.textContent !== a) main.textContent = a;
    if (sub.textContent !== b) sub.textContent = b;
    if (a || b) mount();
    root.style.display = a || b ? "block" : "none";
  }
  async function start() {
    if (!id()) return "只支持 B 站第一分 P";
    if (bv !== id()) stop();
    bv = id();
    if (!enabled) {
      enabled = true;
      timer = setInterval(tick, 100);
    }
    rev = undefined;
    return lookup();
  }
  chrome.runtime.onMessage.addListener((m, sender, respond) => {
    if (sender.id !== chrome.runtime.id || m.op !== "fermata-page") return;
    (async () => {
      if (m.action === "automatic-off") {
        globalThis.__fermataAutomatic = false;
        stop();
        return {};
      }
      if (m.action === "disable") {
        stop();
        return { message: "已停止当前页联动" };
      }
      if (bv && bv !== id()) stop();
      if (!id() || m.bvid !== id()) return { error: "视频页已变化，请重试" };
      const el = find();
      if (m.action === "status")
        return {
          enabled,
          settings,
          begin,
          end,
          message: enabled ? "当前页正在联动" : "",
        };
      if (m.action === "from" || m.action === "to") {
        if (!el) return { error: "请先加载视频" };
        bv = id();
        if (m.action === "from") begin = +el.currentTime.toFixed(2);
        else end = +el.currentTime.toFixed(2);
        return { begin, end, message: "已标记播放位置" };
      }
      if (m.action === "options" || m.action === "enable") {
        if (!m.settings.count) interrupt();
        settings = m.settings;
        if (m.action === "enable") return { message: await start() };
        return { message: "已更新当前页选项" };
      }
      if (m.action === "clear") {
        segment = null;
        custom = [];
        return { message: "已取消本页临时片段" };
      }
      if (!el || !Number.isFinite(el.duration))
        return { error: "未取得视频时长" };
      const a = m.begin,
        b = m.end;
      if (!(
        Number.isFinite(a) &&
        Number.isFinite(b) &&
        a >= 0 &&
        b - a >= 0.09999 &&
        b <= el.duration + 0.005
      ))
        return { error: "请设置有效的起止时间" };
      if (!enabled || !profile) {
        const message = await start();
        if (!profile) return { error: message };
      }
      begin = a;
      end = Math.min(el.duration, b);
      if (m.action === "skip") {
        if (el.duration - (end - begin) < 0.1)
          return { error: "至少保留 0.1 秒" };
        segment = null;
        custom.push([begin, end]);
        settings.cuts = true;
        return {
          skip: { start: begin, end, duration: el.duration },
          title: document.querySelector("h1")?.textContent || document.title,
        };
      }
      if (!["pause", "loop"].includes(m.action)) return { error: "未知操作" };
      if (
        m.action === "loop" &&
        settings.cuts &&
        [...profile.cuts, ...custom].some(([a, b]) => a <= begin && b >= end)
      )
        return { error: "片段位于跳过区间内，请先关闭跳过" };
      segment = { mode: m.action, start: begin, end };
      if (m.action === "loop" || el.currentTime >= end) el.currentTime = begin;
      return {
        message: m.action === "loop" ? "已设置区间循环" : "已设置到点暂停",
      };
    })()
      .then(respond)
      .catch((e) => respond({ error: String(e) }));
    return true;
  });
  window.addEventListener("pagehide", interrupt);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) interrupt();
  });
  if (globalThis.__fermataAutomatic) {
    let last = id();
    if (last) void start();
    const watch = setInterval(() => {
      if (!globalThis.__fermataAutomatic || !chrome.runtime.id) {
        clearInterval(watch);
        stop();
        return;
      }
      if (id() !== last) {
        stop();
        last = id();
        if (last) void start();
      }
    }, 800);
  }
})();
