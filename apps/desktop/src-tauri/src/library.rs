use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::{fs, path::PathBuf, time::Duration};

type R<T> = Result<T, String>;
pub struct Library(pub PathBuf);
pub fn root() -> PathBuf {
    #[cfg(debug_assertions)]
    if let Some(s) = std::env::var_os("FERMATA_TEST_DATA") {
        return PathBuf::from(s);
    }
    PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default())
        .join("io.ellaalleella.fermata")
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn db(dir: &PathBuf) -> R<Connection> {
    fs::create_dir_all(dir).map_err(err)?;
    let db = Connection::open(dir.join("fermata.sqlite")).map_err(err)?;
    db.busy_timeout(Duration::from_secs(3)).map_err(err)?;
    db.execute_batch("
 PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY, song TEXT NOT NULL, pos INTEGER NOT NULL, doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS web_sessions(session TEXT,day TEXT,track TEXT,ms INTEGER NOT NULL,plays INTEGER NOT NULL,updated INTEGER NOT NULL,PRIMARY KEY(session,day,track));
 CREATE TABLE IF NOT EXISTS listening(id TEXT PRIMARY KEY,doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS lists(id TEXT PRIMARY KEY, pos INTEGER NOT NULL, doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS members(list TEXT REFERENCES lists(id) ON DELETE CASCADE,version TEXT REFERENCES versions(id) ON DELETE CASCADE, pos INTEGER,PRIMARY KEY(list,version));
 CREATE TABLE IF NOT EXISTS resources(path TEXT,version TEXT REFERENCES versions(id) ON DELETE CASCADE,doc TEXT NOT NULL,PRIMARY KEY(path,version));
 CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(id UNINDEXED,body,tokenize='unicode61');
 INSERT OR IGNORE INTO kv VALUES('revision','0');
 ").map_err(err)?;
    Ok(db)
}
fn docs(con: &Connection, sql: &str) -> R<Vec<Value>> {
    let mut stmt = con.prepare(sql).map_err(err)?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(err)?;
    rows.map(|v| serde_json::from_str(&v.map_err(err)?).map_err(err))
        .collect()
}
fn read(db: &Connection) -> R<Value> {
    let mut tracks = docs(db, "SELECT doc FROM versions ORDER BY pos")?;
    let mut lists = docs(db, "SELECT doc FROM lists ORDER BY pos")?;
    for v in tracks.iter_mut() {
        let mut s = db
            .prepare_cached("SELECT doc FROM resources WHERE version=? ORDER BY rowid")
            .map_err(err)?;
        let values = s
            .query_map([v["id"].as_str()], |r| r.get::<_, String>(0))
            .map_err(err)?;
        let vec = values
            .map(|s| serde_json::from_str::<Value>(&s.map_err(err)?).map_err(err))
            .collect::<R<Vec<_>>>()?;
        v["media"] = Value::Array(vec)
    }
    for l in lists.iter_mut() {
        let mut s = db
            .prepare_cached("SELECT version FROM members WHERE list=? ORDER BY pos")
            .map_err(err)?;
        let ids = s
            .query_map([l["id"].as_str()], |r| r.get::<_, String>(0))
            .map_err(err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(err)?;
        l["ids"] = json!(ids);
    }
    let settings = db
        .query_row("SELECT v FROM kv WHERE k='settings'", [], |r| {
            r.get::<_, String>(0)
        })
        .optional()
        .map_err(err)?;
    let settings: Value = serde_json::from_str(settings.as_deref().unwrap_or("{}")).map_err(err)?;
    let rev: i64 = db
        .query_row(
            "SELECT CAST(v AS INTEGER) FROM kv WHERE k='revision'",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    let listening = docs(db, "SELECT doc FROM listening")?;
    Ok(json!({"listening":listening,"tracks":tracks,"lists":lists,"settings":settings,"rev":rev}))
}
fn persist(conn: &mut Connection, mut data: Value, rev: i64) -> R<i64> {
    let tx = conn.transaction().map_err(err)?;
    if tx
        .execute(
            "UPDATE kv SET v=? WHERE k='revision' AND v=?",
            params![(rev + 1).to_string(), rev.to_string()],
        )
        .map_err(err)?
        != 1
    {
        return Err("资料库已在其他窗口更新，请重新打开。".into());
    }
    if !data["settings"].is_object() || data["settings"].to_string().contains("\"apiKey\"") {
        return Err("设置格式错误或包含密钥".into());
    }
    tx.execute(
        "INSERT OR REPLACE INTO kv VALUES('settings',?)",
        [data["settings"].to_string()],
    )
    .map_err(err)?;
    for stat in data["listening"].as_array().into_iter().flatten() {
        let id = stat["id"].as_str().ok_or("无效统计编号")?;
        if stat["ms"].as_u64().is_none() || stat["plays"].as_u64().is_none() {
            return Err("无效统计数据".into());
        }
        tx.execute(
            "INSERT INTO listening VALUES(?,?) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc",
            params![id, stat.to_string()],
        )
        .map_err(err)?;
    }
    for id in data["removedLists"].as_array().into_iter().flatten() {
        tx.execute(
            "DELETE FROM lists WHERE id=?",
            [id.as_str().ok_or("歌单编号无效")?],
        )
        .map_err(err)?;
    }
    for id in data["removedTracks"].as_array().into_iter().flatten() {
        let id = id.as_str().ok_or("版本编号无效")?;
        tx.execute("DELETE FROM versions WHERE id=?", [id])
            .map_err(err)?;
        tx.execute("DELETE FROM search WHERE id=?", [id])
            .map_err(err)?;
    }
    for (pos, t) in data["tracks"]
        .as_array_mut()
        .ok_or("曲目格式错误")?
        .iter_mut()
        .enumerate()
    {
        let media = t["media"].take();
        let id = t["id"].as_str().ok_or("版本编号缺失")?;
        let existing: bool = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM versions WHERE id=?)",
                [id],
                |r| r.get(0),
            )
            .map_err(err)?;
        if existing {
            tx.execute("DELETE FROM resources WHERE version=?", [id])
                .map_err(err)?;
            tx.execute("DELETE FROM search WHERE id=?", [id])
                .map_err(err)?;
        }
        tx.execute(
            "INSERT INTO versions VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET song=excluded.song,doc=excluded.doc",
            params![id, t["song"].as_str().unwrap_or(id), pos, t.to_string()],
        )
        .map_err(err)?;
        let body = ["title", "artist", "author", "album", "original", "bvid"]
            .iter()
            .map(|k| t[*k].as_str().unwrap_or(""))
            .collect::<Vec<_>>()
            .join(" ");
        tx.execute("INSERT INTO search VALUES(?,?)", params![id, body])
            .map_err(err)?;
        for a in media.as_array().ok_or("资源格式错误")? {
            tx.execute(
                "INSERT INTO resources VALUES(?,?,?)",
                params![a["path"].as_str().ok_or("缺少路径")?, id, a.to_string()],
            )
            .map_err(err)?;
        }
    }
    for (pos, l) in data["lists"]
        .as_array_mut()
        .ok_or("歌单格式错误")?
        .iter_mut()
        .enumerate()
    {
        let ids = l["ids"].take();
        let id = l["id"].as_str().ok_or("歌单编号缺失")?;
        tx.execute("DELETE FROM members WHERE list=?", [id])
            .map_err(err)?;
        tx.execute(
            "INSERT INTO lists VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc",
            params![id, pos, l.to_string()],
        )
        .map_err(err)?;
        for (i, v) in ids.as_array().ok_or("歌单内容格式错误")?.iter().enumerate() {
            tx.execute(
                "INSERT INTO members VALUES(?,?,?)",
                params![id, v.as_str().ok_or("版本错误")?, i],
            )
            .map_err(err)?;
        }
    }
    for (key, sql) in [
        ("trackOrder", "UPDATE versions SET pos=? WHERE id=?"),
        ("listOrder", "UPDATE lists SET pos=? WHERE id=?"),
    ] {
        if let Some(order) = data[key].as_array() {
            let mut stmt = tx.prepare(sql).map_err(err)?;
            for (pos, id) in order.iter().enumerate() {
                if stmt
                    .execute(params![pos, id.as_str().ok_or("顺序编号缺失")?])
                    .map_err(err)?
                    != 1
                {
                    return Err("排序记录缺失，未写入更改".into());
                }
            }
        }
    }
    tx.commit().map_err(err)?;
    Ok(rev + 1)
}
#[tauri::command]
pub async fn load_library(lib: tauri::State<'_, Library>) -> R<Value> {
    let mut c = db(&lib.0)?;
    let tx = c.transaction().map_err(err)?;
    read(&tx)
}
#[tauri::command]
pub async fn save_library(lib: tauri::State<'_, Library>, data: Value, revision: i64) -> R<i64> {
    let path = lib.0.clone();
    tauri::async_runtime::spawn_blocking(move || persist(&mut db(&path)?, data, revision))
        .await
        .map_err(err)?
}
pub fn known_background(path: &str) -> R<bool> {
    let conn = db(&root())?;
    let found: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM resources WHERE path=? AND json_extract(doc,'$.video')=1)",
            [path],
            |r| r.get(0),
        )
        .map_err(err)?;
    if found {
        return Ok(true);
    }
    let looks: Option<String> = conn
        .query_row(
            "SELECT json_extract(v,'$.looks') FROM kv WHERE k='settings'",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?
        .flatten();
    let value: Value = serde_json::from_str(looks.as_deref().unwrap_or("{}")).map_err(err)?;
    Ok(value.as_object().is_some_and(|m| {
        m.values().any(|v| {
            v["file"].as_str() == Some(path) || v["wallpaper"]["file"].as_str() == Some(path)
        })
    }))
}
#[tauri::command]
pub async fn browser_stats(lib: tauri::State<'_, Library>) -> R<Vec<Value>> {
    let path = lib.0.clone();
    tauri::async_runtime::spawn_blocking(move||{
 let conn=db(&path)?;
 docs(&conn,"SELECT json_object('id','web:'||day||':'||track,'day',day,'trackId',track,'ms',SUM(ms),'plays',SUM(plays),'last',MAX(updated)) FROM web_sessions GROUP BY day,track")
 }).await.map_err(err)?
}
#[tauri::command]
pub fn inbox(lib: tauri::State<'_, Library>, ack: Vec<String>) -> R<Value> {
    let path = lib.0.join("inbox");
    fs::create_dir_all(&path).map_err(err)?;
    let mut items = vec![];
    let mut files = vec![];
    for entry in fs::read_dir(path).map_err(err)?.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if !entry.file_type().map_err(err)?.is_file()
            || !name.ends_with(".json")
            || entry.metadata().map_err(err)?.len() > 1024 * 1024
        {
            continue;
        }
        if ack.contains(&name) {
            fs::remove_file(p).map_err(err)?;
            continue;
        }
        let rows: Vec<Value> = serde_json::from_slice(&fs::read(p).map_err(err)?).map_err(err)?;
        items.extend(rows);
        files.push(name);
    }
    Ok(json!({"items":items,"files":files}))
}
#[test]
fn persistence() {
    let temp = std::env::temp_dir().join(format!(
        "fermata-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let data = json!({"tracks":[{"id":"a","title":"A","media":[{"path":"a.wav"}]},{"id":"b","title":"B","media":[]}],"lists":[{"id":"l1","ids":["b","a"]},{"id":"l2","ids":["a"]}],"settings":{"mode":"one"},"rev":1});
    let mut c = db(&temp).unwrap();
    let mut data = data;
    data["listening"] = json!([{"id":"2026-12-26:a","ms":2700,"plays":1}]);
    assert_eq!(persist(&mut c, data.clone(), 0).unwrap(), 1);
    assert!(persist(&mut c, data.clone(), 0).is_err());
    let mut invalid = data.clone();
    invalid["lists"][0]["ids"] = json!(["z"]);
    assert!(persist(&mut c, invalid, 1).is_err());
    drop(c);
    let mut c = db(&temp).unwrap();
    assert_eq!(read(&c).unwrap(), data);
    let edit = json!({"tracks":[{"id":"b","title":"Updated","media":[]}],"lists":[],"settings":{"mode":"order"}});
    assert_eq!(persist(&mut c, edit, 1).unwrap(), 2);
    let saved = read(&c).unwrap();
    assert_eq!(saved["tracks"][0], data["tracks"][0]);
    assert_eq!(saved["tracks"][1]["title"], "Updated");
    assert_eq!(saved["lists"], data["lists"]);
    let delta = json!({"tracks":[],"lists":[],"settings":{},"removedTracks":["a"],"removedLists":["l2"],"trackOrder":["b"]});
    persist(&mut c, delta, 2).unwrap();
    let saved = read(&c).unwrap();
    assert_eq!(saved["lists"].as_array().unwrap().len(), 1);
    assert_eq!(saved["lists"][0]["ids"], json!(["b"]));
    assert_eq!(saved["listening"], data["listening"]);
    drop(c);
    fs::remove_file(temp.join("fermata.sqlite")).unwrap();
    fs::remove_dir(temp).unwrap();
}
