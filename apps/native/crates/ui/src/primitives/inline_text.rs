//! Text with chips in it (`CommentBody`: a comment's references as inline chips), laid out as one
//! run the way the browser lays out an inline-flex chip in a paragraph: breaks only at spaces, a
//! space at a line's end hangs (a word that fits without it stays), a chip never breaks inside and
//! stays glued to the text it touches, `\n` breaks as written (`whitespace-pre-wrap`).
//!
//! The text takes the inherited text style; a chip is the `xs` chip (`chipClasses({ size: "xs" })`
//! with `mx-px`): the inline control rung, the display face at text-sm, a hairline ring.

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::{
    point, px, quad, size, App, AvailableSpace, Background, BorderStyle, Bounds, Element,
    ElementId, FontWeight, GlobalElementId, Hsla, InspectorElementId, LayoutId, Pixels, ShapedLine,
    SharedString, Style, TextAlign, TextStyle, TransformationMatrix, Window,
};
use moduo_tokens::Token;

use crate::icon::{IconName, IconSize};
use crate::space::sp;
use crate::theme;

/// One piece of the run.
#[derive(Clone, Debug, PartialEq)]
pub enum Inline {
    Text(SharedString),
    /// A chip: its icon and words; `quiet` sets both in the subtle colour ("Private item").
    Chip {
        icon: IconName,
        label: SharedString,
        quiet: bool,
    },
}

impl Inline {
    pub fn text(s: impl Into<SharedString>) -> Self {
        Inline::Text(s.into())
    }

    pub fn chip(icon: IconName, label: impl Into<SharedString>) -> Self {
        Inline::Chip {
            icon,
            label: label.into(),
            quiet: false,
        }
    }

    /// A chip in the subtle colour (a reference you can't open).
    pub fn quiet_chip(icon: IconName, label: impl Into<SharedString>) -> Self {
        Inline::Chip {
            icon,
            label: label.into(),
            quiet: true,
        }
    }
}

/// The chip's look, resolved from tokens.
#[derive(Clone, Debug)]
struct Look {
    face: SharedString,
    size: Pixels,
    weight: f32,
    h: Pixels,
    pad: Pixels,
    gap: Pixels,
    icon: Pixels,
    radius: Pixels,
    ring: Hsla,
    fg: Hsla,
    icon_fg: Hsla,
    quiet: Hsla,
    margin: Pixels,
}

/// An item of a unit: words, or chip `i` of the pieces.
#[derive(Clone, Debug)]
enum Item {
    Text(String),
    Chip(usize),
}

/// What can't break inside: items glued together, then the spaces after them.
#[derive(Clone, Debug, Default)]
struct Unit {
    items: Vec<Item>,
    spaces: String,
    /// A `\n` follows.
    hard: bool,
}

/// A laid-out line: (unit index, x) per unit, and its height.
#[derive(Clone, Debug)]
pub struct Line {
    units: Vec<(usize, Pixels)>,
    height: Pixels,
    /// How far the text sits under the line's top (a chip reaching above it pushes it down).
    text_dy: Pixels,
    width: Pixels,
}

#[derive(Default)]
struct Cache {
    /// The inherited text style, taken in `request_layout` (the measure pass runs without it).
    style: Option<TextStyle>,
    wrap: Option<Pixels>,
    lines: Vec<Line>,
}

/// Text with inline chips, wrapping as one run.
pub struct InlineText {
    pieces: Vec<Inline>,
    units: Vec<Unit>,
    look: Look,
    cache: Rc<RefCell<Cache>>,
}

fn units_of(pieces: &[Inline]) -> Vec<Unit> {
    let mut out = Vec::new();
    let mut cur = Unit::default();
    let flush = |cur: &mut Unit, out: &mut Vec<Unit>| {
        if !cur.items.is_empty() || !cur.spaces.is_empty() || cur.hard {
            out.push(std::mem::take(cur));
        }
    };
    for (i, p) in pieces.iter().enumerate() {
        match p {
            Inline::Text(s) => {
                for c in s.chars() {
                    if c == '\n' {
                        cur.hard = true;
                        flush(&mut cur, &mut out);
                    } else if c == ' ' {
                        cur.spaces.push(c);
                    } else {
                        if !cur.spaces.is_empty() {
                            flush(&mut cur, &mut out);
                        }
                        match cur.items.last_mut() {
                            Some(Item::Text(t)) => t.push(c),
                            _ => cur.items.push(Item::Text(c.to_string())),
                        }
                    }
                }
            }
            // A line may break before a chip (Chromium breaks around an atomic inline), never
            // between it and the text right after it.
            Inline::Chip { .. } => {
                flush(&mut cur, &mut out);
                cur.items.push(Item::Chip(i));
            }
        }
    }
    flush(&mut cur, &mut out);
    out
}

fn shape(text: &str, style: &TextStyle, window: &mut Window) -> ShapedLine {
    let font_size = style.font_size.to_pixels(window.rem_size());
    let run = style.to_run(text.len());
    window.text_system().shape_line(
        SharedString::from(text.to_string()),
        font_size,
        &[run],
        None,
    )
}

impl InlineText {
    pub fn new(pieces: Vec<Inline>, cx: &App) -> Self {
        let t = theme::tokens(cx);
        let stack = t.fonts(Token::FontDisplay).unwrap_or_default();
        let bundled = crate::fonts::FAMILIES;
        let face = stack
            .iter()
            .find(|f| bundled.contains(f))
            .unwrap_or(&bundled[0])
            .to_string();
        let look = Look {
            face: face.into(),
            size: px(t.px(Token::TextSm).unwrap_or_default()),
            weight: t.number(Token::FontWeightRegular).unwrap_or(400.),
            h: theme::px(cx, Token::CtrlHXs),
            pad: sp(1.5),
            gap: sp(1.),
            icon: px(IconSize::Sm.px(t)),
            radius: theme::px(cx, Token::RadiusMd),
            ring: theme::color(cx, Token::Hairline),
            fg: theme::color(cx, Token::Foreground),
            icon_fg: theme::color(cx, Token::MutedForeground),
            quiet: theme::color(cx, Token::SubtleForeground),
            margin: px(1.), // design-literal: mx-px
        };
        Self {
            units: units_of(&pieces),
            pieces,
            look,
            cache: Rc::default(),
        }
    }

    fn base(&self, window: &Window) -> TextStyle {
        self.cache
            .borrow()
            .style
            .clone()
            .unwrap_or_else(|| window.text_style())
    }

    fn chip_style(&self, window: &Window) -> TextStyle {
        let mut s = self.base(window);
        s.font_family = self.look.face.clone();
        s.font_size = self.look.size.into();
        s.font_weight = FontWeight(self.look.weight);
        s
    }

    fn chip_label(&self, i: usize, window: &mut Window) -> ShapedLine {
        let label = match &self.pieces[i] {
            Inline::Chip { label, .. } => label.to_string(),
            Inline::Text(_) => String::new(),
        };
        let style = self.chip_style(window);
        shape(&label, &style, window)
    }

    fn chip_width(&self, i: usize, window: &mut Window) -> Pixels {
        let l = &self.look;
        l.margin * 2. + l.pad * 2. + l.icon + l.gap + self.chip_label(i, window).width
    }

    /// A unit's ink width and its spaces' width.
    fn measure(&self, u: &Unit, window: &mut Window) -> (Pixels, Pixels) {
        let style = self.base(window);
        let mut w = Pixels::ZERO;
        for it in &u.items {
            w += match it {
                Item::Text(t) => shape(t, &style, window).width,
                Item::Chip(i) => self.chip_width(*i, window),
            };
        }
        // A space measured in its words (shaped alone it takes another face's advance).
        let s = if u.spaces.is_empty() {
            Pixels::ZERO
        } else {
            let lead = match u.items.last() {
                Some(Item::Text(t)) => t.clone(),
                _ => "a".to_string(),
            };
            let with = format!("{lead}{}", u.spaces);
            shape(&with, &style, window).width - shape(&lead, &style, window).width
        };
        (w, s)
    }

    fn layout(&self, wrap: Pixels, window: &mut Window) -> Vec<Line> {
        let style = self.base(window);
        let (lh, b) = self.metrics(&style, window);
        let cb = self.chip_baseline();
        let mut lines = Vec::new();
        let mut line = Line {
            units: Vec::new(),
            height: lh,
            text_dy: Pixels::ZERO,
            width: Pixels::ZERO,
        };
        let mut x = Pixels::ZERO;
        for (ix, u) in self.units.iter().enumerate() {
            let (ink, space) = self.measure(u, window);
            if !line.units.is_empty() && x + ink > wrap {
                lines.push(std::mem::replace(
                    &mut line,
                    Line {
                        units: Vec::new(),
                        height: lh,
                        text_dy: Pixels::ZERO,
                        width: Pixels::ZERO,
                    },
                ));
                x = Pixels::ZERO;
            }
            if u.items.iter().any(|i| matches!(i, Item::Chip(_))) {
                let above = (cb - b).max(Pixels::ZERO);
                let below = ((self.look.h - cb) - (lh - b)).max(Pixels::ZERO);
                line.text_dy = above;
                line.height = lh + above + below;
            }
            line.units.push((ix, x));
            line.width = line.width.max(x + ink);
            x += ink + space;
            if u.hard {
                lines.push(std::mem::replace(
                    &mut line,
                    Line {
                        units: Vec::new(),
                        height: lh,
                        text_dy: Pixels::ZERO,
                        width: Pixels::ZERO,
                    },
                ));
                x = Pixels::ZERO;
            }
        }
        if !line.units.is_empty() || lines.is_empty() {
            lines.push(line);
        }
        lines
    }

    /// The text's line height (Chromium's, floored to its 1/64 px unit) and where its baseline
    /// sits under the line's top (`text::blink_baseline`).
    fn metrics(&self, style: &TextStyle, window: &mut Window) -> (Pixels, Pixels) {
        // GPUI's own line height is rounded to a whole pixel; Chromium's is not.
        let lh = f32::from(
            style
                .line_height
                .to_pixels(style.font_size, window.rem_size()),
        );
        let lh = Pixels::from((lh * 64.).floor() / 64.);
        let x = shape("x", style, window);
        (lh, crate::text::blink_baseline(lh, x.ascent, x.descent))
    }

    /// Where a chip's baseline sits under its top: an inline-flex box whose first item is an icon
    /// (no baseline of its own) takes the icon's bottom edge, so the chip rises above the text.
    fn chip_baseline(&self) -> Pixels {
        (self.look.h + self.look.icon) / 2.
    }

    /// The whole run on one line: its width (trailing spaces left out).
    pub fn width(&self, window: &mut Window) -> Pixels {
        self.layout(Pixels::MAX, window)
            .iter()
            .map(|l| l.width)
            .fold(Pixels::ZERO, Pixels::max)
    }

    /// The lines at this width, each as its text with a chip as `[label]` (for tests).
    pub fn lines(&self, wrap: Pixels, window: &mut Window) -> Vec<String> {
        self.layout(wrap, window)
            .iter()
            .map(|l| {
                let mut s = String::new();
                for (ix, _) in &l.units {
                    let u = &self.units[*ix];
                    for it in &u.items {
                        match it {
                            Item::Text(t) => s.push_str(t),
                            Item::Chip(i) => {
                                if let Inline::Chip { label, .. } = &self.pieces[*i] {
                                    s.push_str(&format!("[{label}]"));
                                }
                            }
                        }
                    }
                    s.push_str(&u.spaces);
                }
                s.trim_end().to_string()
            })
            .collect()
    }

    fn lines_at(&self, wrap: Pixels, window: &mut Window) -> Vec<Line> {
        if self.cache.borrow().wrap != Some(wrap) {
            let lines = self.layout(wrap, window);
            let mut c = self.cache.borrow_mut();
            c.lines = lines;
            c.wrap = Some(wrap);
        }
        self.cache.borrow().lines.clone()
    }
}

impl Element for InlineText {
    type RequestLayoutState = ();
    type PrepaintState = Vec<Line>;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector_id: Option<&InspectorElementId>,
        window: &mut Window,
        _cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        {
            let mut c = self.cache.borrow_mut();
            let style = window.text_style();
            if c.style.as_ref() != Some(&style) {
                c.style = Some(style);
                c.wrap = None;
            }
        }
        let me = Rc::new(InlineText {
            pieces: self.pieces.clone(),
            units: self.units.clone(),
            look: self.look.clone(),
            cache: self.cache.clone(),
        });
        let style = Style {
            min_size: gpui_kit::Size {
                width: Pixels::ZERO.into(), // design-literal: min-w-0, it wraps instead
                height: gpui_kit::Length::Auto,
            },
            ..Style::default()
        };
        let layout = window.request_measured_layout(style, move |known, avail, window, _| {
            let wrap = known.width.unwrap_or(match avail.width {
                AvailableSpace::Definite(w) => w,
                AvailableSpace::MinContent => Pixels::ZERO,
                AvailableSpace::MaxContent => Pixels::MAX,
            });
            let lines = me.lines_at(wrap, window);
            let height = lines
                .iter()
                .map(|l| l.height)
                .fold(Pixels::ZERO, |a, b| a + b);
            let widest = lines
                .iter()
                .map(|l| l.width)
                .fold(Pixels::ZERO, Pixels::max);
            let width = known.width.unwrap_or(match avail.width {
                AvailableSpace::Definite(w) => w.min(widest.max(w)),
                _ => widest,
            });
            size(width, height)
        });
        (layout, ())
    }

    fn prepaint(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector_id: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _request_layout: &mut Self::RequestLayoutState,
        window: &mut Window,
        _cx: &mut App,
    ) -> Self::PrepaintState {
        self.lines_at(bounds.size.width, window)
    }

    fn paint(
        &mut self,
        _id: Option<&GlobalElementId>,
        _inspector_id: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _request_layout: &mut Self::RequestLayoutState,
        lines: &mut Self::PrepaintState,
        window: &mut Window,
        cx: &mut App,
    ) {
        let style = self.base(window);
        let chip_style = self.chip_style(window);
        let l = self.look.clone();
        let (lh, b) = self.metrics(&style, window);
        let chip_top = b - self.chip_baseline();
        let mut y = bounds.origin.y;
        for line in lines.iter() {
            for (ix, ux) in &line.units {
                let mut x = bounds.origin.x + *ux;
                for it in &self.units[*ix].items {
                    match it {
                        Item::Text(t) => {
                            let shaped = shape(t, &style, window);
                            // Chromium's baseline under the line's snapped top; GPUI paints it
                            // centred in the line.
                            let top = crate::text::line_top(
                                bounds.origin.y,
                                y - bounds.origin.y + line.text_dy,
                            );
                            let gpui = (lh - shaped.ascent - shaped.descent) / 2. + shaped.ascent;
                            shaped
                                .paint(
                                    point(x, top + b - gpui),
                                    lh,
                                    TextAlign::Left,
                                    None,
                                    window,
                                    cx,
                                )
                                .ok();
                            x += shaped.width;
                        }
                        Item::Chip(i) => {
                            let (icon, quiet) = match &self.pieces[*i] {
                                Inline::Chip { icon, quiet, .. } => (*icon, *quiet),
                                Inline::Text(_) => continue,
                            };
                            let mut lstyle = chip_style.clone();
                            lstyle.color = if quiet { l.quiet } else { l.fg };
                            let label = self.chip_label(*i, window);
                            let label = {
                                let text = label.text.clone();
                                let run = lstyle.to_run(text.len());
                                window.text_system().shape_line(text, l.size, &[run], None)
                            };
                            let w = l.pad * 2. + l.icon + l.gap + label.width;
                            let top = y + line.text_dy + chip_top;
                            let b = Bounds::new(point(x + l.margin, top), size(w, l.h));
                            window.paint_quad(quad(
                                b,
                                l.radius,
                                Background::from(gpui_kit::transparent_black()),
                                px(1.), // design-literal: ring-1
                                l.ring,
                                BorderStyle::Solid,
                            ));
                            let ib = Bounds::new(
                                point(b.origin.x + l.pad, top + (l.h - l.icon) / 2.),
                                size(l.icon, l.icon),
                            );
                            window
                                .paint_svg(
                                    ib,
                                    icon.path().into(),
                                    None,
                                    TransformationMatrix::unit(),
                                    if quiet { l.quiet } else { l.icon_fg },
                                    cx,
                                )
                                .ok();
                            label
                                .paint(
                                    point(ib.origin.x + l.icon + l.gap, top),
                                    l.h,
                                    TextAlign::Left,
                                    None,
                                    window,
                                    cx,
                                )
                                .ok();
                            x += w + l.margin * 2.;
                        }
                    }
                }
            }
            y += line.height;
        }
    }
}
