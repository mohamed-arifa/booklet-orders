#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! طلبات الملازم — نسخة الكمبيوتر (Tauri).
//! الطبقة الأصلية: جسر جوجل درايف (OAuth loopback + PKCE)، طلبات HTTP عامة، حفظ الملفات، وفتح المتصفح.

use base64::{engine::general_purpose::STANDARD as B64, engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

// الـOAuth client بيتبني من أسرار الريبو وقت البناء (مش متخزن في الكود العام)
const CLIENT_ID: &str = match option_env!("BOOKLET_CLIENT_ID") {
    Some(v) => v,
    None => "",
};
const CLIENT_SECRET: &str = match option_env!("BOOKLET_CLIENT_SECRET") {
    Some(v) => v,
    None => "",
};
const SCOPE: &str = "https://www.googleapis.com/auth/drive.file";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";

#[derive(Clone, Serialize, Deserialize, Default)]
struct Tokens {
    refresh_token: String,
    access_token: String,
    expires_at: i64,
    email: String,
}

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn token_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("config dir: {}", e))?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("drive.json"))
}

fn load_tokens(app: &tauri::AppHandle) -> Option<Tokens> {
    let p = token_file(app).ok()?;
    let s = std::fs::read_to_string(p).ok()?;
    serde_json::from_str(&s).ok()
}

fn save_tokens(app: &tauri::AppHandle, t: &Tokens) -> Result<(), String> {
    let p = token_file(app)?;
    let s = serde_json::to_string(t).map_err(|e| e.to_string())?;
    std::fs::write(p, s).map_err(|e| e.to_string())
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn urldecode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
                if let Ok(v) = u8::from_str_radix(hex, 16) {
                    out.push(v);
                    i += 3;
                    continue;
                }
                out.push(bytes[i]);
                i += 1;
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

fn query_param(raw_request: &str, key: &str) -> Option<String> {
    // "GET /?code=XXX&scope=... HTTP/1.1"
    let line = raw_request.lines().next()?;
    let path = line.split_whitespace().nth(1)?;
    let q = path.split_once('?')?.1;
    for pair in q.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if k == key {
            return Some(urldecode(v));
        }
    }
    None
}

fn random_string(n: usize) -> String {
    use rand::Rng;
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
    let mut rng = rand::thread_rng();
    (0..n)
        .map(|_| CHARS[rng.gen_range(0..CHARS.len())] as char)
        .collect()
}

fn open_in_browser(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        // rundll32 بيتعامل مع Unicode صح (cmd بيبوّظ العربي)
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(url).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(url).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn post_form(url: &str, params: &[(&str, &str)]) -> Result<serde_json::Value, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client.post(url).form(params).send().map_err(|e| e.to_string())?;
    let status = resp.status();
    let text = resp.text().map_err(|e| e.to_string())?;
    let v: serde_json::Value = serde_json::from_str(&text).unwrap_or(serde_json::Value::Null);
    if !status.is_success() {
        let code = v
            .get("error")
            .and_then(|e| e.as_str())
            .unwrap_or("http_error")
            .to_string();
        return Err(format!("{}: {}", code, text.chars().take(300).collect::<String>()));
    }
    Ok(v)
}

fn refresh_access(refresh_token: &str) -> Result<(String, i64), String> {
    let v = post_form(
        TOKEN_URL,
        &[
            ("client_id", CLIENT_ID),
            ("client_secret", CLIENT_SECRET),
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh_token),
        ],
    )?;
    let at = v
        .get("access_token")
        .and_then(|x| x.as_str())
        .ok_or("no access_token")?
        .to_string();
    let exp = v.get("expires_in").and_then(|x| x.as_i64()).unwrap_or(3600);
    Ok((at, exp))
}

fn fetch_email(access: &str) -> String {
    let client = match reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
    {
        Ok(c) => c,
        Err(_) => return String::new(),
    };
    if let Ok(r) = client
        .get("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)")
        .bearer_auth(access)
        .send()
    {
        if let Ok(v) = r.json::<serde_json::Value>() {
            if let Some(e) = v.get("user").and_then(|u| u.get("emailAddress")).and_then(|e| e.as_str()) {
                return e.to_string();
            }
        }
    }
    String::new()
}

/// حالة الاتصال بجوجل درايف
#[tauri::command]
async fn drive_status(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    match load_tokens(&app) {
        Some(t) if !t.refresh_token.is_empty() => Ok(serde_json::json!({
            "connected": true,
            "email": t.email
        })),
        _ => Ok(serde_json::json!({ "connected": false, "email": "" })),
    }
}

/// ربط الحساب: متصفح النظام + loopback + PKCE
#[tauri::command]
async fn drive_connect(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let app_for_task = app.clone();
    let handle = tauri::async_runtime::spawn_blocking(move || -> Result<Tokens, String> {
        let _ = &app_for_task;
        let verifier = random_string(64);
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));

        let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("listen: {}", e))?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let redirect = format!("http://127.0.0.1:{}", port);

        let auth_url = format!(
            "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&access_type=offline&prompt=consent&code_challenge={}&code_challenge_method=S256",
            urlencode(CLIENT_ID),
            urlencode(&redirect),
            urlencode(SCOPE),
            urlencode(&challenge)
        );
        open_in_browser(&auth_url)?;

        // نستنى المتصفح ٥ دقايق بالكتير بدل ما نعلّق للأبد
        listener.set_nonblocking(true).ok();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(300);
        let mut accepted = None;
        while std::time::Instant::now() < deadline {
            match listener.accept() {
                Ok(pair) => { accepted = Some(pair); break; }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(std::time::Duration::from_millis(200));
                }
                Err(e) => return Err(format!("accept: {}", e)),
            }
        }
        let (mut stream, _) = accepted.ok_or("timeout: مفيش رد من المتصفح")?;
        stream.set_nonblocking(false).ok();
        let mut buf = [0u8; 16384];
        let n = stream.read(&mut buf).map_err(|e| e.to_string())?;
        let raw = String::from_utf8_lossy(&buf[..n]).to_string();

        let code = query_param(&raw, "code");
        let err = query_param(&raw, "error");

        let (title, msg) = if code.is_some() {
            ("تم الربط", "الحساب اتوصل. اقفل الصفحة دي وارجع للبرنامج.")
        } else {
            ("مفيش ربط", "الحساب ما اتوصلش. ارجع للبرنامج وجرب تاني.")
        };
        let body = format!(
            "<!doctype html><html dir=\"rtl\" lang=\"ar\"><meta charset=\"utf-8\"><title>{}</title><body style=\"font-family:Segoe UI,Tahoma,sans-serif;background:#0b1210;color:#e8fff3;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\"><div style=\"text-align:center\"><h2 style=\"color:#3ddc84\">{}</h2><p>{}</p></div></body></html>",
            title, title, msg
        );
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.as_bytes().len(),
            body
        );
        let _ = stream.write_all(resp.as_bytes());
        let _ = stream.flush();
        drop(stream);

        if code.is_none() {
            return Err(match err {
                Some(e) => format!("cancelled: {}", e),
                None => "cancelled".to_string(),
            });
        }
        let code = code.unwrap();

        let v = post_form(
            TOKEN_URL,
            &[
                ("client_id", CLIENT_ID),
                ("client_secret", CLIENT_SECRET),
                ("grant_type", "authorization_code"),
                ("code", code.as_str()),
                ("redirect_uri", redirect.as_str()),
                ("code_verifier", verifier.as_str()),
            ],
        )?;

        let access = v
            .get("access_token")
            .and_then(|x| x.as_str())
            .ok_or("no access_token")?
            .to_string();
        let refresh = v
            .get("refresh_token")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let exp = v.get("expires_in").and_then(|x| x.as_i64()).unwrap_or(3600);
        let email = fetch_email(&access);

        Ok(Tokens {
            refresh_token: refresh,
            access_token: access,
            expires_at: now_unix() + exp,
            email,
        })
    })
    .await
    .map_err(|e| e.to_string())??;

    if handle.refresh_token.is_empty() {
        return Err("no_refresh_token".to_string());
    }
    save_tokens(&app, &handle)?;
    Ok(serde_json::json!({ "connected": true, "email": handle.email }))
}

/// توكن صالح للدرايف (بيجدّد لوحده)
#[tauri::command]
async fn drive_token(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<Tokens, String> {
        let mut t = load_tokens(&app).ok_or("not_connected")?;
        if t.refresh_token.is_empty() {
            return Err("not_connected".to_string());
        }
        if t.access_token.is_empty() || t.expires_at - 120 < now_unix() {
            let (at, exp) = refresh_access(&t.refresh_token)?;
            t.access_token = at;
            t.expires_at = now_unix() + exp;
            if t.email.is_empty() {
                t.email = fetch_email(&t.access_token);
            }
            save_tokens(&app, &t)?;
        }
        Ok(t)
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(serde_json::json!({
        "access_token": result.access_token,
        "email": result.email
    }))
}

/// فصل الحساب
#[tauri::command]
async fn drive_disconnect(app: tauri::AppHandle) -> Result<bool, String> {
    if let Ok(p) = token_file(&app) {
        let _ = std::fs::remove_file(p);
    }
    Ok(true)
}

#[derive(Deserialize)]
struct HttpReq {
    method: String,
    url: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    body: Option<String>,
}

#[derive(Serialize)]
struct HttpResp {
    status: u16,
    body: String,
    headers: HashMap<String, String>,
}

/// طلب HTTP عام (بيتنفذ في الطبقة الأصلية عشان مفيش قيود CORS)
#[tauri::command]
async fn http_request(req: HttpReq) -> Result<HttpResp, String> {
    let out = tauri::async_runtime::spawn_blocking(move || -> Result<HttpResp, String> {
        let client = reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(120))
            .build()
            .map_err(|e| e.to_string())?;
        let method = reqwest::Method::from_bytes(req.method.to_uppercase().as_bytes())
            .map_err(|e| e.to_string())?;
        let mut b = client.request(method, &req.url);
        for (k, v) in req.headers.iter() {
            b = b.header(k.as_str(), v.as_str());
        }
        if let Some(body) = req.body {
            b = b.body(body);
        }
        let resp = b.send().map_err(|e| e.to_string())?;
        let status = resp.status().as_u16();
        let mut headers: HashMap<String, String> = HashMap::new();
        for (k, v) in resp.headers().iter() {
            headers.insert(k.as_str().to_lowercase(), v.to_str().unwrap_or("").to_string());
        }
        let body = resp.text().map_err(|e| e.to_string())?;
        Ok(HttpResp { status, body, headers })
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(out)
}

/// حفظ ملف (بيانات base64) في مجلد التنزيلات، ويرجع المسار
#[tauri::command]
async fn save_file(app: tauri::AppHandle, name: String, data_base64: String) -> Result<String, String> {
    let safe: String = name
        .chars()
        .map(|c| if "/\\:*?\"<>|".contains(c) { '_' } else { c })
        .collect();
    let bytes = B64.decode(data_base64.as_bytes()).map_err(|e| format!("base64: {}", e))?;
    let dir = app
        .path()
        .download_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("طلبات الملازم");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(&safe);
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

/// حفظ نص (JSON مثلًا) في مجلد التنزيلات
#[tauri::command]
async fn save_text_file(app: tauri::AppHandle, name: String, text: String) -> Result<String, String> {
    save_file(app, name, B64.encode(text.as_bytes())).await
}

/// فتح مجلد في مستكشف الملفات
#[tauri::command]
async fn open_folder(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let _ = path;
    }
    Ok(())
}

/// فتح رابط في متصفح النظام (واتساب مثلًا)
#[tauri::command]
async fn open_url(url: String) -> Result<(), String> {
    open_in_browser(&url)
}

/// إظهار ملف في مستكشف الملفات
#[tauri::command]
async fn reveal_file(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        // بنفتح المجلد اللي فيه الملف بدل /select (بيطلع رسالة خطأ لو المسار فيه عربي)
        let p = std::path::Path::new(&path);
        let dir = if p.is_file() {
            p.parent().map(|d| d.to_path_buf()).unwrap_or_else(|| p.to_path_buf())
        } else {
            p.to_path_buf()
        };
        std::process::Command::new("explorer")
            .arg(dir.as_os_str())
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let _ = path;
    }
    Ok(())
}

/// مجلد النسخ الاحتياطية جوه بيانات التطبيق
fn backups_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let d = base.join("backups");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn safe_backup_name(n: &str) -> bool {
    !n.is_empty()
        && n.len() <= 80
        && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
}

#[tauri::command]
async fn backup_write(app: tauri::AppHandle, name: String, json: String) -> Result<serde_json::Value, String> {
    if !safe_backup_name(&name) {
        return Err("اسم ملف غير صالح".into());
    }
    let d = backups_dir(&app)?;
    let fname = if name.ends_with(".json") { name } else { format!("{}.json", name) };
    let f = d.join(&fname);
    std::fs::write(&f, json.as_bytes()).map_err(|e| e.to_string())?;
    let bytes = std::fs::metadata(&f).map(|m| m.len()).unwrap_or(0);
    Ok(serde_json::json!({ "ok": true, "name": fname, "bytes": bytes }))
}

#[tauri::command]
async fn backup_list(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let d = backups_dir(&app)?;
    let mut out: Vec<serde_json::Value> = Vec::new();
    if let Ok(rd) = std::fs::read_dir(&d) {
        for e in rd.flatten() {
            let p = e.path();
            if !p.is_file() {
                continue;
            }
            let name = match p.file_name() {
                Some(n) => n.to_string_lossy().to_string(),
                None => continue,
            };
            if !name.ends_with(".json") {
                continue;
            }
            let meta = e.metadata().ok();
            let at = meta
                .as_ref()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            let bytes = meta.map(|m| m.len()).unwrap_or(0);
            out.push(serde_json::json!({ "name": name, "at": at, "bytes": bytes }));
        }
    }
    out.sort_by(|a, b| b["at"].as_u64().unwrap_or(0).cmp(&a["at"].as_u64().unwrap_or(0)));
    Ok(serde_json::json!({ "ok": true, "files": out }))
}

#[tauri::command]
async fn backup_read(app: tauri::AppHandle, name: String) -> Result<serde_json::Value, String> {
    if !safe_backup_name(&name) {
        return Err("اسم ملف غير صالح".into());
    }
    let f = backups_dir(&app)?.join(&name);
    if !f.exists() {
        return Err("النسخة مش موجودة".into());
    }
    let txt = std::fs::read_to_string(&f).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "ok": true, "name": name, "json": txt }))
}

#[tauri::command]
async fn backup_delete(app: tauri::AppHandle, name: String) -> Result<serde_json::Value, String> {
    if !safe_backup_name(&name) {
        return Err("اسم ملف غير صالح".into());
    }
    let f = backups_dir(&app)?.join(&name);
    if f.exists() {
        std::fs::remove_file(&f).map_err(|e| e.to_string())?;
    }
    Ok(serde_json::json!({ "ok": true }))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            drive_status,
            drive_connect,
            drive_token,
            drive_disconnect,
            http_request,
            save_file,
            save_text_file,
            open_folder,
            open_url,
            reveal_file,
            backup_write,
            backup_list,
            backup_read,
            backup_delete
        ])
        .run(tauri::generate_context!())
        .expect("error while running Booklet Orders");
}
