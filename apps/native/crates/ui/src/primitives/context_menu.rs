//! The context menu (`context-menu.tsx`): a `MenuModel` at the pointer, opened by a right press on
//! its area. The model, the surface and the keys are `menu.rs`'s.

use std::rc::Rc;

use gpui_kit::{
    div, prelude::*, AnyElement, App, ElementId, MouseButton, MouseDownEvent, SharedString, Window,
};

use super::{open, root, use_state, Build, MenuModel, Place};

type Gate = Rc<dyn Fn(&mut Window, &mut App) -> bool>;

/// A menu at the pointer, opened by a right press on its area.
#[derive(IntoElement)]
pub struct ContextMenu {
    id: SharedString,
    area: AnyElement,
    build: Build,
    grow: bool,
    fill: bool,
    gate: Option<Gate>,
}

impl ContextMenu {
    pub fn new(
        id: impl Into<SharedString>,
        area: impl IntoElement,
        model: impl Fn(&mut Window, &mut App) -> MenuModel + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            area: area.into_any_element(),
            build: Rc::new(model),
            grow: true,
            fill: false,
            gate: None,
        }
    }

    /// Off: the area keeps its own size instead of filling the space (a row in a list).
    pub fn grow(mut self, grow: bool) -> Self {
        self.grow = grow;
        self
    }

    /// The area fills its container's box (one menu over a whole list, its rows inside).
    pub fn fill(mut self) -> Self {
        self.fill = true;
        self
    }

    /// A right press opens the menu only when this says yes (one menu for many rows opens over a
    /// row, not the space between them); a press it refuses goes on to the elements below.
    pub fn open_if(mut self, gate: impl Fn(&mut Window, &mut App) -> bool + 'static) -> Self {
        self.gate = Some(Rc::new(gate));
        self
    }
}

impl RenderOnce for ContextMenu {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let el_id = ElementId::Name(format!("{}-context", self.id).into());
        let state = use_state(&el_id, window, cx);
        let opener = state.clone();
        let gate = self.gate.clone();
        let wrapper = div()
            .id(el_id)
            .relative()
            .flex()
            .flex_col()
            .when(self.grow && !self.fill, |el| el.flex_1())
            .when(self.fill, |el| el.size_full())
            .child(self.area)
            .on_mouse_down(MouseButton::Right, move |e: &MouseDownEvent, window, cx| {
                if gate.as_ref().is_some_and(|g| !g(window, cx)) {
                    return;
                }
                cx.stop_propagation();
                open(&opener, Place::At(e.position), window, cx);
            });
        if !state.read(cx).open {
            return wrapper;
        }
        let menu = root(&self.id, &state, &self.build, window, cx);
        wrapper.child(menu)
    }
}

/// A context menu over an area (the web app's `ContextMenu`).
pub fn context_menu(
    id: impl Into<SharedString>,
    area: impl IntoElement,
    model: impl Fn(&mut Window, &mut App) -> MenuModel + 'static,
) -> ContextMenu {
    ContextMenu::new(id, area, model)
}
