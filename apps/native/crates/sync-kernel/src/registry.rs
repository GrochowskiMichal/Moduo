//! One store per person and workspace, and what a sign-in or a sign-out does to them and their
//! device copies (`registry.ts`).
//!
//!   - **Refcounted.** A surface holds a store while shown (`acquire`); the first hold starts it,
//!     the last release stops it (the copy stays).
//!   - **Keyed by person.** A store made for another person is thrown away, and so are other
//!     people's device copies when someone signs in, except what still waits to sync, which stays
//!     under its person's key until they sign in here again (decisions/tasks.md, "A sign-out keeps
//!     what waits to sync").
//!   - **A missing session is not a sign-out** (docs/gotchas/supabase.md): an expired token that
//!     couldn't refresh offline reads as no session, and comes back online. `None` stops the
//!     stores and keeps every copy whole; only a sign-out (`wipe`) and account deletion take
//!     rows away.

use std::cell::{Cell, RefCell};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::future::Future;
use std::hash::Hash;
use std::rc::{Rc, Weak};

use indexmap::IndexSet;

/// How a store stops for good.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DisposeOpts {
    /// `false`: write nothing more (its copy is being cut down).
    pub persist: bool,
    /// The account or the workspace is gone, so is anything that arrives late.
    pub erase: bool,
}

/// What the registry needs of a store.
pub trait RegisteredStore {
    fn user_id(&self) -> &str;
    fn workspace_id(&self) -> &str;
    fn dispose(&self, opts: DisposeOpts);
}

struct HoldsInner {
    refs: Cell<usize>,
    start: Box<dyn Fn()>,
    stop: Box<dyn Fn()>,
}

/// A store's holds: the first `acquire` runs `start`, the last release runs `stop`.
#[derive(Clone)]
pub struct Holds(Rc<HoldsInner>);

/// One hold; `release` counts once.
pub struct Hold {
    holds: Rc<HoldsInner>,
    released: Cell<bool>,
}

pub fn refcount(start: impl Fn() + 'static, stop: impl Fn() + 'static) -> Holds {
    Holds(Rc::new(HoldsInner {
        refs: Cell::new(0),
        start: Box::new(start),
        stop: Box::new(stop),
    }))
}

impl Holds {
    pub fn acquire(&self) -> Hold {
        let refs = self.0.refs.get() + 1;
        self.0.refs.set(refs);
        if refs == 1 {
            (self.0.start)();
        }
        Hold {
            holds: self.0.clone(),
            released: Cell::new(false),
        }
    }

    /// Whether anyone holds it now.
    pub fn held(&self) -> bool {
        self.0.refs.get() > 0
    }
}

impl Hold {
    pub fn release(&self) {
        if self.released.replace(true) {
            return;
        }
        let refs = self.holds.refs.get().saturating_sub(1);
        self.holds.refs.set(refs);
        if refs == 0 {
            (self.holds.stop)();
        }
    }
}

/// The `<person>:<workspace>` key every device copy is stored under.
pub fn owner_key(user_id: &str, workspace_id: &str) -> String {
    format!("{user_id}:{workspace_id}")
}

/// Whether a copy's key belongs to this person.
pub fn is_owned_by(key: &str, user_id: &str) -> bool {
    key.strip_prefix(user_id)
        .is_some_and(|rest| rest.starts_with(':'))
}

/// The running stores of one kind, keyed by a scope (the part a store talks to: each test's fake
/// gets its own) and the workspace.
pub struct StoreRegistry<S, K> {
    by_scope: HashMap<K, HashMap<String, Rc<S>>>,
    every: Vec<Rc<S>>,
}

impl<S: RegisteredStore, K: Eq + Hash + Clone> Default for StoreRegistry<S, K> {
    fn default() -> Self {
        Self {
            by_scope: HashMap::new(),
            every: Vec::new(),
        }
    }
}

impl<S: RegisteredStore, K: Eq + Hash + Clone> StoreRegistry<S, K> {
    pub fn new() -> Self {
        Self::default()
    }

    fn forget_every(&mut self, store: &Rc<S>) {
        self.every.retain(|s| !Rc::ptr_eq(s, store));
    }

    /// The workspace's store, made on first use; one made for another person is thrown away.
    pub fn get(
        &mut self,
        scope: K,
        user_id: &str,
        workspace_id: &str,
        make: impl FnOnce() -> Rc<S>,
    ) -> Rc<S> {
        let held = self
            .by_scope
            .get(&scope)
            .and_then(|m| m.get(workspace_id))
            .cloned();
        if let Some(store) = held {
            if store.user_id() == user_id {
                return store;
            }
            store.dispose(DisposeOpts {
                persist: false,
                erase: false,
            });
            self.forget_every(&store);
        }
        let store = make();
        self.by_scope
            .entry(scope)
            .or_default()
            .insert(workspace_id.to_string(), store.clone());
        self.every.push(store.clone());
        store
    }

    /// The workspace's store if one is running.
    pub fn find(&self, scope: &K, workspace_id: &str) -> Option<Rc<S>> {
        self.by_scope.get(scope)?.get(workspace_id).cloned()
    }

    /// Count a store its owner made (not through `get`), so a sign-in or sign-out reaches it.
    pub fn track(&mut self, store: Rc<S>) {
        // A set, as the TS: a store made through `get` and tracked again counts once.
        if !self.every.iter().any(|s| Rc::ptr_eq(s, &store)) {
            self.every.push(store);
        }
    }

    /// Forget a store `track` counted.
    pub fn untrack(&mut self, store: &Rc<S>) {
        self.forget_every(store);
    }

    /// Every running store.
    pub fn all(&self) -> Vec<Rc<S>> {
        self.every.clone()
    }

    /// Dispose every store `keep` doesn't keep (with `persist`, `erase`), and forget it.
    pub fn dispose_where(
        &mut self,
        scope_of: &dyn Fn(&S) -> K,
        keep: &dyn Fn(&S) -> bool,
        persist: bool,
        erase: bool,
    ) {
        for store in self.every.clone() {
            if keep(&store) {
                continue;
            }
            store.dispose(DisposeOpts { persist, erase });
            if let Some(by_ws) = self.by_scope.get_mut(&scope_of(&store)) {
                if by_ws
                    .get(store.workspace_id())
                    .is_some_and(|s| Rc::ptr_eq(s, &store))
                {
                    by_ws.remove(store.workspace_id());
                }
            }
            self.forget_every(&store);
        }
    }
}

/// A kind of device copy as the person lifecycle sees it: records by owner key. The SQLite one
/// is NT-4.
pub trait CopyStore<E> {
    type Error;
    fn keys(&self) -> impl Future<Output = Result<Vec<String>, Self::Error>>;
    /// Cut one record down to its waiting entries (what it stored plus `in_memory`, each id
    /// once, never one in `handled`: sent or dropped by a store whose last write may not have
    /// landed); answers how many stayed. `Some(0)`: the caller deletes the record. `None`:
    /// nothing for the caller to do. An error: that record stays as it was.
    fn keep_only_waiting(
        &self,
        key: &str,
        in_memory: &[E],
        handled: &HashSet<String>,
    ) -> impl Future<Output = Result<Option<usize>, Self::Error>>;
    fn delete_where(
        &self,
        matches: &dyn Fn(&str) -> bool,
    ) -> impl Future<Output = Result<(), Self::Error>>;
    fn clear(&self) -> impl Future<Output = Result<(), Self::Error>>;
}

trait CountsWaiting {
    fn waiting_count(&self) -> usize;
}

thread_local! {
    static LIFECYCLES: RefCell<Vec<Weak<dyn CountsWaiting>>> = const { RefCell::new(Vec::new()) };
}

/// Waiting entries across every kind of store (a sign-out warns first).
pub fn waiting_everywhere() -> usize {
    LIFECYCLES.with(|all| {
        let mut all = all.borrow_mut();
        all.retain(|lc| lc.strong_count() > 0);
        all.iter()
            .filter_map(Weak::upgrade)
            .map(|lc| lc.waiting_count())
            .sum()
    })
}

/// A store's entries waiting to sync.
pub type WaitingFn<S, E> = Box<dyn Fn(&S) -> Vec<E>>;
/// The ids a store sent or dropped.
pub type HandledFn<S> = Box<dyn Fn(&S) -> Vec<String>>;
/// Whether an entry counts for the sign-out warning.
pub type CountedFn<E> = Box<dyn Fn(&E) -> bool>;

pub struct LifecycleOptions<S, K, E, C> {
    pub registry: Rc<RefCell<StoreRegistry<S, K>>>,
    pub scope_of: Box<dyn Fn(&S) -> K>,
    pub copies: C,
    pub waiting: WaitingFn<S, E>,
    /// Ids a store sent or dropped (its copy may still list them).
    pub handled: Option<HandledFn<S>>,
    /// Counted by `waiting_everywhere` (the sign-out warning).
    pub counted: Option<CountedFn<E>>,
}

/// What the stores that are stopping hold, by copy key.
struct Leaving<E> {
    waiting: BTreeMap<String, Vec<E>>,
    handled: BTreeMap<String, HashSet<String>>,
}

/// What a sign-in, a sign-out or a workspace list does to one kind of store and copy.
pub struct PersonLifecycle<S, K, E, C> {
    opts: LifecycleOptions<S, K, E, C>,
}

impl<S, K, E, C> CountsWaiting for PersonLifecycle<S, K, E, C>
where
    S: RegisteredStore,
    K: Eq + Hash + Clone,
{
    fn waiting_count(&self) -> usize {
        let registry = self.opts.registry.borrow();
        registry
            .all()
            .iter()
            .map(|store| {
                let waiting = (self.opts.waiting)(store);
                match &self.opts.counted {
                    Some(counted) => waiting.iter().filter(|e| counted(e)).count(),
                    None => waiting.len(),
                }
            })
            .sum()
    }
}

impl<S, K, E, C> PersonLifecycle<S, K, E, C>
where
    S: RegisteredStore + 'static,
    K: Eq + Hash + Clone + 'static,
    E: 'static,
    C: CopyStore<E> + 'static,
{
    pub fn new(opts: LifecycleOptions<S, K, E, C>) -> Rc<Self> {
        let lc = Rc::new(Self { opts });
        let counted: Rc<dyn CountsWaiting> = lc.clone();
        LIFECYCLES.with(|all| all.borrow_mut().push(Rc::downgrade(&counted)));
        lc
    }

    /// How many entries wait to sync in the running stores.
    pub fn waiting_count(&self) -> usize {
        CountsWaiting::waiting_count(self)
    }

    fn dispose(&self, keep: &dyn Fn(&S) -> bool, persist: bool, erase: bool) {
        self.opts
            .registry
            .borrow_mut()
            .dispose_where(&*self.opts.scope_of, keep, persist, erase);
    }

    /// What each matching running store still has waiting, by its copy's key.
    fn waiting_by_key(&self, matches: &dyn Fn(&S) -> bool) -> Leaving<E> {
        let mut leaving = Leaving {
            waiting: BTreeMap::new(),
            handled: BTreeMap::new(),
        };
        for store in self.opts.registry.borrow().all() {
            if !matches(&store) {
                continue;
            }
            let key = owner_key(store.user_id(), store.workspace_id());
            let entries = (self.opts.waiting)(&store);
            if !entries.is_empty() {
                leaving.waiting.insert(key.clone(), entries);
            }
            let done = self
                .opts
                .handled
                .as_ref()
                .map(|h| h(&store))
                .unwrap_or_default();
            if !done.is_empty() {
                leaving.handled.entry(key).or_default().extend(done);
            }
        }
        leaving
    }

    /// Cut each matching copy down to what waits; a copy with nothing waiting goes.
    async fn keep_only_waiting(
        &self,
        matches: &dyn Fn(&str) -> bool,
        leaving: Leaving<E>,
    ) -> Result<(), C::Error> {
        let copies = &self.opts.copies;
        let mut keys: IndexSet<String> = copies.keys().await?.into_iter().collect();
        keys.extend(leaving.waiting.keys().cloned());
        let none = HashSet::new();
        let mut empty = HashSet::new();
        for key in keys {
            if !matches(&key) {
                continue;
            }
            let in_memory = leaving.waiting.get(&key).map_or(&[][..], |v| v);
            let handled = leaving.handled.get(&key).unwrap_or(&none);
            // Unreadable now: the record stays whole (what waits in it too), and the next
            // sign-in or sign-out cuts it down. Never read as "empty".
            if let Ok(Some(0)) = copies.keep_only_waiting(&key, in_memory, handled).await {
                empty.insert(key);
            }
        }
        if !empty.is_empty() {
            copies.delete_where(&|key| empty.contains(key)).await?;
        }
        Ok(())
    }

    /// Who is signed in now (the auth shell calls it on every change).
    pub async fn attach_user(&self, user_id: Option<&str>) -> Result<(), C::Error> {
        let Some(user_id) = user_id else {
            // Not a sign-out: the stores stop, every copy stays whole.
            self.dispose(&|_| false, true, false);
            return Ok(());
        };
        let leaving = self.waiting_by_key(&|s| s.user_id() != user_id);
        self.dispose(&|s| s.user_id() == user_id, false, false);
        self.keep_only_waiting(&|key| !is_owned_by(key, user_id), leaving)
            .await
    }

    /// Signed out: rows go, waiting entries stay (`keep_waiting` false: everything goes).
    pub async fn wipe(&self, keep_waiting: bool) -> Result<(), C::Error> {
        if !keep_waiting {
            self.dispose(&|_| false, false, true);
            return self.opts.copies.clear().await;
        }
        let leaving = self.waiting_by_key(&|_| true);
        self.dispose(&|_| false, false, false);
        self.keep_only_waiting(&|_| true, leaving).await
    }

    /// The person's workspace list came back: copies of workspaces not on it go.
    pub async fn keep_workspaces(
        &self,
        user_id: &str,
        workspace_ids: &[&str],
    ) -> Result<(), C::Error> {
        let keep: HashSet<String> = workspace_ids
            .iter()
            .map(|ws| owner_key(user_id, ws))
            .collect();
        // A late write for a workspace left behind can't land: dropped (`erase`).
        self.dispose(
            &|s| s.user_id() != user_id || keep.contains(&owner_key(s.user_id(), s.workspace_id())),
            false,
            true,
        );
        self.opts
            .copies
            .delete_where(&|key| is_owned_by(key, user_id) && !keep.contains(key))
            .await
    }
}
