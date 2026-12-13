//! Live's capsules in the bottom bar's centre and the cards they open (`live-capsules.tsx`,
//! `live-card.tsx`, `live-cards.tsx`; LC-1, LC-2): a filled tile on the control rung per live
//! thing, 6 px apart, each opening its card upward. Beside a page's mode (the Inbox's triage)
//! they go compact: the icon and a number or a clock, no words.
//!
//! The cards: Offline says what waits and offers Try now; Focus names the task and its clock and
//! offers Open in Focus; Agents lists your sessions grouped by state, a row opening its task (Ready
//! and Failed quiet once opened) and its arrow the agent's own link.

use moduo_ui::primitives::{Align, Overlays, Popover, Side};
use moduo_ui::rune::{self, El, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{icon, sp, style, theme, IconName, IconSize, Token};

use crate::chrome::{ChromeHost, ChromeUi};
use crate::live::{
    focus_card, group_words, offline_card, FocusInput, LiveAgentRow, LiveAgents, LiveCapsule,
    LiveCardHead, LiveIcon, LiveKind, OfflineInput,
};

/// What Live shows this frame, worked out by the window from the store and the timer.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Live {
    pub capsules: Vec<LiveCapsule>,
    pub offline: OfflineInput,
    pub focus: Option<FocusInput>,
    pub agents: LiveAgents,
}

impl Live {
    pub fn has(&self, kind: LiveKind) -> bool {
        self.capsules.iter().any(|c| c.kind == kind)
    }
}

fn glyph(i: LiveIcon) -> IconName {
    match i {
        LiveIcon::CloudOff => IconName::CloudOff,
        LiveIcon::Sync => IconName::RefreshCw,
        LiveIcon::Timer => IconName::Timer,
        LiveIcon::Cup => IconName::Coffee,
        LiveIcon::Pause => IconName::Pause,
        LiveIcon::Bot => IconName::Bot,
    }
}

fn tabular(size: Token) -> rune::tok::TextStyle {
    text::font(Family::Sans, size, Token::FontWeightRegular).features("'tnum' 1")
}

fn words(s: impl Into<String>, color: Token) -> El {
    rune::text(s.into())
        .font(tabular(Token::TextSm))
        .color(theme::c(color))
}

/// The capsule (`LiveCapsuleButton`): the secondary fill, one step brighter on hover or while its
/// card is open.
fn capsule(c: &LiveCapsule, compact: bool, open: bool) -> El {
    let tone = if c.warning {
        Token::Warning
    } else {
        Token::MutedForeground
    };
    let mut el = rune::row()
        .key(format!("live-{}", c.kind.id()))
        .label(c.spoken.clone())
        .role("button")
        .focusable(true)
        .h(theme::px(Token::CtrlH))
        .px(sp(if compact { 2.0 } else { 3.0 }))
        .gap(sp(2.0))
        .center_y()
        .min_w(0.0)
        .radius(theme::px(Token::RadiusMd))
        .child(icon::icon_in(glyph(c.icon), IconSize::Sm, tone));
    if c.dot {
        el = el.child(
            rune::el()
                .key(format!("live-{}-dot", c.kind.id()))
                .size(sp(1.5), sp(1.5))
                .radius(sp(0.75))
                .fill(theme::c(Token::Warning)),
        );
    }
    if compact {
        if let Some(n) = &c.compact {
            el = el.child(words(
                n.clone(),
                if c.warning {
                    Token::Warning
                } else {
                    Token::Foreground
                },
            ));
        }
    } else {
        if let Some(lead) = &c.lead {
            el = el.child(words(lead.clone(), Token::MutedForeground));
        }
        el = el.child(
            text::styled(
                c.label.clone(),
                text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                Token::Foreground,
            )
            .truncate()
            .min_w(0.0)
            .max_w(sp(48.0)),
        );
    }
    let el = style::state_layer(el, style::Tone::Raised, false);
    if open {
        el.fill(theme::c(Token::StateActiveHover))
    } else {
        el
    }
}

/// A card's head: the thing's name, one quiet meta line.
fn card_head(h: LiveCardHead) -> El {
    rune::col()
        .w_full()
        .px(sp(2.0))
        .pt(sp(2.0))
        .pb(sp(1.5))
        .gap(sp(0.5))
        .child(
            text::styled(
                h.title,
                text::font(Family::Sans, Token::TextSm, Token::FontWeightMedium),
                Token::Foreground,
            )
            .truncate(),
        )
        .child(
            rune::text(h.meta)
                .font(tabular(Token::TextXs))
                .color(theme::c(Token::MutedForeground))
                .wrap(),
        )
}

/// One menu row inside a card (`LiveCardRow`).
fn card_row<S: ChromeHost>(
    key: &str,
    glyph: IconName,
    label: &str,
    f: impl Fn(&mut S, &mut Tx) + 'static,
) -> El {
    let el = rune::row()
        .key(key.to_string())
        .label(label.to_string())
        .role("menuitem")
        .focusable(true)
        .w_full()
        .min_w(0.0)
        .center_y()
        .gap(sp(2.0))
        .px(sp(2.0))
        .py(sp(1.5))
        .radius(theme::px(Token::RadiusSm))
        .hover_fill(theme::c(Token::StateActive))
        .child(icon::icon_in(glyph, IconSize::Sm, Token::MutedForeground))
        .child(
            text::styled(
                label.to_string(),
                text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                Token::PopoverForeground,
            )
            .truncate()
            .min_w(0.0),
        )
        .on_press_tx(move |s: &mut S, tx: &mut Tx| {
            s.ui().live_open = None;
            f(s, tx);
        });
    style::ring(el)
}

/// A link's words: its label, else its host (`linkWords`).
fn link_words(label: Option<&str>, url: &str) -> String {
    if let Some(l) = label.map(str::trim).filter(|l| !l.is_empty()) {
        return l.to_string();
    }
    url.split("://")
        .nth(1)
        .and_then(|rest| rest.split(['/', '?', '#']).next())
        .filter(|h| !h.is_empty())
        .unwrap_or(url)
        .to_string()
}

fn agent_row<S: ChromeHost>(row: &LiveAgentRow) -> El {
    let who = match &row.note {
        Some(n) => format!("{}: {n}", row.agent),
        None => row.agent.clone(),
    };
    let (task, seen) = (row.task_id.clone(), row.seen_key.clone());
    let quiets = crate::live::quieted_by_opening(row.state);
    let open = rune::col()
        .key(format!("live-agent-{}", row.id))
        .label(row.task_title.clone())
        .role("menuitem")
        .focusable(true)
        .grow(1.0)
        .min_w(0.0)
        .px(sp(2.0))
        .py(sp(1.5))
        .radius(theme::px(Token::RadiusSm))
        .hover_fill(theme::c(Token::StateActive))
        .child(
            text::styled(
                row.task_title.clone(),
                text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                Token::PopoverForeground,
            )
            .truncate(),
        )
        .child(
            text::styled(
                who,
                text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
                Token::MutedForeground,
            )
            .truncate(),
        )
        .on_press_tx(move |s: &mut S, tx: &mut Tx| {
            s.ui().live_open = None;
            s.open_live_task(&task, quiets.then(|| seen.clone()), tx);
        });
    let mut el = rune::row()
        .w_full()
        .min_w(0.0)
        .center_y()
        .gap(sp(0.5))
        .child(style::ring(open));
    if let Some(link) = &row.link {
        let words = link_words(link.label.as_deref(), &link.url);
        let url = link.url.clone();
        let side = theme::px(Token::CtrlH);
        el = el.child(style::ring(
            rune::el()
                .key(format!("live-agent-{}-link", row.id))
                .label(format!("Open {words}"))
                .help(words)
                .role("link")
                .focusable(true)
                .size(side, side)
                .center()
                .radius(theme::px(Token::RadiusSm))
                .hover_fill(theme::c(Token::StateActive))
                .child(icon::icon_in(
                    IconName::ArrowUpRight,
                    IconSize::Sm,
                    Token::MutedForeground,
                ))
                .on_press_tx(move |_: &mut S, tx: &mut Tx| {
                    let _ = tx.open_url(&url);
                }),
        ));
    }
    el
}

fn agents_card<S: ChromeHost>(agents: &LiveAgents) -> El {
    rune::col()
        .w_full()
        .children(agents.groups.iter().map(|(state, rows)| {
            rune::col()
                .w_full()
                .child(
                    rune::el()
                        .px(sp(2.0))
                        .pt(sp(2.0))
                        .pb(sp(1.0))
                        .child(text::styled(
                            group_words(*state),
                            text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
                            Token::MutedForeground,
                        )),
                )
                .children(rows.iter().map(agent_row::<S>))
        }))
}

fn card<S: ChromeHost>(kind: LiveKind, live: &Live) -> El {
    match kind {
        LiveKind::Offline => rune::col()
            .w_full()
            .child(card_head(offline_card(&live.offline)))
            .child(card_row::<S>(
                "live-try-now",
                IconName::RefreshCw,
                "Try now",
                |s: &mut S, _| s.retry_sync(),
            )),
        LiveKind::Focus => {
            let mut c = rune::col().w_full();
            if let Some(f) = &live.focus {
                c = c.child(card_head(focus_card(f)));
            }
            c.child(card_row::<S>(
                "live-open-focus",
                IconName::ExternalLink,
                "Open in Focus",
                |s: &mut S, tx| s.open_focus(tx),
            ))
        }
        LiveKind::Agents => agents_card::<S>(&live.agents),
        LiveKind::Meeting | LiveKind::Soundspace => rune::el(),
    }
}

/// The capsules, each opening its card upward from where it sits; nothing live draws nothing.
pub fn row<S: ChromeHost>(live: &Live, compact: bool, ui: &ChromeUi, ov: &mut Overlays) -> El {
    let mut row = rune::row()
        .key("live")
        .label("Live")
        .center_y()
        .gap(sp(1.5))
        .min_w(0.0);
    for c in &live.capsules {
        let kind = c.kind;
        let open = ui.live_open == Some(kind);
        let mut pop = Popover::new(
            format!("live-{}-anchor", kind.id()),
            capsule(c, compact, open),
        )
        .side(Side::Top)
        .align(Align::Center)
        .padding(sp(1.0))
        .surface_key(format!("live-card-{}", kind.id()))
        .open(open)
        .on_open_change(move |s: &mut S, open| {
            s.ui().live_open = open.then_some(kind);
        });
        if open {
            pop = pop.content(card::<S>(kind, live).min_w(sp(52.0)).max_w(sp(80.0)));
        }
        row = row.child(pop.build(ov));
    }
    row
}
