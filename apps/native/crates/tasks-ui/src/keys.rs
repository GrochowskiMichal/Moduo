//! The List's movement keys (`list-keys.ts` `listKeyAction`: ↓ j next, ↑ k prev, Esc), as actions
//! the app's registry binds in the `Tasks` scope (`moduo_app::hotkeys`, NF-28).
//!
//! The traps this file exists for:
//!   - **Modified keys aren't the List's** (`docs/decisions/tasks.md`, TV-Q1): only bare keys bind
//!     here; ⌘/Ctrl/Alt combos stay the app's and the OS's.
//!   - **A field or a menu keeps its keys**: the registry binds these minus text fields
//!     (`!Input`), and a menu handles its own arrows and Esc before they reach the List.
//!   - Keys that change data (NT-17): Space and x toggle done, e edits the title in place, ⌘⌫ and
//!     ⌘⌦ delete. They act on the cursor's task and only with edit rights; the multi-selection's
//!     come with NT-31: ⇧J ⇧K extend, ⌘A selects the view, a bare ⌫ deletes the
//!     selection and i assigns it to me (`use-bulk-actions.tsx` :213).
//!   - ⏎ (OpenTask, NT-49) opens the cursor's task as a full page; its own keys live in `TaskPage`.

use moduo_ui::gpui::{self, actions};

actions!(
    tasks,
    [
        CursorNext,
        CursorPrev,
        ClearCursor,
        ToggleDone,
        EditTitle,
        DeleteTask,
        ExpandRow,
        CollapseRow,
        OpenStatus,
        OpenProject,
        OpenSchedule,
        OpenDue,
        Nest,
        Unnest,
        Capture,
        NewTask,
        FocusSearch,
        OpenFilter,
        ExtendNext,
        ExtendPrev,
        SelectAll,
        BulkDelete,
        AssignToMe,
        MoveUp,
        MoveDown,
        DayLater,
        DayEarlier,
        WeekLater,
        WeekEarlier,
        TriageAccept,
        TriageDecline,
        TriageDuplicate,
        TriageSnooze,
        MoveLeft,
        MoveRight,
        FocusEnter,
        FocusDecline,
        FocusCapture,
        FocusSkip,
        FocusHandOff,
        FocusPromote,
        ToggleQueue,
        OpenTask,
        FocusOn
    ]
);

// The full-page task's keys (`registry.ts` :127-129, NT-49): Esc and ⌘[ close it, ↑ k and ↓ j walk
// the view's order. Bound in the `TaskPage` scope only.
actions!(task_page, [ClosePage, PagePrev, PageNext]);

actions!(
    timeline,
    [
        TimelineNext,
        TimelinePrev,
        TimelineFold,
        TimelineUnfold,
        TimelineOpen,
        TimelineToggle,
        TimelineToday,
        TimelineZoomIn,
        TimelineZoomOut,
        TimelineNameColumn,
        TimelineClear,
        TimelineFit,
        TimelineSelectAll,
        TimelineLate,
        TimelineShiftEarlier,
        TimelineShiftLater,
        TimelineShiftEarlierWeek,
        TimelineShiftLaterWeek,
        TimelineDate,
        TimelineClearDate,
        TimelineExtendNext,
        TimelineExtendPrev
    ]
);

/// The key context the List's container sets: the registry's `tasks` scope.
pub const KEY_CONTEXT: &str = "Tasks";

/// The full-page task's key context (`HotkeyScope scope="task-page"`).
pub const TASK_PAGE_CONTEXT: &str = "TaskPage";

/// The Board's own key context, inside the `Tasks` scope: ⌥⇧←/→ move a card between columns there.
pub const BOARD_CONTEXT: &str = "Board";

/// The Timeline's own key context, inside the `Tasks` scope (`timeline-keys.ts`, NT-46): its keys
/// are bare letters and arrows that mean other things in the List.
pub const TIMELINE_CONTEXT: &str = "Timeline";
