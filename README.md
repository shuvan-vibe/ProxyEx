# ProxyEx

A lightweight, **browser-only** Chrome Manifest V3 proxy extension with a ~570 KB Rust Native Messaging helper for full **HTTP**, **HTTPS**, and **authenticated SOCKS5 (`socks5://user:pass@host:port`)** support—without ever modifying your operating system's network or VPN settings.

---

## Key Features

- **Browser-Only Routing**: Routes only your Chrome browser traffic (and only the sites you specify). Other apps and your PC's system proxy remain completely untouched.
- **HTTP, HTTPS & Authenticated SOCKS5**: Full support for `http://`, `https://`, and `socks5://` proxies—including RFC 1929 username/password SOCKS5 authentication via the lightweight local Rust helper.
- **Multi-Proxy Switching & Quick Paste**: Add multiple proxy profiles, paste `socks5://user:pass@host:port` (or `http://...`, `host:port:user:pass`) to auto-fill all fields, and switch in one click.
- **Live Exit IP & Ping Checks**: Each proxy card displays its resolved exit IP, country code, and round-trip latency (`ms`) using parallel multi-endpoint probing (`ip-api.com`, `api.ipify.org`, `checkip.amazonaws.com`, `icanhazip.com`).
- **Include-Only & Bypass Site Rules**:
  - **Bypass Mode**: Route all Chrome traffic through the active proxy *except* listed sites.
  - **Only Listed Sites Mode**: Route *only* matching sites through the proxy while everything else connects directly.
  - Supports wildcards (`*.example.com`, `*://*.example.com/api/*`), one-click current-tab rule toggling, and a **Live Rule Tester** in the Options dashboard.
- **WebRTC IP Leak Protection**: Automatically applies Chrome's `disable_non_proxied_udp` WebRTC policy while connected (toggleable in Settings) to prevent real IP leaks on sites like `ipleak.net`.
- **Auto-Connect on Chrome Startup**: Reconnect automatically to your last-used or pinned default proxy when Chrome launches, or stay Direct when disabled.
- **Minimal Graphite & Indigo UI**: Clean dark interface with a subtle toolbar status dot when connected (no clunky `"ON"` badge).

---

## Architecture

```text
Chrome Extension (MV3, React + TypeScript + Tailwind)
  ├── Popup & Options Dashboard   → Proxy management, rules, live URL tester, settings
  ├── Background Service Worker   → Dynamic PAC routing, HTTP/HTTPS auth, WebRTC policy, auto-connect
  └── Native Messaging Bridge     → Talks to local Rust helper (starts/stops automatically with Chrome)
        │
        ▼
proxyex-bridge (Rust / Tokio, ~570 KB)
  ├── Localhost Relay (127.0.0.1) → RFC 1929 SOCKS5 username/password auth & HTTP tunneling
  └── Parallel IP & Ping Prober   → Fast concurrent exit IP + latency checks
```

> **Why a tiny Rust helper?** Chromium does not natively support RFC 1929 username/password authentication for SOCKS5 proxies. `proxyex-bridge` listens strictly on `127.0.0.1` on an OS-assigned ephemeral port, starts automatically when Chrome needs it, and exits cleanly when Chrome closes.

---

## Prerequisites

- [Node.js](https://nodejs.org/) (v20+)
- [Rust & Cargo](https://rustup.rs/) (only needed to build the local SOCKS5 auth helper)
- Google Chrome (or Chromium-based browser such as Brave / Edge)

---

## Installation & Build

### 1. Clone & Build the Extension

```bash
git clone https://github.com/shuvan-vibe/ProxyEx.git
cd ProxyEx
npm install
npm run build
```

This generates the ready-to-load Chrome extension in `dist/`.

### 2. Load into Chrome

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the **`dist`** folder inside your cloned repository.
4. Copy the 32-character **Extension ID** shown on the ProxyEx card.

### 3. Install the Local Rust Helper (Windows — One-Time, No Admin Required)

Needed for **authenticated SOCKS5 (`socks5://user:pass@host:port`)** and fast parallel ping checks:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-bridge.ps1 -ExtensionId <YOUR_EXTENSION_ID>
```

The script compiles `bridge/target/release/proxyex-bridge.exe`, copies it to `%LOCALAPPDATA%\ProxyEx\`, and registers the Chrome Native Messaging host under `HKCU` (current user only).

After running it, open **ProxyEx → Settings** and click the refresh button next to **Rust SOCKS5 Helper** to verify it shows **Connected**.

---

## Development & Testing

### Extension (TypeScript + Vitest)
```bash
npm run typecheck
npm run test
npm run build
```

### Rust Helper (`bridge/`)
```bash
cd bridge
cargo test
cargo build --release
```

---

## Privacy & Security

- All proxy profiles, credentials, and site rules are stored locally in `chrome.storage.local`—nothing is sent to any third-party server other than your configured proxies and public IP-check endpoints when you test a proxy.
- The local Rust relay binds strictly to `127.0.0.1` and is unreachable from external networks.
- Domain hostnames are forwarded directly to SOCKS5 servers (`ATYP = 0x03`) to avoid local DNS leaks.

---

## License

Released under the [MIT License](./LICENSE).
