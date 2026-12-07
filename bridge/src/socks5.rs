use std::io;
use std::net::IpAddr;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

/// Connects to `target_host:target_port` through an upstream SOCKS5 proxy,
/// supporting both No-Auth (RFC 1928) and Username/Password Auth (RFC 1929).
pub async fn connect_via_socks5(
    proxy_host: &str,
    proxy_port: u16,
    username: Option<&str>,
    password: Option<&str>,
    target_host: &str,
    target_port: u16,
) -> io::Result<TcpStream> {
    let mut stream = TcpStream::connect((proxy_host, proxy_port)).await?;
    let _ = stream.set_nodelay(true);

    let has_auth = username.is_some_and(|u| !u.is_empty());

    // 1. Greeting: VER=0x05, NMETHODS, METHODS
    if has_auth {
        stream.write_all(&[0x05, 0x02, 0x00, 0x02]).await?;
    } else {
        stream.write_all(&[0x05, 0x01, 0x00]).await?;
    }

    let mut greeting_resp = [0u8; 2];
    stream.read_exact(&mut greeting_resp).await?;

    if greeting_resp[0] != 0x05 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("Invalid SOCKS5 version: {}", greeting_resp[0]),
        ));
    }

    match greeting_resp[1] {
        0x00 => {
            // No authentication required
        }
        0x02 => {
            // RFC 1929 Username/Password authentication
            let user = username.unwrap_or_default().as_bytes();
            let pass = password.unwrap_or_default().as_bytes();
            if user.len() > 255 || pass.len() > 255 {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    "SOCKS5 username/password exceeds 255 bytes",
                ));
            }

            let mut auth_req = Vec::with_capacity(3 + user.len() + pass.len());
            auth_req.push(0x01); // Subnegotiation version 1
            auth_req.push(user.len() as u8);
            auth_req.extend_from_slice(user);
            auth_req.push(pass.len() as u8);
            auth_req.extend_from_slice(pass);

            stream.write_all(&auth_req).await?;

            let mut auth_resp = [0u8; 2];
            stream.read_exact(&mut auth_resp).await?;
            if auth_resp[1] != 0x00 {
                return Err(io::Error::new(
                    io::ErrorKind::PermissionDenied,
                    "SOCKS5 authentication failed (invalid username or password)",
                ));
            }
        }
        0xFF => {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "SOCKS5 server rejected all authentication methods",
            ));
        }
        other => {
            return Err(io::Error::new(
                io::ErrorKind::Unsupported,
                format!("Unsupported SOCKS5 auth method: 0x{other:02x}"),
            ));
        }
    }

    // 2. CONNECT request: VER=0x05, CMD=0x01 (CONNECT), RSV=0x00, ATYP, DST.ADDR, DST.PORT
    let mut req = Vec::with_capacity(7 + target_host.len());
    req.extend_from_slice(&[0x05, 0x01, 0x00]);

    if let Ok(ip) = target_host.parse::<IpAddr>() {
        match ip {
            IpAddr::V4(v4) => {
                req.push(0x01);
                req.extend_from_slice(&v4.octets());
            }
            IpAddr::V6(v6) => {
                req.push(0x04);
                req.extend_from_slice(&v6.octets());
            }
        }
    } else {
        let host_bytes = target_host.as_bytes();
        if host_bytes.len() > 255 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Target hostname exceeds 255 bytes",
            ));
        }
        req.push(0x03); // Domain name (prevents local DNS leaks)
        req.push(host_bytes.len() as u8);
        req.extend_from_slice(host_bytes);
    }

    req.extend_from_slice(&target_port.to_be_bytes());
    stream.write_all(&req).await?;

    // 3. CONNECT reply
    let mut head = [0u8; 4];
    stream.read_exact(&mut head).await?;

    if head[0] != 0x05 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Invalid SOCKS5 reply version",
        ));
    }

    if head[1] != 0x00 {
        let reason = match head[1] {
            0x01 => "general SOCKS server failure",
            0x02 => "connection not allowed by ruleset",
            0x03 => "network unreachable",
            0x04 => "host unreachable",
            0x05 => "connection refused",
            0x06 => "TTL expired",
            0x07 => "command not supported",
            0x08 => "address type not supported",
            _ => "unknown SOCKS5 error",
        };
        return Err(io::Error::new(
            io::ErrorKind::ConnectionRefused,
            format!("SOCKS5 connect error (0x{:02x}): {reason}", head[1]),
        ));
    }

    // Drain BND.ADDR + BND.PORT
    match head[3] {
        0x01 => {
            let mut buf = [0u8; 6];
            stream.read_exact(&mut buf).await?;
        }
        0x03 => {
            let mut len = [0u8; 1];
            stream.read_exact(&mut len).await?;
            let mut buf = vec![0u8; len[0] as usize + 2];
            stream.read_exact(&mut buf).await?;
        }
        0x04 => {
            let mut buf = [0u8; 18];
            stream.read_exact(&mut buf).await?;
        }
        atyp => {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                format!("Invalid SOCKS5 reply address type: 0x{atyp:02x}"),
            ));
        }
    }

    Ok(stream)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    async fn spawn_mock_socks5_auth_server(
        expected_user: &'static str,
        expected_pass: &'static str,
    ) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        tokio::spawn(async move {
            if let Ok((mut socket, _)) = listener.accept().await {
                // Read greeting
                let mut hdr = [0u8; 2];
                socket.read_exact(&mut hdr).await.unwrap();
                let mut methods = vec![0u8; hdr[1] as usize];
                socket.read_exact(&mut methods).await.unwrap();

                if !methods.contains(&0x02) {
                    socket.write_all(&[0x05, 0xFF]).await.unwrap();
                    return;
                }
                // Select RFC 1929 username/password auth
                socket.write_all(&[0x05, 0x02]).await.unwrap();

                // Read RFC 1929 auth
                let mut ver_ulen = [0u8; 2];
                socket.read_exact(&mut ver_ulen).await.unwrap();
                let mut ubuf = vec![0u8; ver_ulen[1] as usize];
                socket.read_exact(&mut ubuf).await.unwrap();
                let mut plen = [0u8; 1];
                socket.read_exact(&mut plen).await.unwrap();
                let mut pbuf = vec![0u8; plen[0] as usize];
                socket.read_exact(&mut pbuf).await.unwrap();

                let ok = ubuf == expected_user.as_bytes() && pbuf == expected_pass.as_bytes();
                if !ok {
                    socket.write_all(&[0x01, 0x01]).await.unwrap();
                    return;
                }
                socket.write_all(&[0x01, 0x00]).await.unwrap();

                // Read CONNECT request
                let mut req_head = [0u8; 4];
                socket.read_exact(&mut req_head).await.unwrap();
                match req_head[3] {
                    0x01 => {
                        let mut b = [0u8; 6];
                        socket.read_exact(&mut b).await.unwrap();
                    }
                    0x03 => {
                        let mut l = [0u8; 1];
                        socket.read_exact(&mut l).await.unwrap();
                        let mut b = vec![0u8; l[0] as usize + 2];
                        socket.read_exact(&mut b).await.unwrap();
                    }
                    _ => {}
                }

                // Reply success (bound 127.0.0.1:0)
                socket
                    .write_all(&[0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0])
                    .await
                    .unwrap();

                // Echo 4 bytes to confirm tunnel works
                let mut payload = [0u8; 4];
                if socket.read_exact(&mut payload).await.is_ok() {
                    let _ = socket.write_all(&payload).await;
                }
            }
        });

        port
    }

    #[tokio::test]
    async fn socks5_rfc1929_auth_succeeds_and_tunnels() {
        let port = spawn_mock_socks5_auth_server("alice", "s3cr3t").await;
        let mut stream = connect_via_socks5(
            "127.0.0.1",
            port,
            Some("alice"),
            Some("s3cr3t"),
            "example.com",
            443,
        )
        .await
        .expect("SOCKS5 auth should succeed");

        stream.write_all(b"PING").await.unwrap();
        let mut reply = [0u8; 4];
        stream.read_exact(&mut reply).await.unwrap();
        assert_eq!(&reply, b"PING");
    }

    #[tokio::test]
    async fn socks5_rfc1929_auth_rejects_bad_password() {
        let port = spawn_mock_socks5_auth_server("alice", "s3cr3t").await;
        let err = connect_via_socks5(
            "127.0.0.1",
            port,
            Some("alice"),
            Some("wrong"),
            "example.com",
            443,
        )
        .await
        .expect_err("SOCKS5 auth should fail with wrong password");

        assert_eq!(err.kind(), io::ErrorKind::PermissionDenied);
    }
}
