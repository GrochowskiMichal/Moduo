//! NT-49 contract, the List's part of `misc.rs`: ⏎ opens the full page on the List's cursor
//! (`task-full-page.tsx`, `registry.ts` :127-129), j/k walk the List's order there, and Esc / ⌘[
//! bring the List back for the next ⏎. The page's own cases are in `full_page.rs`; Recently
//! deleted, Export and the welcome are their surfaces'.

use crate::list_support;

use list_support::*;
use moduo_tasks_ui::keys::TaskKey;

#[test]
fn enter_opens_the_full_page_and_the_list_takes_it_back() {
    let mut t = ui((0..3).map(task).collect(), "b1");
    assert!(!t.page.is_open());

    cursor(&mut t, "t1");
    assert!(t.key(TaskKey::OpenTask));
    assert!(t.page.is_open(), "⏎ opens the cursor's task as a page");
    assert_eq!(t.page.task.as_deref(), Some("t1"));
    assert_eq!(t.page.position_label().as_deref(), Some("2 of 3"));

    t.key(TaskKey::PageNext);
    assert_eq!(
        t.page.task.as_deref(),
        Some("t2"),
        "j goes to the next task"
    );
    t.key(TaskKey::PageNext);
    assert_eq!(t.page.task.as_deref(), Some("t2"), "and stops at the last");
    t.key(TaskKey::PagePrev);
    t.key(TaskKey::PagePrev);
    assert_eq!(t.page.task.as_deref(), Some("t0"), "k goes back");
    assert_eq!(t.cursor(), Some("t0"), "the List's cursor follows the page");

    t.key(TaskKey::ClosePage);
    assert!(!t.page.is_open(), "Esc closes it");
    assert!(t.key(TaskKey::OpenTask), "⏎ opens it again from the list");
    assert_eq!(t.page.task.as_deref(), Some("t0"));
}

#[test]
fn enter_without_a_cursor_goes_on_up() {
    let mut t = ui(Vec::new(), "b1");
    assert_eq!(t.cursor(), None);
    assert!(!t.key(TaskKey::OpenTask), "a wider scope may take ⏎");
    assert!(!t.page.is_open());
}
