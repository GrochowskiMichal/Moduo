//! The update server over HTTPS (ND-6): reqwest on the workspace's rustls and ring, as the
//! auth and Supabase crates use it.

use std::time::Duration;

use crate::check::{Answer, NetError, Transport};
use crate::download::Body;
use crate::verify::Offer;

/// How long a check may take, end to end.
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

/// The real transport.
#[derive(Clone)]
pub struct HttpTransport {
    client: reqwest::Client,
}

impl Default for HttpTransport {
    fn default() -> Self {
        Self::new()
    }
}

impl HttpTransport {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .build()
            .unwrap_or_default();
        Self { client }
    }
}

/// A failure the server caused (an answer we can't read) or the network (everything else).
fn net(err: reqwest::Error) -> NetError {
    if err.is_status() || err.is_decode() {
        NetError::Server(err.to_string())
    } else {
        NetError::Offline
    }
}

/// An offer's body: `{status:"update", build, version, manifest, signature, url}`.
pub fn parse_answer(body: &[u8]) -> Result<Answer, NetError> {
    let bad = |what: &str| NetError::Server(format!("unreadable offer: {what}"));
    let value: serde_json::Value = serde_json::from_slice(body).map_err(|_| bad("not JSON"))?;
    if value.get("status").and_then(|s| s.as_str()) != Some("update") {
        return Err(bad("status"));
    }
    let offer: Offer = serde_json::from_value(value).map_err(|_| bad("fields"))?;
    Ok(Answer::Offer(offer))
}

impl Transport for HttpTransport {
    type Body = HttpBody;

    async fn check(&self, url: &str) -> Result<Answer, NetError> {
        let response = self
            .client
            .get(url)
            .timeout(CHECK_TIMEOUT)
            .send()
            .await
            .map_err(net)?;
        match response.status().as_u16() {
            204 => Ok(Answer::NoUpdate),
            200 => parse_answer(&response.bytes().await.map_err(net)?),
            status => Err(NetError::Server(format!("HTTP {status}"))),
        }
    }

    async fn download(&self, url: &str) -> Result<HttpBody, NetError> {
        let response = self.client.get(url).send().await.map_err(net)?;
        if !response.status().is_success() {
            return Err(NetError::Server(format!(
                "HTTP {}",
                response.status().as_u16()
            )));
        }
        Ok(HttpBody(response))
    }
}

/// A download streaming from the server.
pub struct HttpBody(reqwest::Response);

impl Body for HttpBody {
    async fn chunk(&mut self) -> Result<Option<Vec<u8>>, NetError> {
        self.0
            .chunk()
            .await
            .map(|c| c.map(|b| b.to_vec()))
            .map_err(net)
    }
}
