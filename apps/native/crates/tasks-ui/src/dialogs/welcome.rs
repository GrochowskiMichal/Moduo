//! Tasks' welcome on the first-visit modal (`tasks-welcome-dialog.tsx`, `first-visit-modal.tsx`,
//! `first-visit/registry.tsx`, AO-10, frame M1): Tasks' three highlights, each a media box with a
//! title and a line or two, then dots, Skip and Next (Done on the last). Skip, Esc, a press outside
//! or Done closes it for good. It never asks the role: that moved to onboarding's O3 (AO-5). The
//! app decides when it opens by itself (`moduo_tasks_core::onboarding::first_visit_decision`) and
//! stamps it seen; the rail's ⋯ → "Show me around" reopens it at the first highlight.
//!
//! The trap: the web's clips are recorded frames, not ported here, so the media box stays empty as
//! the web's does when a clip can't load (`AuthCardMedia`'s muted fill); the words carry each one.

use moduo_ui::primitives::{Button, ButtonVariant, Dialog, Kbd, Overlays};
use moduo_ui::rune::{self, El};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::{theme, Token};

use crate::host::{on, TasksHost};
use crate::intent::{TasksIntent, WelcomeIntent};
use crate::ui::{Out, TasksUi};

/// A piece of a highlight's line: words, or a key cap.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Seg {
    Words(&'static str),
    Key(&'static str),
}

/// One highlight (`FirstVisitHighlight`): its title, its sentence, and a short list of keys.
#[derive(Clone, Copy, Debug)]
pub struct Highlight {
    pub id: &'static str,
    pub title: &'static str,
    pub body: &'static str,
    pub list: &'static [&'static [Seg]],
}

use Seg::{Key as K, Words as W};

/// Tasks' highlights (`registry.tsx` TASKS): the three steps of the earlier welcome.
pub const HIGHLIGHTS: [Highlight; 3] = [
    Highlight {
        id: "yours",
        title: "Above the line is yours",
        body: "Inbox, Focus, Upcoming and My tasks are yours alone. Below the line, All and your projects hold the work you share. File a task from your Inbox into a project, or assign it, and it moves there.",
        list: &[],
    },
    Highlight {
        id: "focus",
        title: "Line things up in Focus",
        // `FOCUS_WHAT_IT_IS` and `FocusKeyHints where="to Focus"`.
        body: "Focus shows one task at a time, with the rest waiting in Up next. The timer is yours to use or turn off.",
        list: &[
            &[W("Press"), K("Q"), W("on any task to add it to Focus.")],
            &[W("Press"), K("⇧F"), W("on a task to focus on it alone.")],
        ],
    },
    Highlight {
        id: "keys",
        title: "@, # and / work everywhere",
        body: "Type them in a task’s name or in capture. They work the same everywhere in Moduo.",
        list: &[
            &[K("@"), W("assigns, files and links")],
            &[K("#"), W("tags")],
            &[K("/"), W("runs commands, like"), K("/tomorrow")],
        ],
    },
];

/// The welcome's state (`FirstVisitState`): open, and the highlight shown, from 0.
#[derive(Clone, Debug, Default)]
pub struct WelcomeState {
    pub open: bool,
    pub index: usize,
}

impl WelcomeState {
    /// Opens at the first highlight (by itself, or "Show me around").
    pub fn open(&mut self) {
        self.open = true;
        self.index = 0;
    }

    /// The highlight shown.
    pub fn highlight(&self) -> &'static Highlight {
        &HIGHLIGHTS[self.index.min(HIGHLIGHTS.len() - 1)]
    }

    fn last(&self) -> bool {
        self.index + 1 >= HIGHLIGHTS.len()
    }

    /// Skip, Esc, a press outside or Done: closed for good (the app stamps it seen).
    pub fn close(&mut self, out: &mut Out) {
        if !self.open {
            return;
        }
        self.open = false;
        out.push(TasksIntent::Welcome(WelcomeIntent::Close));
    }

    /// Next, or Done on the last highlight.
    pub fn next(&mut self, out: &mut Out) {
        if self.last() {
            self.close(out);
        } else {
            self.index += 1;
        }
    }

    /// The Next button's label.
    pub fn next_label(&self) -> &'static str {
        if self.last() {
            "Done"
        } else {
            "Next"
        }
    }

    /// The dots' words for a reader ("1 of 3").
    pub fn progress(&self) -> String {
        format!("{} of {}", self.index + 1, HIGHLIGHTS.len())
    }
}

fn words(w: &str, size: Token) -> El {
    text::styled(
        w,
        text::font(Family::Sans, size, Token::FontWeightRegular),
        Token::MutedForeground,
    )
    .wrap()
}

/// One line of the list: words and key caps, a space's width apart (`<li>` with `<Kbd>`).
fn list_line(segs: &[Seg]) -> El {
    segs.iter().fold(
        rune::row().items_center().flex_wrap().gap(sp(1.)),
        |row, seg| match *seg {
            Seg::Words(w) => row.child(words(w, Token::TextBase)),
            Seg::Key(k) => row.child(Kbd::new(k).inline().build()),
        },
    )
}

/// The dots (`Dots`): the shown one in the foreground, the rest a hairline.
fn dots(w: &WelcomeState) -> El {
    let dot = sp(1.5);
    (0..HIGHLIGHTS.len()).fold(
        rune::row()
            .key("first-visit-dots")
            .label(w.progress())
            .items_center()
            .gap(sp(1.5)),
        |row, n| {
            let ink = if n == w.index {
                Token::Foreground
            } else {
                Token::Hairline
            };
            row.child(
                rune::el()
                    .w(dot)
                    .h(dot)
                    .radius(dot / 2.)
                    .fill(theme::c(ink))
                    .a11y_hidden(),
            )
        },
    )
}

fn button<S: TasksHost>(
    key: &str,
    label: &str,
    variant: ButtonVariant,
    f: impl Fn(&mut TasksUi) + 'static,
) -> El {
    Button::new(label)
        .key(key)
        .variant(variant)
        .on_press(on::<S>(f))
        .build()
}

/// The card's content (`FirstVisitModal`): the media box 6 px inside the card, then the words and
/// the controls on the card's 24 px edge.
fn card<S: TasksHost>(w: &WelcomeState) -> El {
    let h = w.highlight();
    let inset = sp(1.5); // --inset-media
    let title_style = text::font(Family::Display, Token::TextXl, Token::FontWeightRegular);
    // leading-tight (1.2).
    let title_style = title_style.lh(title_style.size * 1.2);
    let mut said = rune::col()
        .gap(sp(1.5))
        .child(
            text::styled(h.title, title_style, Token::Foreground)
                .wrap()
                .key("first-visit-title")
                .label(h.title),
        )
        .child(
            words(h.body, Token::TextBase)
                .key("first-visit-body")
                .label(h.body),
        );
    if !h.list.is_empty() {
        said = said.child(
            h.list
                .iter()
                .fold(rune::col().pt(sp(2.)).gap(sp(1.5)), |col, l| {
                    col.child(list_line(l))
                }),
        );
    }
    let controls = rune::row()
        .justify_between()
        .items_center()
        .gap(sp(2.))
        .child(dots(w))
        .child(
            rune::row()
                .items_center()
                .gap(sp(2.))
                .child(button::<S>(
                    "first-visit-skip",
                    "Skip",
                    ButtonVariant::Outline,
                    |t| t.dialogs.welcome.close(&mut t.out),
                ))
                .child(button::<S>(
                    "first-visit-next",
                    w.next_label(),
                    ButtonVariant::Default,
                    |t| t.dialogs.welcome.next(&mut t.out),
                )),
        );
    rune::col()
        .key("tasks-welcome")
        .w_full()
        .padding(inset)
        .child(
            rune::el()
                .key(format!("first-visit-media-{}", h.id))
                .w_full()
                .h(sp(55.)) // --first-visit-media-h (220)
                .radius(theme::px(Token::RadiusXl) - inset) // --radius-media
                .fill(theme::c(Token::Muted))
                .a11y_hidden(),
        )
        .child(
            // --pad-media-body: the card's 24 px edge less the media's inset.
            rune::col()
                .padding(sp(6.) - inset)
                .gap(sp(6.))
                .child(said)
                .child(controls),
        )
}

/// The welcome dialog (`data-slot=first-visit`, `data-module=tasks`): no ×; Esc and a press
/// outside close it as Skip does.
pub fn welcome_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    let w = &t.dialogs.welcome;
    if !w.open {
        return;
    }
    Dialog::<S>::new("tasks-welcome-dialog")
        .title(w.highlight().title)
        .bare(sp(120.), None) // --auth-card-w-lg (480)
        .close_button(false)
        .content(card::<S>(w))
        .on_close(on::<S>(|t| t.dialogs.welcome.close(&mut t.out)))
        .build(ov);
}
