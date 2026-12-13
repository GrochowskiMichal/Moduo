//! The bridge: a future on tokio posts its result to an inbox and wakes the window; a dropped
//! inbox swallows a late answer; a panic on tokio is raised again on the UI thread.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use moduo_app::runtime::{Inbox, Io};

fn wait_for<T>(inbox: &Inbox<T>) -> Vec<T> {
    let until = Instant::now() + Duration::from_secs(2);
    loop {
        let got = inbox.drain();
        if !got.is_empty() || Instant::now() > until {
            return got;
        }
        std::thread::sleep(Duration::from_millis(2));
    }
}

#[test]
fn a_tokio_futures_result_reaches_the_window_and_wakes_it() {
    let io = Io::new();
    let woken = Arc::new(AtomicUsize::new(0));
    let w = woken.clone();
    io.set_waker(Arc::new(move || {
        w.fetch_add(1, Ordering::SeqCst);
    }));
    let inbox: Inbox<u32> = Inbox::default();
    io.send_to(
        &inbox,
        async {
            tokio::time::sleep(Duration::from_millis(5)).await;
            // Only a tokio worker has a current runtime handle.
            assert!(tokio::runtime::Handle::try_current().is_ok());
            41
        },
        |v| v + 1,
    );
    assert_eq!(wait_for(&inbox), vec![42]);
    assert!(woken.load(Ordering::SeqCst) >= 1, "the window was woken");
}

#[test]
fn a_dropped_inbox_swallows_a_late_answer() {
    let io = Io::new();
    let inbox: Inbox<u32> = Inbox::default();
    io.send_to(&inbox, async { 1 }, |v| v);
    drop(inbox);
    std::thread::sleep(Duration::from_millis(20));
    io.rethrow();
}

#[test]
#[should_panic(expected = "boom on tokio")]
fn a_panic_on_tokio_is_raised_on_the_ui_thread() {
    let io = Io::new();
    let inbox: Inbox<u32> = Inbox::default();
    io.send_to(&inbox, async { panic!("boom on tokio") }, |v: u32| v);
    std::thread::sleep(Duration::from_millis(50));
    io.rethrow();
}
