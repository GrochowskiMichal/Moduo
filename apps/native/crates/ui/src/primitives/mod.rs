//! Moduo's primitives, one per role, each the native twin of a React primitive in
//! `apps/app/src/components/ui`. Features draw with these, never with the component library.

mod avatar;
mod badge;
mod breadcrumb;
mod button;
mod calendar;
mod checkbox;
mod chip;
mod collection_header;
mod command;
mod complete_toggle;
mod date_field;
mod detail_title;
mod display_menu;
mod empty_state;
mod eyebrow;
mod feed;
pub mod filter;
mod filter_bar;
mod filter_menu;
mod icon_button;
pub mod inline_text;
mod item_card;
mod kbd;
mod label;
mod list;
mod menu;
mod meta_count;
mod modal;
mod nav_row;
mod nav_section;
mod number_input;
mod pane_scroll;
mod panels;
mod popover;
mod pressable;
mod progress;
mod radio_group;
mod roving;
mod row_cells;
mod segmented;
mod select;
mod separator;
mod sidebar_footer;
mod skeleton;
mod switch;
mod tag_chip;
mod task_glyphs;
mod text_field;
mod toast;
mod toolbar;
mod tooltip;
mod virtual_stack;

/// Registers what the primitives host in every window (the modal layer).
pub(crate) fn init(cx: &mut gpui_kit::App) {
    modal::init(cx);
    toast::init(cx);
}

pub use crate::dates::parse_time;
pub use avatar::{
    avatar_hue, initials_of, label_fill, team_letters_of, AppAvatar, AppKind, AvatarGroup,
    AvatarHue, AvatarSize, PersonAvatar, Presence, PresenceBadge, TeamMark,
};
pub use badge::{Badge, BadgeVariant};
pub use breadcrumb::{Breadcrumb, Crumb};
pub use button::{Button, ButtonSize, ButtonVariant};
pub use calendar::{device_today, Calendar, CalendarState};
pub use checkbox::Checkbox;
pub use chip::{chip_surface, Chip, ChipShape, ChipSize, PickerPill};
pub use collection_header::CollectionHeader;
pub use command::{command_score, open_command, Command, CommandEntry, CommandEvent};
pub use complete_toggle::CompleteToggle;
pub use date_field::{DateField, DateFieldEvent, DateFieldVariant};
pub use detail_title::{DetailTitle, DetailTitleSize};
pub use display_menu::{display_compact_below, DisplayMenu, DisplayRow};
pub use empty_state::{EmptySize, EmptyState};
pub use eyebrow::{Eyebrow, EyebrowTone};
pub use feed::{ComposerVariant, FeedCard, FeedComposer, FeedEvent, FeedItem};
pub use filter_bar::{FilterBar, FilterButton};
pub use filter_menu::{FilterMenu, FilterMenuDimension, FilterMenuOption};
pub use icon_button::{IconButton, IconButtonSize};
pub use item_card::ItemCard;
pub use kbd::{Kbd, KbdTone};
pub use label::Label;
pub use list::{
    chevron_turn, row_surface, DragOverlaySurface, GroupHeader, InsertionEdge, InsertionLine,
    NestPreview, PropertyAlign, PropertyRow, Row, RowSurface, SortedNote, DRAG_SOURCE_OPACITY,
};
pub use menu::{
    context_menu, dropdown, ContextMenu, DropdownMenu, MenuItem, MenuModel, MenuState,
    TYPEAHEAD_RESET,
};
pub use meta_count::MetaCount;
pub use modal::{
    dialog_heading, open_alert, open_dialog, open_sheet, sheet_entrance, AlertDialog, Dialog,
    ModalHandle, ModalLayer, Sheet, SheetEntrance, SheetSide,
};
pub use nav_row::{nav_row_fill, NavRow, NavRowDot, NavRowState, RenameHandle};
pub use nav_section::NavSectionHeader;
pub use number_input::{NumberEvent, NumberInput};
pub use pane_scroll::{scroll_gutter, PaneScroll, PaneScrollState};
pub use panels::{Panel, PanelGroup, PanelGroupState};
pub use popover::{dismiss_popover, Align, Popover, Side};
pub use pressable::OnPress;
pub use progress::{Progress, ProgressSize};
pub use radio_group::RadioGroup;
pub use roving::{Roving, Step};
pub use row_cells::row_cell_width;
pub use segmented::{SegmentedControl, SegmentedSize};
pub use select::{Select, SelectSize};
pub use separator::Separator;
pub use sidebar_footer::{SidebarFooter, SidebarFooterItem};
pub use skeleton::Skeleton;
pub use switch::{Switch, SwitchSize};
pub use tag_chip::{TagAddButton, TagChip, TagChipList, TagChipSize, TagDot, TagFace};
pub use task_glyphs::{
    AssigneeAvatar, AssigneeSize, EnergyIcon, PriorityIcon, StatusGlyph, StatusIcon,
};
pub use text_field::{edit, FieldSize, FieldVariant, TextField, TextFieldEvent};
pub use toast::{
    toast, undo_toast, Toast, ToastId, ToastKind, ToastLayer, ToastState, TOAST_DURATION,
    UNDO_TOAST_DURATION,
};
pub use toolbar::{
    Toolbar, ToolbarGap, ToolbarGroup, ToolbarPrimary, ToolbarSeparator, ToolbarSpacer,
};
pub use tooltip::{tooltip, TooltipView, TOOLTIP_DELAY};
pub use virtual_stack::{Place, VirtualStack, VirtualStackState, VIRTUALIZE_FROM};
