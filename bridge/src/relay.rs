use crate::socks5::connect_via_socks5;
use crate::types::UpstreamProxy;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use std::io;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::RwLock;

pub type SharedUpstream = Arc<RwLock<Option<UpstreamProxy>>>;

pub struct RelayServer {
    pub port: u16,
    pub upstream: SharedUpstream,
}

impl RelayServer {
    pub async fn start() -> io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let port = listener.local_addr()?.port();
        let upstream: SharedUpstream = Arc::new(RwLock::new(None));
        let upstream_clone = Arc::clone(&upstream);

        tokio::spawn(async move {
            loop {
                match listener.accept().await {
                    Ok((client, _)) => {
                        let _ = client.set_nodelay(true);
                        let up = Arc::clone(&upstream_clone);
                        tokio::spawn(async move {
                            let _ = handle_client(client, up).await;
                        });
                    }
                    Err(_) => break,
                }
            }
        });

        Ok(Self { port, upstream })
    }
}

pub fn build_proxy_auth_header(proxy: &UpstreamProxy) -> Option<String> {
    let user = proxy.username.as_deref().filter(|u| !u.is_empty())?;
    let pass = proxy.password.as_deref().unwrap_or_default();
    let encoded = BASE64.encode(format!("{user}:{pass}"));
    Some(format!("Proxy-Authorization: Basic {encoded}\r\n"))
}

async fn read_http_head(stream: &mut TcpStream) -> io::Result<Vec<u8>> {
    let mut buf = Vec::with_capacity(2048);
    let mut chunk = [0u8; 1024];

    loop {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "Client closed before sending HTTP headers",
            ));
        }
        buf.extend_from_slice(&chunk[..n]);
        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
            return Ok(buf);
        }
        if buf.len() > 65_536 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "HTTP header too large",
            ));
        }
    }
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n").map(|i| i + 4)
}

fn parse_host_port(authority: &str, default_port: u16) -> Option<(String, u16)> {
    let trimmed = authority.trim();
    if let Some(rest) = trimmed.strip_prefix('[') {
        // IPv6 literal: [::1]:443
        let end_bracket = rest.find(']')?;
        let host = rest[..end_bracket].to_string();
        let after = &rest[end_bracket + 1..];
        let port = if let Some(p) = after.strip_prefix(':') {
            p.parse::<u16>().ok()?
        } else {
            default_port
        };
        return Some((host, port));
    }

    if let Some((h, p)) = trimmed.rsplit_once(':') {
        if let Ok(port) = p.parse::<u16>() {
            return Some((h.to_string(), port));
        }
    }

    Some((trimmed.to_string(), default_port))
}

fn parse_http_target(target: &str, headers: &str) -> Option<(String, u16, String)> {
    // Absolute URI: http://example.com:8080/path?q=1
    if let Some(rest) = target.strip_prefix("http://") {
        let (authority, path) = match rest.find('/') {
            Some(idx) => (&rest[..idx], &rest[idx..]),
            None => (rest, "/"),
        };
        let (host, port) = parse_host_port(authority, 80)?;
        return Some((host, port, path.to_string()));
    }

    // Fallback: look for Host header
    for line in headers.lines().skip(1) {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("host") {
                let (host, port) = parse_host_port(v.trim(), 80)?;
                return Some((host, port, target.to_string()));
            }
        }
    }

    None
}

async fn connect_via_http_proxy_connect(
    proxy: &UpstreamProxy,
    target_host: &str,
    target_port: u16,
) -> io::Result<TcpStream> {
    let mut upstream = TcpStream::connect((proxy.host.as_str(), proxy.port)).await?;
    let _ = upstream.set_nodelay(true);

    let auth = build_proxy_auth_header(proxy).unwrap_or_default();
    let connect_req = format!(
        "CONNECT {target_host}:{target_port} HTTP/1.1\r\nHost: {target_host}:{target_port}\r\n{auth}Proxy-Connection: Keep-Alive\r\n\r\n"
    );
    upstream.write_all(connect_req.as_bytes()).await?;

    let resp = read_http_head(&mut upstream).await?;
    let first_line = String::from_utf8_lossy(&resp)
        .lines()
        .next()
        .unwrap_or_default()
        .to_string();

    if !first_line.contains(" 200") {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            format!("Upstream HTTP proxy CONNECT failed: {first_line}"),
        ));
    }

    Ok(upstream)
}

async fn handle_client(mut client: TcpStream, shared_upstream: SharedUpstream) -> io::Result<()> {
    let proxy = match shared_upstream.read().await.clone() {
        Some(p) => p,
        None => {
            let _ = client
                .write_all(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n")
                .await;
            return Ok(());
        }
    };

    let raw = read_http_head(&mut client).await?;
    let header_end = find_header_end(&raw).unwrap_or(raw.len());
    let head_str = String::from_utf8_lossy(&raw[..header_end]);
    let trailing_body = &raw[header_end..];

    let first_line = head_str.lines().next().unwrap_or_default();
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or_default();
    let target = parts.next().unwrap_or_default();
    let version = parts.next().unwrap_or("HTTP/1.1");

    if method.eq_ignore_ascii_case("CONNECT") {
        let Some((target_host, target_port)) = parse_host_port(target, 443) else {
            let _ = client
                .write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
                .await;
            return Ok(());
        };

        let upstream_res = if proxy.protocol.eq_ignore_ascii_case("socks5") {
            connect_via_socks5(
                &proxy.host,
                proxy.port,
                proxy.username.as_deref(),
                proxy.password.as_deref(),
                &target_host,
                target_port,
            )
            .await
        } else {
            connect_via_http_proxy_connect(&proxy, &target_host, target_port).await
        };

        match upstream_res {
            Ok(mut upstream) => {
                client
                    .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                    .await?;
                if !trailing_body.is_empty() {
                    upstream.write_all(trailing_body).await?;
                }
                let _ = tokio::io::copy_bidirectional(&mut client, &mut upstream).await;
            }
            Err(_) => {
                let _ = client
                    .write_all(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n")
                    .await;
            }
        }
        return Ok(());
    }

    // Plain HTTP request (GET, POST, etc.)
    if proxy.protocol.eq_ignore_ascii_case("socks5") {
        let Some((target_host, target_port, origin_path)) = parse_http_target(target, &head_str)
        else {
            let _ = client
                .write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
                .await;
            return Ok(());
        };

        match connect_via_socks5(
            &proxy.host,
            proxy.port,
            proxy.username.as_deref(),
            proxy.password.as_deref(),
            &target_host,
            target_port,
        )
        .await
        {
            Ok(mut upstream) => {
                let mut rebuilt = format!("{method} {origin_path} {version}\r\n");
                for line in head_str.lines().skip(1) {
                    if line.is_empty() {
                        continue;
                    }
                    let lower = line.to_ascii_lowercase();
                    if lower.starts_with("proxy-connection:") || lower.starts_with("proxy-authorization:") {
                        continue;
                    }
                    rebuilt.push_str(line);
                    rebuilt.push_str("\r\n");
                }
                rebuilt.push_str("\r\n");

                upstream.write_all(rebuilt.as_bytes()).await?;
                if !trailing_body.is_empty() {
                    upstream.write_all(trailing_body).await?;
                }
                let _ = tokio::io::copy_bidirectional(&mut client, &mut upstream).await;
            }
            Err(_) => {
                let _ = client
                    .write_all(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n")
                    .await;
            }
        }
    } else {
        // Forward to upstream HTTP proxy with Proxy-Authorization
        match TcpStream::connect((proxy.host.as_str(), proxy.port)).await {
            Ok(mut upstream) => {
                let _ = upstream.set_nodelay(true);
                let mut rebuilt = format!("{first_line}\r\n");
                if let Some(auth) = build_proxy_auth_header(&proxy) {
                    rebuilt.push_str(&auth);
                }
                for line in head_str.lines().skip(1) {
                    if line.is_empty() {
                        continue;
                    }
                    if line.to_ascii_lowercase().starts_with("proxy-authorization:") {
                        continue;
                    }
                    rebuilt.push_str(line);
                    rebuilt.push_str("\r\n");
                }
                rebuilt.push_str("\r\n");

                upstream.write_all(rebuilt.as_bytes()).await?;
                if !trailing_body.is_empty() {
                    upstream.write_all(trailing_body).await?;
                }
                let _ = tokio::io::copy_bidirectional(&mut client, &mut upstream).await;
            }
            Err(_) => {
                let _ = client
                    .write_all(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n")
                    .await;
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_basic_proxy_auth_header() {
        let proxy = UpstreamProxy {
            protocol: "http".into(),
            host: "1.2.3.4".into(),
            port: 8080,
            username: Some("user".into()),
            password: Some("pass".into()),
        };
        assert_eq!(
            build_proxy_auth_header(&proxy).as_deref(),
            Some("Proxy-Authorization: Basic dXNlcjpwYXNz\r\n")
        );
    }

    #[test]
    fn parses_ipv4_domain_and_ipv6_authorities() {
        assert_eq!(
            parse_host_port("example.com:443", 80),
            Some(("example.com".into(), 443))
        );
        assert_eq!(
            parse_host_port("[::1]:8443", 443),
            Some(("::1".into(), 8443))
        );
        assert_eq!(
            parse_host_port("127.0.0.1", 80),
            Some(("127.0.0.1".into(), 80))
        );
    }
}
