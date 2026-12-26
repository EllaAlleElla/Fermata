mod link;
use serde_json::{json, Value};
use std::{
    fs,
    io::{self, Read, Write},
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

fn reply(v: &Value) -> Value {
    match v["op"].as_str() {
        Some("ping") => json!({"ok":true,"version":1,"nonce":v["nonce"].as_u64()}),
        Some("lookup" | "listen") => {
            link::request(v).unwrap_or_else(|error| json!({"error":error}))
        }
        Some("import") => {
            let Some(items) = v["items"]
                .as_array()
                .filter(|a| !a.is_empty() && a.len() <= 500)
            else {
                return json!({"error":"清单需包含 1 至 500 条视频"});
            };
            let mut list = vec![];
            for item in items {
                let id = item["bvid"].as_str().unwrap_or_default();
                if !link::video_id(id) {
                    return json!({"error":"视频编号无效"});
                }
                let title = item["title"]
                    .as_str()
                    .unwrap_or_default()
                    .chars()
                    .take(256)
                    .collect::<String>();
                let mut row = json!({"bvid":id,"title":title});
                if let Some(c) = item.get("skip") {
                    let (Some(start), Some(end), Some(duration)) = (
                        c["start"].as_f64(),
                        c["end"].as_f64(),
                        c["duration"].as_f64(),
                    ) else {
                        return json!({"error":"无效区间"});
                    };
                    if start < 0.
                        || end - start < 0.09999
                        || duration > 86400.
                        || end > duration
                        || duration - (end - start) < 0.09999
                    {
                        return json!({"error":"区间超出时长"});
                    }
                    row["skip"] = json!({"start":start,"end":end,"duration":duration});
                }
                if let Some(cc) = item.get("cc") {
                    let Some(ccid) = cc["id"].as_str().filter(|t| {
                        !t.is_empty()
                            && t.len() <= 100
                            && t.bytes()
                                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
                    }) else {
                        return json!({"error":"无效字幕编号"});
                    };
                    let name = cc["name"]
                        .as_str()
                        .unwrap_or("CC")
                        .chars()
                        .take(60)
                        .collect::<String>();
                    let Some(body) = cc["body"]
                        .as_array()
                        .filter(|a| !a.is_empty() && a.len() <= 10000)
                    else {
                        return json!({"error":"未取得有效字幕"});
                    };
                    let mut lines = vec![];
                    for line in body {
                        let (Some(t), Some(end), Some(text)) = (
                            line["from"].as_f64(),
                            line["to"].as_f64(),
                            line["content"].as_str(),
                        ) else {
                            return json!({"error":"字幕格式错误"});
                        };
                        if t < 0. || end <= t || text.trim().is_empty() || text.len() > 8192 {
                            return json!({"error":"无效字幕行"});
                        }
                        lines.push(json!({"text":text,"t":t,"end":end}));
                    }
                    lines.sort_by(|a, b| {
                        a["t"]
                            .as_f64()
                            .unwrap()
                            .total_cmp(&b["t"].as_f64().unwrap())
                    });
                    row["caption"] =
                        json!({"ccId":ccid,"name":format!("CC · {name}"),"lines":lines});
                }
                list.push(row);
            }
            let Some(home) = std::env::var_os("LOCALAPPDATA") else {
                return json!({"error":"无本地目录"});
            };
            let dir = PathBuf::from(home).join("io.ellaalleella.fermata/inbox");
            let stamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();
            let file = dir.join(format!("{stamp}-{}.json", std::process::id()));
            let tmp = file.with_extension("tmp");
            match fs::create_dir_all(&dir)
                .and_then(|_| fs::write(&tmp, json!(list).to_string()))
                .and_then(|_| fs::rename(tmp, file))
            {
                Ok(_) => json!({"ok":true,"queued":list.len()}),
                Err(_) => json!({"error":"暂存失败"}),
            }
        }
        _ => json!({"error":"不支持的消息"}),
    }
}
fn main() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let mut out = io::stdout().lock();
    let mut header = [0u8; 4];
    while input.read_exact(&mut header).is_ok() {
        let len = u32::from_le_bytes(header) as usize;
        if len > 512 * 1024 || len == 0 {
            break;
        }
        let mut chunk = vec![0u8; len];
        input.read_exact(&mut chunk)?;
        let response = reply(&serde_json::from_slice(&chunk).unwrap_or(Value::Null)).to_string();
        out.write_all(&(response.len() as u32).to_le_bytes())?;
        out.write_all(response.as_bytes())?;
        out.flush()?;
    }
    Ok(())
}
#[test]
fn protocol() {
    assert_eq!(reply(&json!({"op":"ping","nonce":7}))["nonce"], 7);
    assert!(reply(&json!({"op":"import","items":[{"bvid":"../file"}]}))["error"].is_string());
    assert!(reply(&json!({"op":"import","items":[{"bvid":"BV1a12345678","cc":{"id":"1-1","name":"test","body":[{"from":2,"to":1,"content":"test"}]}}]}))["error"].is_string());
    assert!(reply(&json!({"op":"exec"}))["error"].is_string());
}
