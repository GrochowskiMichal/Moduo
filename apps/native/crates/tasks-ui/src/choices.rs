//! Menus as data. In GPUI a picker built a `MenuModel` whose items carried closures over
//! `Window`/`App`; here a picker builds [`Choices`]: rows with what picking each one does as data
//! ([`Pick`]), so a test reads a menu's labels and what each row sends without drawing it. The
//! drawing agents map `Choices` onto `moduo_ui::primitives::Menu` and, on select, call
//! [`Pick::run`] through the host (`on::<S>(move |t| pick.run(t))`).

use std::fmt;
use std::rc::Rc;

use moduo_ui::IconName;

use crate::edit::TaskEdit;
use crate::facts::Glyph;
use crate::intent::TasksIntent;
use crate::ui::TasksUi;

/// What picking a row does.
// A menu row is built once per open; the intent's size costs nothing worth a box.
#[allow(clippy::large_enum_variant)]
#[derive(Clone)]
pub enum Pick {
    /// Leaves the views: pushed onto the outbox (a write, a dialog the app opens).
    Out(TasksIntent),
    /// Changes the views' own state (start a rename, open a picker, fold a group).
    Ui(Rc<dyn Fn(&mut TasksUi)>),
}

impl Pick {
    /// A property change on one task.
    pub fn edit(edit: TaskEdit) -> Self {
        Pick::Out(TasksIntent::Edit(edit))
    }

    pub fn ui(f: impl Fn(&mut TasksUi) + 'static) -> Self {
        Pick::Ui(Rc::new(f))
    }

    /// Runs the pick on the Tasks state (the caller flushes, as every handler does).
    pub fn run(&self, t: &mut TasksUi) {
        match self {
            Pick::Out(intent) => t.out.push(intent.clone()),
            Pick::Ui(f) => f(t),
        }
    }

    /// The intent, when the pick is one (tests).
    pub fn intent(&self) -> Option<&TasksIntent> {
        match self {
            Pick::Out(i) => Some(i),
            Pick::Ui(_) => None,
        }
    }
}

impl fmt::Debug for Pick {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Pick::Out(i) => f.debug_tuple("Out").field(i).finish(),
            Pick::Ui(_) => f.write_str("Ui(..)"),
        }
    }
}

/// A row's kind (`MenuItem`'s).
#[derive(Clone, Debug)]
pub enum ChoiceKind {
    Action,
    Checkbox(bool),
    Radio(bool),
    Label,
    Separator,
    Submenu(Vec<Choice>),
}

/// One menu row.
#[derive(Clone, Debug)]
pub struct Choice {
    pub id: String,
    pub label: String,
    pub kind: ChoiceKind,
    pub icon: Option<IconName>,
    /// A status glyph drawn before the label (the status picker).
    pub glyph: Option<Glyph>,
    pub shortcut: Option<String>,
    pub destructive: bool,
    pub disabled: bool,
    /// Picking leaves the menu open (a checkbox list).
    pub keep_open: bool,
    /// Runs only once the menu has closed (it opens a focus-taking surface).
    pub after_close: bool,
    pub pick: Option<Pick>,
}

impl Choice {
    fn new(id: impl Into<String>, label: impl Into<String>, kind: ChoiceKind) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            kind,
            icon: None,
            glyph: None,
            shortcut: None,
            destructive: false,
            disabled: false,
            keep_open: false,
            after_close: false,
            pick: None,
        }
    }

    pub fn action(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self::new(id, label, ChoiceKind::Action)
    }

    pub fn checkbox(id: impl Into<String>, label: impl Into<String>, on: bool) -> Self {
        Self::new(id, label, ChoiceKind::Checkbox(on))
    }

    pub fn radio(id: impl Into<String>, label: impl Into<String>, on: bool) -> Self {
        Self::new(id, label, ChoiceKind::Radio(on))
    }

    pub fn label(text: impl Into<String>) -> Self {
        Self::new("", text, ChoiceKind::Label)
    }

    pub fn separator() -> Self {
        Self::new("", "", ChoiceKind::Separator)
    }

    pub fn submenu(id: impl Into<String>, label: impl Into<String>, items: Vec<Choice>) -> Self {
        Self::new(id, label, ChoiceKind::Submenu(items))
    }

    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    pub fn glyph(mut self, glyph: Glyph) -> Self {
        self.glyph = Some(glyph);
        self
    }

    pub fn shortcut(mut self, keys: impl Into<String>) -> Self {
        self.shortcut = Some(keys.into());
        self
    }

    pub fn destructive(mut self) -> Self {
        self.destructive = true;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn keep_open(mut self) -> Self {
        self.keep_open = true;
        self
    }

    pub fn after_close(mut self) -> Self {
        self.after_close = true;
        self
    }

    pub fn on_pick(mut self, pick: Pick) -> Self {
        self.pick = Some(pick);
        self
    }

    /// Shorthand: picking sends this task edit.
    pub fn edit(self, edit: TaskEdit) -> Self {
        self.on_pick(Pick::edit(edit))
    }

    /// Shorthand: picking sends this intent.
    pub fn out(self, intent: TasksIntent) -> Self {
        self.on_pick(Pick::Out(intent))
    }

    /// Shorthand: picking changes the views' state.
    pub fn ui(self, f: impl Fn(&mut TasksUi) + 'static) -> Self {
        self.on_pick(Pick::ui(f))
    }
}

/// A whole menu (`MenuModel`).
#[derive(Clone, Debug, Default)]
pub struct Choices {
    pub items: Vec<Choice>,
    /// Drawn as a select's list (the check on the right, the chosen row highlighted on open).
    pub select: bool,
    /// A fixed first-level width, in 4px steps (`w-48` is 48); None: as wide as its rows.
    pub width_steps: Option<f32>,
}

impl Choices {
    pub fn new(items: Vec<Choice>) -> Self {
        Self {
            items,
            select: false,
            width_steps: None,
        }
    }

    pub fn width_steps(mut self, steps: f32) -> Self {
        self.width_steps = Some(steps);
        self
    }

    pub fn select_list(mut self) -> Self {
        self.select = true;
        self
    }

    /// The rows, to nest one menu inside another.
    pub fn into_items(self) -> Vec<Choice> {
        self.items
    }

    /// The labels of the actionable rows, in order (tests).
    pub fn labels(&self) -> Vec<&str> {
        self.items
            .iter()
            .filter(|c| !matches!(c.kind, ChoiceKind::Separator | ChoiceKind::Label))
            .map(|c| c.label.as_str())
            .collect()
    }

    /// The row with this id, searching submenus too.
    pub fn find(&self, id: &str) -> Option<&Choice> {
        fn walk<'a>(items: &'a [Choice], id: &str) -> Option<&'a Choice> {
            items.iter().find_map(|c| {
                if c.id == id {
                    return Some(c);
                }
                match &c.kind {
                    ChoiceKind::Submenu(sub) => walk(sub, id),
                    _ => None,
                }
            })
        }
        walk(&self.items, id)
    }
}
