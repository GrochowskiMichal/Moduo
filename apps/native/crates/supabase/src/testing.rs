//! A fake Supabase for tests in any crate: an in-process HTTP server with canned answers per path
//! (the query string ignored), in order, the last one repeating until a newer one is queued, and a
//! record of every request. It plays PostgREST and GoTrue alike.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// One request the fake saw.
#[derive(Clone, Debug)]
pub struct Seen {
    pub method: String,
    /// The path without its query.
    pub path: String,
    pub query: String,
    pub body: String,
    pub authorization: Option<String>,
    pub apikey: Option<String>,
    pub accept: Option<String>,
    pub prefer: Option<String>,
}

type Answers = HashMap<String, Vec<(u16, String)>>;

/// A minimum build this build is below: one major version above `BUILD_VERSION`, whatever the
/// scheme (`1.10.0` then, `2026.1213.0` now). A fixed "99.0.0" stopped being above once
/// VERSION became a date. Panics on an unreadable build version, which is never below anything.
pub fn a_minimum_above_this_build() -> String {
    let [major, _, _] = crate::parse_version(crate::BUILD_VERSION)
        .unwrap_or_else(|| panic!("an unreadable build version: {:?}", crate::BUILD_VERSION));
    format!("{}.0.0", major + 1)
}

#[derive(Clone, Default)]
pub struct Fake {
    answers: Arc<Mutex<Answers>>,
    served: Arc<Mutex<HashSet<String>>>,
    seen: Arc<Mutex<Vec<Seen>>>,
    pub url: String,
}

fn header(head: &str, name: &str) -> Option<String> {
    head.lines().find_map(|l| {
        let (k, v) = l.split_once(':')?;
        k.eq_ignore_ascii_case(name).then(|| v.trim().to_string())
    })
}

impl Fake {
    pub async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .expect("a local port");
        let url = format!("http://{}", listener.local_addr().expect("an address"));
        let fake = Fake {
            url,
            ..Default::default()
        };
        let serve = fake.clone();
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let serve = serve.clone();
                tokio::spawn(async move {
                    let mut buf = Vec::new();
                    let mut chunk = [0u8; 8192];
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
                    let len: usize = header(&head, "content-length")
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
                    let target = parts.next().unwrap_or_default().to_string();
                    let (path, query) = target
                        .split_once('?')
                        .map_or((target.clone(), String::new()), |(p, q)| {
                            (p.to_string(), q.to_string())
                        });
                    serve.seen.lock().expect("seen").push(Seen {
                        method,
                        path: path.clone(),
                        query,
                        body: String::from_utf8_lossy(&body).to_string(),
                        authorization: header(&head, "authorization"),
                        apikey: header(&head, "apikey"),
                        accept: header(&head, "accept"),
                        prefer: header(&head, "prefer"),
                    });
                    let (status, json) = serve.next_answer(&path);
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

    /// Queue an answer for a path. An answer already served gives way to a newer one.
    pub fn answer(&self, path: &str, status: u16, json: &str) {
        let mut all = self.answers.lock().expect("answers");
        let list = all.entry(path.into()).or_default();
        if self.served.lock().expect("served").remove(path) {
            list.clear();
        }
        list.push((status, json.into()));
    }

    fn next_answer(&self, path: &str) -> (u16, String) {
        let mut all = self.answers.lock().expect("answers");
        match all.get_mut(path) {
            Some(list) if list.len() > 1 => list.remove(0),
            Some(list) if !list.is_empty() => {
                self.served.lock().expect("served").insert(path.into());
                list[0].clone()
            }
            _ => (404, r#"{"message":"no fixture"}"#.into()),
        }
    }

    /// How many requests reached a path.
    pub fn count(&self, path: &str) -> usize {
        self.seen
            .lock()
            .expect("seen")
            .iter()
            .filter(|s| s.path == path)
            .count()
    }

    /// The last request to a path.
    pub fn last(&self, path: &str) -> Option<Seen> {
        self.seen
            .lock()
            .expect("seen")
            .iter()
            .rev()
            .find(|s| s.path == path)
            .cloned()
    }

    pub fn all(&self) -> Vec<Seen> {
        self.seen.lock().expect("seen").clone()
    }
}
