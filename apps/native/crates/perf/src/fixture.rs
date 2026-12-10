//! Deterministic workspaces of 2k, 10k or 50k tasks, as the server's rows (snake_case JSON).
//!
//! Shape (per the perf plan): ~50 projects over 6 areas plus the Inbox, a third of the tasks
//! assigned to me, a quarter with a due day (spread around today), 10% subtasks, ~1 tag link per
//! task over 30 tags, blocked-by relations, my queue, comments, a dozen people. The same seed
//! gives the same rows; due days are offsets from today so Upcoming keeps its shape.

use std::collections::HashMap;

use jiff::civil::Date;
use moduo_tasks_store::reads::SyncTable;
use serde_json::{json, Value};

pub const WS: &str = "w1";
pub const ME: &str = "u-1";
/// Every fixture row's stamp: older than anything the scenarios write.
pub const OLD: &str = "2026-11-01T08:00:00.000000+00:00";
pub const PROJECTS: usize = 50;
pub const AREAS: usize = 6;
pub const TAGS: usize = 30;
pub const PEOPLE: usize = 12;

/// splitmix64: small, fast, and the same everywhere.
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }

    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// 0..n
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    /// true with probability pct/100.
    pub fn pct(&mut self, pct: u64) -> bool {
        self.next() % 100 < pct
    }
}

const VERBS: [&str; 16] = [
    "Review",
    "Draft",
    "Ship",
    "Fix",
    "Plan",
    "Write",
    "Check",
    "Update",
    "Prepare",
    "Send",
    "Design",
    "Test",
    "Clean up",
    "Schedule",
    "Follow up on",
    "Sketch",
];
const THINGS: [&str; 16] = [
    "the onboarding flow",
    "Q3 roadmap",
    "invoice batch",
    "pricing page",
    "release notes",
    "client brief",
    "sprint retro",
    "the export job",
    "billing emails",
    "the board layout",
    "search ranking",
    "the sync status",
    "hiring plan",
    "API docs",
    "design tokens",
    "the weekly report",
];
const PEOPLE_NAMES: [&str; PEOPLE] = [
    "Ola Nowak",
    "Jan Kowalski",
    "Ewa Lis",
    "Piotr Zieliński",
    "Anna Wójcik",
    "Marek Kamiński",
    "Kasia Lewandowska",
    "Tomasz Dąbrowski",
    "Zofia Mazur",
    "Adam Krawczyk",
    "Maria Piotrowska",
    "Paweł Grabowski",
];

pub fn person_id(i: usize) -> String {
    format!("u-{}", i + 1)
}

/// The workspace's people, id to name (me first).
pub fn people() -> HashMap<String, String> {
    (0..PEOPLE)
        .map(|i| (person_id(i), PEOPLE_NAMES[i].to_string()))
        .collect()
}

pub fn project_id(i: usize) -> String {
    format!("p-{i:02}")
}

pub fn task_id(i: usize) -> String {
    format!("t{i:05}")
}

/// One workspace's rows, by table.
pub struct Fixture {
    pub tables: HashMap<SyncTable, Vec<Value>>,
    pub tasks: usize,
}

impl Fixture {
    pub fn rows(&self, table: SyncTable) -> &[Value] {
        self.tables.get(&table).map_or(&[], Vec::as_slice)
    }
}

fn area(i: usize) -> Value {
    json!({
        "id": format!("a-{i}"), "workspace_id": WS, "name": format!("Area {}", i + 1),
        "color": null, "position": i as f64 + 1.0, "shared": true, "created_by": ME,
        "created_at": OLD, "updated_at": OLD, "deleted_at": null,
    })
}

fn bucket(id: &str, name: &str, system: bool, area: Option<String>, pos: usize) -> Value {
    json!({
        "id": id, "workspace_id": WS, "owner_id": ME, "name": name, "is_system": system,
        "group_label": null, "position": format!("a{pos:04}"), "status": "active",
        "starts_on": null, "target_on": null, "lead_id": null, "client_contact_id": null,
        "area_id": area, "created_at": OLD, "updated_at": OLD, "deleted_at": null,
        "color": null, "archived_at": null, "description": "",
    })
}

fn tag(i: usize) -> Value {
    json!({
        "id": format!("tag-{i:02}"), "workspace_id": WS, "owner_id": ME,
        "name": format!("label-{i:02}"), "color": null, "created_at": OLD, "updated_at": OLD,
        "deleted_at": null,
    })
}

struct Made {
    bucket: String,
    top: bool,
    open: bool,
    mine: bool,
}

fn task(i: usize, rng: &mut Rng, today: Date, made: &[Made]) -> (Value, Made) {
    let mut bucket = if rng.pct(5) {
        "inbox".to_string()
    } else {
        // A skew: low-numbered projects are busier.
        let a = rng.below(PROJECTS);
        let b = rng.below(PROJECTS);
        project_id(a.min(b))
    };
    let mut parent = Value::Null;
    if i > 20 && rng.pct(10) {
        let back = 1 + rng.below(20);
        let p = &made[i - back];
        if p.top && p.bucket != "inbox" {
            parent = json!(task_id(i - back));
            bucket = p.bucket.clone();
        }
    }
    let mine = i.is_multiple_of(3);
    let assignee = if mine {
        json!(ME)
    } else if rng.pct(10) {
        Value::Null
    } else {
        json!(person_id(1 + rng.below(PEOPLE - 1)))
    };
    let (status, category) = match rng.below(100) {
        0..=59 => ("todo", "todo"),
        60..=71 => ("in_progress", "in_progress"),
        72..=93 => ("done", "done"),
        _ => ("todo", "backlog"),
    };
    let due = if rng.pct(25) {
        let off = rng.below(51) as i64 - 10;
        json!(today
            .checked_add(jiff::Span::new().days(off))
            .unwrap_or(today)
            .to_string())
    } else {
        Value::Null
    };
    let priority = match rng.below(10) {
        0 => json!("high"),
        1 => json!("medium"),
        2 => json!("low"),
        _ => Value::Null,
    };
    let title = format!(
        "{} {} #{}",
        VERBS[rng.below(VERBS.len())],
        THINGS[rng.below(THINGS.len())],
        i
    );
    let completed = if status == "done" {
        json!(OLD)
    } else {
        Value::Null
    };
    let row = json!({
        "id": task_id(i), "workspace_id": WS, "number": i as i64 + 1, "owner_id": ME,
        "assignee_id": assignee, "creator_unknown": false, "bucket_id": bucket,
        "parent_id": parent, "title": title, "description": "", "due_date": null,
        "due_on": due, "due_time": null, "scheduled_at": null, "duration_minutes": null,
        "time_spent_seconds": 0, "recurrence": null, "energy_level": null,
        "priority": priority, "status": status, "status_id": null,
        "status_category": category, "completed_at": completed,
        "completed_by": if status == "done" { json!(ME) } else { Value::Null },
        "committed_for": null, "commit_order": null, "reschedule_count": 0,
        "position": format!("a{i:06}"), "created_at": OLD, "updated_at": OLD,
        "deleted_at": null,
    });
    let open = matches!(category, "todo" | "in_progress");
    let made = Made {
        bucket: row["bucket_id"].as_str().unwrap_or("").to_string(),
        top: parent.is_null(),
        open,
        mine,
    };
    (row, made)
}

/// The workspace with `n` tasks, relative to `today`.
pub fn build(n: usize, today: Date) -> Fixture {
    let mut rng = Rng::new(0x6d6f_6475_6f00 ^ n as u64);
    let mut tables: HashMap<SyncTable, Vec<Value>> = HashMap::new();
    tables.insert(SyncTable::Areas, (0..AREAS).map(area).collect());
    let mut buckets = vec![bucket("inbox", "Inbox", true, None, 0)];
    for p in 0..PROJECTS {
        let area = (p < 42).then(|| format!("a-{}", p % AREAS));
        let name = format!("Project {} {}", p + 1, THINGS[p % THINGS.len()]);
        buckets.push(bucket(&project_id(p), &name, false, area, p + 1));
    }
    tables.insert(SyncTable::Buckets, buckets);
    tables.insert(SyncTable::Tags, (0..TAGS).map(tag).collect());

    let mut tasks = Vec::with_capacity(n);
    let mut made: Vec<Made> = Vec::with_capacity(n);
    for i in 0..n {
        let (row, m) = task(i, &mut rng, today, &made);
        tasks.push(row);
        made.push(m);
    }
    tables.insert(SyncTable::Tasks, tasks);

    let mut links = Vec::with_capacity(n + n / 10);
    for i in 0..n {
        let count = match rng.below(10) {
            0 => 0,
            1 => 2,
            _ => 1,
        };
        // A task carries a tag once (two links pick two different tags).
        let first = rng.below(TAGS);
        for k in 0..count {
            links.push(json!({
                "id": format!("tl-{}", links.len()), "workspace_id": WS,
                "tag_id": format!("tag-{:02}", (first + k * 7) % TAGS), "entity_type": "task",
                "entity_id": task_id(i), "created_at": OLD, "updated_at": OLD,
            }));
        }
    }
    tables.insert(SyncTable::TagLinks, links);

    let mut relations = Vec::new();
    for i in 1..n {
        if rng.pct(2) {
            let blocker = rng.below(i);
            relations.push(json!({
                "id": format!("rel-{}", relations.len()), "workspace_id": WS,
                "blocker_task_id": task_id(blocker), "blocked_task_id": task_id(i),
                "created_at": OLD, "updated_at": OLD,
            }));
        }
    }
    tables.insert(SyncTable::Relations, relations);

    let queue: Vec<Value> = (0..n)
        .filter(|&i| made[i].mine && made[i].open)
        .take(25)
        .enumerate()
        .map(|(k, i)| {
            json!({
                "id": format!("q-{k}"), "workspace_id": WS, "user_id": ME,
                "task_id": task_id(i), "position": format!("a{k:04}"),
                "queued_at": OLD, "updated_at": OLD,
            })
        })
        .collect();
    tables.insert(SyncTable::Queue, queue);

    let comments: Vec<Value> = (0..n / 3)
        .map(|k| {
            json!({
                "id": format!("c-{k}"), "entity_id": task_id(rng.below(n)),
                "updated_at": OLD, "deleted_at": null,
            })
        })
        .collect();
    tables.insert(SyncTable::Comments, comments);

    Fixture { tables, tasks: n }
}

/// A later stamp than any fixture row, the `k`th one handed out.
pub fn stamp(k: u64) -> String {
    let (s, us) = (k / 1_000_000, k % 1_000_000);
    format!(
        "2026-11-20T{:02}:{:02}:{:02}.{us:06}+00:00",
        10 + s / 3600,
        (s / 60) % 60,
        s % 60
    )
}
