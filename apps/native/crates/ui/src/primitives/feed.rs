//! The feed (`feed.tsx`): the history under an item. [`feed_item`] is a quiet activity line,
//! [`feed_card`] a comment, [`FeedComposer`] the comment box: a growing text field (Enter is a
//! new line, cmd-Enter sends) on a hairline card or chat's filled box.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{auto_grow, col, el, row, text, text_input, El, TextEdit, Tx};

use crate::space::sp;
use crate::text::{self as type_, Family};
use crate::{style, theme};

fn xs(weight: Token) -> rune::tok::TextStyle {
    type_::font(Family::Sans, Token::TextXs, weight)
}

/// One activity line (`FeedItem`): "**Maciej** set the due date · 2h". The time is in the date
/// grammar and never truncated.
pub fn feed_item(avatar: Option<El>, actor: &str, what: &str, time: Option<&str>) -> El {
    let mut words = row()
        .min_w(0.0)
        .grow(1.0)
        .flex_wrap()
        .gap(sp(1.0))
        .child(
            text(actor)
                .font(xs(Token::FontWeightMedium))
                .color(theme::c(Token::Foreground)),
        )
        .child(
            text(what)
                .font(xs(Token::FontWeightRegular))
                .color(theme::c(Token::MutedForeground))
                .wrap(),
        );
    if let Some(t) = time {
        words = words.child(
            text(format!("· {t}"))
                .font(xs(Token::FontWeightRegular))
                .color(theme::c(Token::SubtleForeground)),
        );
    }
    row()
        .items_start()
        .gap(sp(2.0))
        .min_w(0.0)
        .children(avatar)
        .child(words)
}

/// A comment (`FeedCard`): the author line, then the body, then an optional footer (the
/// reactions row).
pub fn feed_card(
    avatar: Option<El>,
    author: &str,
    time: Option<&str>,
    body: El,
    footer: Option<El>,
) -> El {
    let mut head = row()
        .mb(sp(1.0))
        .min_h(theme::px(Token::CtrlHSm))
        .flex_wrap()
        .items_center()
        .gap(sp(2.0))
        .children(avatar)
        .child(
            text(author)
                .font(xs(Token::FontWeightMedium))
                .color(theme::c(Token::Foreground)),
        );
    if let Some(t) = time {
        head = head.child(
            text(format!("·  {t}"))
                .font(xs(Token::FontWeightRegular))
                .color(theme::c(Token::SubtleForeground)),
        );
    }
    col()
        .radius(theme::px(Token::RadiusLg))
        .border(1.0, theme::c(Token::Hairline))
        // The 1 px border takes no room in a rune box: the padding carries it, as the web's does.
        .px(sp(3.0) + sp(0.25))
        .py(sp(2.5) + sp(0.25))
        .child(head)
        .child(body)
        .children(footer)
}

/// A comment's body text (`text-sm leading-relaxed`), wrapping.
pub fn feed_body(content: impl Into<String>) -> El {
    let style = type_::font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
    let lh = style.size * theme::number(Token::LeadingRelaxed);
    text(content)
        .font(style.lh(lh))
        .color(theme::c(Token::Foreground))
        .wrap()
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ComposerVariant {
    /// A hairline card that firms up while focused.
    #[default]
    Outline,
    /// Chat's box: a quiet fill with a hairline inside.
    Filled,
}

/// What the composer keeps between frames: its text. Keep one in the window state.
#[derive(Clone, Debug)]
pub struct FeedComposerState {
    pub edit: TextEdit,
}

impl Default for FeedComposerState {
    fn default() -> Self {
        Self {
            edit: TextEdit::new(""),
        }
    }
}

impl FeedComposerState {
    pub fn new() -> Self {
        Self::default()
    }

    /// The text as typed.
    pub fn text(&self) -> &str {
        &self.edit.text
    }
}

type Lens<S> = Rc<dyn for<'a> Fn(&'a mut S) -> &'a mut FeedComposerState>;
type OnSend<S> = Rc<dyn Fn(&mut S, String)>;

/// The comment box (`FeedComposer`): one to ten lines, growing with its text. cmd-Enter with
/// text sends it, trimmed, and empties the box. Keys: `<id>` (the box), `<id>-text` (the field).
pub struct FeedComposer<S> {
    id: String,
    edit: TextEdit,
    lens: Lens<S>,
    variant: ComposerVariant,
    placeholder: Option<String>,
    on_send: Option<OnSend<S>>,
}

impl<S: 'static> FeedComposer<S> {
    pub fn new(
        id: impl Into<String>,
        state: &FeedComposerState,
        lens: impl for<'a> Fn(&'a mut S) -> &'a mut FeedComposerState + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            edit: state.edit.clone(),
            lens: Rc::new(lens),
            variant: ComposerVariant::Outline,
            placeholder: None,
            on_send: None,
        }
    }

    pub fn placeholder(mut self, text: impl Into<String>) -> Self {
        self.placeholder = Some(text.into());
        self
    }

    pub fn variant(mut self, variant: ComposerVariant) -> Self {
        self.variant = variant;
        self
    }

    /// cmd-Enter with text: the text, trimmed. The box empties.
    pub fn on_send(mut self, f: impl Fn(&mut S, String) + 'static) -> Self {
        self.on_send = Some(Rc::new(f));
        self
    }

    pub fn build(self) -> El {
        let style = type_::font(Family::Sans, Token::TextBase, Token::FontWeightRegular);
        let (edit_lens, send_lens, send) = (self.lens.clone(), self.lens, self.on_send);
        let mut field = text_input(&self.edit, style)
            .key(format!("{}-text", self.id))
            .w_full()
            .color(theme::c(Token::Foreground))
            .caret(
                theme::caret(theme::c(Token::Foreground)),
                theme::c(Token::TextSelection),
            )
            .return_inserts_newline(true)
            .on_edit(move |s: &mut S| &mut edit_lens(s).edit)
            .on_submit(move |s: &mut S, _tx: &mut Tx| {
                let text = send_lens(s).edit.text.trim().to_string();
                if text.is_empty() {
                    return;
                }
                send_lens(s).edit = TextEdit::new("");
                if let Some(f) = &send {
                    f(s, text);
                }
            });
        if let Some(p) = self.placeholder {
            field = field.placeholder(p, theme::c(Token::MutedForeground));
        }
        let el = row()
            .key(self.id)
            .role("textbox")
            .items_end()
            .gap(sp(1.0))
            .py(sp(1.0))
            .pr(sp(1.0))
            .pl(sp(3.0))
            .radius(theme::px(Token::RadiusLg))
            .child(
                el().grow(1.0)
                    .min_w(0.0)
                    .py(sp(1.0))
                    .child(auto_grow(field, 1, 10)),
            );
        match self.variant {
            ComposerVariant::Outline => el
                .border(1.0, theme::c(Token::Hairline))
                .focus_within_ring(1.0, -1.0, theme::c(Token::Input)), // design-literal: the 1px border, firmed up
            ComposerVariant::Filled => el
                .fill(theme::c(Token::StateHover))
                .box_shadow(style::inset_ring(theme::c(Token::Hairline))),
        }
    }
}
