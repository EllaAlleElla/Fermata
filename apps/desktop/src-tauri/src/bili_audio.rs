use crate::sources::{agent, public, valid_id};
use serde_json::{json, Value};
use url::Url;

type R<T> = Result<T, String>;

fn metadata(client: &ureq::Agent, bvid: &str) -> R<(u64, Value)> {
    if !valid_id(bvid) {
        return Err("视频编号无效".into());
    }
    let info = public(client, &format!("x/web-interface/view?bvid={bvid}"))?;
    if info["bvid"] != bvid {
        return Err("视频编号不匹配".into());
    }
    let cid = info["pages"][0]["cid"]
        .as_u64()
        .or_else(|| info["cid"].as_u64())
        .filter(|id| *id > 0)
        .ok_or("未取得视频分段编号")?;
    Ok((cid, info))
}
fn audio_manifest(client: &ureq::Agent, bvid: &str, cid: u64) -> R<Value> {
    public(
        client,
        &format!("x/player/playurl?bvid={bvid}&cid={cid}&fnval=16&fnver=0&qn=64"),
    )
}
fn captions(client: &ureq::Agent, bvid: &str, cid: u64) -> R<Value> {
    public(client, &format!("x/player/v2?bvid={bvid}&cid={cid}"))
}

use crate::player;
use std::{
    collections::HashMap,
    io::Read,
    sync::{LazyLock, Mutex},
    time::Duration,
};

fn trusted(raw: &str, cc: bool) -> Option<Url> {
    let mut u = Url::parse(&if raw.starts_with("//") {
        format!("https:{raw}")
    } else {
        raw.to_owned()
    })
    .ok()?;
    if !u.username().is_empty() || u.password().is_some() || u.fragment().is_some() {
        return None;
    }
    if let Some(test) = crate::sources::fixture() {
        return (u.origin().ascii_serialization() == test).then_some(u);
    }
    let host = u.host_str()?;
    let allowed = if cc {
        host == "i0.hdslb.com"
            || host.ends_with(".hdslb.com")
            || host == "aisubtitle.hdslb.com"
            || host == "subtitle.bilibili.com"
            || host == "aisubtitle.bilibili.com"
            || host == "i0.biliimg.com"
    } else {
        host.ends_with(".bilivideo.com") || host.ends_with(".bilivideo.cn")
    };
    if !allowed || !matches!(u.scheme(), "http" | "https") || u.port().is_some() {
        return None;
    }
    u.set_scheme("https").ok()?;
    Some(u)
}
fn pick_audio(data: &Value) -> R<Url> {
    data["dash"]["audio"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|item| {
            item.get("mimeType")
                .or_else(|| item.get("mime_type"))
                .and_then(Value::as_str)
                == Some("audio/mp4")
        })
        .filter_map(|item| {
            let url = item
                .get("baseUrl")
                .or_else(|| item.get("base_url"))?
                .as_str()?;
            let preferred = item["codecs"]
                .as_str()
                .unwrap_or_default()
                .starts_with("mp4a");
            Some((
                (preferred, item["bandwidth"].as_u64().unwrap_or_default()),
                trusted(url, false)?,
            ))
        })
        .max_by_key(|(key, _)| *key)
        .map(|(_, url)| url)
        .ok_or("原站未提供可用的独立音轨。未加载视频，请关联音频或手动选择视频模式。".into())
}
fn resolve(bv: &str, cache: bool) -> R<Url> {
    let h = agent();
    let (cid, info) = metadata(&h, bv)?;
    let rights = &info["rights"];
    if rights["no_background"] == 1
        || rights["pay"] == 1
        || rights["ugc_pay"] == 1
        || rights["arc_pay"] == 1
    {
        return Err("此内容不支持独立音频，请使用原站播放器".into());
    }
    if cache && rights["download"] != 1 {
        return Err("此视频未开放下载，无法缓存".into());
    }
    pick_audio(&audio_manifest(&h, bv, cid)?)
}
// The UI only receives a short-lived, one-use handle. A slow lookup never
// loads over a newer user selection or persists a CDN URL in the library.
static PENDING: LazyLock<Mutex<(u64, HashMap<u64, (String, Url)>)>> =
    LazyLock::new(|| Mutex::new((0, HashMap::new())));
#[tauri::command]
pub async fn prepare_audio(bvid: String) -> R<u64> {
    tauri::async_runtime::spawn_blocking(move || {
        let url = resolve(&bvid, false)?;
        let mut state = PENDING.lock().map_err(|_| "播放器状态异常")?;
        state.0 += 1;
        let id = state.0;
        state.1.retain(|n, _| id - *n < 16);
        state.1.insert(id, (bvid, url));
        Ok(id)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn start_audio(
    state: tauri::State<'_, player::Engine>,
    ticket: u64,
    at: f64,
    paused: bool,
) -> R<()> {
    let (bv, url) = PENDING
        .lock()
        .map_err(|_| "播放器状态异常")?
        .1
        .remove(&ticket)
        .ok_or("音频地址已过期，请重新播放")?;
    player::with(&state, |p| {
        p.command(&["set", "loop-file", "no"])?;
        p.command(&["set", "vid", "no"])?;
        p.place([0; 4]);
        p.command(&[
            "loadfile",
            url.as_str(),
            "replace",
            "-1",
            &format!(
                "start={:.3},referrer=https://www.bilibili.com/,vid=no,cache=yes,demuxer-max-back-bytes=64MiB",
                at.max(0.)
            ),
        ])?;
        p.command(&["set", "pause", if paused { "yes" } else { "no" }])?;
        p.path = format!("audio:{bv}");
        Ok(())
    })
}
fn fetch(url: &Url, seconds: u64) -> R<ureq::Response> {
    ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_secs(seconds))
        .build()
        .get(url.as_str())
        .set("Referer", "https://www.bilibili.com/")
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(status, _) => format!("原站资源返回 HTTP {status}"),
            _ => "无法读取原站资源，请检查网络".into(),
        })
        .and_then(|r| {
            if r.status() == 200 {
                Ok(r)
            } else {
                Err("原站没有返回完整资源".into())
            }
        })
}
pub(super) fn download(bvid: &str) -> R<ureq::Response> {
    fetch(&resolve(bvid, true)?, 240)
}

struct Subtitle {
    id: String,
    name: String,
    url: Option<Url>,
}
fn subtitle_list(client: &ureq::Agent, bv: &str) -> R<Vec<Subtitle>> {
    let (cid, info) = metadata(client, bv)?;
    let mut out: Vec<Subtitle> = vec![];
    let mut add = |list: &Value| {
        for entry in list.as_array().into_iter().flatten().take(40) {
            let lang = entry["lan"].as_str().unwrap_or_default();
            let id = entry["id_str"]
                .as_str()
                .map(str::to_owned)
                .or_else(|| entry["id"].as_u64().map(|i| i.to_string()))
                .unwrap_or_else(|| lang.to_owned());
            if id.is_empty() {
                continue;
            }
            let id = format!("{cid}-{id}");
            let url = entry["subtitle_url"]
                .as_str()
                .and_then(|u| trusted(u, true));
            if let Some(prev) = out.iter_mut().find(|v| v.id == id) {
                if prev.url.is_none() {
                    prev.url = url
                }
                continue;
            }
            let name = entry["lan_doc"]
                .as_str()
                .unwrap_or(lang)
                .chars()
                .take(60)
                .collect();
            out.push(Subtitle { id, name, url });
        }
    };
    add(&info["subtitle"]["list"]);
    if let Ok(more) = captions(client, bv, cid) {
        add(&more["subtitle"]["subtitles"])
    }
    Ok(out)
}
fn parse_cc(doc: &Value) -> R<Vec<Value>> {
    let body = doc["body"].as_array().ok_or("CC 字幕格式无法识别")?;
    let mut rows: Vec<_> = body
        .iter()
        .filter_map(|line| {
            let t = line["from"].as_f64()?;
            let end = line["to"].as_f64()?;
            let text = line["content"].as_str()?.trim();
            (t >= 0. && end > t && !text.is_empty()).then(|| json!({"t":t,"end":end,"text":text}))
        })
        .collect();
    rows.sort_by(|a, b| {
        a["t"]
            .as_f64()
            .partial_cmp(&b["t"].as_f64())
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    if rows.is_empty() {
        return Err("没有可用的 CC 字幕行".into());
    }
    Ok(rows)
}
fn get_cc(item: &Subtitle) -> R<Value> {
    let url = item.url.as_ref().ok_or("原站未开放该字幕内容")?;
    let reader = fetch(url, 20)?.into_reader().take(4 * 1024 * 1024);
    let doc: Value = serde_json::from_reader(reader).map_err(|_| "原站字幕文件不可读")?;
    Ok(json!({"ccId":item.id,"name":format!("CC · {}",item.name),"lines":parse_cc(&doc)?}))
}
#[tauri::command]
pub async fn bili_cc(bvid: String, ids: Option<Vec<String>>) -> R<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let list = subtitle_list(&agent(), &bvid)?;
        let mut available = vec![];
        let mut lyrics = vec![];
        let mut errors = vec![];
        for item in list {
            available.push(json!({"id":item.id,"name":item.name,"readable":item.url.is_some()}));
            if ids.as_ref().is_some_and(|ids| {
                ids.contains(&item.id)
                    || (ids.iter().any(|s| s == "*")
                        && item.url.is_some()
                        && lyrics.len() + errors.len() < 2)
            }) {
                match get_cc(&item) {
                    Ok(track) => lyrics.push(track),
                    Err(e) => errors.push(format!("{} · {e}", item.name)),
                }
            }
        }
        Ok(json!({"available":available,"lyrics":lyrics,"errors":errors}))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn separate_tracks_only() {
        let video = json!({"mimeType":"video/mp4","baseUrl":"https://cdn.bilivideo.com/video.m4s"});
        assert!(pick_audio(&json!({"dash":{"video":[video],"audio":[video]},"durl":[{"url":"https://cdn.bilivideo.com/mixed.mp4"}]})).is_err());
        let audio = json!({"mime_type":"audio/mp4","base_url":"https://cdn.bilivideo.com/audio.m4s","bandwidth":120000});
        assert_eq!(
            pick_audio(&json!({"dash":{"video":[video],"audio":[audio]}}))
                .unwrap()
                .path(),
            "/audio.m4s"
        );
        assert!(trusted("https://cdn.bilivideo.com.invalid/test", false).is_none());
        assert!(trusted("https://localhost/a", true).is_none());
    }
    #[test]
    fn timed_subtitles() {
        let doc = json!({"body":[{"from":5,"to":7,"content":" B "},{"from":-1,"to":1,"content":"invalid"},{"from":1.125,"to":3,"content":"A"}]});
        assert_eq!(
            parse_cc(&doc).unwrap(),
            vec![
                json!({"t":1.125,"end":3.0,"text":"A"}),
                json!({"t":5.0,"end":7.0,"text":"B"})
            ]
        );
    }
    #[test]
    #[ignore = "reads the public metadata of a spoken MIT lecture"]
    fn public_lecture() {
        let bv = "BV197411s736";
        let u = resolve(bv, false).unwrap();
        eprintln!(
            "audio host {:?}, extension {:?}",
            u.host_str(),
            u.path().rsplit('.').next()
        );
        let list = subtitle_list(&agent(), bv).unwrap();
        for item in list {
            eprintln!(
                "language {} endpoint {:?} lines {:?}",
                item.name,
                item.url.as_ref().and_then(Url::host_str),
                get_cc(&item).map(|t| t["lines"].as_array().unwrap().len())
            );
        }
    }
}
