//! The native importers (`apps/app/src/features/tasks/importers/`, TV-U18, NT-50): an export file
//! from Todoist, Trello, Linear, Jira or Asana read into a plan (`read`), chosen (`plan::choose_plan`),
//! met with what's already here (`run::resolve_plan`) and written through the import engine
//! (`run::run_import`, over an `ImportApi` the commands answer). Nothing here touches the network.
//!
//! The traps: a task's key is the source's own id (findable after import, decision 35: "old IDs stay
//! findable"); Todoist writes no ids, so its key is a hash of where the task sits; and a re-run
//! updates what the last run made, never duplicates it.

pub mod asana;
pub mod csv;
pub mod dates;
pub mod jira;
pub mod linear;
pub mod outcome;
pub mod plan;
mod plan_words;
pub mod read;
pub mod run;
mod run_tasks;
pub mod sources;
pub mod todoist;
pub mod trello;

/// "1,234": a count as the web app's `toLocaleString("en-US")` writes it.
pub fn count_words(n: usize) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// "1 task", "2,000 tasks".
pub fn plural(n: usize, one: &str) -> String {
    format!(
        "{} {}",
        count_words(n),
        if n == 1 {
            one.to_string()
        } else {
            format!("{one}s")
        }
    )
}
