//! The list building blocks (`row.tsx`, `group-header.tsx`, `property-row.tsx`): pieces, not
//! behaviour; the consumer owns selection, keys and drag. Rows are plain elements built from
//! facts, so a list redraws cheaply. The drag looks (`drag-visuals.tsx`) are in `list_drag.rs`.
//!
//! - A row is the density's `--row-h`; hover is a fill; selected is the tint and an inset ring
//!   (never a bar); done fades every slot but the lead; the drop target and the drag source take
//!   the shared drag looks. The title gives way first: counts and columns never shrink.
//! - A hover reveal (row actions, header actions) reserves its space and fades; nothing shifts.
//!   Keyboard focus inside the row reveals it too.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{el, row, Color, El, Shadow};

use crate::icon::{icon_in, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

/// The dragged item, left in place and dimmed (`DRAG_SOURCE`).
pub const DRAG_SOURCE_OPACITY: f32 = 0.4;
/// What a done row or card fades its title and meta to.
pub const DONE_OPACITY: f32 = 0.5;

/// A title longer than this many characters never shortens below about that many (React's
/// `TITLE_FLOOR_CHARS`, MOD-125); a shorter one keeps its whole width.
const TITLE_FLOOR_CHARS: usize = 10;

type OnPress<S> = Rc<dyn Fn(&mut S)>;

/// A row's or card's fill and ring for its state.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RowSurface {
    pub fill: Option<Color>,
    pub ring: Option<Shadow>,
}

/// The surface of a row: selected is `SELECTED_ROW`, a drop target is `DROP_TARGET`.
pub fn row_surface(selected: bool, drop_target: bool) -> RowSurface {
    if drop_target {
        return RowSurface {
            fill: Some(theme::c(Token::StateActive)),
            ring: Some(style::inset_ring(theme::c_alpha(Token::Primary, 60.0))),
        };
    }
    if selected {
        return RowSurface {
            fill: Some(theme::c(Token::StateSelected)),
            ring: Some(style::inset_ring(theme::c(Token::StateSelectedEdge))),
        };
    }
    RowSurface {
        fill: None,
        ring: None,
    }
}

/// The hover fill over a row's surface.
fn row_hover(selected: bool, drop_target: bool) -> Color {
    theme::c(if drop_target {
        Token::StateActive
    } else if selected {
        Token::StateSelectedHover
    } else {
        Token::StateHover
    })
}

/// One list row (`Row`): `[before] [lead] title · inline … meta ……… columns [hover actions]`.
/// Keys: `<id>`, `<id>-title`, `<id>-meta`, `<id>-columns`, `<id>-actions`.
pub struct Row<S> {
    id: String,
    selected: bool,
    done: bool,
    drop_target: bool,
    dragging: bool,
    before: Option<El>,
    quiet_title: bool,
    lead: Option<El>,
    title: String,
    inline: Vec<El>,
    meta: Option<El>,
    meta_gives_way: bool,
    columns: Vec<El>,
    actions: Option<El>,
    on_press: Option<OnPress<S>>,
    on_double_press: Option<OnPress<S>>,
}

impl<S: 'static> Row<S> {
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            selected: false,
            done: false,
            drop_target: false,
            dragging: false,
            before: None,
            quiet_title: false,
            lead: None,
            title: String::new(),
            inline: Vec::new(),
            meta: None,
            meta_gives_way: false,
            columns: Vec::new(),
            actions: None,
            on_press: None,
            on_double_press: None,
        }
    }

    pub fn selected(mut self, v: bool) -> Self {
        self.selected = v;
        self
    }

    /// Fades every slot but the lead and strikes the title through.
    pub fn done(mut self, v: bool) -> Self {
        self.done = v;
        self
    }

    /// The meta gives way once the title is at its floor (a task row's counts, which drop
    /// whole from their start), rather than keeping its width.
    pub fn meta_gives_way(mut self, v: bool) -> Self {
        self.meta_gives_way = v;
        self
    }

    /// A drag hovers it and it will take the drop.
    pub fn drop_target(mut self, v: bool) -> Self {
        self.drop_target = v;
        self
    }

    /// This row is the one being dragged.
    pub fn dragging(mut self, v: bool) -> Self {
        self.dragging = v;
        self
    }

    /// A slot before the lead (a subtask chevron's gutter); it never fades.
    pub fn before(mut self, el: El) -> Self {
        self.before = Some(el);
        self
    }

    /// A held title (blocked): muted, as `text-muted-foreground`.
    pub fn quiet_title(mut self, v: bool) -> Self {
        self.quiet_title = v;
        self
    }

    /// Quiet words right after the title (a source, a project); they fade with it.
    pub fn inline(mut self, el: El) -> Self {
        self.inline.push(el);
        self
    }

    /// The leading control (a checkbox, a status icon), on the icon rung; it never fades.
    pub fn lead(mut self, el: El) -> Self {
        self.lead = Some(el);
        self
    }

    pub fn title(mut self, title: impl Into<String>) -> Self {
        self.title = title.into();
        self
    }

    /// The quiet counts, pinned to the title cell's end beside the columns; they never shrink.
    pub fn meta(mut self, el: El) -> Self {
        self.meta = Some(el);
        self
    }

    /// One fixed column at the row's end (dates, avatars); never truncated.
    pub fn column(mut self, el: El) -> Self {
        self.columns.push(el);
        self
    }

    /// Shown on hover (or keyboard focus in the row), in a slot that is always there.
    pub fn hover_actions(mut self, el: El) -> Self {
        self.actions = Some(el);
        self
    }

    pub fn on_press(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_press = Some(Rc::new(f));
        self
    }

    /// A double press (after the first press's `on_press`): an in-place edit.
    pub fn on_double_press(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_double_press = Some(Rc::new(f));
        self
    }

    pub fn build(self) -> El {
        let id = self.id;
        let surface = row_surface(self.selected, self.drop_target);
        let fade = if self.done { DONE_OPACITY } else { 1.0 };
        let mut el = row()
            .key(id.clone())
            .role("row")
            .label(self.title.clone())
            .a11y_selected(self.selected)
            .focus_selected(self.selected)
            .hover_group()
            .items_center()
            .gap(sp(3.0))
            .min_w(0.0)
            .min_h(theme::px(Token::RowH))
            .py(sp(0.5))
            .pl(sp(2.0))
            .pr(sp(2.5))
            // `border border-transparent`: the row keeps a hairline's room, so content sits 1px in.
            .border(1.0, Color::default())
            .border_layout()
            .radius(theme::px(Token::RadiusMd))
            .fill(surface.fill.unwrap_or_default())
            .hover_fill(row_hover(self.selected, self.drop_target));
        if let Some(ring) = surface.ring {
            el = el.box_shadow(ring);
        }
        if self.dragging {
            el = el.opacity(DRAG_SOURCE_OPACITY);
        }
        if let Some(f) = self.on_press {
            el = style::ring(el)
                .press(theme::c(Token::StateActive))
                .on_press(move |s: &mut S| f(s));
        }
        if let Some(f) = self.on_double_press {
            el = el.on_double_press(move |s: &mut S| f(s));
        }
        if let Some(before) = self.before {
            el = el.child(before);
        }
        if let Some(lead) = self.lead {
            let size = theme::px(Token::Icon);
            el = el.child(
                row()
                    .size(size, size)
                    .items_center()
                    .justify_center()
                    .child(lead),
            );
        }
        el.child(title_cell(
            &id,
            self.title,
            fade,
            self.quiet_title,
            self.done,
            self.inline,
            self.meta.map(|m| (m, self.meta_gives_way)),
        ))
        .child(
            row()
                .key(format!("{id}-columns"))
                .items_center()
                .gap(sp(3.0))
                .opacity(fade)
                .children(self.columns),
        )
        .children(self.actions.map(|a| {
            row()
                .key(format!("{id}-actions"))
                .items_center()
                .group_opacity(0.0, 1.0)
                .child(a)
        }))
    }
}

/// The title cell, the row's one flexible track: the title, its quiet words, then the counts at
/// its end. The title grows to its own width in the room the details leave, never under its
/// floor, and is what gives way with "…".
fn title_cell(
    id: &str,
    title: String,
    fade: f32,
    quiet: bool,
    done: bool,
    inline: Vec<El>,
    meta: Option<(El, bool)>,
) -> El {
    let style = text::snug(text::font(
        Family::Sans,
        Token::TextMd,
        Token::FontWeightRegular,
    ));
    let color = if quiet && !done {
        theme::c(Token::MutedForeground)
    } else {
        theme::c(Token::Foreground)
    };
    let len = title.len();
    let chars = title.chars().count();
    let mut t = rune::text(title)
        .key(format!("{id}-title"))
        .font(style)
        .color(color)
        .truncate()
        .opacity(fade);
    if chars > TITLE_FLOOR_CHARS {
        t = t.min_w(text::ch_px(Family::Sans, Token::TextMd) * TITLE_FLOOR_CHARS as f32);
    }
    if done {
        t = t.strike(0, len, Some(theme::c(Token::SubtleForeground)));
    }
    let mut cell = row()
        .grow(1.0)
        .min_w(0.0)
        .items_center()
        .gap(sp(2.5))
        .child(t)
        .children(inline.into_iter().map(|i| el().opacity(fade).child(i)));
    // Nothing after the title: no gap after it either (React draws no details span).
    if let Some((meta, gives_way)) = meta {
        // `ms-auto`: a spacer pushes the meta to the line's end; its second gap is taken back,
        // so a squeezed meta sits one gap after the title.
        let mut m = row()
            .key(format!("{id}-meta"))
            .ml(-sp(2.5))
            .items_center()
            .gap(sp(2.5))
            .opacity(fade)
            .child(meta);
        if gives_way {
            // The title gives way to its floor first, then the meta.
            m = m.shrink_by(0.001).min_w(0.0); // design-literal: a flex factor, next to nothing
        }
        cell = cell.child(el().grow(1.0).min_w(0.0)).child(m);
    }
    cell
}

/// Quiet text for a row's columns and counts (`text-xs text-muted-foreground`).
pub fn row_detail(content: impl Into<String>) -> El {
    text::styled(
        content,
        text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
        Token::MutedForeground,
    )
}

/// How far a group header's chevron turns, in degrees: down when open, a quarter back when folded.
pub fn chevron_turn(collapsed: bool) -> f32 {
    if collapsed {
        -90.0
    } else {
        0.0
    }
}

/// One header for every grouping (`GroupHeader`: list groups, board columns, rail sections, day
/// headers). The label is sentence case, as typed. Keys: `<id>`, `<id>-toggle`, `<id>-sub`,
/// `<id>-count`.
pub struct GroupHeader<S> {
    id: String,
    label: String,
    count: Option<String>,
    sub: Option<String>,
    leading: Option<El>,
    actions: Option<El>,
    persistent: Option<El>,
    collapsed: bool,
    on_toggle: Option<OnPress<S>>,
}

impl<S: 'static> GroupHeader<S> {
    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            count: None,
            sub: None,
            leading: None,
            actions: None,
            persistent: None,
            collapsed: false,
            on_toggle: None,
        }
    }

    /// A plain count ("5") or progress ("2/5").
    pub fn count(mut self, count: impl Into<String>) -> Self {
        self.count = Some(count.into());
        self
    }

    /// A quiet second fact after the label ("· Mon, Oct 12").
    pub fn subtitle(mut self, sub: impl Into<String>) -> Self {
        self.sub = Some(sub.into());
        self
    }

    pub fn leading(mut self, el: El) -> Self {
        self.leading = Some(el);
        self
    }

    /// Shown on hover, in a reserved slot.
    pub fn actions(mut self, el: El) -> Self {
        self.actions = Some(el);
        self
    }

    /// Always shown, after the hover actions.
    pub fn persistent_actions(mut self, el: El) -> Self {
        self.persistent = Some(el);
        self
    }

    pub fn collapsed(mut self, v: bool) -> Self {
        self.collapsed = v;
        self
    }

    /// Makes the label a toggle with a chevron.
    pub fn on_toggle(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_toggle = Some(Rc::new(f));
        self
    }

    pub fn build(self) -> El {
        let id = self.id;
        let small = |s: String, key: String, tnum: bool| {
            let face = text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular);
            text::styled(
                s.clone(),
                // The count is `tabular-nums`.
                if tnum {
                    face.features("'tnum' 1")
                } else {
                    face
                },
                Token::SubtleForeground,
            )
            .key(key)
            .label(s)
        };
        let mut body = row()
            .grow(1.0)
            .min_w(0.0)
            .h_full()
            .items_center()
            .gap(sp(2.0));
        if self.on_toggle.is_some() {
            body = body.child(
                icon_in(IconName::ChevronDown, IconSize::Xs, Token::SubtleForeground)
                    .rotate(chevron_turn(self.collapsed).to_radians()),
            );
        }
        if let Some(l) = self.leading {
            body = body.child(row().items_center().child(l));
        }
        body = body.child(
            text::styled(
                self.label.clone(),
                text::font(Family::Display, Token::TextSm, Token::FontWeightMedium),
                Token::Foreground,
            )
            .truncate(),
        );
        if let Some(s) = self.sub {
            body = body.child(small(s, format!("{id}-sub"), false));
        }
        if let Some(c) = self.count {
            body = body.child(small(c, format!("{id}-count"), true));
        }
        let label = match self.on_toggle {
            Some(f) => style::ring(
                body.key(format!("{id}-toggle"))
                    .role("button")
                    .label(self.label.clone())
                    .expanded(!self.collapsed)
                    .focusable(true)
                    .ml(-sp(1.0))
                    .pl(sp(1.0))
                    .radius(theme::px(Token::RadiusSm))
                    .fill(Color::default())
                    .hover_fill(theme::c(Token::StateHover))
                    .on_press(move |s: &mut S| f(s)),
            ),
            None => body,
        };
        row()
            .key(id)
            .label(self.label)
            .hover_group()
            .items_center()
            .gap(sp(2.0))
            .min_w(0.0)
            .h(theme::px(Token::RowHSm))
            .pl(sp(2.0))
            .pr(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            .child(label)
            .children(self.actions.map(|a| {
                row()
                    .items_center()
                    .gap(sp(0.5))
                    .group_opacity(0.0, 1.0)
                    .child(a)
            }))
            .children(
                self.persistent
                    .map(|p| row().items_center().gap(sp(0.5)).child(p)),
            )
    }
}

/// How a property's value sits against its label.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum PropertyAlign {
    /// A single-line control.
    #[default]
    Center,
    /// A wrapping value (tags, sub-items); the label stays on its first line.
    Start,
}

/// One label-left, value-right row (`PropertyRow`); stacked, their fixed label column makes a
/// grid.
pub struct PropertyRow {
    label: String,
    icon: Option<IconName>,
    align: PropertyAlign,
    narrow: bool,
    value: Vec<El>,
}

impl PropertyRow {
    pub fn new(label: impl Into<String>) -> Self {
        Self {
            label: label.into(),
            icon: None,
            align: PropertyAlign::Center,
            narrow: false,
            value: Vec::new(),
        }
    }

    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    pub fn align(mut self, align: PropertyAlign) -> Self {
        self.align = align;
        self
    }

    /// The label column at 76 px instead of 96, as React's does in a panel under 320 px.
    pub fn narrow(mut self, narrow: bool) -> Self {
        self.narrow = narrow;
        self
    }

    pub fn child(mut self, el: El) -> Self {
        self.value.push(el);
        self
    }

    pub fn build(self) -> El {
        let h = theme::px(Token::CtrlHSm);
        let mut label = row()
            .w(if self.narrow { sp(19.0) } else { sp(24.0) })
            .min_h(h)
            .items_center()
            .gap(sp(1.5));
        if let Some(i) = self.icon {
            label = label.child(crate::icon::icon(
                i,
                IconSize::Sm,
                theme::c_alpha(Token::MutedForeground, 70.0),
            ));
        }
        label = label.child(text::styled(
            self.label,
            text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
            Token::MutedForeground,
        ));
        let el = row().gap(sp(2.0)).min_h(h);
        let el = match self.align {
            PropertyAlign::Center => el.items_center(),
            PropertyAlign::Start => el.items_start(),
        };
        el.child(label).child(
            row()
                .grow(1.0)
                .min_w(0.0)
                .flex_wrap()
                .items_center()
                .children(self.value),
        )
    }
}
