//! A number field (`NumberInput` in input.tsx): ↑ and ↓ step it inside its range, typing commits
//! a whole number on Enter or blur, text that is not a number reverts, and a typed number is
//! clamped. The arrows are Rune's spin-button keys (`on_step`): Left and Right stay with the
//! caret, Up and Down step (Page Up and Page Down by ten steps).

use std::rc::Rc;

use rune::{El, Tx};

use super::text_field::{field_access, FieldSize, FieldVariant, TextField, TextFieldState};

/// What a number field keeps between view passes: its text field and the committed number.
#[derive(Clone, Debug, Default)]
pub struct NumberInputState {
    pub field: TextFieldState,
    value: Option<i64>,
}

impl NumberInputState {
    pub fn new(value: Option<i64>) -> Self {
        Self {
            field: TextFieldState::new(value.map(|v| v.to_string()).unwrap_or_default()),
            value,
        }
    }

    /// The committed number (None when cleared).
    pub fn value(&self) -> Option<i64> {
        self.value
    }

    /// Puts a number in, clamped to `min..=max`: true when the value changed.
    pub fn put(&mut self, value: Option<i64>, min: i64, max: i64) -> bool {
        let value = value.map(|v| v.clamp(min, max));
        self.field
            .set_value(value.map(|v| v.to_string()).unwrap_or_default());
        let changed = value != self.value;
        self.value = value;
        changed
    }

    /// Takes committed text: empty clears, a number is clamped, anything else reverts. True when
    /// the value changed.
    pub fn commit_text(&mut self, text: &str, min: i64, max: i64) -> bool {
        let text = text.trim();
        if text.is_empty() {
            return self.put(None, min, max);
        }
        match text.parse::<i64>() {
            Ok(n) => self.put(Some(n), min, max),
            // Not a number: show the value it had.
            Err(_) => self.put(self.value, min, max),
        }
    }

    /// Steps by `by` from the value (from the bottom of the range, or 0, when empty).
    pub fn nudge(&mut self, by: i64, min: i64, max: i64) -> bool {
        let base = self.value.unwrap_or(min.max(0));
        self.put(Some(base.saturating_add(by)), min, max)
    }
}

type Lens<S> = Rc<dyn for<'a> Fn(&'a mut S) -> &'a mut NumberInputState>;
type OnCommit<S> = Rc<dyn Fn(&mut S, Option<i64>)>;

/// A number field.
pub struct NumberInput<'a, S> {
    key: String,
    state: &'a NumberInputState,
    lens: Lens<S>,
    min: i64,
    max: i64,
    step: i64,
    variant: FieldVariant,
    size: FieldSize,
    disabled: bool,
    placeholder: String,
    on_commit: Option<OnCommit<S>>,
}

impl<'a, S: 'static> NumberInput<'a, S> {
    pub fn new(
        key: impl Into<String>,
        state: &'a NumberInputState,
        lens: impl for<'b> Fn(&'b mut S) -> &'b mut NumberInputState + 'static,
    ) -> Self {
        Self {
            key: key.into(),
            state,
            lens: Rc::new(lens),
            min: i64::MIN,
            max: i64::MAX,
            step: 1,
            variant: FieldVariant::default(),
            size: FieldSize::default(),
            disabled: false,
            placeholder: String::new(),
            on_commit: None,
        }
    }

    pub fn range(mut self, min: i64, max: i64) -> Self {
        self.min = min;
        self.max = max;
        self
    }

    pub fn step(mut self, step: i64) -> Self {
        self.step = step;
        self
    }

    pub fn variant(mut self, variant: FieldVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn size(mut self, size: FieldSize) -> Self {
        self.size = size;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn placeholder(mut self, placeholder: impl Into<String>) -> Self {
        self.placeholder = placeholder.into();
        self
    }

    /// A whole number in range, or None when cleared: called when the value changes.
    pub fn on_commit(mut self, f: impl Fn(&mut S, Option<i64>) + 'static) -> Self {
        self.on_commit = Some(Rc::new(f));
        self
    }

    pub fn build(self) -> El {
        let (min, max, step) = (self.min, self.max, self.step);
        let lens = self.lens.clone();
        let field_lens = field_access(move |s: &mut S| &mut lens(s).field);

        let (lens, report) = (self.lens.clone(), self.on_commit.clone());
        let on_text = move |s: &mut S, text: &str| {
            let number = lens(s);
            if number.commit_text(text, min, max) {
                let value = number.value();
                if let Some(f) = &report {
                    f(s, value);
                }
            }
        };

        let (lens, report) = (self.lens.clone(), self.on_commit.clone());
        let steps = move |el: El| {
            el.on_step(move |s: &mut S, delta: i32, _: &mut Tx| {
                let number = lens(s);
                if number.nudge(step.saturating_mul(i64::from(delta)), min, max) {
                    let value = number.value();
                    if let Some(f) = &report {
                        f(s, value);
                    }
                }
            })
        };

        let mut field = TextField::new(self.key, &self.state.field, field_lens)
            .variant(self.variant)
            .size(self.size)
            .disabled(self.disabled)
            .placeholder(self.placeholder)
            .on_commit(on_text);
        if !self.disabled {
            field = field.input_hook(steps);
        }
        field.build()
    }
}
