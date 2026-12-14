//! Text fields (NF-10): the three surfaces at both sizes, invalid and disabled, a number field
//! and a growing composer.

use moduo_ui::primitives::{
    FieldSize, FieldVariant, Label, NumberInput, NumberInputState, Overlays, TextField,
    TextFieldState,
};
use moduo_ui::rune::{col, El};
use moduo_ui::{theme, Token};

use crate::parts::{block, rail, stack};
use crate::Gallery;

const VARIANTS: [(&str, FieldVariant); 3] = [
    ("Filled", FieldVariant::Filled),
    ("Ghost", FieldVariant::Ghost),
    ("Bare", FieldVariant::Bare),
];
const SIZES: [(&str, FieldSize); 2] = [("md", FieldSize::Md), ("sm", FieldSize::Sm)];

pub struct State {
    /// One per variant × size, then invalid and disabled.
    pub grid: Vec<TextFieldState>,
    pub number: NumberInputState,
    pub composer: TextFieldState,
}

impl Default for State {
    fn default() -> Self {
        Self {
            grid: (0..VARIANTS.len() * SIZES.len() + 2)
                .map(|_| TextFieldState::new(""))
                .collect(),
            number: NumberInputState::new(Some(3)),
            composer: TextFieldState::new(""),
        }
    }
}

pub fn view(s: &Gallery, _: &mut Overlays) -> El {
    let f = &s.fields;
    let mut grid = stack().w(rail());
    let mut i = 0;
    for (name, variant) in VARIANTS {
        for (size_name, size) in SIZES {
            let at = i;
            grid = grid.child(
                TextField::new(
                    format!("field-{name}-{size_name}"),
                    &f.grid[at],
                    move |s: &mut Gallery| &mut s.fields.grid[at],
                )
                .variant(variant)
                .size(size)
                .placeholder(format!("{name} · {size_name}"))
                .build(),
            );
            i += 1;
        }
    }
    let invalid = i;
    grid = grid
        .child(
            TextField::new("field-invalid", &f.grid[invalid], move |s: &mut Gallery| {
                &mut s.fields.grid[invalid]
            })
            .invalid(true)
            .placeholder("Invalid")
            .build(),
        )
        .child(
            TextField::new(
                "field-disabled",
                &f.grid[invalid + 1],
                move |s: &mut Gallery| &mut s.fields.grid[invalid + 1],
            )
            .disabled(true)
            .placeholder("Disabled")
            .build(),
        );
    let number = col()
        .w(rail())
        .gap(theme::px(Token::PadYSm))
        .child(Label::new("Estimate").for_control("number").build())
        .child(
            NumberInput::new("number", &f.number, |s: &mut Gallery| &mut s.fields.number)
                .range(0, 10)
                .build(),
        );
    let composer = col().w(rail()).child(
        TextField::new("composer", &f.composer, |s: &mut Gallery| {
            &mut s.fields.composer
        })
        .multi_line(1, 4)
        .placeholder("Write a comment")
        .build(),
    );
    col()
        .child(block(
            "TextField (filled, ghost, bare × md, sm; invalid; disabled)",
            grid,
        ))
        .child(block("NumberInput (0–10, ↑ ↓)", number))
        .child(block(
            "Multi-line, grows to 4 rows (⌘Enter commits)",
            composer,
        ))
}
