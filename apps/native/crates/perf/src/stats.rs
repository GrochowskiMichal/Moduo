//! Samples, their p50/p95/max, and the report each scenario adds to.

use std::time::Instant;

use serde_json::{json, Map, Value};

/// Milliseconds since `t`.
pub fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1000.0
}

/// Times `f`, in milliseconds.
pub fn time<R>(f: impl FnOnce() -> R) -> (R, f64) {
    let t = Instant::now();
    let r = f();
    (r, ms(t))
}

#[derive(Clone, Debug, Default)]
pub struct Samples(pub Vec<f64>);

impl Samples {
    pub fn push(&mut self, v: f64) {
        self.0.push(v);
    }

    fn pct(&self, p: f64) -> f64 {
        if self.0.is_empty() {
            return 0.0;
        }
        let mut v = self.0.clone();
        v.sort_by(f64::total_cmp);
        v[((v.len() as f64 - 1.0) * p).round() as usize]
    }

    pub fn p50(&self) -> f64 {
        self.pct(0.5)
    }

    pub fn p95(&self) -> f64 {
        self.pct(0.95)
    }

    pub fn max(&self) -> f64 {
        self.0.iter().copied().fold(0.0, f64::max)
    }
}

fn round(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

/// One scenario at one size: timings (ms, p50/p95/max over n) and counts.
pub struct Row {
    pub size: usize,
    pub scenario: &'static str,
    pub timings: Vec<(&'static str, Samples)>,
    pub counts: Vec<(&'static str, f64)>,
}

impl Row {
    pub fn new(size: usize, scenario: &'static str) -> Self {
        Self {
            size,
            scenario,
            timings: Vec::new(),
            counts: Vec::new(),
        }
    }

    pub fn timing(mut self, name: &'static str, s: Samples) -> Self {
        self.timings.push((name, s));
        self
    }

    pub fn count(mut self, name: &'static str, v: f64) -> Self {
        self.counts.push((name, v));
        self
    }

    pub fn to_json(&self) -> Value {
        let mut timings = Map::new();
        for (name, s) in &self.timings {
            timings.insert(
                name.to_string(),
                json!({ "p50": round(s.p50()), "p95": round(s.p95()), "max": round(s.max()), "n": s.0.len() }),
            );
        }
        let counts: Map<String, Value> = self
            .counts
            .iter()
            .map(|(k, v)| (k.to_string(), json!(round(*v))))
            .collect();
        json!({ "size": self.size, "scenario": self.scenario, "timings": timings, "counts": counts })
    }

    /// Table lines: one per timing, then the counts on the last.
    pub fn print(&self) {
        let counts = self
            .counts
            .iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join(" ");
        for (i, (name, s)) in self.timings.iter().enumerate() {
            let tail = if i + 1 == self.timings.len() {
                counts.as_str()
            } else {
                ""
            };
            eprintln!(
                "{:>6}  {:<18} {:<16} {:>9.2} {:>9.2} {:>9.2} {:>4}  {}",
                self.size,
                self.scenario,
                name,
                s.p50(),
                s.p95(),
                s.max(),
                s.0.len(),
                tail
            );
        }
        if self.timings.is_empty() {
            eprintln!("{:>6}  {:<18} {}", self.size, self.scenario, counts);
        }
    }
}

pub fn header() {
    eprintln!(
        "{:>6}  {:<18} {:<16} {:>9} {:>9} {:>9} {:>4}  counts",
        "tasks", "scenario", "metric", "p50 ms", "p95 ms", "max ms", "n"
    );
}
