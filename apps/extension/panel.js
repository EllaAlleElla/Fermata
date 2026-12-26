(() => {
  const $ = (id) => document.getElementById(id);
  const status = (text) => {
    $("message").textContent = text;
  };
  const browser = /\bEdg\//.test(navigator.userAgent) ? "Edge" : "Chrome";
  $("connect").onclick = async () => {
    const id = chrome.runtime.id;
    if (!/^[a-p]{32}$/.test(id)) return status("请重新加载扩展");
    const command =
      ".\\scripts\\extension-link.ps1 -Browser " +
      browser +
      " -ExtensionId '" +
      id +
      "'";
    try {
      await navigator.clipboard.writeText(command);
      status(
        "已复制 " +
          browser +
          " 连接命令。请在 Fermata 项目根目录的 PowerShell 中执行。",
      );
    } catch {
      status("请手动复制 " + command);
    }
  };
  const registration = "fermata-automatic";
  const scope = "https://www.bilibili.com/*";
  async function run(action) {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    const url = new URL(tab.url || "about:blank");
    const bvid = url.pathname.match(
      /^\/video\/(BV[a-zA-Z0-9]{10})(?:\/|$)/,
    )?.[1];
    if (
      !tab.id ||
      url.origin !== "https://www.bilibili.com" ||
      !bvid ||
      Number(url.searchParams.get("p") || 1) !== 1
    )
      throw Error("请打开 B 站视频的第一分 P");
    if (action !== "status" && action !== "disable")
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["overlay.js"],
      });
    const options = {
      lyrics: $("lyrics").checked,
      cuts: $("cuts").checked,
      count: $("count").checked,
    };
    const res = await chrome.tabs.sendMessage(tab.id, {
      op: "fermata-page",
      action,
      bvid,
      settings: options,
      begin: $("start").valueAsNumber,
      end: $("end").valueAsNumber,
    });
    if (res?.error) throw Error(res.error);
    if (res?.message) status(res.message);
    if (action === "status" && res.settings)
      for (const k of ["lyrics", "cuts", "count"])
        $(k).checked = res.settings[k];
    if (action === "from" || action === "status") $("start").value = res.begin;
    if ((action === "to" || action === "status") && res.end)
      $("end").value = res.end;
    if (res.skip) {
      const ack = await chrome.runtime.sendMessage({
        op: "import",
        items: [{ bvid, skip: res.skip, title: res.title }],
      });
      status(
        ack?.queued
          ? "已临时跳过，回到桌面端「导入音乐 → 接收扩展清单」保存。"
          : "本页已临时跳过，未能送入桌面端。",
      );
    }
  }
  const act = (action) =>
    run(action).catch((e) =>
      status(action === "disable" ? "当前页已停止" : e.message),
    );
  for (const key of [
    "enable",
    "disable",
    "from",
    "to",
    "pause",
    "loop",
    "clear",
    "skip",
  ])
    $(key).onclick = () => act(key);
  for (const key of ["lyrics", "cuts", "count"])
    $(key).onchange = () => act("options");
  const auto = $("auto");
  chrome.scripting
    .getRegisteredContentScripts({ ids: [registration] })
    .then((items) => (auto.checked = !!items.length))
    .catch(() => {});
  auto.onchange = async () => {
    try {
      if (auto.checked) {
        if (!(await chrome.permissions.request({ origins: [scope] })))
          throw Error("未取得页面授权，仍可手动联动");
        await chrome.scripting.registerContentScripts([
          {
            id: registration,
            matches: [scope],
            js: ["automatic.js", "overlay.js"],
            runAt: "document_idle",
            persistAcrossSessions: true,
          },
        ]);
        status("将在新打开的 B 站视频页自动匹配，当前页可手动联动。");
      } else {
        await chrome.scripting.unregisterContentScripts({
          ids: [registration],
        });
        const tabs = await chrome.tabs.query({ url: scope });
        await Promise.allSettled(
          tabs
            .filter((t) => t.id)
            .map((t) =>
              chrome.tabs.sendMessage(t.id, {
                op: "fermata-page",
                action: "automatic-off",
              }),
            ),
        );
        await chrome.permissions.remove({ origins: [scope] });
        status("已关闭自动联动并移除网站授权");
      }
    } catch (e) {
      auto.checked = !auto.checked;
      status(e.message);
    }
  };
  run("status").catch(() => {});
})();
