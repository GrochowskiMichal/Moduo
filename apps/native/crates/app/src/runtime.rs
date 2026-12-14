//! The bridge between the window and tokio. Rune runs views, handlers and `poll` on the UI thread;
//! networked work (`reqwest`, the auth and Supabase crates) runs on one tokio runtime the app
//! owns. A result comes back as a message: each piece of state that starts async work owns an
//! [`Inbox`] of its own message type, [`Io::send_to`] runs the future on tokio and posts its
//! output there, then wakes the window, and the owner drains its inbox from the window's
//! `AppSpec::poll`.
//!
//! Dropping an inbox is how work is cancelled in effect: a late answer for a screen that has gone
//! finds no receiver and is dropped, so a slow sign-in, load or check never acts on a newer one.
//! A panic on tokio is kept and raised again on the UI thread ([`Io::rethrow`]), never swallowed.

use std::any::Any;
use std::future::Future;
use std::panic::AssertUnwindSafe;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};

use futures::FutureExt as _;
use moduo_ui::rune::Waker;

type Panic = Box<dyn Any + Send>;

/// Owns the tokio runtime; shuts it down without waiting for requests still in flight.
struct Owner(Option<tokio::runtime::Runtime>);

impl Drop for Owner {
    fn drop(&mut self) {
        if let Some(rt) = self.0.take() {
            rt.shutdown_background();
        }
    }
}

/// The app's tokio runtime and the window's waker. Cheap to clone; clones stay on the UI thread
/// (spawned work holds only the waker and a sender).
#[derive(Clone)]
pub struct Io {
    rt: Arc<Owner>,
    waker: Arc<Mutex<Option<Waker>>>,
    panic: Arc<Mutex<Option<Panic>>>,
}

impl Default for Io {
    fn default() -> Self {
        Self::new()
    }
}

impl Io {
    /// Starts the runtime: two worker threads named `moduo-io`.
    pub fn new() -> Self {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("moduo-io")
            .enable_all()
            .build()
            .expect("the tokio runtime starts");
        Self {
            rt: Arc::new(Owner(Some(rt))),
            waker: Arc::default(),
            panic: Arc::default(),
        }
    }

    fn rt(&self) -> &tokio::runtime::Runtime {
        self.rt.0.as_ref().expect("the runtime runs while Io lives")
    }

    /// The window's waker (`AppSpec::setup` hands it over). Without one (a test runtime), results
    /// wait for the next frame's `poll`.
    pub fn set_waker(&self, waker: Waker) {
        if let Ok(mut w) = self.waker.lock() {
            *w = Some(waker);
        }
    }

    /// A handle for code on another thread that needs to wake the window.
    pub fn waker(&self) -> impl Fn() + Send + Sync + Clone + 'static {
        let waker = self.waker.clone();
        move || wake(&waker)
    }

    /// Runs `future` on tokio and posts `wrap(output)` to `inbox`, then wakes the window.
    pub fn send_to<T, M>(
        &self,
        inbox: &Inbox<M>,
        future: impl Future<Output = T> + Send + 'static,
        wrap: impl FnOnce(T) -> M + Send + 'static,
    ) where
        T: Send + 'static,
        M: Send + 'static,
    {
        let tx = inbox.sender();
        let waker = self.waker.clone();
        let panic = self.panic.clone();
        self.rt().spawn(async move {
            match AssertUnwindSafe(future).catch_unwind().await {
                // A receiver that went away: the screen it was for has gone.
                Ok(value) => {
                    let _ = tx.send(wrap(value));
                }
                Err(p) => {
                    if let Ok(mut slot) = panic.lock() {
                        slot.get_or_insert(p);
                    }
                }
            }
            wake(&waker);
        });
    }

    /// A handle a long-running task uses to post many messages to `inbox` (each wakes the window).
    pub fn poster<M: Send + 'static>(&self, inbox: &Inbox<M>) -> Poster<M> {
        Poster {
            tx: inbox.sender(),
            waker: self.waker.clone(),
        }
    }

    /// Runs `future` on tokio with nobody waiting for it (a sign-out's clean-up).
    pub fn detach(&self, future: impl Future<Output = ()> + Send + 'static) {
        let panic = self.panic.clone();
        self.rt().spawn(async move {
            if let Err(p) = AssertUnwindSafe(future).catch_unwind().await {
                if let Ok(mut slot) = panic.lock() {
                    slot.get_or_insert(p);
                }
            }
        });
    }

    /// Runs `future` to its end on tokio, blocking this thread (start-up and tests only).
    pub fn block_on<T>(&self, future: impl Future<Output = T>) -> T {
        self.rt().block_on(future)
    }

    /// Raises a panic that happened on tokio again here, so it is never swallowed.
    pub fn rethrow(&self) {
        let taken = self.panic.lock().ok().and_then(|mut p| p.take());
        if let Some(p) = taken {
            std::panic::resume_unwind(p);
        }
    }
}

fn wake(waker: &Mutex<Option<Waker>>) {
    let w = waker.lock().ok().and_then(|w| w.clone());
    if let Some(w) = w {
        w();
    }
}

/// Where async results for one piece of state arrive. Its owner drains it from `poll`.
pub struct Inbox<M> {
    tx: Sender<M>,
    rx: Receiver<M>,
}

impl<M> Default for Inbox<M> {
    fn default() -> Self {
        let (tx, rx) = channel();
        Self { tx, rx }
    }
}

impl<M> Inbox<M> {
    pub fn sender(&self) -> Sender<M> {
        self.tx.clone()
    }

    /// Everything that has arrived, oldest first.
    pub fn drain(&self) -> Vec<M> {
        self.rx.try_iter().collect()
    }
}

/// Posts messages to one inbox from tokio and wakes the window.
pub struct Poster<M> {
    tx: Sender<M>,
    waker: Arc<Mutex<Option<Waker>>>,
}

impl<M> Clone for Poster<M> {
    fn clone(&self) -> Self {
        Self {
            tx: self.tx.clone(),
            waker: self.waker.clone(),
        }
    }
}

impl<M> Poster<M> {
    /// False when the inbox has gone (its screen was left): the task should stop.
    pub fn post(&self, message: M) -> bool {
        let sent = self.tx.send(message).is_ok();
        wake(&self.waker);
        sent
    }
}
