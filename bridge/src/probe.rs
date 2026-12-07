use crate::relay::build_proxy_auth_header;
use crate::socks5::connect_via_socks5;
use crate::types::{ProbeResult, UpstreamProxy};
use serde::Deserialize;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct IpApiResponse {
    status: Option<String>,
    query: Option<String>,
    country_code: Option<String>,
    isp: Option<String>,
}

#[derive(Deserialize)]
struct IpifyResponse {
    ip: String,
}

async fn http_get_through_proxy(
    proxy: &UpstreamProxy,
    target_host: &str,
    path: &str,
    per_req_timeout: Duration,
) -> Result<(String, u64), String> {
    tokio::time::timeout(per_req_timeout, async {
        let start = Instant::now();

        let mut stream = if proxy.protocol.eq_ignore_ascii_case("socks5") {
            let mut s = connect_via_socks5(
                &proxy.host,
                proxy.port,
                proxy.username.as_deref(),
                proxy.password.as_deref(),
                target_host,
                80,
            )
            .await
            .map_err(|e| e.to_string())?;

            let req = format!(
                "GET {path} HTTP/1.1\r\nHost: {target_host}\r\nUser-Agent: ProxyEx/1.0\r\nAccept: */*\r\nConnection: close\r\n\r\n"
            );
            s.write_all(req.as_bytes())
                .await
                .map_err(|e| e.to_string())?;
            s
        } else {
            let mut s = TcpStream::connect((proxy.host.as_str(), proxy.port))
                .await
                .map_err(|e| format!("Failed to reach proxy: {e}"))?;
            let _ = s.set_nodelay(true);

            let auth = build_proxy_auth_header(proxy).unwrap_or_default();
            let req = format!(
                "GET http://{target_host}{path} HTTP/1.1\r\nHost: {target_host}\r\n{auth}User-Agent: ProxyEx/1.0\r\nAccept: */*\r\nConnection: close\r\n\r\n"
            );
            s.write_all(req.as_bytes())
                .await
                .map_err(|e| e.to_string())?;
            s
        };

        let mut raw = Vec::with_capacity(1024);
        let mut buf = [0u8; 1024];
        loop {
            let n = stream.read(&mut buf).await.map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            raw.extend_from_slice(&buf[..n]);
            if raw.len() > 32_768 {
                break;
            }
        }

        let ping_ms = start.elapsed().as_millis() as u64;
        let text = String::from_utf8_lossy(&raw).to_string();

        let Some((headers, body)) = text.split_once("\r\n\r\n") else {
            return Err("Malformed HTTP response from proxy".into());
        };

        let status_line = headers.lines().next().unwrap_or_default();
        if status_line.contains(" 407") {
            return Err("Proxy authentication failed (407)".into());
        }
        if !status_line.contains(" 200") {
            return Err(format!("Unexpected proxy response: {status_line}"));
        }

        let cleaned_body = if headers
            .to_ascii_lowercase()
            .contains("transfer-encoding: chunked")
        {
            decode_chunked_body(body).unwrap_or_else(|| body.trim().to_string())
        } else {
            body.trim().to_string()
        };

        Ok((cleaned_body, ping_ms))
    })
    .await
    .map_err(|_| format!("{target_host} timed out"))?
}

fn decode_chunked_body(input: &str) -> Option<String> {
    let mut out = String::new();
    let mut rest = input;
    loop {
        let (size_line, after_size) = rest.split_once("\r\n")?;
        let size = usize::from_str_radix(size_line.trim(), 16).ok()?;
        if size == 0 {
            break;
        }
        if after_size.len() < size {
            return None;
        }
        out.push_str(&after_size[..size]);
        rest = after_size[size..].strip_prefix("\r\n").unwrap_or("");
    }
    Some(out)
}

fn extract_plain_ip(body: &str) -> Option<String> {
    let candidate = body.trim();
    if candidate.parse::<std::net::IpAddr>().is_ok() {
        Some(candidate.to_string())
    } else {
        None
    }
}

async fn try_ip_api(proxy: &UpstreamProxy) -> Result<ProbeResult, String> {
    let (body, ping_ms) = http_get_through_proxy(
        proxy,
        "ip-api.com",
        "/json?fields=status,query,countryCode,isp",
        Duration::from_secs(4),
    )
    .await?;

    let parsed: IpApiResponse =
        serde_json::from_str(&body).map_err(|_| "Invalid ip-api JSON".to_string())?;
    if parsed.status.as_deref() == Some("success") {
        if let Some(ip) = parsed.query {
            return Ok(ProbeResult {
                ip,
                country_code: parsed.country_code,
                isp: parsed.isp,
                ping_ms,
            });
        }
    }
    Err("ip-api lookup failed".into())
}

async fn try_ipify(proxy: &UpstreamProxy) -> Result<ProbeResult, String> {
    let (body, ping_ms) = http_get_through_proxy(
        proxy,
        "api.ipify.org",
        "/?format=json",
        Duration::from_secs(4),
    )
    .await?;

    let parsed: IpifyResponse =
        serde_json::from_str(&body).map_err(|_| "Invalid ipify JSON".to_string())?;
    Ok(ProbeResult {
        ip: parsed.ip,
        country_code: None,
        isp: None,
        ping_ms,
    })
}

async fn try_plain_ip_endpoint(
    proxy: &UpstreamProxy,
    host: &str,
    path: &str,
) -> Result<ProbeResult, String> {
    let (body, ping_ms) =
        http_get_through_proxy(proxy, host, path, Duration::from_secs(4)).await?;
    let ip = extract_plain_ip(&body).ok_or_else(|| format!("Invalid IP from {host}"))?;
    Ok(ProbeResult {
        ip,
        country_code: None,
        isp: None,
        ping_ms,
    })
}

/// Probes the proxy by racing multiple globally reachable IP endpoints in parallel.
/// Returns as soon as ip-api responds (for country/ISP metadata), or within 600ms
/// after the first fallback IP endpoint succeeds so blocked endpoints never stall the UI.
pub async fn probe_proxy(proxy: &UpstreamProxy) -> Result<ProbeResult, String> {
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(bool, Result<ProbeResult, String>)>();

    let spawn_probe = |is_primary: bool,
                       tx: tokio::sync::mpsc::UnboundedSender<(bool, Result<ProbeResult, String>)>,
                       fut: std::pin::Pin<
        Box<dyn std::future::Future<Output = Result<ProbeResult, String>> + Send>,
    >| {
        tokio::spawn(async move {
            let _ = tx.send((is_primary, fut.await));
        });
    };

    let p1 = proxy.clone();
    let p2 = proxy.clone();
    let p3 = proxy.clone();
    let p4 = proxy.clone();

    spawn_probe(true, tx.clone(), Box::pin(async move { try_ip_api(&p1).await }));
    spawn_probe(false, tx.clone(), Box::pin(async move { try_ipify(&p2).await }));
    spawn_probe(
        false,
        tx.clone(),
        Box::pin(async move { try_plain_ip_endpoint(&p3, "checkip.amazonaws.com", "/").await }),
    );
    spawn_probe(
        false,
        tx.clone(),
        Box::pin(async move { try_plain_ip_endpoint(&p4, "icanhazip.com", "/").await }),
    );
    drop(tx);

    let mut fallback_ok: Option<ProbeResult> = None;
    let mut auth_error: Option<String> = None;
    let mut last_error: Option<String> = None;

    loop {
        let next_msg = if fallback_ok.is_some() {
            // We already have a valid IP + ping; wait briefly for ip-api country enrichment
            match tokio::time::timeout(Duration::from_millis(600), rx.recv()).await {
                Ok(Some(msg)) => msg,
                _ => return Ok(fallback_ok.unwrap()),
            }
        } else {
            match rx.recv().await {
                Some(msg) => msg,
                None => break,
            }
        };

        match next_msg {
            (true, Ok(res)) => return Ok(res),
            (false, Ok(res)) => {
                if fallback_ok.is_none() {
                    fallback_ok = Some(res);
                }
            }
            (_, Err(err)) => {
                if err.to_ascii_lowercase().contains("auth") {
                    auth_error = Some(err);
                } else {
                    last_error = Some(err);
                }
            }
        }
    }

    if let Some(res) = fallback_ok {
        return Ok(res);
    }
    if let Some(err) = auth_error {
        return Err(err);
    }
    Err(last_error.unwrap_or_else(|| "Connection timed out or proxy unreachable".into()))
}
