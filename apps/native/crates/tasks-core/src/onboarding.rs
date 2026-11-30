//! Tasks' welcome (`onboarding.ts` `welcomeDecision`, `use-tasks-welcome.ts`, TV-U17): it opens by
//! itself once per person, after their preferences and the workspace's tasks have been read, so a
//! new device never flashes it; someone who already made tasks here never sees it. Pure: the seen
//! flag comes in from the synced preferences, and showing (or skipping) marks it seen.

/// What the welcome does on this read (`WelcomeDecision`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WelcomeDecision {
    /// Not everything is read yet: ask again later.
    Wait,
    /// Seen already: never again by itself.
    None,
    /// They already made tasks here: mark it seen without showing.
    SkipExperienced,
    Show,
}

/// What the rule reads (`WelcomeGate`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct WelcomeGate {
    pub prefs_ready: bool,
    pub tasks_ready: bool,
    pub welcome_seen: bool,
    pub has_own_tasks: bool,
}

pub fn welcome_decision(gate: WelcomeGate) -> WelcomeDecision {
    if !gate.prefs_ready {
        return WelcomeDecision::Wait;
    }
    if gate.welcome_seen {
        return WelcomeDecision::None;
    }
    if !gate.tasks_ready {
        return WelcomeDecision::Wait;
    }
    if gate.has_own_tasks {
        WelcomeDecision::SkipExperienced
    } else {
        WelcomeDecision::Show
    }
}

/// Should the welcome open by itself now?
pub fn should_show_welcome(gate: WelcomeGate) -> bool {
    welcome_decision(gate) == WelcomeDecision::Show
}

/// Does this decision stamp `welcomeSeenAt` (shown or skipped)?
pub fn marks_seen(decision: WelcomeDecision) -> bool {
    matches!(
        decision,
        WelcomeDecision::Show | WelcomeDecision::SkipExperienced
    )
}
