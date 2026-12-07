mod probe;
mod relay;
mod socks5;
mod types;

use crate::probe::probe_proxy;
use crate::relay::RelayServer;
use crate::types::{NativeRequest, NativeResponse};
use std::io::{self, Read, Write};
use std::sync::Arc;
use tokio::sync::mpsc;

fn read_native_message<R: Read>(reader: &mut R) -> io::Result<Option<NativeRequest>> {
    let mut len_buf = [0u8; 4];
    match reader.read_exact(&mut len_buf) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }

    let len = u32::from_le_bytes(len_buf) as usize;
    if len == 0 || len > 1_048_576 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("Invalid native message length: {len}"),
        ));
    }

    let mut payload = vec![0u8; len];
    reader.read_exact(&mut payload)?;

    let req: NativeRequest = serde_json::from_slice(&payload)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
    Ok(Some(req))
}

fn write_native_message<W: Write>(writer: &mut W, msg: &NativeResponse) -> io::Result<()> {
    let bytes = serde_json::to_vec(msg)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
    let len = (bytes.len() as u32).to_le_bytes();
    writer.write_all(&len)?;
    writer.write_all(&bytes)?;
    writer.flush()
}

#[tokio::main]
async fn main() {
    let relay = match RelayServer::start().await {
        Ok(r) => Arc::new(r),
        Err(e) => {
            eprintln!("Failed to start local relay: {e}");
            std::process::exit(1);
        }
    };

    let (tx, mut rx) = mpsc::unbounded_channel::<NativeResponse>();

    // Dedicated stdout writer task
    let writer_handle = tokio::task::spawn_blocking(move || {
        let mut stdout = io::stdout().lock();
        while let Some(resp) = rx.blocking_recv() {
            if write_native_message(&mut stdout, &resp).is_err() {
                break;
            }
        }
    });

    // Stdin reader on blocking thread so async tasks run concurrently
    let relay_ref = Arc::clone(&relay);
    let tx_ref = tx.clone();
    let rt_handle = tokio::runtime::Handle::current();

    let _ = tokio::task::spawn_blocking(move || {
        let mut stdin = io::stdin().lock();
        while let Ok(Some(req)) = read_native_message(&mut stdin) {
            let relay_clone = Arc::clone(&relay_ref);
            let tx_clone = tx_ref.clone();

            rt_handle.spawn(async move {
                let response = match req.action.as_str() {
                    "PING_BRIDGE" => NativeResponse::success(req.id, relay_clone.port),
                    "SET_UPSTREAM" => match req.proxy {
                        Some(proxy) => {
                            *relay_clone.upstream.write().await = Some(proxy);
                            NativeResponse::success(req.id, relay_clone.port)
                        }
                        None => NativeResponse::err(req.id, "Missing proxy configuration"),
                    },
                    "CLEAR_UPSTREAM" => {
                        *relay_clone.upstream.write().await = None;
                        NativeResponse::success(req.id, relay_clone.port)
                    }
                    "PROBE_PROXY" => match req.proxy {
                        Some(proxy) => match probe_proxy(&proxy).await {
                            Ok(result) => NativeResponse::probe_ok(req.id, result),
                            Err(e) => NativeResponse::err(req.id, e),
                        },
                        None => NativeResponse::err(req.id, "Missing proxy to probe"),
                    },
                    other => NativeResponse::err(req.id, format!("Unknown action: {other}")),
                };

                let _ = tx_clone.send(response);
            });
        }
    })
    .await;

    drop(tx);
    let _ = writer_handle.await;
}
