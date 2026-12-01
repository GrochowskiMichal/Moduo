//! The list building blocks (`row.tsx`, `item-card.tsx`, `group-header.tsx`, `property-row.tsx`,
//! `drag-visuals.tsx`): pieces, not behaviour; the consumer owns selection, keys and drag. Rows and
//! cards are plain elements built from facts, so a list redraws cheaply.
//!
//! - A row is the density's `--row-h`; hover is a fill; selected is the tint and an inset ring
//!   (never a bar); done fades every slot but the lead; the drop target and the drag source take
//!   the shared drag looks. The title gives way first: counts and columns never shrink.
//! - A hover reveal (row actions, header actions) reserves its space and fades; nothing shifts.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    div, prelude::*, svg, AnyElement, App, BoxShadow, ElementId, Hsla, Pixels, Radians, Role,
    SharedString, Transformation, Window,
};
use moduo_tokens::Token;

use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

type OnPress = Rc<dyn Fn(&mut Window, &mut App)>;

/// The dragged item, left in place and dimmed (`DRAG_SOURCE`).
pub const DRAG_SOURCE_OPACITY: f32 = 0.4;
/// What a done row or card fades its title and meta to.
const DONE_OPACITY: f32 = 0.5;

/// A row's or card's fill and ring for its state.
#[derive(Clone, Debug, PartialEq)]
pub struct RowSurface {
    pub fill: Option<Hsla>,
    pub ring: Option<BoxShadow>,
}

/// The surface of a row: selected is `SELECTED_ROW`, a drop target is `DROP_TARGET`.
pub fn row_surface(selected: bool, drop_target: bool, cx: &App) -> RowSurface {
    if drop_target {
        return RowSurface {
            fill: Some(theme::color(cx, Token::StateActive)),
            ring: Some(style::inset_ring(theme::color_alpha(
                cx,
                Token::Primary,
                60.0,
            ))),
        };
    }
    if selected {
        return RowSurface {
            fill: Some(theme::color(cx, Token::StateSelected)),
            ring: Some(style::inset_ring(theme::color(
                cx,
                Token::StateSelectedEdge,
            ))),
        };
    }
    RowSurface {
        fill: None,
        ring: None,
    }
}

fn name(id: &SharedString, part: &str) -> ElementId {
    ElementId::Name(format!("{id}-{part}").into())
}

/// One list row: `[lead] title · meta ……… columns [hover actions]`.
#[derive(IntoElement)]
pub struct Row {
    id: SharedString,
    selected: bool,
    done: bool,
    drop_target: bool,
    dragging: bool,
    before: Option<AnyElement>,
    quiet_title: bool,
    lead: Option<AnyElement>,
    title: SharedString,
    inline: Vec<AnyElement>,
    meta: Option<AnyElement>,
    columns: Vec<AnyElement>,
    actions: Option<AnyElement>,
    on_click: Option<OnPress>,
    on_double_click: Option<OnPress>,
}

impl Row {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            selected: false,
            done: false,
            drop_target: false,
            dragging: false,
            before: None,
            quiet_title: false,
            lead: None,
            title: SharedString::default(),
            inline: Vec::new(),
            meta: None,
            columns: Vec::new(),
            actions: None,
            on_click: None,
            on_double_click: None,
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
    pub fn before(mut self, el: impl IntoElement) -> Self {
        self.before = Some(el.into_any_element());
        self
    }

    /// A held title (blocked): muted, as `text-muted-foreground`.
    pub fn quiet_title(mut self, v: bool) -> Self {
        self.quiet_title = v;
        self
    }

    /// Quiet words right after the title (a source, a project); they fade with it.
    pub fn inline(mut self, el: impl IntoElement) -> Self {
        self.inline.push(el.into_any_element());
        self
    }

    /// The leading control (a checkbox, a status icon), on the icon rung; it never fades.
    pub fn lead(mut self, el: impl IntoElement) -> Self {
        self.lead = Some(el.into_any_element());
        self
    }

    pub fn title(mut self, title: impl Into<SharedString>) -> Self {
        self.title = title.into();
        self
    }

    /// The quiet counts, pinned to the title cell's end beside the columns; they never shrink.
    pub fn meta(mut self, el: impl IntoElement) -> Self {
        self.meta = Some(el.into_any_element());
        self
    }

    /// One fixed column at the row's end (dates, avatars); never truncated.
    pub fn column(mut self, el: impl IntoElement) -> Self {
        self.columns.push(el.into_any_element());
        self
    }

    /// Shown on hover, in a slot that is always there.
    pub fn hover_actions(mut self, el: impl IntoElement) -> Self {
        self.actions = Some(el.into_any_element());
        self
    }

    pub fn on_click(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_click = Some(Rc::new(f));
        self
    }

    /// A double press (after the first press's `on_click`): an in-place edit.
    pub fn on_double_click(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_double_click = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for Row {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let surface = row_surface(self.selected, self.drop_target, cx);
        let hover = if self.drop_target {
            theme::color(cx, Token::StateActive)
        } else if self.selected {
            theme::color(cx, Token::StateSelectedHover)
        } else {
            theme::color(cx, Token::StateHover)
        };
        let fade = if self.done { DONE_OPACITY } else { 1.0 };
        let group = SharedString::from(format!("row-{}", self.id));
        let el = div()
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .role(Role::Row)
            .aria_selected(self.selected)
            .group(group.clone())
            .relative()
            .flex()
            .items_center()
            .gap(sp(3.))
            .min_w_0()
            .min_h(theme::px(cx, Token::RowH))
            // Untyped content (meta) inherits the web's body leading, not GPUI's default.
            .line_height(gpui_kit::relative(text::companion_leading(
                Token::TextBase,
                theme::tokens(cx),
            )))
            .py(sp(0.5))
            .pl(sp(2.))
            .pr(sp(2.5))
            // `border border-transparent`: the row keeps a hairline's room, so content sits 1px in.
            .border_1()
            .border_color(gpui_kit::transparent_black())
            .rounded(theme::px(cx, Token::RadiusMd))
            .text_color(theme::color(cx, Token::Foreground))
            .when_some(surface.fill, |el, f| el.bg(f))
            .hover(move |s| s.bg(hover))
            .when(self.dragging, |el| el.opacity(DRAG_SOURCE_OPACITY))
            .when(
                self.on_click.is_some() || self.on_double_click.is_some(),
                |el| {
                    let (single, double) = (self.on_click.clone(), self.on_double_click.clone());
                    el.on_click(move |e, w, cx| match (&double, e.click_count() >= 2) {
                        (Some(d), true) => d(w, cx),
                        _ => {
                            if let Some(s) = &single {
                                s(w, cx)
                            }
                        }
                    })
                },
            )
            .children(self.before)
            .children(self.lead.map(|lead| {
                div()
                    .flex_none()
                    .flex()
                    .items_center()
                    .justify_center()
                    .size(theme::px(cx, Token::Icon))
                    .child(lead)
            }));
        let title = text::font(
            div()
                .id(name(&self.id, "title"))
                .test_support()
                .min_w_0()
                .truncate()
                .opacity(fade)
                .when(self.quiet_title && !self.done, |el| {
                    el.text_color(theme::color(cx, Token::MutedForeground))
                })
                .when(self.done, |el| {
                    el.line_through()
                        .text_decoration_color(theme::color(cx, Token::SubtleForeground))
                }),
            Family::Sans,
            Token::TextMd,
            Token::FontWeightRegular,
            cx,
        );
        // Laid out at its exact width (GPUI rounds a text line up to a pixel, which would push the
        // words after it), giving way with "…" when short of room.
        let title = text::snug(title, cx).child(text::Label::new(self.title).truncate());
        let meta = div()
            .id(name(&self.id, "meta"))
            .test_support()
            .ml_auto()
            .flex_none()
            .flex()
            .items_center()
            .gap(sp(2.5))
            .opacity(fade)
            .children(self.meta);
        let columns = text::font(
            div()
                .id(name(&self.id, "columns"))
                .test_support()
                .flex_none()
                .flex()
                .items_center()
                .gap(sp(3.))
                .whitespace_nowrap()
                .opacity(fade)
                .text_color(theme::color(cx, Token::MutedForeground)),
            Family::Sans,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        )
        .children(self.columns);
        let actions = self.actions.map(|a| {
            div()
                .id(name(&self.id, "actions"))
                .test_support()
                .flex_none()
                .flex()
                .items_center()
                .opacity(0.)
                .group_hover(group.clone(), |s| s.opacity(1.))
                .child(a)
        });
        // The title cell is the one flexible track: title, its quiet words, then the counts at its end.
        let cell = div()
            .flex_1()
            .min_w_0()
            .flex()
            .items_center()
            .gap(sp(2.5))
            .child(title)
            .children(
                self.inline
                    .into_iter()
                    .map(|i| div().flex_none().opacity(fade).child(i)),
            )
            .child(meta);
        // `ring-1 ring-inset` sits inside the transparent border, a pixel in from the row's edge.
        let ring = surface.ring.map(|r| {
            let radius = theme::px(cx, Token::RadiusMd) - gpui_kit::px(1.); // design-literal: the ring sits inside the 1px border
            div()
                .absolute()
                .inset_0()
                .rounded(radius)
                .border_1()
                .border_color(r.color)
        });
        el.child(cell)
            .child(columns)
            .children(actions)
            .children(ring)
    }
}

/// One item on a board column, a gallery or a lane.
#[derive(IntoElement)]
pub struct ItemCard {
    id: SharedString,
    selected: bool,
    done: bool,
    drop_target: bool,
    dragging: bool,
    lead: Option<AnyElement>,
    title: SharedString,
    meta: Option<AnyElement>,
}

impl ItemCard {
    pub fn new(id: impl Into<SharedString>, title: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            selected: false,
            done: false,
            drop_target: false,
            dragging: false,
            lead: None,
            title: title.into(),
            meta: None,
        }
    }

    pub fn selected(mut self, v: bool) -> Self {
        self.selected = v;
        self
    }

    pub fn done(mut self, v: bool) -> Self {
        self.done = v;
        self
    }

    pub fn drop_target(mut self, v: bool) -> Self {
        self.drop_target = v;
        self
    }

    pub fn dragging(mut self, v: bool) -> Self {
        self.dragging = v;
        self
    }

    pub fn lead(mut self, el: impl IntoElement) -> Self {
        self.lead = Some(el.into_any_element());
        self
    }

    /// The one meta line, indented past the lead control.
    pub fn meta(mut self, el: impl IntoElement) -> Self {
        self.meta = Some(el.into_any_element());
        self
    }
}

impl RenderOnce for ItemCard {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let fade = if self.done { DONE_OPACITY } else { 1.0 };
        let hairline = style::inset_ring(theme::color(cx, Token::Hairline));
        let el = div()
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .aria_selected(self.selected)
            .relative()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .min_w_0()
            .px(theme::px(cx, Token::PadXSm))
            .py(theme::px(cx, Token::PadYSm))
            .rounded(theme::px(cx, Token::RadiusLg))
            .border_1()
            .border_color(gpui_kit::transparent_black())
            .bg(theme::color(cx, Token::Card))
            .text_color(theme::color(cx, Token::CardForeground))
            .shadow(vec![hairline]);
        let hover = if self.selected {
            theme::color(cx, Token::StateSelectedHover)
        } else {
            theme::color(cx, Token::StateHover)
        };
        let el = if self.drop_target {
            let s = row_surface(false, true, cx);
            el.bg(s.fill.unwrap_or_default())
                .shadow(s.ring.into_iter().collect())
        } else if self.selected {
            style::selected_option(el, cx)
        } else {
            el
        }
        .hover(move |s| s.bg(hover))
        .when(self.dragging, |el| el.opacity(DRAG_SOURCE_OPACITY));
        let has_lead = self.lead.is_some();
        let title = text::font(
            div().flex().items_start().gap(sp(2.)).min_w_0(),
            Family::Sans,
            Token::TextBase,
            Token::FontWeightRegular,
            cx,
        );
        let title = text::snug(title, cx)
            .children(
                self.lead
                    .map(|l| div().flex_none().flex().items_center().child(l)),
            )
            .child(
                div()
                    .id(name(&self.id, "title"))
                    .test_support()
                    .min_w_0()
                    .opacity(fade)
                    .child(self.title),
            );
        let meta = self.meta.map(|m| {
            text::font(
                div()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .gap(sp(2.5))
                    .min_w_0()
                    .opacity(fade)
                    .when(has_lead, |el| el.pl(sp(6.)))
                    .text_color(theme::color(cx, Token::MutedForeground)),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            )
            .child(m)
        });
        el.child(title).children(meta)
    }
}

/// How far a group header's chevron turns, in degrees: down when open, a quarter back when folded.
pub fn chevron_turn(collapsed: bool) -> f32 {
    if collapsed {
        -90.0
    } else {
        0.0
    }
}

/// One header for every grouping (list groups, board columns, rail sections, day headers). The
/// label is sentence case, as typed.
#[derive(IntoElement)]
pub struct GroupHeader {
    id: SharedString,
    label: SharedString,
    count: Option<SharedString>,
    sub: Option<SharedString>,
    leading: Option<AnyElement>,
    actions: Option<AnyElement>,
    persistent: Option<AnyElement>,
    collapsed: bool,
    on_toggle: Option<OnPress>,
}

impl GroupHeader {
    pub fn new(id: impl Into<SharedString>, label: impl Into<SharedString>) -> Self {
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
    pub fn count(mut self, count: impl Into<SharedString>) -> Self {
        self.count = Some(count.into());
        self
    }

    /// A quiet second fact after the label ("· Mon, Oct 12").
    pub fn subtitle(mut self, sub: impl Into<SharedString>) -> Self {
        self.sub = Some(sub.into());
        self
    }

    pub fn leading(mut self, el: impl IntoElement) -> Self {
        self.leading = Some(el.into_any_element());
        self
    }

    /// Shown on hover, in a reserved slot.
    pub fn actions(mut self, el: impl IntoElement) -> Self {
        self.actions = Some(el.into_any_element());
        self
    }

    /// Always shown, after the hover actions.
    pub fn persistent_actions(mut self, el: impl IntoElement) -> Self {
        self.persistent = Some(el.into_any_element());
        self
    }

    pub fn collapsed(mut self, v: bool) -> Self {
        self.collapsed = v;
        self
    }

    /// Makes the label a toggle with a chevron.
    pub fn on_toggle(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_toggle = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for GroupHeader {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let quiet = theme::color(cx, Token::SubtleForeground);
        let group = SharedString::from(format!("gh-{}", self.id));
        let small = |s: SharedString, cx: &App| {
            text::font(
                div().flex_none().whitespace_nowrap(),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            )
            .text_color(quiet)
            .child(s)
        };
        let chevron = self.on_toggle.as_ref().map(|_| {
            let size = theme::px(cx, Token::IconXs);
            svg()
                .path(IconName::ChevronDown.path())
                .size(size)
                .flex_none()
                .text_color(quiet)
                .with_transformation(Transformation::rotate(Radians(
                    chevron_turn(self.collapsed).to_radians(),
                )))
        });
        let body = text::font(
            div()
                .flex_1()
                .flex()
                .items_center()
                .gap(sp(2.))
                .min_w_0()
                .h_full(),
            Family::Display,
            Token::TextSm,
            Token::FontWeightMedium,
            cx,
        )
        .text_color(theme::color(cx, Token::Foreground))
        .children(chevron)
        .children(
            self.leading
                .map(|l| div().flex_none().flex().items_center().child(l)),
        )
        .child(div().min_w_0().truncate().child(self.label.clone()))
        .children(self.sub.map(|s| small(s, cx)))
        .children(self.count.map(|c| small(c, cx)));
        let label: AnyElement = match self.on_toggle {
            Some(f) => {
                let hover = theme::color(cx, Token::StateHover);
                crate::focus::ring(
                    body.id(name(&self.id, "toggle"))
                        .test_support()
                        .role(Role::Button)
                        .aria_expanded(!self.collapsed)
                        .tab_index(0)
                        .ml(-sp(1.))
                        .pl(sp(1.))
                        .rounded(theme::px(cx, Token::RadiusSm))
                        .hover(move |s| s.bg(hover))
                        .on_click(move |_, w, cx| f(w, cx)),
                    cx,
                )
                .into_any_element()
            }
            None => body.into_any_element(),
        };
        div()
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .aria_label(self.label.clone())
            .group(group.clone())
            .flex()
            .items_center()
            .gap(sp(2.))
            .min_w_0()
            .h(theme::px(cx, Token::RowHSm))
            .pl(sp(2.))
            .pr(sp(1.5))
            .rounded(theme::px(cx, Token::RadiusMd))
            .child(label)
            .children(self.actions.map(|a| {
                div()
                    .flex_none()
                    .flex()
                    .items_center()
                    .gap(sp(0.5))
                    .opacity(0.)
                    .group_hover(group.clone(), |s| s.opacity(1.))
                    .child(a)
            }))
            .children(self.persistent.map(|p| {
                div()
                    .flex_none()
                    .flex()
                    .items_center()
                    .gap(sp(0.5))
                    .child(p)
            }))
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

/// One label-left, value-right row; stacked, their fixed label column makes a grid.
#[derive(IntoElement)]
pub struct PropertyRow {
    label: SharedString,
    icon: Option<IconName>,
    align: PropertyAlign,
    narrow: bool,
    value: Vec<AnyElement>,
}

impl PropertyRow {
    pub fn new(label: impl Into<SharedString>) -> Self {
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
}

impl ParentElement for PropertyRow {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.value.extend(elements);
    }
}

impl RenderOnce for PropertyRow {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let h = theme::px(cx, Token::CtrlHSm);
        let muted = theme::color(cx, Token::MutedForeground);
        div()
            .flex()
            .gap(sp(2.))
            .min_h(h)
            .map(|el| match self.align {
                PropertyAlign::Center => el.items_center(),
                PropertyAlign::Start => el.items_start(),
            })
            .child(
                text::font(
                    div()
                        .flex_none()
                        .w(if self.narrow { sp(19.) } else { sp(24.) })
                        .min_h(h)
                        .flex()
                        .items_center()
                        .gap(sp(1.5)),
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                )
                .text_color(muted)
                .children(self.icon.map(|i| {
                    Icon::new(i).size(IconSize::Sm).color(theme::color_alpha(
                        cx,
                        Token::MutedForeground,
                        70.0,
                    ))
                }))
                .child(div().min_w_0().child(self.label)),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .children(self.value),
            )
    }
}

/// Which edge of a row a drag mark sits on.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum InsertionEdge {
    #[default]
    Top,
    Bottom,
}

/// "It goes here": a 2px accent line with a ring dot at its start, on a row's edge from `indent`.
/// Place it inside a `relative` row.
#[derive(IntoElement)]
pub struct InsertionLine {
    id: SharedString,
    edge: InsertionEdge,
    indent: Pixels,
}

impl InsertionLine {
    pub fn new(id: impl Into<SharedString>, edge: InsertionEdge, indent: Pixels) -> Self {
        Self {
            id: id.into(),
            edge,
            indent,
        }
    }
}

impl RenderOnce for InsertionLine {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let accent = theme::color(cx, Token::Primary);
        let thick = sp(0.5);
        div()
            .id(ElementId::Name(self.id))
            .test_support()
            .absolute()
            .left(self.indent)
            .right(sp(2.))
            .h(thick)
            .map(|el| match self.edge {
                InsertionEdge::Top => el.top(-thick / 2.),
                InsertionEdge::Bottom => el.bottom(-thick / 2.),
            })
            .rounded_full()
            .bg(accent)
            .child(
                div()
                    .absolute()
                    .left(-sp(1.5))
                    .top(-sp(0.75))
                    .size(sp(2.))
                    .rounded_full()
                    .border_2()
                    .border_color(accent)
                    .bg(theme::color(cx, Token::Background)),
            )
    }
}

/// "Becomes a subtask of the row above": an indented ghost row with a dashed accent outline.
#[derive(IntoElement)]
pub struct NestPreview {
    id: SharedString,
    indent: Pixels,
    label: SharedString,
    hint: SharedString,
}

impl NestPreview {
    pub fn new(
        id: impl Into<SharedString>,
        indent: Pixels,
        label: impl Into<SharedString>,
    ) -> Self {
        Self {
            id: id.into(),
            indent,
            label: label.into(),
            hint: "Make subtask".into(),
        }
    }

    pub fn hint(mut self, hint: impl Into<SharedString>) -> Self {
        self.hint = hint.into();
        self
    }
}

impl RenderOnce for NestPreview {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        text::font(
            div()
                .id(ElementId::Name(self.id))
                .test_support()
                .ml(self.indent)
                .h(theme::px(cx, Token::RowH))
                .flex()
                .items_center()
                .gap(sp(2.5))
                .px(sp(2.5))
                .rounded(theme::px(cx, Token::RadiusMd))
                .border_1()
                .border_dashed()
                .border_color(theme::color_alpha(cx, Token::Primary, 60.0)),
            Family::Sans,
            Token::TextSm,
            Token::FontWeightRegular,
            cx,
        )
        .text_color(muted)
        .child(
            Icon::new(IconName::CornerDownRight)
                .size(IconSize::Xs)
                .color(muted),
        )
        .child(div().flex_1().min_w_0().truncate().child(self.label))
        .child(
            text::font(
                div().flex_none(),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            )
            .child(self.hint),
        )
    }
}

/// What follows the pointer: the item's content on the popover surface, with a count badge from 2.
#[derive(IntoElement)]
pub struct DragOverlaySurface {
    id: SharedString,
    count: usize,
    children: Vec<AnyElement>,
}

impl DragOverlaySurface {
    pub fn new(id: impl Into<SharedString>, count: usize) -> Self {
        Self {
            id: id.into(),
            count,
            children: Vec::new(),
        }
    }
}

impl ParentElement for DragOverlaySurface {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

impl RenderOnce for DragOverlaySurface {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let badge = (self.count > 1).then(|| {
            text::font(
                div()
                    .id(name(&self.id, "count"))
                    .test_support()
                    .absolute()
                    .right(-sp(2.))
                    .top(-sp(2.))
                    .h(sp(4.))
                    .min_w(sp(4.))
                    .px(sp(1.))
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded_full()
                    .bg(theme::color(cx, Token::Foreground))
                    .text_color(theme::color(cx, Token::Background)),
                Family::Sans,
                Token::Text2xs,
                Token::FontWeightSemibold,
                cx,
            )
            .child(self.count.to_string())
        });
        text::font(
            div()
                .id(ElementId::Name(self.id.clone()))
                .test_support()
                .relative()
                .flex()
                .items_center()
                .gap(sp(2.5))
                .min_h(theme::px(cx, Token::RowH))
                .px(sp(2.5))
                .rounded(theme::px(cx, Token::RadiusMd))
                .border_1()
                .border_color(theme::color(cx, Token::Hairline))
                .bg(theme::color(cx, Token::Popover))
                .text_color(theme::color(cx, Token::PopoverForeground))
                .shadow(style::shadow(cx, Token::ShadowLg)),
            Family::Sans,
            Token::TextBase,
            Token::FontWeightRegular,
            cx,
        )
        .children(self.children)
        .children(badge)
    }
}

/// Where a sorted list would have drawn the line: a quiet note on that edge, at the row's end.
#[derive(IntoElement)]
pub struct SortedNote {
    id: SharedString,
    edge: InsertionEdge,
    text: SharedString,
}

impl SortedNote {
    pub fn new(
        id: impl Into<SharedString>,
        edge: InsertionEdge,
        text: impl Into<SharedString>,
    ) -> Self {
        Self {
            id: id.into(),
            edge,
            text: text.into(),
        }
    }
}

impl RenderOnce for SortedNote {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        // Centred on the edge: half its height past it (GPUI has no translate).
        let half = sp(2.5);
        text::font(
            div()
                .id(ElementId::Name(self.id))
                .test_support()
                .absolute()
                .right(sp(2.))
                .map(|el| match self.edge {
                    InsertionEdge::Top => el.top(-half),
                    InsertionEdge::Bottom => el.bottom(-half),
                })
                .px(sp(2.))
                .py(sp(0.5))
                .rounded(theme::px(cx, Token::RadiusMd))
                .border_1()
                .border_color(theme::color(cx, Token::Hairline))
                .bg(theme::color(cx, Token::Popover))
                .text_color(theme::color(cx, Token::MutedForeground))
                .shadow(style::shadow(cx, Token::ShadowSm)),
            Family::Sans,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        )
        .child(self.text)
    }
}
