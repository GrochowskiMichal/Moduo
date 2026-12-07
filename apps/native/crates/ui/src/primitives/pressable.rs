//! What every pressable control shares: a key that keeps focus and hover across view passes, a
//! Tab stop, the ring, and a press from the pointer, Space or Enter. A disabled control is not a
//! Tab stop and answers nothing.

use std::rc::Rc;

use rune::{El, Tx};

/// A press handler, erased over the window state it runs on, so a builder that holds one is not
/// generic (`Button::new("Save").build()` needs no state type when nothing is pressed).
#[derive(Clone)]
pub struct Press(Rc<dyn Fn(El) -> El>);

impl Press {
    /// A handler on the caller's window state (`|s: &mut S| ..`).
    pub fn new<S: 'static>(f: impl Fn(&mut S) + 'static) -> Self {
        let f = Rc::new(f);
        Press(Rc::new(move |el: El| {
            let f = f.clone();
            el.on_press(move |s: &mut S| f(s))
        }))
    }

    /// A handler that also gets the transaction (to move focus, open a window, …).
    pub fn tx<S: 'static>(f: impl Fn(&mut S, &mut Tx) + 'static) -> Self {
        let f = Rc::new(f);
        Press(Rc::new(move |el: El| {
            let f = f.clone();
            el.on_press_tx(move |s: &mut S, tx: &mut Tx| f(s, tx))
        }))
    }

    /// Puts the handler on `el`.
    pub fn apply(&self, el: El) -> El {
        (self.0)(el)
    }
}

impl std::fmt::Debug for Press {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Press")
    }
}

/// The element every pressable control builds on: a button to assistive technology, keyed when
/// `key` is given (tests and focus find it by it), a Tab stop with the focus ring, pressed by a
/// click, Space or Enter. Disabled, it takes no focus and runs no handler.
pub fn pressable(key: Option<&str>, disabled: bool, press: Option<&Press>) -> El {
    let el = rune::el().role("button");
    let el = match key {
        Some(k) => el.key(k),
        None => el,
    };
    if disabled {
        return el.focusable(false).disabled(true);
    }
    let el = crate::style::ring(el.focusable(true).press_on_return());
    match press {
        Some(p) => p.apply(el),
        None => el,
    }
}
