//! PostgREST for the native app, with no GPUI in it (NF-25). Every call goes as the signed-in person
//! (`apikey` and the bearer token from `moduo-auth`); without a session nothing is sent. A 401
//! refreshes the token and retries once; nothing else is retried. A network failure and a server
//! refusal are different errors. Below the server's minimum build, writes are refused before they
//! leave the app (`read_only`). The service-role key never appears here.

mod read_only;
#[cfg(feature = "testing")]
pub mod testing;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use moduo_auth::{Auth, AuthError};
use serde::de::DeserializeOwned;
use serde::Deserialize;

pub use read_only::{
    is_below_minimum, is_write, parse_version, BUILD_VERSION, READ_ONLY_MESSAGE, READ_RPCS,
};

/// PostgREST's row cap per request (`PGRST_MAX_ROWS`).
pub const PGRST_MAX_ROWS: usize = 1000;

/// A value quoted for an `or=(…)` filter (`pgrstQuoted`).
pub fn pgrst_quoted(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for c in value.chars() {
        if c == '"' || c == '\\' {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('"');
    out
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// The request never reached the server, or its answer never came back.
    Network,
    /// The server said no.
    Refused {
        status: u16,
        code: Option<String>,
        message: String,
        details: Option<String>,
        hint: Option<String>,
    },
    /// `single` found no row (PGRST116).
    NotFound,
    /// No one is signed in: nothing was sent.
    SignedOut,
    /// This build is below the minimum: the write was not sent.
    ReadOnly,
    /// The answer was not what was asked for (a row shape that does not match).
    Decode(String),
}

impl Error {
    pub fn is_network(&self) -> bool {
        matches!(self, Error::Network)
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Network => f.write_str("The connection went before this could be sent."),
            Error::Refused { message, .. } => f.write_str(message),
            Error::NotFound => f.write_str("Not found."),
            Error::SignedOut => f.write_str("Signed out."),
            Error::ReadOnly => f.write_str(READ_ONLY_MESSAGE),
            Error::Decode(why) => write!(f, "The answer could not be read: {why}"),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Deserialize, Default)]
struct WireError {
    code: Option<serde_json::Value>,
    message: Option<String>,
    msg: Option<String>,
    details: Option<String>,
    hint: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Order {
    Asc,
    Desc,
}

struct Inner {
    key: String,
    http: reqwest::Client,
    auth: Option<Arc<Auth>>,
    min_build: std::sync::Mutex<Option<String>>,
    read_only: AtomicBool,
}

/// A PostgREST client as the signed-in person. Cheap to clone.
#[derive(Clone)]
pub struct Client {
    base: String,
    inner: Arc<Inner>,
}

impl Client {
    pub fn new(base_url: &str, publishable_key: &str, auth: Arc<Auth>) -> Self {
        Self::build(base_url, publishable_key, Some(auth))
    }

    /// A client with no session, for building URLs (every request is refused as signed out).
    pub fn detached(base_url: &str, publishable_key: &str) -> Self {
        Self::build(base_url, publishable_key, None)
    }

    fn build(base_url: &str, key: &str, auth: Option<Arc<Auth>>) -> Self {
        Self {
            base: base_url.trim_end_matches('/').to_string(),
            inner: Arc::new(Inner {
                key: key.to_string(),
                http: reqwest::Client::builder()
                    .timeout(std::time::Duration::from_secs(30))
                    .build()
                    .expect("the HTTP client builds (TLS backend present)"),
                auth,
                min_build: std::sync::Mutex::new(None),
                read_only: AtomicBool::new(false),
            }),
        }
    }

    /// The same session against another address (tests, a moved project).
    pub fn with_base(&self, base_url: &str) -> Self {
        Self {
            base: base_url.trim_end_matches('/').to_string(),
            inner: self.inner.clone(),
        }
    }

    /// What the server said is the oldest build that may save (`app_settings.min_build`).
    pub fn set_min_build(&self, minimum: Option<&str>) {
        if let Ok(mut m) = self.inner.min_build.lock() {
            *m = minimum.map(String::from);
        }
        self.inner
            .read_only
            .store(is_below_minimum(BUILD_VERSION, minimum), Ordering::SeqCst);
    }

    /// Whether this build may not save.
    pub fn read_only(&self) -> bool {
        self.inner.read_only.load(Ordering::SeqCst)
    }

    pub fn from(&self, table: &str) -> Query {
        Query {
            client: self.clone(),
            table: table.to_string(),
            params: Vec::new(),
            order: Vec::new(),
        }
    }

    /// Calls a database function with JSON arguments.
    pub async fn rpc<T: DeserializeOwned>(
        &self,
        name: &str,
        args: serde_json::Value,
    ) -> Result<T, Error> {
        // A database function's name is a plain identifier: anything else could reach another path.
        if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return Err(Error::Refused {
                status: 0,
                code: None,
                message: format!("Not a function name: {name:?}"),
                details: None,
                hint: None,
            });
        }
        let path = format!("/rest/v1/rpc/{name}");
        let body = self
            .send("POST", &path, &[], Some(&args), None, None)
            .await?;
        serde_json::from_str(if body.is_empty() { "null" } else { &body }).map_err(|e| {
            Error::Refused {
                status: 200,
                code: None,
                message: e.to_string(),
                details: None,
                hint: None,
            }
        })
    }

    /// One request: refuses writes when read-only, signs it, and refreshes and retries once on a 401.
    async fn send(
        &self,
        method: &str,
        path: &str,
        params: &[(String, String)],
        body: Option<&serde_json::Value>,
        accept: Option<&str>,
        prefer: Option<&str>,
    ) -> Result<String, Error> {
        // The gate reads the path as it will be sent (dot segments resolved), as the web's does.
        let sent_path = url::Url::parse(&url_for(&self.base, path, &[]))
            .map(|u| u.path().to_string())
            .unwrap_or_else(|_| path.to_string());
        if self.read_only() && is_write(method, &sent_path) {
            return Err(Error::ReadOnly);
        }
        let auth = self.inner.auth.as_ref().ok_or(Error::SignedOut)?;
        let mut token = auth.access_token().await.map_err(auth_error)?;
        let mut retried = false;
        loop {
            let url = url_for(&self.base, path, params);
            let mut req = self
                .inner
                .http
                .request(
                    reqwest::Method::from_bytes(method.as_bytes()).unwrap_or(reqwest::Method::GET),
                    url,
                )
                .header("apikey", &self.inner.key)
                .bearer_auth(&token);
            if let Some(a) = accept {
                req = req.header("accept", a);
            }
            if let Some(p) = prefer {
                req = req.header("prefer", p);
            }
            if let Some(b) = body {
                req = req.json(b);
            }
            let res = req.send().await.map_err(|_| Error::Network)?;
            let status = res.status().as_u16();
            let text = res.text().await.map_err(|_| Error::Network)?;
            if status == 401 && !retried {
                retried = true;
                token = auth.after_unauthorized(&token).await.map_err(auth_error)?;
                continue;
            }
            if (200..300).contains(&status) {
                return Ok(text);
            }
            let wire: WireError = serde_json::from_str(&text).unwrap_or_default();
            let code = wire.code.and_then(|c| match c {
                serde_json::Value::String(s) => Some(s),
                serde_json::Value::Number(n) => Some(n.to_string()),
                _ => None,
            });
            if code.as_deref() == Some("PGRST116")
                && wire
                    .details
                    .as_deref()
                    .is_some_and(|d| d.contains("0 rows"))
            {
                return Err(Error::NotFound);
            }
            return Err(Error::Refused {
                status,
                code,
                message: wire
                    .message
                    .or(wire.msg)
                    .unwrap_or_else(|| format!("The server answered {status}.")),
                details: wire.details,
                hint: wire.hint,
            });
        }
    }
}

fn auth_error(e: AuthError) -> Error {
    match e {
        AuthError::Offline => Error::Network,
        AuthError::SignedOut | AuthError::Refused(_) => Error::SignedOut,
    }
}

/// The URL with its query encoded as a browser form (as supabase-js's URLSearchParams does).
fn url_for(base: &str, path: &str, params: &[(String, String)]) -> String {
    if params.is_empty() {
        return format!("{base}{path}");
    }
    let query = url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs(params.iter().map(|(k, v)| (k.as_str(), v.as_str())))
        .finish();
    format!("{base}{path}?{query}")
}

/// A table query: filters, order and limit, then fetch, single, insert, update or delete.
pub struct Query {
    client: Client,
    table: String,
    params: Vec<(String, String)>,
    order: Vec<String>,
}

impl Query {
    fn filter(mut self, column: &str, value: String) -> Self {
        self.params.push((column.to_string(), value));
        self
    }

    /// The columns; whitespace outside quotes is dropped, as postgrest-js does.
    pub fn select(mut self, columns: &str) -> Self {
        let mut quoted = false;
        let cleaned: String = columns
            .chars()
            .filter(|c| {
                if *c == '"' {
                    quoted = !quoted;
                }
                quoted || !c.is_whitespace()
            })
            .collect();
        self.params.push(("select".into(), cleaned));
        self
    }

    pub fn eq(self, column: &str, value: &str) -> Self {
        self.filter(column, format!("eq.{value}"))
    }

    pub fn neq(self, column: &str, value: &str) -> Self {
        self.filter(column, format!("neq.{value}"))
    }

    pub fn gt(self, column: &str, value: &str) -> Self {
        self.filter(column, format!("gt.{value}"))
    }

    pub fn gte(self, column: &str, value: &str) -> Self {
        self.filter(column, format!("gte.{value}"))
    }

    pub fn lt(self, column: &str, value: &str) -> Self {
        self.filter(column, format!("lt.{value}"))
    }

    /// `in.(…)`; a value with `,`, `(` or `)` is double-quoted, as postgrest-js does.
    pub fn in_(self, column: &str, values: &[&str]) -> Self {
        let list: Vec<String> = values
            .iter()
            .map(|v| {
                if v.contains([',', '(', ')']) {
                    format!("\"{v}\"")
                } else {
                    v.to_string()
                }
            })
            .collect();
        self.filter(column, format!("in.({})", list.join(",")))
    }

    pub fn is_null(self, column: &str) -> Self {
        self.filter(column, "is.null".into())
    }

    /// A raw `or=(…)` group; quote values with `pgrst_quoted`.
    pub fn or(mut self, filters: &str) -> Self {
        self.params.push(("or".into(), format!("({filters})")));
        self
    }

    pub fn order(mut self, column: &str, order: Order) -> Self {
        self.order.push(format!(
            "{column}.{}",
            if order == Order::Asc { "asc" } else { "desc" }
        ));
        self
    }

    pub fn limit(mut self, n: usize) -> Self {
        self.params.push(("limit".into(), n.to_string()));
        self
    }

    fn all_params(&self) -> Vec<(String, String)> {
        let mut out = Vec::new();
        let mut limit = None;
        for (k, v) in &self.params {
            if k == "limit" {
                limit = Some((k.clone(), v.clone()));
            } else {
                out.push((k.clone(), v.clone()));
            }
        }
        if !self.order.is_empty() {
            out.push(("order".into(), self.order.join(",")));
        }
        out.extend(limit);
        out
    }

    fn path(&self) -> String {
        format!("/rest/v1/{}", self.table)
    }

    /// The URL this query reads (for tests and logs without tokens).
    pub fn url(&self) -> String {
        url_for(&self.client.base, &self.path(), &self.all_params())
    }

    pub async fn fetch<T: DeserializeOwned>(self) -> Result<Vec<T>, Error> {
        let body = self
            .client
            .send("GET", &self.path(), &self.all_params(), None, None, None)
            .await?;
        parse(&body)
    }

    /// Exactly one row; none is `NotFound`.
    pub async fn single<T: DeserializeOwned>(self) -> Result<T, Error> {
        let body = self
            .client
            .send(
                "GET",
                &self.path(),
                &self.all_params(),
                None,
                Some("application/vnd.pgrst.object+json"),
                None,
            )
            .await?;
        parse(&body)
    }

    pub async fn insert(self, row: serde_json::Value) -> Result<(), Error> {
        self.client
            .send(
                "POST",
                &self.path(),
                &self.all_params(),
                Some(&row),
                None,
                Some("return=minimal"),
            )
            .await
            .map(|_| ())
    }

    pub async fn update(self, patch: serde_json::Value) -> Result<(), Error> {
        self.client
            .send(
                "PATCH",
                &self.path(),
                &self.all_params(),
                Some(&patch),
                None,
                Some("return=minimal"),
            )
            .await
            .map(|_| ())
    }

    /// An insert that answers the rows it wrote (`.insert().select()`).
    pub async fn insert_returning<T: DeserializeOwned>(
        self,
        row: serde_json::Value,
    ) -> Result<Vec<T>, Error> {
        let body = self
            .client
            .send(
                "POST",
                &self.path(),
                &self.all_params(),
                Some(&row),
                None,
                Some("return=representation"),
            )
            .await?;
        parse(&body)
    }

    /// An update that answers the rows it matched (`.update().select()`): none when the server's
    /// rules filtered every row out.
    pub async fn update_returning<T: DeserializeOwned>(
        self,
        patch: serde_json::Value,
    ) -> Result<Vec<T>, Error> {
        let body = self
            .client
            .send(
                "PATCH",
                &self.path(),
                &self.all_params(),
                Some(&patch),
                None,
                Some("return=representation"),
            )
            .await?;
        parse(&body)
    }

    pub async fn delete(self) -> Result<(), Error> {
        self.client
            .send(
                "DELETE",
                &self.path(),
                &self.all_params(),
                None,
                None,
                Some("return=minimal"),
            )
            .await
            .map(|_| ())
    }
}

fn parse<T: DeserializeOwned>(body: &str) -> Result<T, Error> {
    serde_json::from_str(body).map_err(|e| Error::Decode(e.to_string()))
}
