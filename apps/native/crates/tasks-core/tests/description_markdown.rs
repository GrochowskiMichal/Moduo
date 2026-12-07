//! NT-25: the description dialect's reading cases, ported from
//! `supabase/functions/_shared/description-markdown.test.ts` "the reference syntax": the reference
//! syntax, references found once, tokens, defusing, address reading, links in code, code as the
//! editor reads it, and both one-pass checks. Not ported: the HTML conversion cases
//! (`htmlToMarkdown`, the old descriptions' HTML: the native app reads Markdown, and an HTML
//! description shows as its text until it is next saved by the web editor) and
//! `descriptionPlainText` (search and the Board card, not this block).

use std::time::Instant;

use moduo_tasks_core::description::{
    code_ranges, date_markdown, defuse_references, description_references, description_tokens,
    reads_as_moduo_address, reference_markdown, DescriptionToken,
};

const TASK: &str = "11111111-1111-4111-8111-111111111111";
const NOTE: &str = "22222222-2222-4222-8222-222222222222";

#[test]
fn labels_a_reference_with_its_kind_and_says_how_it_shows_only_when_not_a_chip() {
    assert_eq!(
        reference_markdown("task", TASK, None),
        format!("[task](moduo://task/{TASK})")
    );
    assert_eq!(
        reference_markdown("task", TASK, Some("chip")),
        format!("[task](moduo://task/{TASK})")
    );
    assert_eq!(
        reference_markdown("email_thread", NOTE, Some("link")),
        format!("[email](moduo://email_thread/{NOTE} \"link\")")
    );
    assert_eq!(
        reference_markdown("widget", NOTE, Some("nonsense")),
        format!("[item](moduo://widget/{NOTE})")
    );
    assert_eq!(
        reference_markdown("constructor", NOTE, None),
        format!("[item](moduo://constructor/{NOTE})")
    );
    assert_eq!(
        date_markdown("2026-10-17", "Oct 17"),
        "[Oct 17](moduo://date/2026-10-17)"
    );
}

#[test]
fn finds_the_items_a_description_references_each_once_dates_aside() {
    let md = format!("[task](moduo://task/{TASK}) [x](moduo://task/{TASK}) [n](moduo://note/{NOTE} \"card\") [Oct 1](moduo://date/2026-10-01)");
    assert_eq!(
        description_references(&md),
        vec![
            ("task".to_string(), TASK.to_string()),
            ("note".to_string(), NOTE.to_string())
        ]
    );
}

#[test]
fn cuts_markdown_into_words_and_links_once_in_order_every_character_kept() {
    let md = format!("a [x](moduo://task/{TASK}) b [Oct 1](moduo://date/2026-10-01)");
    let tokens = description_tokens(&md);
    assert_eq!(
        tokens,
        vec![
            DescriptionToken::Text("a ".into()),
            DescriptionToken::Link {
                label: "x".into(),
                kind: "task".into(),
                id: TASK.into(),
                display: None,
                raw: format!("[x](moduo://task/{TASK})"),
                in_code: false
            },
            DescriptionToken::Text(" b ".into()),
            DescriptionToken::Link {
                label: "Oct 1".into(),
                kind: "date".into(),
                id: "2026-10-01".into(),
                display: None,
                raw: "[Oct 1](moduo://date/2026-10-01)".into(),
                in_code: false
            },
        ]
    );
    let kinds: Vec<&str> =
        description_tokens(&format!("[[x](moduo://task/{TASK})](moduo://task/{NOTE})"))
            .iter()
            .map(|t| {
                if matches!(t, DescriptionToken::Text(_)) {
                    "text"
                } else {
                    "link"
                }
            })
            .collect();
    assert_eq!(kinds, ["text", "link", "text"]);
}

#[test]
fn defuses_words_that_would_read_as_a_moduo_link_in_any_case_and_nothing_else() {
    assert_eq!(
        defuse_references(&format!("[x](moduo://task/{TASK})")),
        format!("[x]&#40;moduo://task/{TASK})")
    );
    assert_eq!(
        defuse_references("[x](MODUO:a) [y]( moduo:b) [z](<moduo:c>)"),
        "[x]&#40;MODUO:a) [y]&#40; moduo:b) [z]&#40;<moduo:c>)"
    );
    assert_eq!(
        defuse_references("[docs](https://example.com) (moduo://x) moduo:// ]moduo:"),
        "[docs](https://example.com) (moduo://x) moduo:// ]moduo:"
    );
    assert!(
        description_references(&defuse_references(&format!("[x](moduo://task/{TASK})"))).is_empty()
    );
}

#[test]
fn reads_an_address_the_way_a_decoding_reader_does() {
    for address in [
        "moduo://task/x",
        "moduo\\://task/x",
        "mo\\duo://task/x",
        "moduo&#58;//task/x",
        "moduo&#0000058;//task/x",
        "&#109;oduo://task/x",
        "moduo&#x3A;//task/x",
        "<moduo\\://task/x>",
        "   MoDuO://task/x",
        "moduo&colon;//task/x",
        "moduo&amp;#58;//task/x",
        "moduo&#38;#58;//task/x",
        "moduo&amp;colon;//task/x",
    ] {
        assert!(reads_as_moduo_address(address), "{address}");
        assert_eq!(
            defuse_references(&format!("[t]({address})")),
            format!("[t]&#40;{address})"),
            "{address}"
        );
    }
    for address in [
        "https://moduo.app",
        "modu://x",
        "moduox://x",
        "mailto:moduo@x",
    ] {
        assert!(!reads_as_moduo_address(address), "{address}");
    }
    let long = format!("[t]({}moduo\\://task/x)", " ".repeat(500));
    assert!(defuse_references(&long).contains("]&#40;"));
}

#[test]
fn knows_which_links_sit_in_code_and_finds_no_references_there() {
    let md = [
        format!("See [a](moduo://task/{TASK}) and `[b](moduo://task/{NOTE})`."),
        "```".to_string(),
        format!("[c](moduo://note/{NOTE})"),
        "```".to_string(),
        format!("``not code [d](moduo://note/{TASK}) `"),
    ]
    .join("\n");
    let links: Vec<(String, bool)> = description_tokens(&md)
        .into_iter()
        .filter_map(|t| match t {
            DescriptionToken::Link { label, in_code, .. } => Some((label, in_code)),
            _ => None,
        })
        .collect();
    assert_eq!(
        links,
        vec![
            ("a".into(), false),
            ("b".into(), true),
            ("c".into(), true),
            ("d".into(), false)
        ]
    );
    assert_eq!(
        description_references(&md),
        vec![
            ("task".to_string(), TASK.to_string()),
            ("note".to_string(), TASK.to_string())
        ]
    );
}

#[test]
fn reads_code_as_the_editor_does_backtick_fences_only_escaped_backtick_opens_nothing() {
    let in_code = |md: &str| {
        description_tokens(md)
            .iter()
            .any(|t| matches!(t, DescriptionToken::Link { in_code: true, .. }))
    };
    assert!(!in_code(&format!("~~~\n[a](moduo://task/{TASK})\n~~~")));
    assert!(!in_code(&format!("\\`[a](moduo://task/{TASK})`")));
    assert!(in_code(&format!("\\\\`[a](moduo://task/{TASK})`")));
}

#[test]
fn finds_code_in_one_pass() {
    let text: Vec<String> = (0..4000)
        .map(|i| format!("{} x", "`".repeat(i % 50 + 1)))
        .collect();
    let start = Instant::now();
    code_ranges(&text.join(" "));
    assert!(start.elapsed().as_millis() < 500);
}

#[test]
fn defuses_a_long_crafted_run_in_one_pass() {
    let text = format!("]({}&#109;", " ".repeat(40)).repeat(20_000);
    let start = Instant::now();
    defuse_references(&text);
    assert!(start.elapsed().as_millis() < 500);
}
