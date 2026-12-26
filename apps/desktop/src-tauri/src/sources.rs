//! Public reads only. Never request a caller-supplied URL or transfer browser cookies.
use serde_json::{json, Value};
use std::{collections::HashSet, io::Read, time::Duration};
use url::Url;
type R<T> = Result<T, String>;
pub fn valid_id(s: &str) -> bool {
    s.len() == 12 && s.starts_with("BV") && s.bytes().all(|c| c.is_ascii_alphanumeric())
}
fn video_id(s: &str) -> Option<String> {
    if valid_id(s) {
        return Some(s.into());
    }
    let parsed = Url::parse(s).ok()?;
    if !matches!(
        parsed.host_str()?,
        "www.bilibili.com" | "m.bilibili.com" | "bilibili.com"
    ) || !matches!(parsed.scheme(), "http" | "https")
    {
        return None;
    }
    let id = parsed.path().strip_prefix("/video/")?.split('/').next()?;
    valid_id(id).then(|| id.into())
}
fn folder(s: &str) -> Option<u64> {
    let raw = s.replace("&amp;", "&").replace("\\&", "&");
    let parsed = Url::parse(&raw).ok()?;
    let user = parsed.path().trim_matches('/').trim_end_matches("/favlist");
    if !matches!(parsed.scheme(), "http" | "https")
        || parsed.host_str()? != "space.bilibili.com"
        || user.parse::<u64>().is_err()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return None;
    }
    let mut ids = parsed.query_pairs().filter(|(k, _)| k == "fid");
    let id = ids.next()?.1.parse::<u64>().ok()?;
    (id > 0 && ids.next().is_none()).then_some(id)
}
pub(super) fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(12))
        .redirects(0)
        .user_agent("Fermata/0.4")
        .build()
}
pub(super) fn fixture() -> Option<String> {
    #[cfg(debug_assertions)]
    if std::env::var_os("FERMATA_TEST_DATA").is_some() {
        if let Ok(port) = std::env::var("FERMATA_TEST_BILI_PORT")
            .unwrap_or_default()
            .parse::<u16>()
        {
            return Some(format!("http://127.0.0.1:{port}"));
        }
    }
    None
}
pub(super) fn public(client: &ureq::Agent, endpoint: &str) -> R<Value> {
    let response = client
        .get(&format!(
            "{}/{endpoint}",
            fixture().unwrap_or_else(|| "https://api.bilibili.com".into())
        ))
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(n, _) => {
                format!("B 站返回 HTTP {n}。请在浏览器打开原页，或粘贴视频链接清单。")
            }
            _ => "无法访问 B 站，请检查网络或稍后再试。".to_owned(),
        })?;
    let payload: Value = serde_json::from_reader(response.into_reader().take(4 * 1024 * 1024))
        .map_err(|_| "没有读到有效的 B 站数据")?;
    if payload["code"] != 0 {
        return Err(format!(
            "B 站暂不可读（{}），请检查访问权限。",
            payload["code"]
        ));
    }
    Ok(payload["data"].clone())
}
fn text(v: &Value) -> String {
    v.as_str().unwrap_or_default().chars().take(3000).collect()
}
fn clean(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}
fn page(data: &Value, id: u64) -> R<Vec<Value>> {
    if data["info"]["id"].as_u64() != Some(id) {
        return Err("收藏夹编号不匹配，已取消导入。".into());
    }
    let rows = data["medias"].as_array().ok_or("没有可读取的收藏条目")?;
    Ok(rows.iter().filter_map(|item|{
  let bv=text(&item["bvid"]);
  if !valid_id(&bv){return None}
  Some(json!({"bvid":bv,"title":clean(&text(&item["title"])),"owner":text(&item["upper"]["name"]),"ownerId":item["upper"]["mid"].as_u64(),"description":text(&item["intro"])}))
 }).collect())
}
pub fn resolve(input: &str) -> R<Value> {
    let mut items = vec![];
    let mut seen = HashSet::new();
    if let Some(id) = folder(input.trim()) {
        let http = agent();
        for n in 1..=250 {
            let data = public(
                &http,
                &format!("x/v3/fav/resource/list?media_id={id}&pn={n}&ps=20&platform=web"),
            )?;
            let prior = items.len();
            items.extend(
                page(&data, id)?
                    .into_iter()
                    .filter(|v| seen.insert(text(&v["bvid"]))),
            );
            if data["has_more"] != true {
                break;
            }
            if prior == items.len() || n == 250 {
                return Err("收藏分页未完整返回，请分批导入链接。".into());
            }
            std::thread::sleep(Duration::from_millis(350));
        }
    } else {
        for row in input.lines().map(str::trim).filter(|l| !l.is_empty()) {
            let (link, name) = row.split_once(char::is_whitespace).unwrap_or((row, ""));
            let id = video_id(link)
                .ok_or_else(|| format!("第 {} 行不是可识别的 BV 号或视频链接", items.len() + 1))?;
            if seen.insert(id.clone()) {
                items.push(json!({"title":clean(name),"bvid":id}))
            }
        }
        if items.len() == 1 && text(&items[0]["title"]).is_empty() {
            let id = text(&items[0]["bvid"]);
            if let Ok(meta) = details(&id, false, false) {
                items[0] = meta
            }
        }
    }
    if items.is_empty() {
        return Err("没有发现可导入的视频。".into());
    }
    Ok(Value::Array(items))
}
pub fn details(bvid: &str, profile: bool, pinned: bool) -> R<Value> {
    if !valid_id(bvid) {
        return Err("视频编号无效".into());
    }
    let h = agent();
    let v = public(&h, &format!("x/web-interface/view?bvid={bvid}"))?;
    if v["bvid"] != bvid {
        return Err("视频编号不匹配".into());
    }
    let mut result = json!({"bvid":bvid,"title":text(&v["title"]),"owner":text(&v["owner"]["name"]),"ownerId":v["owner"]["mid"],"description":text(&v["desc"])});
    if profile {
        if let Some(mid) = v["owner"]["mid"].as_u64() {
            if let Ok(card) = public(&h, &format!("x/web-interface/card?mid={mid}")) {
                result["profile"] = json!(text(&card["card"]["sign"]))
            }
        }
    }
    if pinned {
        if let Some(aid) = v["aid"].as_u64() {
            if let Ok(replies) = public(&h, &format!("x/v2/reply?type=1&oid={aid}&pn=1&ps=1")) {
                let mut pin = text(&replies["upper"]["top"]["content"]["message"]);
                if pin.is_empty() {
                    pin = text(&replies["top"]["upper"]["content"]["message"])
                }
                result["pinned"] = json!(pin)
            }
        }
    }
    Ok(result)
}
#[tauri::command]
pub async fn bilibili(input: String) -> R<Value> {
    tauri::async_runtime::spawn_blocking(move || resolve(&input))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn original(bvid: String) -> R<()> {
    if !valid_id(&bvid) {
        return Err("视频编号无效".into());
    }
    static LAST: std::sync::Mutex<Option<(String, std::time::Instant)>> =
        std::sync::Mutex::new(None);
    let mut last = LAST.lock().map_err(|_| "打开原站失败")?;
    if last
        .as_ref()
        .is_some_and(|(id, when)| id == &bvid && when.elapsed() < Duration::from_millis(1500))
    {
        return Ok(());
    }
    *last = Some((bvid.clone(), std::time::Instant::now()));
    let link = format!("https://www.bilibili.com/video/{bvid}");
    #[cfg(windows)]
    std::process::Command::new("explorer.exe")
        .arg(link)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn links() {
        assert_eq!(
            folder("https://space.bilibili.com/123456789/favlist?fid=987654321&ftype=create"),
            Some(987654321)
        );
        for raw in [
            "https://space.bilibili.com/123456789/favlist/?ftype=create&amp;fid=987654321#x",
            r"https://space.bilibili.com/123456789?fid=987654321\&ftype=create",
        ] {
            assert_eq!(folder(raw), Some(987654321));
        }
        assert_eq!(
            folder("https://space.bilibili.com/123/favlist?fid=1&fid=2"),
            None
        );
        assert_eq!(
            folder("https://space.bilibili.com.other.com/123/favlist?fid=1"),
            None
        );
        let s = resolve(
            "BV17x411w7KC 示例作品\nhttps://www.bilibili.com/video/BV17x411w7KC/?p=1\nBV1xx411c7FS",
        )
        .unwrap();
        assert_eq!(s.as_array().unwrap().len(), 2);
        assert!(resolve("https://example.com/video/BV17x411w7KC").is_err());
        assert!(resolve("file:///etc/passwd").is_err());
    }
    #[test]
    fn identity() {
        let data = json!({"info":{"id":123},"medias":[{"bvid":"BV17x411w7KC","title":"标题"}]});
        assert!(page(&data, 345).is_err());
        assert_eq!(page(&data, 123).unwrap()[0]["title"], "标题");
    }
}
