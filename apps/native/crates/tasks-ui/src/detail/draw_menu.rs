//! The drawing's shared parts: [`Choices`] drawn as `moduo_ui`'s dropdown, the pane's one menu
//! state, the text boxes over the model's `TextEdit` drafts, and a property value's look.
//!
//! One menu at a time: each surface keeps one `MenuState` and which menu it belongs to. A
//! trigger arms itself (records that it is the one) on the press that opens it, before the
//! dropdown's own press toggles the state, and when it takes focus (Space and Return open it).

use std::rc::Rc;

use moduo_ui::icon::{icon_in, IconSize};
use moduo_ui::primitives::{
    dropdown, FieldSize, FieldVariant, MenuItem, MenuLens, MenuModel, MenuState, Overlays,
    StatusGlyph, StatusIcon,
};
use moduo_ui::rune::{self, edit_access, El, Key, KeyEvent, TextEdit, Tx};
use moduo_ui::text::{font, Family};
use moduo_ui::{sp, style, theme, Token};

use super::DetailMenu;
use crate::capture::field::EditField;
use crate::choices::{Choice, ChoiceKind, Choices};
use crate::facts::Glyph;
use crate::host::{on, TasksHost};
use crate::ui::TasksUi;

/// A status glyph as its icon.
pub(crate) fn glyph_of(g: Glyph) -> StatusGlyph {
    match g {
        Glyph::Backlog => StatusGlyph::Backlog,
        Glyph::Todo => StatusGlyph::Todo,
        Glyph::InProgress => StatusGlyph::InProgress,
        Glyph::Done => StatusGlyph::Done,
        Glyph::WontDo => StatusGlyph::WontDo,
    }
}

fn item<S: TasksHost>(c: Choice) -> MenuItem<S> {
    let mut m = match c.kind {
        ChoiceKind::Action => MenuItem::action(c.id, c.label),
        ChoiceKind::Checkbox(on) => MenuItem::checkbox(c.id, c.label, on),
        ChoiceKind::Radio(on) => MenuItem::radio(c.id, c.label, on),
        ChoiceKind::Label => return MenuItem::label(c.label),
        ChoiceKind::Separator => return MenuItem::separator(),
        ChoiceKind::Submenu(items) => {
            MenuItem::submenu(c.id, c.label, items.into_iter().map(item).collect())
        }
    };
    if let Some(i) = c.icon {
        m = m.icon(i);
    }
    if let Some(g) = c.glyph {
        m = m.leading(move || StatusIcon::new(glyph_of(g)).build());
    }
    if let Some(k) = c.shortcut {
        m = m.shortcut(k);
    }
    if c.destructive {
        m = m.destructive();
    }
    m = m.disabled(c.disabled);
    if c.keep_open {
        m = m.keep_open();
    }
    if c.after_close {
        m = m.after_close();
    }
    if let Some(p) = c.pick {
        m = m.on_select(on::<S>(move |t| p.run(t)));
    }
    m
}

/// A menu's rows as `moduo_ui`'s model; picking runs the row's [`crate::choices::Pick`] through
/// the host.
pub fn menu_model<S: TasksHost>(c: Choices) -> MenuModel<S> {
    let width = c.width_steps;
    let model = MenuModel::new(c.items.into_iter().map(item).collect());
    match width {
        Some(steps) => model.width(sp(steps)),
        None => model,
    }
}

/// `trigger` opening `choices` (an empty menu: the trigger alone). `open` says the surface's
/// one menu state is this menu's; `arm` records that it is, on the opening press or focus.
#[allow(clippy::too_many_arguments)]
pub(crate) fn choices_dropdown<S: TasksHost>(
    id: &str,
    trigger: El,
    choices: Choices,
    open: bool,
    state: &MenuState,
    lens: MenuLens<S>,
    arm: impl Fn(&mut TasksUi) + 'static,
    o: &mut Overlays,
) -> El {
    if choices.items.is_empty() {
        return trigger;
    }
    let arm = Rc::new(arm);
    let closed = MenuState::default();
    let (state, model) = if open {
        (state, menu_model::<S>(choices))
    } else {
        (&closed, MenuModel::new(Vec::new()))
    };
    let a = arm.clone();
    let trigger =
        trigger
            .focusable(true)
            .on_focus_change(move |s: &mut S, focused: bool, _: &mut Tx| {
                if focused && !lens(s).is_open() {
                    a(s.tasks());
                }
            });
    dropdown(format!("{id}-menu"), trigger, model, state, lens)
        .build(o)
        .on_any_press(move |s: &mut S, _, p, _: &mut Tx| {
            let inside = p.x >= 0.0 && p.y >= 0.0 && p.x <= p.w && p.y <= p.h;
            if inside && !lens(s).is_open() {
                arm(s.tasks());
            }
        })
}

/// The pane's menu state.
pub(crate) fn detail_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().detail.menu
}

/// `trigger` opening the pane's menu `which` (none: the trigger alone, a plain value).
pub(crate) fn detail_menu<S: TasksHost>(
    t: &TasksUi,
    which: Option<DetailMenu>,
    id: &str,
    trigger: El,
    o: &mut Overlays,
) -> El {
    let Some(which) = which else {
        return trigger;
    };
    let open = t.detail.open_menu.as_ref() == Some(&which);
    let choices = t.detail.menu(&which, &t.ctx);
    choices_dropdown::<S>(
        id,
        trigger,
        choices,
        open,
        &t.detail.menu,
        detail_lens::<S>,
        move |t| t.detail.open_menu = Some(which.clone()),
        o,
    )
}

/// A property's value (`PropertyValue`): a quiet control pulled out by its own padding, so its
/// text sits on the value column; its icon in front, a missing value muted.
pub(crate) fn value_pill(id: &str, label: &str, lead: Option<El>, shown: &str, empty: bool) -> El {
    let el = rune::row()
        .key(id.to_string())
        .label(label.to_string())
        .items_center()
        .gap(sp(2.))
        .min_h(theme::px(Token::CtrlHSm))
        .ml(-sp(1.5))
        .px(sp(1.5))
        .py(sp(0.5))
        .radius(theme::px(Token::RadiusMd))
        .min_w(0.0)
        .shrink()
        .children(lead)
        .child(
            rune::text(shown.to_string())
                .font(font(
                    Family::Sans,
                    Token::TextBase,
                    Token::FontWeightRegular,
                ))
                .color(theme::c(if empty {
                    Token::MutedForeground
                } else {
                    Token::Foreground
                }))
                .truncate(),
        );
    style::state_layer(el, style::Tone::Quiet, false)
}

/// A small muted icon in a value's lead slot.
pub(crate) fn lead_icon(id: &str, label: &str, name: moduo_ui::IconName) -> El {
    rune::row()
        .key(id.to_string())
        .label(label.to_string())
        .child(icon_in(name, IconSize::Sm, Token::MutedForeground))
}

/// A text box over a model's draft, drawn by capture's [`EditField`]: Return submits (in a box
/// that takes lines, Return sends as a chat composer does unless [`TextBox::newlines`] makes it
/// ⌘Return), Esc cancels, leaving the box blurs. Its key is the one the model focuses.
type Submit<S> = Option<Rc<dyn Fn(&mut S, &mut Tx)>>;
type Handler<S> = Option<Rc<dyn Fn(&mut S)>>;

pub(crate) struct TextBox<S> {
    key: String,
    placeholder: String,
    lines: Option<(usize, usize)>,
    newlines: bool,
    submit: Submit<S>,
    cancel: Handler<S>,
    blur: Handler<S>,
    size: Token,
    flush: bool,
    field: FieldSize,
}

impl<S: TasksHost> TextBox<S> {
    pub(crate) fn new(key: &str) -> Self {
        Self {
            key: key.to_string(),
            placeholder: String::new(),
            lines: None,
            newlines: false,
            submit: None,
            cancel: None,
            blur: None,
            size: Token::TextBase,
            flush: false,
            field: FieldSize::Md,
        }
    }

    pub(crate) fn placeholder(mut self, p: &str) -> Self {
        self.placeholder = p.to_string();
        self
    }

    pub(crate) fn lines(mut self, min: usize, max: usize) -> Self {
        self.lines = Some((min, max));
        self
    }

    /// Return inserts a line and ⌘Return submits (the description's editor).
    pub(crate) fn newlines(mut self) -> Self {
        self.newlines = true;
        self
    }

    /// The field's rung (the tag field sits on the sm one, as the row it is in).
    pub(crate) fn field_size(mut self, field: FieldSize) -> Self {
        self.field = field;
        self
    }

    /// No inset on a multi-line box (the comment box's bare textarea).
    pub(crate) fn flush(mut self) -> Self {
        self.flush = true;
        self
    }

    pub(crate) fn text_size(mut self, size: Token) -> Self {
        self.size = size;
        self
    }

    /// Return: runs on the Tasks state, flushed, focus applied.
    pub(crate) fn on_submit(mut self, f: impl Fn(&mut TasksUi) + 'static) -> Self {
        self.submit = Some(Rc::new(crate::host::on_tx::<S>(f)));
        self
    }

    pub(crate) fn on_cancel(mut self, f: impl Fn(&mut TasksUi) + 'static) -> Self {
        self.cancel = Some(Rc::new(on::<S>(f)));
        self
    }

    pub(crate) fn on_blur(mut self, f: impl Fn(&mut TasksUi) + 'static) -> Self {
        self.blur = Some(Rc::new(on::<S>(f)));
        self
    }

    /// The editor over `edit`, reached by `lens`, in its box: `bare` without a border (it
    /// stands inside a box of its own).
    pub(crate) fn build(
        self,
        edit: &TextEdit,
        lens: impl for<'a> Fn(&'a mut S) -> &'a mut TextEdit + 'static,
        bare: bool,
    ) -> El {
        let blur = self.blur.clone();
        let el = if self.newlines {
            self.newline_box(edit, lens, bare)
        } else {
            let mut f = EditField::new(self.key.clone(), edit, lens)
                .variant(if bare {
                    FieldVariant::Bare
                } else {
                    FieldVariant::Filled
                })
                .size(self.field)
                .flush(self.flush)
                .focus_ring(!bare)
                .placeholder(self.placeholder.clone())
                .text_size(self.size);
            if let Some((min, max)) = self.lines {
                f = f.multi_line(min, max);
            }
            if let Some(g) = self.submit {
                f = f.on_submit(move |s: &mut S, tx: &mut Tx| g(s, tx));
            }
            if let Some(g) = self.cancel {
                f = f.on_cancel(move |s: &mut S, _: &mut Tx| g(s));
            }
            f.build()
        };
        match blur {
            Some(f) => el.on_focus_within_change(move |s: &mut S, within, _: &mut Tx| {
                if !within {
                    f(s);
                }
            }),
            None => el,
        }
    }

    /// The description's box: `EditField` can't make Return insert a line, so this one draws
    /// Rune's editor itself, in the same Filled shell.
    fn newline_box(
        self,
        edit: &TextEdit,
        lens: impl for<'a> Fn(&'a mut S) -> &'a mut TextEdit + 'static,
        bare: bool,
    ) -> El {
        let fg = theme::c(Token::Foreground);
        let mut input = rune::text_input(
            edit,
            font(Family::Sans, self.size, Token::FontWeightRegular),
        )
        .key(self.key.clone())
        .color(fg)
        .placeholder(self.placeholder.clone(), theme::c(Token::MutedForeground))
        .caret(theme::caret(fg), theme::c(Token::TextSelection))
        .grow(1.0)
        .shrink()
        .min_w(0.0)
        .on_edit(edit_access(lens))
        .return_inserts_newline(true);
        if !self.placeholder.is_empty() {
            input = input.label(self.placeholder.clone());
        }
        if let Some(f) = self.submit {
            input = input.on_submit(move |s: &mut S, tx: &mut Tx| f(s, tx));
        }
        if let Some(f) = self.cancel {
            input = input.on_input_key(move |s: &mut S, ev: &KeyEvent, _: &mut Tx| {
                if ev.key != Key::Escape || ev.mods != Default::default() {
                    return false;
                }
                f(s);
                true
            });
        }
        let (min, max) = self.lines.unwrap_or((1, 1));
        let input = rune::auto_grow(input, min, max);
        let mut shell = rune::row()
            .key(format!("{}-shell", self.key))
            .w_full()
            .min_w(0.0)
            .items_center()
            .radius(theme::px(Token::RadiusMd));
        if !bare {
            shell = shell
                .px(sp(2.5))
                .py(sp(2.))
                .border(1.0, theme::c(Token::Border))
                .fill(theme::c(Token::Input));
        }
        shell.child(input)
    }
}
