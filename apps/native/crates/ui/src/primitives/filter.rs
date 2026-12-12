//! The pure half of the filter bar (`filter-model.ts`): the condition shape, its normalising edits
//! and a generic matcher. Nothing here draws, so a module can filter rows and persist conditions without
//! drawing anything. Values are the caller's data; the model knows nothing about Tasks.

/// is / is not / is any of. "is any of" is never picked by hand: "is" becomes it at a second value
/// and turns back at one.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum FilterOperator {
    Is,
    IsNot,
    AnyOf,
}

impl FilterOperator {
    pub const ALL: [FilterOperator; 3] = [Self::Is, Self::IsNot, Self::AnyOf];

    pub fn label(self) -> &'static str {
        match self {
            Self::Is => "is",
            Self::IsNot => "is not",
            Self::AnyOf => "is any of",
        }
    }

    /// The stored word ("is", "is_not", "any_of").
    pub fn key(self) -> &'static str {
        match self {
            Self::Is => "is",
            Self::IsNot => "is_not",
            Self::AnyOf => "any_of",
        }
    }

    pub fn from_key(key: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|o| o.key() == key)
    }
}

/// One value a dimension offers.
#[derive(Clone, Debug, PartialEq)]
pub struct FilterOption {
    pub value: String,
    /// How it reads in pickers.
    pub label: String,
    /// How it reads once picked, when that differs ("You" for "Alex Rivera (you)").
    pub chip_label: Option<String>,
    /// More words type-to-jump matches.
    pub keywords: Vec<String>,
    /// A muted trailing count in pickers.
    pub count: Option<usize>,
}

impl FilterOption {
    pub fn new(value: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            value: value.into(),
            label: label.into(),
            chip_label: None,
            keywords: Vec::new(),
            count: None,
        }
    }

    pub fn chip_label(mut self, label: impl Into<String>) -> Self {
        self.chip_label = Some(label.into());
        self
    }

    pub fn keywords<S: Into<String>>(mut self, words: impl IntoIterator<Item = S>) -> Self {
        self.keywords = words.into_iter().map(Into::into).collect();
        self
    }

    pub fn count(mut self, n: usize) -> Self {
        self.count = Some(n);
        self
    }
}

/// One filterable dimension, from the module's registry.
#[derive(Clone, Debug, PartialEq)]
pub struct FilterDimension {
    pub id: String,
    pub label: String,
    pub options: Vec<FilterOption>,
    /// The operators offered; the first is the default. Empty means is / is not / any of.
    pub operators: Vec<FilterOperator>,
    /// Whether more than one value can be picked.
    pub multiple: bool,
}

impl FilterDimension {
    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            options: Vec::new(),
            operators: Vec::new(),
            multiple: true,
        }
    }

    pub fn options(mut self, options: Vec<FilterOption>) -> Self {
        self.options = options;
        self
    }

    pub fn operators(mut self, operators: Vec<FilterOperator>) -> Self {
        self.operators = operators;
        self
    }

    /// One value at most (a yes/no dimension).
    pub fn single(mut self) -> Self {
        self.multiple = false;
        self
    }

    fn allowed(&self) -> Vec<FilterOperator> {
        if self.operators.is_empty() {
            vec![
                FilterOperator::Is,
                FilterOperator::IsNot,
                FilterOperator::AnyOf,
            ]
        } else {
            self.operators.clone()
        }
    }
}

/// One active filter: plain data.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FilterCondition {
    pub dimension: String,
    pub operator: FilterOperator,
    pub values: Vec<String>,
}

impl FilterCondition {
    pub fn new(
        dimension: impl Into<String>,
        operator: FilterOperator,
        values: Vec<String>,
    ) -> Self {
        Self {
            dimension: dimension.into(),
            operator,
            values,
        }
    }
}

/// A condition as it comes back from storage, before it is checked.
#[derive(Clone, Debug, PartialEq)]
pub struct RawCondition {
    pub dimension: String,
    pub operator: String,
    pub values: Vec<String>,
}

impl RawCondition {
    pub fn new(dimension: &str, operator: &str, values: &[&str]) -> Self {
        Self {
            dimension: dimension.into(),
            operator: operator.into(),
            values: values.iter().map(|v| v.to_string()).collect(),
        }
    }
}

fn fit(op: FilterOperator, count: usize) -> FilterOperator {
    match op {
        FilterOperator::Is if count > 1 => FilterOperator::AnyOf,
        FilterOperator::AnyOf if count <= 1 => FilterOperator::Is,
        other => other,
    }
}

/// The operators that fit a value count: "is" for one and "is any of" for several are one choice.
pub fn operators_for(dimension: &FilterDimension, value_count: usize) -> Vec<FilterOperator> {
    let mut out = Vec::new();
    for op in dimension.allowed() {
        let fitted = fit(op, value_count);
        if !out.contains(&fitted) {
            out.push(fitted);
        }
    }
    out
}

/// Brings a condition back to a valid shape, or None when no values are left.
pub fn normalize_condition(
    condition: &FilterCondition,
    dimension: &FilterDimension,
) -> Option<FilterCondition> {
    let mut values: Vec<String> = Vec::new();
    for v in &condition.values {
        if !values.contains(v) {
            values.push(v.clone());
        }
    }
    if !dimension.multiple && values.len() > 1 {
        values = values.split_off(values.len() - 1);
    }
    if values.is_empty() {
        return None;
    }
    let offered = operators_for(dimension, values.len());
    let fitted = fit(condition.operator, values.len());
    let operator = if offered.contains(&fitted) {
        fitted
    } else {
        *offered.first()?
    };
    Some(FilterCondition::new(dimension.id.clone(), operator, values))
}

/// Swaps the condition at `index` for `next` (normalised), dropping it when it ends up empty.
pub fn replace_condition(
    conditions: &[FilterCondition],
    index: usize,
    next: Option<FilterCondition>,
    dimension: &FilterDimension,
) -> Vec<FilterCondition> {
    let mut out = conditions.to_vec();
    if index >= out.len() {
        return out;
    }
    match next.and_then(|n| normalize_condition(&n, dimension)) {
        Some(n) => out[index] = n,
        None => {
            out.remove(index);
        }
    }
    out
}

/// Adds or removes one value on a dimension's condition, creating it when there is none.
pub fn toggle_filter_value(
    conditions: &[FilterCondition],
    dimension: &FilterDimension,
    value: &str,
) -> Vec<FilterCondition> {
    let Some(index) = conditions.iter().position(|c| c.dimension == dimension.id) else {
        let first = dimension
            .allowed()
            .first()
            .copied()
            .unwrap_or(FilterOperator::Is);
        let created = normalize_condition(
            &FilterCondition::new(dimension.id.clone(), first, vec![value.into()]),
            dimension,
        );
        let mut out = conditions.to_vec();
        out.extend(created);
        return out;
    };
    let current = &conditions[index];
    let has = current.values.iter().any(|v| v == value);
    let values = if !dimension.multiple {
        if has {
            vec![]
        } else {
            vec![value.to_string()]
        }
    } else if has {
        current
            .values
            .iter()
            .filter(|v| *v != value)
            .cloned()
            .collect()
    } else {
        let mut v = current.values.clone();
        v.push(value.into());
        v
    };
    let next = FilterCondition {
        values,
        ..current.clone()
    };
    replace_condition(conditions, index, Some(next), dimension)
}

/// Reads conditions back from storage: only well-formed ones on a dimension still offered.
pub fn sanitize_conditions(
    raw: &[RawCondition],
    dimensions: &[FilterDimension],
) -> Vec<FilterCondition> {
    raw.iter()
        .filter_map(|r| {
            let dim = dimensions.iter().find(|d| d.id == r.dimension)?;
            let op = FilterOperator::from_key(&r.operator)?;
            normalize_condition(
                &FilterCondition::new(dim.id.clone(), op, r.values.clone()),
                dim,
            )
        })
        .collect()
}

/// Whether an item passes every condition (AND). `values_of` gives its values on a dimension.
pub fn matches_filters(
    conditions: &[FilterCondition],
    values_of: impl Fn(&str) -> Vec<String>,
) -> bool {
    conditions.iter().all(|c| {
        let own = values_of(&c.dimension);
        let shared = c.values.iter().any(|v| own.contains(v));
        if c.operator == FilterOperator::IsNot {
            !shared
        } else {
            shared
        }
    })
}

fn picked_label(dimension: &FilterDimension, value: &str) -> String {
    dimension
        .options
        .iter()
        .find(|o| o.value == value)
        .map(|o| o.chip_label.clone().unwrap_or_else(|| o.label.clone()))
        .unwrap_or_else(|| value.to_string())
}

/// The chip's value text: up to two labels, then "+N".
pub fn condition_value_text(condition: &FilterCondition, dimension: &FilterDimension) -> String {
    let labels: Vec<String> = condition
        .values
        .iter()
        .map(|v| picked_label(dimension, v))
        .collect();
    if labels.len() <= 2 {
        labels.join(", ")
    } else {
        format!("{} +{}", labels[..2].join(", "), labels.len() - 2)
    }
}

/// The whole condition as one sentence, for accessible names.
pub fn describe_condition(condition: &FilterCondition, dimension: &FilterDimension) -> String {
    let labels: Vec<String> = condition
        .values
        .iter()
        .map(|v| picked_label(dimension, v))
        .collect();
    format!(
        "{} {} {}",
        dimension.label,
        condition.operator.label(),
        labels.join(", ")
    )
}
