//! Toolbar, SegmentedControl, Select (NF-13): every size, variant and state.

use moduo_ui::primitives::menu::MenuLens;
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, Eyebrow, FieldVariant, IconButton, IconButtonSize,
    MenuState, Overlays, Roving, RovingState, SegmentedControl, SegmentedSize, Select, SelectSize,
    Toolbar, ToolbarGap, ToolbarGroup, ToolbarPrimary, ToolbarSeparator, ToolbarSpacer,
};
use moduo_ui::rune::{col, row, El};
use moduo_ui::{text, theme, IconName, TextRole, Token};

use crate::parts::{block, muted, rail, stack};
use crate::Gallery;

/// Selects on the page: the toolbar's, sizes × variants, empty, disabled, full width.
const SELECTS: usize = 8;

type RovingLens = fn(&mut Gallery) -> &mut RovingState;

const GAP_LENS: [RovingLens; 4] = [
    |s| &mut s.toolbar.gaps[0],
    |s| &mut s.toolbar.gaps[1],
    |s| &mut s.toolbar.gaps[2],
    |s| &mut s.toolbar.gaps[3],
];

const SELECT_LENS: [MenuLens<Gallery>; SELECTS] = [
    |s| &mut s.toolbar.selects[0],
    |s| &mut s.toolbar.selects[1],
    |s| &mut s.toolbar.selects[2],
    |s| &mut s.toolbar.selects[3],
    |s| &mut s.toolbar.selects[4],
    |s| &mut s.toolbar.selects[5],
    |s| &mut s.toolbar.selects[6],
    |s| &mut s.toolbar.selects[7],
];

pub struct State {
    pub view: String,
    pub rail: String,
    pub sort: String,
    pub status: String,
    pub roving: RovingState,
    pub gaps: [RovingState; 4],
    pub selects: [MenuState; SELECTS],
}

impl Default for State {
    fn default() -> Self {
        Self {
            view: "list".into(),
            rail: "plan".into(),
            sort: "manual".into(),
            status: String::new(),
            roving: RovingState::default(),
            gaps: Default::default(),
            selects: Default::default(),
        }
    }
}

/// The toolbar's sort select, open.
pub fn scene_select(s: &mut Gallery) {
    s.show("toolbar");
    s.toolbar.selects[0].open();
}

fn views(id: &str, value: &str, size: SegmentedSize) -> SegmentedControl {
    SegmentedControl::new(id, value)
        .size(size)
        .item("list", "List")
        .item("board", "Board")
        .item("cal", "Calendar")
        .on_change(|s: &mut Gallery, v| s.toolbar.view = v.to_string())
}

fn sorts(s: &Gallery, i: usize) -> Select<Gallery> {
    Select::new(
        format!("g-sel-{i}"),
        s.toolbar.sort.clone(),
        &s.toolbar.selects[i],
        SELECT_LENS[i],
    )
    .option("manual", "Manual")
    .option("due", "Due date")
    .option("priority", "Priority")
    .option("created", "Created")
    .on_change(|s: &mut Gallery, v| s.toolbar.sort = v.to_string())
}

fn header(s: &Gallery, overlays: &mut Overlays) -> El {
    let t = &s.toolbar;
    let r = Roving::new(&t.roving, |s: &mut Gallery| &mut s.toolbar.roving);
    let ghost = |key: &str, label: &str, icon: IconName| {
        Button::new(label)
            .key(key)
            .leading(icon)
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
    };
    let title = row()
        .center_y()
        .gap(theme::px(Token::PanelGap))
        .child(text::role_text(TextRole::Chrome, "Inbox"))
        .child(muted("12"));
    let group = ToolbarGroup::new()
        .child(title)
        .child(
            r.item(
                "g-tb-search",
                IconButton::new(IconName::Search, "Search")
                    .key("g-tb-search")
                    .size(IconButtonSize::Sm)
                    .hint("⌘K")
                    .build(),
            ),
        )
        .child(r.item(
            "g-tb-filter",
            ghost("g-tb-filter", "Filter", IconName::ListFilter).build(),
        ))
        .child(
            r.item(
                "g-tb-no-date",
                // A quiet count after the label, at the tighter padding (Timeline's No date).
                ghost("g-tb-no-date", "No date", IconName::CalendarOff)
                    .count("· 3")
                    .compact(true)
                    .build(),
            ),
        )
        .child(r.item(
            "g-tb-display",
            ghost("g-tb-display", "Display", IconName::SlidersHorizontal).build(),
        ))
        .child(ToolbarSeparator::new("g-tb-sep").build())
        .child(
            views("g-tb-view", &t.view, SegmentedSize::Sm)
                .roving(&r)
                .build(),
        )
        .child(r.item("g-sel-0", sorts(s, 0).size(SelectSize::Sm).build(overlays)))
        .build();
    Toolbar::new("g-tb")
        .child(group)
        .child(ToolbarSpacer::new().build())
        .child(
            ToolbarPrimary::new()
                .child(
                    r.item(
                        "g-tb-new",
                        Button::new("New")
                            .key("g-tb-new")
                            .leading(IconName::Plus)
                            .size(ButtonSize::Sm)
                            .build(),
                    ),
                )
                .build(),
        )
        .build()
}

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    let t = &s.toolbar;
    let mut gaps = stack().items_start();
    for (i, gap) in ToolbarGap::ALL.iter().enumerate() {
        let r = Roving::new(&t.gaps[i], GAP_LENS[i]);
        let prev = format!("g-gap-{i}-prev");
        let next = format!("g-gap-{i}-next");
        gaps = gaps.child(
            Toolbar::new(format!("g-gap-{i}"))
                .gap(*gap)
                .child(
                    r.item(
                        &prev,
                        IconButton::new(IconName::ChevronLeft, "Previous")
                            .key(prev.clone())
                            .size(IconButtonSize::Sm)
                            .build(),
                    ),
                )
                .child(
                    r.item(
                        &next,
                        IconButton::new(IconName::ChevronRight, "Next")
                            .key(next.clone())
                            .size(IconButtonSize::Sm)
                            .build(),
                    ),
                )
                .child(Eyebrow::new(["tight", "snug", "default", "row"][i]).build())
                .build(),
        );
    }

    let mut seg_sizes = stack().items_start();
    for (i, size) in SegmentedSize::ALL.iter().enumerate() {
        seg_sizes =
            seg_sizes.child(views(["g-seg-xs", "g-seg-sm", "g-seg-md"][i], &t.view, *size).build());
    }
    let seg_more = stack()
        .items_start()
        .child(
            SegmentedControl::new("g-seg-icons", t.view.clone())
                .icon_only(true)
                .icon_item("list", IconName::List, "List")
                .icon_item("board", IconName::Columns3, "Board")
                .icon_item("cal", IconName::Calendar, "Calendar")
                .on_change(|s: &mut Gallery, v| s.toolbar.view = v.to_string())
                .build(),
        )
        .child(
            col().w(rail()).child(
                SegmentedControl::new("g-seg-full", t.rail.clone())
                    .full_width(true)
                    .item("plan", "Plan")
                    .item("queue", "Queue")
                    .on_change(|s: &mut Gallery, v| s.toolbar.rail = v.to_string())
                    .build(),
            ),
        )
        .child(
            SegmentedControl::new("g-seg-lock", t.view.clone())
                .item("list", "List")
                .item("board", "Board")
                .item_disabled(true)
                .item("cal", "Calendar")
                .on_change(|s: &mut Gallery, v| s.toolbar.view = v.to_string())
                .build(),
        )
        .child(
            views("g-seg-off", &t.view, SegmentedSize::Default)
                .disabled(true)
                .build(),
        );

    let mut selects = stack().items_start();
    let mut i = 1;
    for size in SelectSize::ALL {
        for variant in [FieldVariant::Filled, FieldVariant::Ghost] {
            selects = selects.child(sorts(s, i).size(size).variant(variant).build(overlays));
            i += 1;
        }
    }
    let empty = Select::new(
        "g-sel-empty",
        t.status.clone(),
        &t.selects[5],
        SELECT_LENS[5],
    )
    .placeholder("Pick a status")
    .option("todo", "To do")
    .option("done", "Done")
    .on_change(|s: &mut Gallery, v| s.toolbar.status = v.to_string())
    .build(overlays);
    selects = selects
        .child(empty)
        .child(sorts(s, 6).disabled(true).build(overlays))
        .child(
            col()
                .w(rail())
                .child(sorts(s, 7).full_width().build(overlays)),
        );

    col()
        .child(block(
            "Toolbar (one Tab stop; ← → Home End inside)",
            header(s, overlays),
        ))
        .child(block("Toolbar gaps", gaps))
        .child(block(
            "SegmentedControl sizes (xs only in section headers)",
            seg_sizes,
        ))
        .child(block(
            "SegmentedControl: icon-only, full width, a locked segment, disabled",
            seg_more,
        ))
        .child(block(
            "Select: sizes × filled/ghost, placeholder, disabled, full width",
            selects,
        ))
}
