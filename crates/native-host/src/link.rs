use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

pub fn video_id(id: &str) -> bool {
    id.len() == 12 && id.starts_with("BV") && id.bytes().all(|b| b.is_ascii_alphanumeric())
}
pub fn request(msg: &Value) -> Result<Value, &'static str> {
    let home = std::env::var_os("LOCALAPPDATA").ok_or("无本地目录")?;
    let path = PathBuf::from(home).join("io.ellaalleella.fermata/fermata.sqlite");
    let flags = if msg["op"] == "listen" {
        OpenFlags::SQLITE_OPEN_READ_WRITE
    } else {
        OpenFlags::SQLITE_OPEN_READ_ONLY
    };
    let conn = Connection::open_with_flags(path, flags).map_err(|_| "请先启动新版 Fermata")?;
    conn.busy_timeout(Duration::from_secs(2))
        .map_err(|_| "本机通信繁忙")?;
    link(&conn, msg)
}

fn link(conn: &Connection, msg: &Value) -> Result<Value, &'static str> {
    let bv = msg["bvid"]
        .as_str()
        .filter(|s| video_id(s))
        .ok_or("视频编号无效")?;
    let (enabled,rev):(bool,i64)=conn.query_row("SELECT COALESCE(json_extract(v,'$.browserLink'),0),CAST((SELECT v FROM kv WHERE k='revision') AS INTEGER) FROM kv WHERE k='settings'",[],|r| Ok((r.get(0)?,r.get(1)?))).optional().map_err(|_|"无法读取本机设置")?.unwrap_or_default();
    if !enabled {
        return Err("请在桌面端「外观与联动 → 字幕联动」开启浏览器联动");
    }
    if msg["op"] == "lookup" && msg["revision"].as_i64() == Some(rev) {
        return Ok(json!({"ok":true,"same":true}));
    }
    let Some((track, doc)) = conn
        .query_row(
            "SELECT id,doc FROM versions WHERE json_extract(doc,'$.bvid')=? LIMIT 1",
            [bv],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(|_| "曲库读取失败")?
    else {
        return Err("此视频尚未收录，先送入桌面端并接收清单");
    };
    if msg["op"] == "listen" {
        let session = msg["session"]
            .as_str()
            .filter(|v| v.len() == 36 && v.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
            .ok_or("无效播放会话")?;
        let day = msg["day"]
            .as_str()
            .filter(|v| {
                v.len() == 10
                    && v.bytes().enumerate().all(|(i, b)| {
                        if i == 4 || i == 7 {
                            b == b'-'
                        } else {
                            b.is_ascii_digit()
                        }
                    })
            })
            .ok_or("无效日期")?;
        let ms = msg["ms"]
            .as_i64()
            .filter(|m| (1..=90000000).contains(m))
            .ok_or("无效收听时长")?;
        let plays = msg["plays"]
            .as_u64()
            .filter(|n| *n <= 1)
            .ok_or("无效次数")?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as i64;
        conn.execute("INSERT INTO web_sessions VALUES(?,?,?,?,?,?) ON CONFLICT(session,day,track) DO UPDATE SET ms=MAX(ms,excluded.ms),plays=MAX(plays,excluded.plays),updated=MAX(updated,excluded.updated)",params![session,day,track,ms,plays,now]).map_err(|_|"统计写入失败，请先打开新版桌面端")?;
        return Ok(json!({"ok":true}));
    }
    // Project only timed text, skip markers and caption colors. Never return a full library record.
    let t: Value = serde_json::from_str(&doc).map_err(|_| "歌曲资料无效")?;
    let cfg: String = conn
        .query_row("SELECT v FROM kv WHERE k='settings'", [], |r| r.get(0))
        .map_err(|_| "设置读取失败")?;
    let settings: Value = serde_json::from_str(&cfg).map_err(|_| "设置无效")?;
    let looks = &settings["looks"];
    let ctx = settings["queue"]["context"].as_str().unwrap_or_default();
    let scoped: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM members WHERE list=? AND version=?)",
            params![ctx, track],
            |r| r.get(0),
        )
        .unwrap_or(false);
    let mut style = json!({});
    let mut keys = vec!["global".to_owned()];
    if scoped {
        keys.push(format!("p:{ctx}"))
    }
    keys.push(format!("t:{track}"));
    for key in keys {
        for prop in [
            "caption",
            "subtitle",
            "captionBg",
            "captionAlpha",
            "captionSize",
        ] {
            let val = &looks[&key][prop];
            if val.is_number()
                || val.as_str().is_some_and(|s| {
                    s.len() == 7
                        && s.starts_with('#')
                        && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
                })
            {
                style[prop] = val.clone()
            }
        }
    }
    let mut lyrics = vec![];
    for (i, l) in t["lyrics"].as_array().into_iter().flatten().enumerate() {
        if i > 0 && l["secondary"] != true {
            continue;
        }
        let mut lines = vec![];
        for row in l["lines"].as_array().into_iter().flatten() {
            if let (Some(time), Some(text)) = (row["t"].as_f64(), row["text"].as_str()) {
                lines.push(json!([time, row["end"].as_f64(), text]));
            }
        }
        lyrics.push(lines);
        if lyrics.len() >= 2 {
            break;
        }
    }
    let cuts = t["cuts"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|_| t["bypassCuts"] != true)
        .filter_map(|c| Some([c["start"].as_f64()?, c["end"].as_f64()?]))
        .collect::<Vec<_>>();
    let output = json!({"ok":true,"revision":rev,"lyrics":lyrics,"cuts":cuts,"style":style});
    if output.to_string().len() > 900_000 {
        return Err("歌词过大，请精简当前两轨");
    }
    Ok(output)
}

#[test]
fn link_only_known_tracks_and_idempotent_time() {
    let c = Connection::open_in_memory().unwrap();
    c.execute_batch("CREATE TABLE kv(k TEXT,v TEXT);CREATE TABLE versions(id TEXT,doc TEXT);CREATE TABLE web_sessions(session TEXT,day TEXT,track TEXT,ms INTEGER,plays INTEGER,updated INTEGER,PRIMARY KEY(session,day,track));INSERT INTO kv VALUES('revision','17'),('settings','{}');").unwrap();
    let mut v = json!({"op":"lookup","bvid":"BV1a12345678"});
    assert!(link(&c, &v).is_err());
    c.execute(
        "UPDATE kv SET v=? WHERE k='settings'",
        [
            json!({"browserLink":true,"looks":{"global":{"caption":"#ab1234","file":"secret"}}})
                .to_string(),
        ],
    )
    .unwrap();
    assert!(link(&c, &v).is_err());
    c.execute("INSERT INTO versions VALUES('a',?)",[json!({"bvid":"BV1a12345678","original":"secret","lyrics":[{"lines":[{"t":1,"text":"hello"}]},{"lines":[{"t":1,"text":"secret"}]}],"cuts":[{"start":3,"end":4}]}).to_string()]).unwrap();
    let res = link(&c, &v).unwrap();
    assert!(!res.to_string().contains("secret"));
    assert_eq!(res["style"]["caption"], "#ab1234");
    assert_eq!(res["lyrics"][0][0][2], "hello");
    v["op"] = json!("listen");
    v["day"] = json!("2026-12-27");
    v["session"] = json!("df998922-00ea-4986-b50d-3090dee56103");
    v["plays"] = json!(1);
    for n in [2500, 2500, 1600] {
        v["ms"] = json!(n);
        link(&c, &v).unwrap();
    }
    let ms: i64 = c
        .query_row("SELECT SUM(ms) FROM web_sessions", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ms, 2500);
}
