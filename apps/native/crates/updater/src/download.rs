//! Downloading an update zip beside the app (ND-6): streamed to a temp file, hashed as it
//! comes, stopped at the manifest's size, and deleted unless it matches the manifest exactly.

use std::future::Future;
use std::path::Path;
use std::time::Duration;

use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt as _;

use crate::check::NetError;
use crate::manifest::Manifest;
use crate::verify::{verify_download, Refusal, MAX_FILE_BYTES};

/// A download that sends nothing for this long is dropped as offline.
pub const IDLE_TIMEOUT: Duration = Duration::from_secs(60);

/// A download's body as it arrives.
pub trait Body: Send {
    /// The next chunk, or `None` at the end.
    fn chunk(&mut self) -> impl Future<Output = Result<Option<Vec<u8>>, NetError>> + Send;
}

/// Why a download was dropped. Its file is gone either way.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DownloadError {
    /// It doesn't match its manifest: too long, too short or the wrong bytes.
    Refused(Refusal),
    /// The connection broke off.
    Net(NetError),
    /// The disk refused (full, not writable).
    Io(String),
}

/// Streams `body` into `dest`, checking it against `manifest` (verified before): never more
/// than `manifest.size` bytes are written, and the whole must match its size and sha256. On
/// any failure `dest` is deleted, so nothing partial or wrong is left behind.
pub async fn download<B: Body>(
    mut body: B,
    manifest: &Manifest,
    dest: &Path,
) -> Result<(), DownloadError> {
    let result = write_checked(&mut body, manifest, dest).await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(dest).await;
    }
    result
}

async fn write_checked<B: Body>(
    body: &mut B,
    manifest: &Manifest,
    dest: &Path,
) -> Result<(), DownloadError> {
    if manifest.size > MAX_FILE_BYTES {
        return Err(DownloadError::Refused(Refusal::TooLarge));
    }
    let io = |e: std::io::Error| DownloadError::Io(e.to_string());
    let mut file = tokio::fs::File::create(dest).await.map_err(io)?;
    let mut hasher = Sha256::new();
    let mut size: u64 = 0;
    loop {
        let next = tokio::time::timeout(IDLE_TIMEOUT, body.chunk())
            .await
            .map_err(|_| DownloadError::Net(NetError::Offline))?
            .map_err(DownloadError::Net)?;
        let Some(bytes) = next else {
            break;
        };
        size += bytes.len() as u64;
        if size > manifest.size {
            return Err(DownloadError::Refused(Refusal::SizeMismatch));
        }
        hasher.update(&bytes);
        file.write_all(&bytes).await.map_err(io)?;
    }
    file.flush().await.map_err(io)?;
    file.sync_all().await.map_err(io)?;
    drop(file);
    verify_download(size, &hasher.finalize().into(), manifest).map_err(DownloadError::Refused)
}
