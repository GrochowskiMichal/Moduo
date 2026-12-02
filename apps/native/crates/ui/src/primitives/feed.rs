//! The feed (`feed.tsx`): the history under an item. `FeedItem` is a quiet activity line,
//! `FeedCard` a comment, `FeedComposer` the comment box: a growing text field (Enter is a new
//! line, cmd-Enter sends) on a hairline card or chat's filled box.

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    div, prelude::*, AnyElement, App, Context, ElementId, Entity, EventEmitter, SharedString,
    Subscription, Window,
};
use moduo_tokens::Token;

use super::text_field::{FieldVariant, TextField, TextFieldEvent};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

/// One activity line: "**Maciej** set the due date · 2h".
#[derive(IntoElement)]
pub struct FeedItem {
    avatar: Option<AnyElement>,
    actor: SharedString,
    text: SharedString,
    time: Option<SharedString>,
}

impl FeedItem {
    pub fn new(actor: impl Into<SharedString>, text: impl Into<SharedString>) -> Self {
        Self {
            avatar: None,
            actor: actor.into(),
            text: text.into(),
            time: None,
        }
    }

    pub fn avatar(mut self, el: impl IntoElement) -> Self {
        self.avatar = Some(el.into_any_element());
        self
    }

    /// The short time ("2h", "Oct 16"), in the date grammar; never truncated.
    pub fn time(mut self, t: impl Into<SharedString>) -> Self {
        self.time = Some(t.into());
        self
    }
}

impl RenderOnce for FeedItem {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        text::font(
            div().flex().items_start().gap(sp(2.)).min_w_0(),
            Family::Sans,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        )
        .text_color(theme::color(cx, Token::MutedForeground))
        .children(self.avatar.map(|a| div().flex_none().child(a)))
        .child(
            div()
                .min_w_0()
                .flex()
                .flex_wrap()
                .gap(sp(1.))
                .child(
                    div()
                        .font_weight(gpui_kit::FontWeight::MEDIUM)
                        .text_color(theme::color(cx, Token::Foreground))
                        .child(text::Label::new(self.actor)),
                )
                .child(text::Text::new(self.text))
                .children(self.time.map(|t| {
                    div()
                        .whitespace_nowrap()
                        .text_color(theme::color(cx, Token::SubtleForeground))
                        .child(text::Label::new(format!("· {t}")))
                })),
        )
    }
}

/// A comment: the author line, then the body.
#[derive(IntoElement)]
pub struct FeedCard {
    avatar: Option<AnyElement>,
    author: SharedString,
    time: Option<SharedString>,
    body: AnyElement,
    footer: Option<AnyElement>,
}

impl FeedCard {
    pub fn new(author: impl Into<SharedString>, body: impl IntoElement) -> Self {
        Self {
            avatar: None,
            author: author.into(),
            time: None,
            body: body.into_any_element(),
            footer: None,
        }
    }

    pub fn avatar(mut self, el: impl IntoElement) -> Self {
        self.avatar = Some(el.into_any_element());
        self
    }

    pub fn time(mut self, t: impl Into<SharedString>) -> Self {
        self.time = Some(t.into());
        self
    }

    /// Under the body: the reactions row.
    pub fn footer(mut self, el: impl IntoElement) -> Self {
        self.footer = Some(el.into_any_element());
        self
    }
}

impl RenderOnce for FeedCard {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let quiet = theme::color(cx, Token::SubtleForeground);
        div()
            .rounded(theme::px(cx, Token::RadiusLg))
            .border_1()
            .border_color(theme::color(cx, Token::Hairline))
            .px(sp(3.))
            .py(sp(2.5))
            .child(
                text::font(
                    div()
                        .mb(sp(1.))
                        .min_h(theme::px(cx, Token::CtrlHSm))
                        .flex()
                        .flex_wrap()
                        .items_center()
                        .gap(sp(2.)),
                    Family::Sans,
                    Token::TextXs,
                    Token::FontWeightRegular,
                    cx,
                )
                .text_color(theme::color(cx, Token::MutedForeground))
                .children(self.avatar.map(|a| div().flex_none().child(a)))
                .child(
                    div()
                        .font_weight(gpui_kit::FontWeight::MEDIUM)
                        .text_color(theme::color(cx, Token::Foreground))
                        .child(text::Label::new(self.author)),
                )
                .children(self.time.map(|t| {
                    div()
                        .flex()
                        .gap(sp(2.))
                        .whitespace_nowrap()
                        .text_color(quiet)
                        .child(text::Label::new("·"))
                        .child(text::Label::new(t))
                })),
            )
            .child(
                text::relaxed(
                    text::font(
                        div(),
                        Family::Sans,
                        Token::TextSm,
                        Token::FontWeightRegular,
                        cx,
                    ),
                    cx,
                )
                .child(self.body),
            )
            .children(self.footer)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ComposerVariant {
    /// A hairline card that firms up while focused.
    #[default]
    Outline,
    /// Chat's box: a quiet fill with a hairline inside.
    Filled,
}

/// What the composer tells its owner.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FeedEvent {
    /// cmd-Enter with text: the text, trimmed. The box empties.
    Send(SharedString),
}

pub struct FeedComposer {
    id: SharedString,
    field: Entity<TextField>,
    variant: ComposerVariant,
    placeholder: Option<SharedString>,
    _sub: Subscription,
}

impl EventEmitter<FeedEvent> for FeedComposer {}

impl FeedComposer {
    pub fn new(id: impl Into<SharedString>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let id = id.into();
        let field_id = ElementId::Name(format!("{id}-text").into());
        let field = cx.new(|cx| {
            TextField::multi_line(field_id, 1, 10, window, cx).variant(FieldVariant::Bare)
        });
        let sub = cx.subscribe_in(&field, window, Self::on_text);
        Self {
            id,
            field,
            variant: ComposerVariant::Outline,
            placeholder: None,
            _sub: sub,
        }
    }

    /// Handed to the field on the first frame (it needs a window).
    pub fn placeholder(mut self, text: impl Into<SharedString>) -> Self {
        self.placeholder = Some(text.into());
        self
    }

    pub fn variant(mut self, variant: ComposerVariant) -> Self {
        self.variant = variant;
        self
    }

    fn on_text(
        &mut self,
        field: &Entity<TextField>,
        event: &TextFieldEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        // cmd-Enter commits while focused; a commit on blur is not a send.
        if let TextFieldEvent::Commit(text) = event {
            if !field.read(cx).focus_handle(cx).is_focused(window) {
                return;
            }
            let text = text.trim().to_string();
            if text.is_empty() {
                return;
            }
            field.update(cx, |f, cx| f.set_value("", window, cx));
            cx.emit(FeedEvent::Send(text.into()));
            cx.notify();
        }
    }
}

impl Render for FeedComposer {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if let Some(p) = self.placeholder.take() {
            self.field.update(cx, |f, cx| f.set_placeholder(p, cx));
        }
        let el = div()
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .flex()
            .items_end()
            .gap(sp(1.))
            .py(sp(1.))
            .pr(sp(1.))
            .pl(sp(3.))
            .rounded(theme::px(cx, Token::RadiusLg));
        let el = match self.variant {
            ComposerVariant::Outline => el
                .border_1()
                .border_color(theme::color(cx, Token::Hairline)),
            ComposerVariant::Filled => el
                .bg(theme::color(cx, Token::StateHover))
                .shadow(vec![style::inset_ring(theme::color(cx, Token::Hairline))]),
        };
        el.child(div().flex_1().min_w_0().child(self.field.clone()))
    }
}
