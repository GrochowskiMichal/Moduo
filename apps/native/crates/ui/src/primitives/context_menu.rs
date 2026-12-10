//! The context menu (`context-menu.tsx`): a [`MenuModel`] at the pointer, opened by a right press
//! on its area. The model, the surface and the keys are `menu.rs`'s.

use std::rc::Rc;

use rune::{El, PointerPress, Tx};

use super::menu::{push_levels, MenuLens, MenuModel, MenuState, Place};
use super::popover::Overlays;
use crate::space::sp;

type Gate<S> = Rc<dyn Fn(&mut S, PointerPress) -> bool>;

/// A menu at the pointer, opened by a right press on its area.
pub struct ContextMenu<S> {
    id: String,
    area: El,
    model: MenuModel<S>,
    state: MenuState,
    lens: MenuLens<S>,
    grow: bool,
    fill: bool,
    gate: Option<Gate<S>>,
}

impl<S: 'static> ContextMenu<S> {
    /// `id` keys the area (`{id}-context`) and the menu (`{id}-menu`).
    pub fn new(
        id: impl Into<String>,
        area: El,
        model: MenuModel<S>,
        state: &MenuState,
        lens: MenuLens<S>,
    ) -> Self {
        Self {
            id: id.into(),
            area,
            model,
            state: state.clone(),
            lens,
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
    /// row, not the space between them). The point is in window coordinates.
    pub fn open_if(mut self, gate: impl Fn(&mut S, PointerPress) -> bool + 'static) -> Self {
        self.gate = Some(Rc::new(gate));
        self
    }

    /// Pushes the open menu into `overlays` and returns the area.
    pub fn build(self, overlays: &mut Overlays) -> El {
        let lens = self.lens;
        let gate = self.gate.clone();
        let mut area = rune::col()
            .key(format!("{}-context", self.id))
            .child(self.area.grow(1.0))
            .on_secondary_press(move |s: &mut S, p: PointerPress, _: &mut Tx| {
                if gate.as_ref().is_some_and(|g| !g(s, p)) {
                    return;
                }
                lens(s).open_at(p.x, p.y);
            });
        if self.fill {
            area = area.w_full().h_full();
        } else if self.grow {
            area = area.grow(1.0);
        }
        if let (true, Some((x, y))) = (self.state.is_open(), self.state.point()) {
            let point = format!("{}-point", self.id);
            // Radix's context menu sits 2 px off the pointer (`alignOffset`).
            overlays.push(
                rune::el()
                    .key(point.clone())
                    .absolute(x + sp(0.5), y)
                    .w(0.0)
                    .h(0.0)
                    .a11y_hidden(),
            );
            push_levels(
                &self.id,
                self.model,
                &self.state,
                lens,
                Place {
                    anchor: point,
                    side: rune::Side::Bottom,
                    align: rune::Align::Start,
                    gap: 0.0,
                    focus_return: false,
                },
                overlays,
            );
        }
        area
    }
}

/// A context menu over an area (the web app's `ContextMenu`).
pub fn context_menu<S: 'static>(
    id: impl Into<String>,
    area: El,
    model: MenuModel<S>,
    state: &MenuState,
    lens: MenuLens<S>,
) -> ContextMenu<S> {
    ContextMenu::new(id, area, model, state, lens)
}
