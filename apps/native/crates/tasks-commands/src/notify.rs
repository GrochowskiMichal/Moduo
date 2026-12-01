//! What the commands say (`sonner`'s `toast` and `lib/undo-toast` in the web app): a trait, so
//! the crate stays without GPUI. `moduo-app` implements it with the toast host (NF-15); tests use a
//! recorder.
//!
//! The trap it exists for: an Undo is offered once, and runs once (`FnOnce`). It reads the store
//! when it runs, never the rows its command saw, so a change made since wins.

use futures::future::LocalBoxFuture;

/// An Undo: run once, when the person presses it.
pub type Undo = Box<dyn FnOnce() -> LocalBoxFuture<'static, ()>>;

/// One toast.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Toast {
    pub title: String,
    pub description: Option<String>,
    /// `toast.error`: a write that didn't start or didn't go through.
    pub error: bool,
}

impl Toast {
    pub fn info(title: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            description: None,
            error: false,
        }
    }

    pub fn error(title: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            description: None,
            error: true,
        }
    }

    pub fn with_description(mut self, description: impl Into<String>) -> Self {
        self.description = Some(description.into());
        self
    }
}

/// Where the commands' toasts go.
pub trait Notifier {
    fn toast(&self, toast: Toast);
    /// "Task deleted · Undo" (8 s in the web app).
    fn undo_toast(&self, label: &str, undo: Undo);
    /// A toast with its own action ("Restore the reminder? · Restore"); run once when pressed.
    fn action_toast(&self, label: &str, action: &str, run: Undo) {
        let _ = action;
        self.undo_toast(label, run);
    }
}
