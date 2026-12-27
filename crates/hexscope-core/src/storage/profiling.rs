//! Per-worker, externally scoped SQLite measurements for debug diagnostics.
use std::{
    cell::Cell,
    time::{Duration, Instant},
};

#[derive(Default, Clone, Copy)]
pub struct Metrics {
    pub sql: Duration,
    pub transform: Duration,
    pub json: Duration,
    pub transaction: Duration,
    pub queries: u32,
}

pub(super) enum Part {
    Sql,
    Transaction,
    Transform,
    Json,
}

thread_local! {
    static ACTIVE: Cell<Option<Metrics>> = const { Cell::new(None) };
}

struct Restore(Option<Metrics>);
impl Drop for Restore {
    fn drop(&mut self) {
        ACTIVE.set(self.0);
    }
}

pub fn capture<T>(work: impl FnOnce() -> T) -> (T, Metrics) {
    let _reset = Restore(ACTIVE.replace(Some(Metrics::default())));
    let result = work();
    (result, ACTIVE.get().unwrap_or_default())
}

pub(super) fn measure<T>(part: Part, work: impl FnOnce() -> T) -> T {
    let Some(before) = ACTIVE.get() else {
        return work();
    };
    let start = Instant::now();
    let result = work();
    let elapsed = start.elapsed();
    let mut after = ACTIVE.get().unwrap_or_default();
    // query_map invokes the row callback synchronously. Charge its nested
    // conversion and JSON scopes once, without counting them as SQL as well.
    let nested = (after.transform - before.transform) + (after.json - before.json);
    let own = elapsed.saturating_sub(nested);
    match part {
        Part::Sql => {
            after.queries += 1;
            after.sql += own;
        }
        Part::Transaction => after.transaction += own,
        Part::Json => after.json += own,
        Part::Transform => after.transform += own,
    }
    ACTIVE.set(Some(after));
    result
}
