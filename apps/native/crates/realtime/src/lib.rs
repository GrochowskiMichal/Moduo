//! Supabase Realtime for the native app (NT-7): Phoenix channels over one websocket, the frames
//! `@supabase/realtime-js` 2.117 sends with protocol vsn 1.0.0 (`RealtimeClient.ts`,
//! `RealtimeChannel.ts`). Only `postgres_changes`: presence, broadcast and Chat's channels are not
//! here. No GPUI: plain `cargo test`, against `testing::FakeServer`.
//!
//! The traps this crate exists for:
//!   - **A dead socket says nothing.** After sleep or a network change no close frame comes: a
//!     heartbeat still unanswered when the next one is due drops the socket, and the client
//!     reconnects with backoff (`Config::backoff`, realtime-js's 1, 2, 5, 10 s).
//!   - **A rejoin may have missed changes.** Every join after a channel's first reports
//!     `Subscribed { rejoin: true }`, so the store reads again (`realtime.ts` :112-116).
//!   - **A refreshed token reaches open channels** as an `access_token` push, and every later
//!     join carries it: a channel joined with an expired token is closed by the server.
//!   - **A channel naming an unpublished table reports subscribed and delivers nothing**: callers
//!     keep such tables on channels of their own (`live.ts` :82-86).

#[cfg(feature = "testing")]
pub mod testing;

use std::collections::BTreeMap;
use std::pin::Pin;
use std::task::{Context, Poll};
use std::time::Duration;

use futures_channel::mpsc::{unbounded, UnboundedReceiver, UnboundedSender};
use futures_util::{SinkExt, Stream, StreamExt};
use serde_json::{json, Value};
use tokio::sync::mpsc;
use tokio::time::{sleep_until, Instant};
use tokio_tungstenite::tungstenite::Message;

/// Where and how to connect.
#[derive(Clone, Debug)]
pub struct Config {
    /// The project's URL (`https://<project>.supabase.co`), or a `ws(s)://` one.
    pub endpoint: String,
    /// The publishable key, sent as `apikey`.
    pub api_key: String,
    /// A heartbeat goes out this often; one unanswered by the next drops the socket.
    pub heartbeat: Duration,
    /// Waits before each reconnect (and each rejoin of an errored channel); the last repeats.
    pub backoff: Vec<Duration>,
    /// A connect that takes longer fails.
    pub timeout: Duration,
}

impl Config {
    /// realtime-js's defaults: a heartbeat every 25 s, reconnects after 1, 2, 5 and 10 s.
    pub fn new(endpoint: &str, api_key: &str) -> Self {
        Self {
            endpoint: endpoint.into(),
            api_key: api_key.into(),
            heartbeat: Duration::from_secs(25),
            backoff: [1, 2, 5, 10].map(Duration::from_secs).to_vec(),
            timeout: Duration::from_secs(10),
        }
    }

    /// `wss://<project>/realtime/v1/websocket?apikey=…&vsn=1.0.0`.
    pub fn socket_url(&self) -> Result<String, String> {
        let mut url = url::Url::parse(&self.endpoint).map_err(|e| e.to_string())?;
        let scheme = match url.scheme() {
            "http" | "ws" => "ws",
            _ => "wss",
        };
        url.set_scheme(scheme)
            .map_err(|()| "no websocket scheme".to_string())?;
        url.set_path("/realtime/v1/websocket");
        url.query_pairs_mut()
            .clear()
            .append_pair("apikey", &self.api_key)
            .append_pair("vsn", "1.0.0");
        Ok(url.into())
    }

    fn backoff(&self, tries: usize) -> Duration {
        self.backoff
            .get(tries)
            .or(self.backoff.last())
            .copied()
            .unwrap_or(Duration::from_secs(10))
    }
}

/// One `postgres_changes` binding, as the join sends it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PostgresChanges {
    /// `*`, `INSERT`, `UPDATE` or `DELETE`.
    pub event: String,
    pub schema: String,
    pub table: String,
    /// A PostgREST-style filter (`workspace_id=eq.<ws>`).
    pub filter: Option<String>,
}

/// A row change, in realtime-js's shape (`eventType`, `new`, `old`). The record is kept as the
/// server sent it: a stamp reads with a space or a `T` (`moduo_sync_kernel::stamps`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Change {
    pub schema: String,
    pub table: String,
    /// `INSERT`, `UPDATE` or `DELETE`.
    pub event_type: String,
    pub commit_timestamp: String,
    /// The row after an insert or update (`{}` after a delete).
    pub new: Value,
    /// Before an update or delete: only the primary key under row-level security.
    pub old: Value,
}

/// What a channel hears.
#[derive(Clone, Debug, PartialEq)]
pub enum ChannelEvent {
    /// The server accepted the join. `rejoin`: not the first, so changes may have been missed.
    Subscribed { rejoin: bool },
    /// The join was refused, the channel errored, or the socket dropped. A rejoin follows.
    Error(String),
    /// Boxed: a change is far larger than the other events.
    Change(Box<Change>),
}

enum Cmd {
    Join {
        topic: String,
        bindings: Vec<PostgresChanges>,
        tx: UnboundedSender<ChannelEvent>,
    },
    Leave(String),
    Auth(String),
}

/// One socket, shared by every channel. Needs a Tokio runtime; the socket closes once the client
/// and every channel are dropped.
#[derive(Clone)]
pub struct Client {
    cmd: mpsc::UnboundedSender<Cmd>,
}

impl Client {
    pub fn connect(config: Config, token: Option<String>) -> Self {
        let (cmd, rx) = mpsc::unbounded_channel();
        tokio::spawn(run(config, token, rx));
        Self { cmd }
    }

    /// Join `realtime:<topic>` with these bindings. Dropping the channel leaves it.
    pub fn channel(&self, topic: &str, bindings: Vec<PostgresChanges>) -> Channel {
        let topic = format!("realtime:{topic}");
        let (tx, events) = unbounded();
        let _ = self.cmd.send(Cmd::Join {
            topic: topic.clone(),
            bindings,
            tx,
        });
        Channel {
            topic,
            events,
            cmd: self.cmd.clone(),
        }
    }

    /// A refreshed access token: pushed to every joined channel, and sent with every later join.
    pub fn set_auth(&self, token: String) {
        let _ = self.cmd.send(Cmd::Auth(token));
    }
}

/// A joined topic's events, as a stream.
pub struct Channel {
    topic: String,
    events: UnboundedReceiver<ChannelEvent>,
    cmd: mpsc::UnboundedSender<Cmd>,
}

impl Channel {
    pub fn topic(&self) -> &str {
        &self.topic
    }
}

impl Stream for Channel {
    type Item = ChannelEvent;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<ChannelEvent>> {
        self.events.poll_next_unpin(cx)
    }
}

impl Drop for Channel {
    fn drop(&mut self) {
        let _ = self.cmd.send(Cmd::Leave(self.topic.clone()));
    }
}

// ── The socket task ─────────────────────────────────────────────────────────

struct Chan {
    bindings: Vec<PostgresChanges>,
    tx: UnboundedSender<ChannelEvent>,
    /// The ref of the join in flight or accepted on this socket.
    join_ref: Option<String>,
    joined: bool,
    joined_once: bool,
    tries: usize,
    rejoin_at: Option<Instant>,
}

struct State {
    config: Config,
    token: Option<String>,
    chans: BTreeMap<String, Chan>,
    next_ref: u64,
}

fn frame(topic: &str, event: &str, payload: Value, r: &str, join_ref: Option<&str>) -> String {
    json!({"topic": topic, "event": event, "payload": payload, "ref": r, "join_ref": join_ref})
        .to_string()
}

impl State {
    fn make_ref(&mut self) -> String {
        self.next_ref += 1;
        self.next_ref.to_string()
    }

    fn join_frame(&mut self, topic: &str) -> Option<String> {
        let r = self.make_ref();
        let token = self.token.clone();
        let chan = self.chans.get_mut(topic)?;
        chan.join_ref = Some(r.clone());
        chan.joined = false;
        chan.rejoin_at = None;
        let changes: Vec<Value> = chan
            .bindings
            .iter()
            .map(|b| {
                let mut v = json!({"event": b.event, "schema": b.schema, "table": b.table});
                if let Some(f) = &b.filter {
                    v["filter"] = json!(f);
                }
                v
            })
            .collect();
        let mut payload = json!({"config": {
            "presence": {"enabled": false},
            "postgres_changes": changes,
            "private": false,
        }});
        if let Some(t) = token {
            payload["access_token"] = json!(t);
        }
        Some(frame(topic, "phx_join", payload, &r, Some(&r)))
    }

    fn emit(&self, topic: &str, event: ChannelEvent) {
        if let Some(c) = self.chans.get(topic) {
            let _ = c.tx.unbounded_send(event);
        }
    }

    /// A command; `online`: the socket is open, so frames go out now.
    fn command(&mut self, cmd: Cmd, online: bool) -> Vec<String> {
        match cmd {
            Cmd::Join {
                topic,
                bindings,
                tx,
            } => {
                let chan = Chan {
                    bindings,
                    tx,
                    join_ref: None,
                    joined: false,
                    joined_once: false,
                    tries: 0,
                    rejoin_at: None,
                };
                self.chans.insert(topic.clone(), chan);
                if online {
                    self.join_frame(&topic).into_iter().collect()
                } else {
                    Vec::new()
                }
            }
            Cmd::Leave(topic) => {
                let Some(chan) = self.chans.remove(&topic) else {
                    return Vec::new();
                };
                match (online, chan.join_ref) {
                    (true, Some(join_ref)) => {
                        let r = self.make_ref();
                        vec![frame(&topic, "phx_leave", json!({}), &r, Some(&join_ref))]
                    }
                    _ => Vec::new(),
                }
            }
            Cmd::Auth(token) => {
                self.token = Some(token.clone());
                if !online {
                    return Vec::new();
                }
                let joined: Vec<(String, String)> = self
                    .chans
                    .iter()
                    .filter(|(_, c)| c.joined)
                    .filter_map(|(t, c)| Some((t.clone(), c.join_ref.clone()?)))
                    .collect();
                joined
                    .into_iter()
                    .map(|(topic, join_ref)| {
                        let r = self.make_ref();
                        let payload = json!({"access_token": token});
                        frame(&topic, "access_token", payload, &r, Some(&join_ref))
                    })
                    .collect()
            }
        }
    }

    /// The channel errored: say so, and rejoin after its backoff.
    fn errored(&mut self, topic: &str, reason: String) {
        let wait = match self.chans.get(topic) {
            Some(c) => self.config.backoff(c.tries),
            None => return,
        };
        self.emit(topic, ChannelEvent::Error(reason));
        if let Some(c) = self.chans.get_mut(topic) {
            c.joined = false;
            c.join_ref = None;
            c.tries += 1;
            c.rejoin_at = Some(Instant::now() + wait);
        }
    }

    /// A frame from the server; returns the heartbeat ref it answers, if it does.
    fn incoming(&mut self, text: &str) -> Option<String> {
        let msg: Value = serde_json::from_str(text).ok()?;
        let topic = msg["topic"].as_str().unwrap_or_default().to_string();
        let event = msg["event"].as_str().unwrap_or_default();
        let r = msg["ref"].as_str().map(str::to_string);
        if topic == "phoenix" {
            return (event == "phx_reply").then_some(r).flatten();
        }
        let chan = self.chans.get(&topic)?;
        match event {
            "phx_reply" => {
                if r.is_none() || r != chan.join_ref {
                    return None;
                }
                if msg["payload"]["status"] == "ok" {
                    let rejoin = chan.joined_once;
                    if let Some(c) = self.chans.get_mut(&topic) {
                        c.joined = true;
                        c.joined_once = true;
                        c.tries = 0;
                    }
                    self.emit(&topic, ChannelEvent::Subscribed { rejoin });
                } else {
                    let reason = msg["payload"]["response"].to_string();
                    self.errored(&topic, format!("join refused: {reason}"));
                }
            }
            "phx_error" | "phx_close" => {
                let join_ref = msg["join_ref"].as_str();
                if join_ref.is_none() || join_ref == chan.join_ref.as_deref() {
                    self.errored(&topic, format!("channel {event}"));
                }
            }
            "postgres_changes" => {
                let data = &msg["payload"]["data"];
                let text = |k: &str| data[k].as_str().unwrap_or_default().to_string();
                let record = |k: &str| match &data[k] {
                    Value::Object(_) => data[k].clone(),
                    _ => json!({}),
                };
                let change = Change {
                    schema: text("schema"),
                    table: text("table"),
                    event_type: text("type"),
                    commit_timestamp: text("commit_timestamp"),
                    new: record("record"),
                    old: record("old_record"),
                };
                self.emit(&topic, ChannelEvent::Change(Box::new(change)));
            }
            _ => {}
        }
        None
    }

    /// The socket dropped: every channel errors, and joins again on the next socket.
    fn dropped(&mut self) {
        for chan in self.chans.values_mut() {
            if chan.join_ref.is_some() || chan.rejoin_at.is_some() {
                let _ = chan
                    .tx
                    .unbounded_send(ChannelEvent::Error("socket closed".into()));
            }
            chan.joined = false;
            chan.join_ref = None;
            chan.rejoin_at = None;
        }
    }

    fn next_rejoin(&self) -> Option<Instant> {
        self.chans.values().filter_map(|c| c.rejoin_at).min()
    }

    fn due_rejoins(&mut self) -> Vec<String> {
        let now = Instant::now();
        let due: Vec<String> = self
            .chans
            .iter()
            .filter(|(_, c)| c.rejoin_at.is_some_and(|at| at <= now))
            .map(|(t, _)| t.clone())
            .collect();
        due.iter().filter_map(|t| self.join_frame(t)).collect()
    }
}

enum End {
    /// Every handle is gone.
    Closed,
    /// The socket closed, failed, or went silent.
    Dropped,
}

async fn run(config: Config, token: Option<String>, mut cmds: mpsc::UnboundedReceiver<Cmd>) {
    let url = config.socket_url();
    let mut st = State {
        config,
        token,
        chans: BTreeMap::new(),
        next_ref: 0,
    };
    let mut tries = 0usize;
    loop {
        if let Ok(url) = &url {
            let connect = tokio_tungstenite::connect_async(url.as_str());
            if let Ok(Ok((ws, _))) = tokio::time::timeout(st.config.timeout, connect).await {
                tries = 0;
                if let End::Closed = session(&mut st, ws, &mut cmds).await {
                    return;
                }
                st.dropped();
            }
        }
        let deadline = Instant::now() + st.config.backoff(tries);
        tries += 1;
        loop {
            tokio::select! {
                () = sleep_until(deadline) => break,
                cmd = cmds.recv() => match cmd {
                    None => return,
                    Some(cmd) => {
                        st.command(cmd, false);
                    }
                },
            }
        }
    }
}

async fn session<S>(
    st: &mut State,
    ws: tokio_tungstenite::WebSocketStream<S>,
    cmds: &mut mpsc::UnboundedReceiver<Cmd>,
) -> End
where
    S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
{
    let (mut sink, mut stream) = ws.split();
    let topics: Vec<String> = st.chans.keys().cloned().collect();
    let mut out: Vec<String> = topics.iter().filter_map(|t| st.join_frame(t)).collect();
    let period = st.config.heartbeat;
    let mut heartbeat = tokio::time::interval_at(Instant::now() + period, period);
    let mut pending: Option<String> = None;
    loop {
        for f in out.drain(..) {
            if sink.send(Message::text(f)).await.is_err() {
                return End::Dropped;
            }
        }
        let rejoin = st.next_rejoin();
        let far = Instant::now() + Duration::from_secs(3600);
        tokio::select! {
            cmd = cmds.recv() => match cmd {
                None => {
                    let _ = sink.close().await;
                    return End::Closed;
                }
                Some(cmd) => out = st.command(cmd, true),
            },
            msg = stream.next() => match msg {
                Some(Ok(Message::Text(text))) => {
                    let answered = st.incoming(text.as_str());
                    if answered.is_some() && answered == pending {
                        pending = None;
                    }
                }
                Some(Ok(Message::Close(_)) | Err(_)) | None => return End::Dropped,
                Some(Ok(_)) => {}
            },
            _ = heartbeat.tick() => {
                // The last one was never answered: the socket is dead without saying so.
                if pending.is_some() {
                    return End::Dropped;
                }
                let r = st.make_ref();
                out.push(frame("phoenix", "heartbeat", json!({}), &r, None));
                pending = Some(r);
            },
            () = sleep_until(rejoin.unwrap_or(far)), if rejoin.is_some() => {
                out = st.due_rejoins();
            },
        }
    }
}
