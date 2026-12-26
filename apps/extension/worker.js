// A registered extension origin is required by the platform.
chrome.runtime.onMessage.addListener((message, sender, answer) => {
  if (sender.id !== chrome.runtime.id) return;
  if (!["ping", "import", "lookup", "listen"].includes(message.op)) return;
  if (sender.tab && !sender.url?.startsWith(chrome.runtime.getURL(""))) {
    const url = new URL(sender.url || "about:blank");
    const bv = url.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})(?:\/|$)/)?.[1];
    if (
      !["lookup", "listen"].includes(message.op) ||
      url.origin !== "https://www.bilibili.com" ||
      !bv ||
      message.bvid !== bv ||
      Number(url.searchParams.get("p") || 1) !== 1
    )
      return;
  }
  chrome.runtime
    .sendNativeMessage("io.ellaalleella.fermata", message)
    .then(answer)
    .catch(() => answer({ error: "本机通信未连接，可复制链接清单。" }));
  return true;
});
