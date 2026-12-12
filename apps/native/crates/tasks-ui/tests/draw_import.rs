//! "Import tasks…" drawn, headless (old GPUI `tests/import.rs`): the dialog and its heading, the
//! pick area and your imports, the preview's rows and pickers, the progress strip and Stop, and
//! Done with Undo offered once. Presses go through the real handlers.

use std::collections::HashMap;
use std::sync::Arc;

use jiff::civil::date;
use jiff::tz::TimeZone;
use moduo_tasks_core::importers::outcome::PastImport;
use moduo_tasks_core::importers::run::{ImportCounts, ImportDone};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::import::{import_view, parse_import};
use moduo_tasks_ui::intent::{ImportIntent, TasksIntent};
use moduo_tasks_ui::words::Clock;
use moduo_tasks_ui::{Reply, TasksHost, TasksUi, UiRequest};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{self, Cx, El, Env, Runtime};

const ASANA: &str = "Task ID,Name,Section/Column,Completed At,Assignee,Assignee Email,Projects\n\
1,Launch email,Planning,,Maya Chen,maya@example.com,Q4\n\
2,Venue,Planning,,Jan Novak,jan@acme.com,Q4\n";

struct Host {
    t: TasksUi,
    ran: Vec<TasksIntent>,
}

impl TasksHost for Host {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.t
    }
    fn run(&mut self, intents: Vec<TasksIntent>) {
        self.ran.extend(intents);
    }
}

fn view(s: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    import_view::<Host>(&s.t, &mut ov);
    root(rune::el(), ov)
}

fn clock() -> Clock {
    Clock {
        now: date(2026, 10, 9)
            .at(12, 0, 0, 0)
            .to_zoned_datetime(TimeZone::UTC)
            .unwrap(),
        hour12: true,
    }
}

fn ui() -> TasksUi {
    let mut t = TasksUi::new("w", None, None, clock());
    t.set_snapshot(Arc::new(
        Snapshot {
            workspace_id: "w".into(),
            user_id: "me".into(),
            loaded: true,
            ..Snapshot::default()
        }
        .indexed(),
    ));
    t.set_people(HashMap::from([
        ("me".to_string(), "Sam Student".to_string()),
        ("maya".to_string(), "Maya Chen".to_string()),
        ("alex".to_string(), "Alex Kim".to_string()),
    ]));
    t.act(|t| t.out.request(UiRequest::OpenImport));
    t.take_intents();
    t
}

fn mount(t: TasksUi) -> Runtime<Host> {
    let mut rt = Runtime::new(
        Host { t, ran: vec![] },
        view,
        (1280.0, 900.0),
        Env::new(true, 2.0),
    );
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<Host>) {
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
}

fn live(rt: &Runtime<Host>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

fn exists(rt: &Runtime<Host>, key: &str) -> bool {
    live(rt, key).is_some()
}

fn label(rt: &Runtime<Host>, key: &str) -> Option<String> {
    live(rt, key).and_then(|e| e.label)
}

fn click(rt: &mut Runtime<Host>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    rt.pointer_move(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y);
    settle(rt);
}

fn reply(rt: &mut Runtime<Host>, r: Reply) {
    rt.update(move |s, _| s.t.reply(r));
    settle(rt);
}

fn last(rt: &mut Runtime<Host>) -> Option<ImportIntent> {
    std::mem::take(&mut rt.state.ran)
        .into_iter()
        .rev()
        .find_map(|i| match i {
            TasksIntent::Import(i) => Some(i),
            _ => None,
        })
}

#[test]
fn pick_map_import_and_undo() {
    let mut rt = mount(ui());
    let d = live(&rt, "task-import-dialog").expect("the dialog");
    assert_eq!(d.role, "dialog");
    assert_eq!(d.label.as_deref(), Some("Import tasks"));
    assert!(exists(&rt, "import-sources"));

    // 1. Pick: the area asks the app for a file.
    click(&mut rt, "import-pick");
    assert_eq!(last(&mut rt), Some(ImportIntent::PickFile));
    let plan = parse_import("q4.csv", ASANA, "UTC");
    reply(
        &mut rt,
        Reply::ImportFile {
            name: "q4.csv".into(),
            plan,
        },
    );

    // 2. The preview's rows and pickers.
    assert_eq!(
        label(&rt, "import-preview-line").as_deref(),
        Some("2 tasks, 1 project, 0 skipped")
    );
    assert!(exists(&rt, "import-project-0"));
    assert_eq!(
        label(&rt, "import-person-0").as_deref(),
        Some("Jan Novak · jan@acme.com · 1 task")
    );
    assert!(exists(&rt, "import-assignee-0"));
    assert!(exists(&rt, "import-assignee-1"));
    assert!(exists(&rt, "import-back"));

    // Jan is Alex here: the first picker's list, then its row.
    click(&mut rt, "import-assignee-0");
    assert!(exists(&rt, "import-assignee-0-alex"), "the list opens");
    assert!(
        !exists(&rt, "import-assignee-1-alex"),
        "only the pressed picker opens"
    );
    click(&mut rt, "import-assignee-0-alex");
    let value = rt.state.t.import.preview.as_ref().unwrap().people[0]
        .value_label
        .clone();
    assert_eq!(value, "Alex Kim");

    // 3. Import, then the progress strip and Stop.
    assert_eq!(label(&rt, "import-run").as_deref(), Some("Import 2 tasks"));
    click(&mut rt, "import-run");
    assert!(matches!(last(&mut rt), Some(ImportIntent::Run { .. })));
    reply(&mut rt, Reply::ImportProgress { done: 1, total: 2 });
    assert!(exists(&rt, "import-progress-bar"));
    assert_eq!(
        label(&rt, "import-progress").as_deref(),
        Some("Imported 1 of 2 tasks…")
    );
    click(&mut rt, "import-stop");
    assert_eq!(last(&mut rt), Some(ImportIntent::Stop));

    // 4. Done: what was made, Undo once.
    let done = ImportDone {
        import_id: "run-1".into(),
        made: ImportCounts {
            tasks_created: 2,
            ..ImportCounts::default()
        },
        ..ImportDone::default()
    };
    reply(
        &mut rt,
        Reply::ImportFinished {
            outcome: Ok(done),
            names: vec!["Q4".into()],
        },
    );
    assert_eq!(
        label(&rt, "import-done-0").as_deref(),
        Some("Imported 2 tasks into “Q4”.")
    );
    click(&mut rt, "import-undo");
    assert_eq!(
        last(&mut rt),
        Some(ImportIntent::Undo {
            import_id: "run-1".into()
        })
    );
    assert_eq!(label(&rt, "import-undo").as_deref(), Some("Undoing…"));
    let said = "Moved 2 tasks to Recently deleted and 1 project".to_string();
    reply(&mut rt, Reply::ImportUndone(Some(said.clone())));
    assert_eq!(label(&rt, "import-undone"), Some(said));
    assert!(!exists(&rt, "import-undo"), "Undo is offered once");

    click(&mut rt, "import-close");
    assert!(!exists(&rt, "task-import-dialog"));
}

#[test]
fn the_pick_step_says_why_and_lists_your_imports() {
    let mut rt = mount(ui());
    reply(
        &mut rt,
        Reply::PastImports(vec![PastImport {
            id: "run-0".into(),
            source: "asana".into(),
            label: Some("Q3".into()),
            started_at: "2026-10-06T10:00:00Z".into(),
            undone_at: None,
            key_id: None,
            tasks_created: 4,
        }]),
    );
    assert!(exists(&rt, "import-past-0"));
    click(&mut rt, "import-past-undo-0");
    assert_eq!(
        last(&mut rt),
        Some(ImportIntent::Undo {
            import_id: "run-0".into()
        })
    );
    assert!(!exists(&rt, "import-past-undo-0"), "Undoing…");

    reply(
        &mut rt,
        Reply::ImportFile {
            name: "notes.txt".into(),
            plan: Err("This isn't an export we can read.".into()),
        },
    );
    assert_eq!(
        label(&rt, "import-error").as_deref(),
        Some("This isn't an export we can read.")
    );
}
