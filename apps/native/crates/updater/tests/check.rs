//! ND-6, AC7: the app checks 8 s after it is ready and then hourly, one check at a time, and a
//! manual Check for Updates… answers up to date or offline. Timing runs on tokio's paused clock
//! against a fake server; the HTTP answers against a local socket. All offline.

mod common;

use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::{good_offer, settings, Fake, FakeMac};
use moduo_updater::{
    run, Answer, HttpTransport, NetError, Outcome, Transport, Trigger, Updater, CHECK_EVERY,
    FIRST_CHECK,
};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tokio::time::Instant;

type Reports = Arc<Mutex<Vec<(Trigger, Outcome)>>>;

/// Starts the loop on `fake`; returns the manual-check sender and what it reported.
fn start(fake: &Fake, dir: &std::path::Path) -> (mpsc::UnboundedSender<()>, Reports) {
    let s = settings(dir);
    let mac = FakeMac::signed(&s);
    let updater = Arc::new(Updater::new(s, fake.clone(), mac));
    let (tx, rx) = mpsc::unbounded_channel();
    let reports: Reports = Arc::default();
    let sink = reports.clone();
    tokio::spawn(run(updater, rx, move |trigger, outcome| {
        sink.lock().unwrap().push((trigger, outcome));
        true
    }));
    (tx, reports)
}

#[test]
fn the_schedule_is_8s_then_hourly() {
    assert_eq!(FIRST_CHECK, Duration::from_secs(8));
    assert_eq!(CHECK_EVERY, Duration::from_secs(60 * 60));
}

#[tokio::test(start_paused = true)]
async fn checks_at_8s_then_hourly() {
    let dir = tempfile::tempdir().unwrap();
    let fake = Fake::default();
    let began = Instant::now();
    let (_manual, reports) = start(&fake, dir.path());

    tokio::time::sleep(Duration::from_millis(7_900)).await;
    assert_eq!(fake.check_count(), 0, "nothing before 8 s");

    tokio::time::sleep(Duration::from_secs(2 * 60 * 60 + 100)).await;
    let checks = fake.0.checks.lock().unwrap().clone();
    let at: Vec<u64> = checks
        .iter()
        .map(|(when, _)| when.duration_since(began).as_secs())
        .collect();
    assert_eq!(at, vec![8, 3_608, 7_208]);
    assert_eq!(
        checks[0].1,
        "https://updates.example/native/staging/darwin/aarch64?build=100&install=abc"
    );
    // A scheduled check with nothing new says nothing beyond its report.
    let reports = reports.lock().unwrap().clone();
    assert_eq!(reports.len(), 3);
    assert!(reports
        .iter()
        .all(|r| *r == (Trigger::Scheduled, Outcome::UpToDate)));
}

#[tokio::test(start_paused = true)]
async fn one_check_at_a_time() {
    let dir = tempfile::tempdir().unwrap();
    let fake = Fake::default();
    *fake.0.delay.lock().unwrap() = Duration::from_secs(600);
    let (manual, reports) = start(&fake, dir.path());

    // Two manual checks asked while the first scheduled one is still waiting on the server.
    tokio::time::sleep(Duration::from_secs(10)).await;
    manual.send(()).unwrap();
    manual.send(()).unwrap();
    tokio::time::sleep(Duration::from_secs(40 * 60)).await;

    assert_eq!(fake.0.most_at_once.load(Ordering::SeqCst), 1);
    let triggers: Vec<Trigger> = reports.lock().unwrap().iter().map(|r| r.0).collect();
    assert_eq!(
        triggers,
        vec![Trigger::Scheduled, Trigger::Manual, Trigger::Manual]
    );

    // Calls from two places at once still run one after the other.
    let s = settings(dir.path());
    let mac = FakeMac::signed(&s);
    let fake = Fake::default();
    *fake.0.delay.lock().unwrap() = Duration::from_secs(5);
    let updater = Updater::new(s, fake.clone(), mac);
    let (a, b) = tokio::join!(updater.check(), updater.check());
    assert_eq!((a, b), (Outcome::UpToDate, Outcome::UpToDate));
    assert_eq!(fake.0.most_at_once.load(Ordering::SeqCst), 1);
}

#[tokio::test(start_paused = true)]
async fn up_to_date_and_offline_answers() {
    let dir = tempfile::tempdir().unwrap();
    let fake = Fake::answering(vec![Ok(Answer::NoUpdate), Err(NetError::Offline)]);
    let (manual, reports) = start(&fake, dir.path());

    // Asked before the first scheduled check: it runs at once.
    manual.send(()).unwrap();
    tokio::time::sleep(Duration::from_secs(1)).await;
    manual.send(()).unwrap();
    tokio::time::sleep(Duration::from_secs(1)).await;

    assert_eq!(
        reports.lock().unwrap().clone(),
        vec![
            (Trigger::Manual, Outcome::UpToDate),
            (Trigger::Manual, Outcome::Offline),
        ]
    );
}

/// A one-connection-per-answer HTTP server on localhost: each answer is a whole response.
async fn serve(answers: Vec<&'static str>) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let seen: Arc<Mutex<Vec<String>>> = Arc::default();
    let log = seen.clone();
    tokio::spawn(async move {
        for answer in answers {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buf = [0u8; 1024];
            while !request.windows(4).any(|w| w == b"\r\n\r\n") {
                let n = socket.read(&mut buf).await.unwrap();
                if n == 0 {
                    break;
                }
                request.extend_from_slice(&buf[..n]);
            }
            let text = String::from_utf8_lossy(&request);
            log.lock()
                .unwrap()
                .push(text.lines().next().unwrap_or("").to_owned());
            socket.write_all(answer.as_bytes()).await.unwrap();
            socket.shutdown().await.unwrap();
        }
    });
    (origin, seen)
}

#[tokio::test]
async fn up_to_date_and_offline_answers_over_http() {
    let offer = good_offer();
    let body = format!(
        "{{\"status\":\"update\",\"build\":{},\"version\":\"{}\",\"manifest\":{},\"signature\":\"{}\",\"url\":\"{}\"}}",
        offer.build,
        offer.version,
        serde_json::to_string(&offer.manifest).unwrap(),
        offer.signature,
        offer.url
    );
    let ok: &'static str = Box::leak(
        format!(
            "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        )
        .into_boxed_str(),
    );
    let (origin, seen) = serve(vec![
        "HTTP/1.1 204 No Content\r\nconnection: close\r\n\r\n",
        ok,
        "HTTP/1.1 500 Internal Server Error\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
        "HTTP/1.1 204 No Content\r\nconnection: close\r\n\r\n",
    ])
    .await;
    let http = HttpTransport::new();
    let url = format!("{origin}/native/staging/darwin/aarch64?build=100&install=abc");

    assert_eq!(http.check(&url).await, Ok(Answer::NoUpdate));
    assert_eq!(http.check(&url).await, Ok(Answer::Offer(offer)));
    assert!(matches!(http.check(&url).await, Err(NetError::Server(_))));

    // Through the updater: the request it sends, and a 204 is up to date.
    let dir = tempfile::tempdir().unwrap();
    let mut s = settings(dir.path());
    s.server = origin.clone();
    let mac = FakeMac::signed(&s);
    let updater = Updater::new(s, HttpTransport::new(), mac);
    assert_eq!(updater.check().await, Outcome::UpToDate);
    assert_eq!(
        seen.lock().unwrap().last().unwrap(),
        "GET /native/staging/darwin/aarch64?build=100&install=abc HTTP/1.1"
    );

    // Nobody listening: offline.
    let closed = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let gone = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    assert_eq!(
        http.check(&format!(
            "{gone}/native/staging/darwin/aarch64?build=100&install=abc"
        ))
        .await,
        Err(NetError::Offline)
    );
    let mut s = settings(dir.path());
    s.server = gone;
    let mac = FakeMac::signed(&s);
    let updater = Updater::new(s, HttpTransport::new(), mac);
    assert_eq!(updater.check().await, Outcome::Offline);
}
