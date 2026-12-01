//! An in-process Realtime server for tests (feature `testing`): it accepts the client's socket
//! and plays the frames Supabase Realtime sends. Never in the app.
//!
//! The trap: a test must be able to make the socket go silent (`answer_heartbeats = false`) and
//! fail a connect (`refuse`), the two ways a real socket dies without a close frame.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::Instant;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::WebSocketStream;

pub struct FakeServer {
    listener: TcpListener,
}

impl FakeServer {
    pub async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("a port");
        Self { listener }
    }

    /// The endpoint to give `Config::new`.
    pub fn url(&self) -> String {
        format!("http://{}", self.listener.local_addr().expect("bound"))
    }

    /// The next socket, past the websocket handshake.
    // The handshake callback's error type is tungstenite's, not ours to shrink.
    #[allow(clippy::result_large_err)]
    pub async fn accept(&self) -> FakeConn {
        let (tcp, _) = self.listener.accept().await.expect("a connection");
        let uri = Arc::new(Mutex::new(String::new()));
        let seen = uri.clone();
        let ws = tokio_tungstenite::accept_hdr_async(tcp, move |req: &Request, res: Response| {
            if let Ok(mut u) = seen.lock() {
                *u = req.uri().to_string();
            }
            Ok(res)
        })
        .await
        .expect("a websocket handshake");
        let uri = uri.lock().map(|u| u.clone()).unwrap_or_default();
        FakeConn {
            ws,
            uri,
            answer_heartbeats: true,
            heartbeats_seen: 0,
        }
    }

    /// Fail the next connect: take the connection and drop it before the handshake.
    pub async fn refuse(&self) {
        let (tcp, _) = self.listener.accept().await.expect("a connection");
        drop(tcp);
    }
}

pub struct FakeConn {
    ws: WebSocketStream<TcpStream>,
    /// The request's path and query.
    pub uri: String,
    /// Reply to heartbeats (on by default); off, the socket goes silent.
    pub answer_heartbeats: bool,
    pub heartbeats_seen: usize,
}

impl FakeConn {
    /// The next frame that isn't a heartbeat (heartbeats are counted, and answered when asked);
    /// `None` once the client closed the socket.
    pub async fn recv(&mut self) -> Option<Value> {
        loop {
            let msg = self.ws.next().await?.ok()?;
            let text = match msg {
                Message::Text(text) => text,
                Message::Close(_) => return None,
                _ => continue,
            };
            let Ok(v) = serde_json::from_str::<Value>(text.as_str()) else {
                continue;
            };
            if v["topic"] == "phoenix" && v["event"] == "heartbeat" {
                self.heartbeats_seen += 1;
                if self.answer_heartbeats {
                    let reply = json!({
                        "topic": "phoenix", "event": "phx_reply", "ref": v["ref"],
                        "payload": {"status": "ok", "response": {}},
                    });
                    self.send(reply).await;
                }
                continue;
            }
            return Some(v);
        }
    }

    /// Read for `d`, handling heartbeats; returns the other frames.
    pub async fn idle(&mut self, d: Duration) -> Vec<Value> {
        let deadline = Instant::now() + d;
        let mut out = Vec::new();
        loop {
            match tokio::time::timeout_at(deadline, self.recv()).await {
                Ok(Some(v)) => out.push(v),
                Ok(None) => {
                    tokio::time::sleep_until(deadline).await;
                    return out;
                }
                Err(_) => return out,
            }
        }
    }

    pub async fn send(&mut self, v: Value) {
        let _ = self.ws.send(Message::text(v.to_string())).await;
    }

    /// Accept a push (a join): `phx_reply` with status ok.
    pub async fn reply_ok(&mut self, req: &Value, response: Value) {
        self.send(json!({
            "topic": req["topic"], "event": "phx_reply", "ref": req["ref"],
            "join_ref": req["join_ref"], "payload": {"status": "ok", "response": response},
        }))
        .await;
    }

    /// Close the socket from the server's side.
    pub async fn close(mut self) {
        let _ = self.ws.close(None).await;
    }
}
