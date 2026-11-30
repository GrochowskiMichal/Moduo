//! A small in-process server that plays GoTrue for the auth tests: canned answers per path, and a
//! record of every request.

#![allow(dead_code)]

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Clone, Debug)]
pub struct Seen {
    pub method: String,
    pub path: String,
    pub body: String,
    pub authorization: Option<String>,
    pub apikey: Option<String>,
}

/// Canned answers per path: status and body, in order; the last one repeats.
type Answers = HashMap<String, Vec<(u16, String)>>;

#[derive(Clone, Default)]
pub struct Fake {
    answers: Arc<Mutex<Answers>>,
    pub seen: Arc<Mutex<Vec<Seen>>>,
    served: Arc<Mutex<std::collections::HashSet<String>>>,
    pub url: String,
}

impl Fake {
    pub async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let fake = Fake {
            url,
            ..Default::default()
        };
        let serve = fake.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else {
                    break;
                };
                let serve = serve.clone();
                tokio::spawn(async move {
                    let mut buf = Vec::new();
                    let mut chunk = [0u8; 4096];
                    let (head, mut body) = loop {
                        let n = sock.read(&mut chunk).await.unwrap_or(0);
                        if n == 0 {
                            return;
                        }
                        buf.extend_from_slice(&chunk[..n]);
                        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                            break (
                                String::from_utf8_lossy(&buf[..i]).to_string(),
                                buf[i + 4..].to_vec(),
                            );
                        }
                    };
                    let header = |name: &str| {
                        head.lines().find_map(|l| {
                            let (k, v) = l.split_once(':')?;
                            k.eq_ignore_ascii_case(name).then(|| v.trim().to_string())
                        })
                    };
                    let len: usize = header("content-length")
                        .and_then(|v| v.parse().ok())
                        .unwrap_or(0);
                    while body.len() < len {
                        let n = sock.read(&mut chunk).await.unwrap_or(0);
                        if n == 0 {
                            break;
                        }
                        body.extend_from_slice(&chunk[..n]);
                    }
                    let first = head.lines().next().unwrap_or_default().to_string();
                    let mut parts = first.split_whitespace();
                    let method = parts.next().unwrap_or_default().to_string();
                    let full = parts.next().unwrap_or_default().to_string();
                    let path = full.clone();
                    serve.seen.lock().unwrap().push(Seen {
                        method,
                        path: path.clone(),
                        body: String::from_utf8_lossy(&body).to_string(),
                        authorization: header("authorization"),
                        apikey: header("apikey"),
                    });
                    let (status, json) = serve.answer(&path);
                    // Let a second caller arrive while the first refresh is in flight.
                    tokio::time::sleep(std::time::Duration::from_millis(30)).await;
                    let reply = format!(
                        "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{json}",
                        json.len()
                    );
                    let _ = sock.write_all(reply.as_bytes()).await;
                });
            }
        });
        fake
    }

    /// Queue an answer for a path (its query included). The last one repeats.
    pub fn answer_with(&self, path: &str, status: u16, json: &str) {
        let mut all = self.answers.lock().unwrap();
        let list = all.entry(path.into()).or_default();
        // An answer already served gives way to a newer one.
        if self.served.lock().unwrap().remove(path) {
            list.clear();
        }
        list.push((status, json.into()));
    }

    fn answer(&self, path: &str) -> (u16, String) {
        let mut all = self.answers.lock().unwrap();
        match all.get_mut(path) {
            Some(list) if list.len() > 1 => list.remove(0),
            Some(list) if !list.is_empty() => {
                self.served.lock().unwrap().insert(path.to_string());
                list[0].clone()
            }
            _ => (404, "{}".into()),
        }
    }

    pub fn calls(&self, path: &str) -> usize {
        self.seen
            .lock()
            .unwrap()
            .iter()
            .filter(|s| s.path == path)
            .count()
    }
}

pub const REFRESH: &str = "/auth/v1/token?grant_type=refresh_token";

pub fn session_json(access: &str, refresh: &str, expires_at: i64) -> String {
    format!(
        r#"{{"access_token":"{access}","token_type":"bearer","expires_in":3600,"expires_at":{expires_at},"refresh_token":"{refresh}","user":{{"id":"u-1","email":"ola@example.com","email_confirmed_at":"2026-11-28T10:00:00Z"}}}}"#
    )
}
