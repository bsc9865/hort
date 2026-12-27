//! The `hort://` protocol (ADR 0083): the bundled web app plus `/api/*` passed on to the Hort
//! server. The web app keeps using relative URLs and its normal session; the session cookie
//! lives here and never reaches the web view.

use crate::store::Store;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::http::{header, HeaderMap, HeaderValue, Request, Response, StatusCode};
use tauri::{AppHandle, Emitter, Manager, Runtime};

const SESSION_COOKIES: [&str; 2] = ["hort_session", "__Host-hort_session"];
/// Marks answers that come from the app, not the server (the web app shows "offline").
pub const DESKTOP_HEADER: &str = "x-hort-desktop";

/// Same rules as the server's own CSP; `ipc:` lets the page talk to the app.
const CSP: &str = "default-src 'self'; script-src 'self'; style-src 'self'; \
    img-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost; font-src 'self'; \
    object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

/// How often the app checks whether an unreachable server is back.
const RECHECK: Duration = Duration::from_secs(10);

/// Whether the server answered last time. The check runs here, not in the page: web views
/// slow down timers in hidden windows.
#[derive(Default)]
pub struct Reachability {
    offline: AtomicBool,
}

fn server_answered<R: Runtime>(app: &AppHandle<R>) {
    if app
        .state::<Reachability>()
        .offline
        .swap(false, Ordering::SeqCst)
    {
        let _ = app.emit("hort://reachable", true);
    }
}

fn server_unreachable<R: Runtime>(app: &AppHandle<R>, client: &reqwest::Client) {
    if app
        .state::<Reachability>()
        .offline
        .swap(true, Ordering::SeqCst)
    {
        return; // already checking
    }
    let app = app.clone();
    let client = client.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(RECHECK).await;
            if !app.state::<Reachability>().offline.load(Ordering::SeqCst) {
                return; // a request got through meanwhile
            }
            let Some(server) = app.state::<Store>().settings().server_url else {
                continue;
            };
            let answered = client
                .get(format!("{server}/api/health"))
                .timeout(Duration::from_secs(5))
                .send()
                .await
                .is_ok_and(|response| response.status().is_success());
            if answered {
                server_answered(&app);
                return;
            }
        }
    });
}

pub fn user_agent() -> String {
    let os = match std::env::consts::OS {
        "macos" => "macOS",
        "windows" => "Windows",
        "linux" => "Linux",
        "ios" => "iOS",
        other => other,
    };
    let app = if cfg!(mobile) { "Hort" } else { "Hort Desktop" };
    format!("{app}/{} ({os})", env!("CARGO_PKG_VERSION"))
}

pub async fn handle<R: Runtime>(
    app: &AppHandle<R>,
    client: &reqwest::Client,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let path = request.uri().path().to_string();
    #[cfg(debug_assertions)]
    let method = request.method().clone();
    let response = if path == "/api" || path.starts_with("/api/") {
        let store = app.state::<Store>();
        let response = forward(&store, client, request).await;
        match response.headers().get(DESKTOP_HEADER) {
            Some(reason) if reason == "offline" => server_unreachable(app, client),
            Some(_) => {}
            None => server_answered(app),
        }
        response
    } else {
        asset(app, &path)
    };
    // Development builds trace every request (`cargo run`), release builds stay quiet.
    #[cfg(debug_assertions)]
    eprintln!("{method} {path} -> {}", response.status());
    response
}

fn asset<R: Runtime>(app: &AppHandle<R>, path: &str) -> Response<Vec<u8>> {
    let resolver = app.asset_resolver();
    // Client-side routes (/library, /read/…) all get the app's index.html.
    let found = resolver.get(path.to_string()).or_else(|| {
        let last = path.rsplit('/').next().unwrap_or("");
        if last.contains('.') {
            None
        } else {
            resolver.get("index.html".to_string())
        }
    });
    match found {
        Some(asset) => {
            let mut builder = Response::builder().header(header::CONTENT_TYPE, asset.mime_type());
            if asset.mime_type().starts_with("text/html") {
                builder = builder.header(header::CONTENT_SECURITY_POLICY, CSP);
            }
            builder
                .body(asset.bytes().to_vec())
                .expect("asset response")
        }
        None => plain(StatusCode::NOT_FOUND, "Not found"),
    }
}

async fn forward(
    store: &Store,
    client: &reqwest::Client,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let Some(server) = store.settings().server_url else {
        return app_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "unconfigured",
            "No server set up",
        );
    };
    let target = format!(
        "{server}{}",
        request.uri().path_and_query().map_or("/", |p| p.as_str())
    );
    let (parts, body) = request.into_parts();
    let mut outgoing = client.request(parts.method, &target);
    for (name, value) in &parts.headers {
        if forwarded_request_header(name.as_str()) {
            outgoing = outgoing.header(name, value);
        }
    }
    outgoing = outgoing.header(header::USER_AGENT, user_agent());
    if let Some(session) = store.session() {
        outgoing = outgoing.header(header::COOKIE, session_cookie(&session));
    }
    if !body.is_empty() {
        outgoing = outgoing.body(body);
    }

    let response = match outgoing.send().await {
        Ok(response) => response,
        Err(error) => {
            return app_error(
                StatusCode::BAD_GATEWAY,
                "offline",
                &error.without_url().to_string(),
            )
        }
    };
    let status = response.status();
    let mut headers = HeaderMap::new();
    for (name, value) in response.headers() {
        if name == header::SET_COOKIE {
            if let Some(update) = value.to_str().ok().and_then(session_update) {
                if let Err(error) = store.set_session(update) {
                    eprintln!("Could not store the session: {error}");
                }
            }
        } else if name == header::LOCATION {
            headers.append(name, local_location(value, &server));
        } else if forwarded_response_header(name.as_str()) {
            headers.append(name, value.clone());
        }
    }
    let bytes = match response.bytes().await {
        Ok(bytes) => bytes.to_vec(),
        Err(error) => {
            return app_error(
                StatusCode::BAD_GATEWAY,
                "offline",
                &error.without_url().to_string(),
            )
        }
    };
    let mut result = Response::builder().status(status);
    if let Some(target) = result.headers_mut() {
        *target = headers;
    }
    result.body(bytes).expect("proxied response")
}

/// The `Cookie` header that signs a request in with the stored session.
pub fn session_cookie(session: &str) -> String {
    format!("{}={session}", SESSION_COOKIES[0])
}

/// Request headers passed on; the server must not see the web view's origin or cookies.
fn forwarded_request_header(name: &str) -> bool {
    !matches!(
        name,
        "host"
            | "origin"
            | "referer"
            | "cookie"
            | "connection"
            | "content-length"
            | "accept-encoding"
            | "user-agent"
            | "keep-alive"
            | "transfer-encoding"
    ) && !name.starts_with("sec-")
}

fn forwarded_response_header(name: &str) -> bool {
    !matches!(
        name,
        "connection"
            | "keep-alive"
            | "transfer-encoding"
            | "content-length"
            | "strict-transport-security"
            | "alt-svc"
    )
}

/// Redirects to the server itself stay inside the app.
fn local_location(value: &HeaderValue, server: &str) -> HeaderValue {
    match value.to_str() {
        Ok(location) if location.starts_with(server) => {
            let rest = &location[server.len()..];
            let local = if rest.starts_with('/') {
                rest.to_string()
            } else {
                format!("/{rest}")
            };
            HeaderValue::from_str(&local).unwrap_or_else(|_| value.clone())
        }
        _ => value.clone(),
    }
}

/// `Some(Some(token))` for a new session cookie, `Some(None)` when the server deletes it,
/// `None` for other cookies.
pub fn session_update(set_cookie: &str) -> Option<Option<String>> {
    let mut parts = set_cookie.split(';');
    let (name, value) = parts.next()?.split_once('=')?;
    if !SESSION_COOKIES.contains(&name.trim()) {
        return None;
    }
    let value = value.trim();
    let deleted = value.is_empty()
        || parts.any(|attribute| {
            let attribute = attribute.trim().to_ascii_lowercase();
            attribute == "max-age=0" || attribute.starts_with("max-age=-")
        });
    Some(if deleted {
        None
    } else {
        Some(value.to_string())
    })
}

fn app_error(status: StatusCode, reason: &str, message: &str) -> Response<Vec<u8>> {
    let body = serde_json::json!({ "error": { "code": "NETWORK", "message": message } });
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json")
        .header(DESKTOP_HEADER, reason)
        .body(body.to_string().into_bytes())
        .expect("error response")
}

fn plain(status: StatusCode, text: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(text.as_bytes().to_vec())
        .expect("plain response")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_new_and_deleted_session_cookies() {
        assert_eq!(
            session_update("hort_session=abc; Path=/; HttpOnly; SameSite=Lax"),
            Some(Some("abc".into()))
        );
        assert_eq!(
            session_update("__Host-hort_session=xyz; Path=/; Secure; HttpOnly"),
            Some(Some("xyz".into()))
        );
        assert_eq!(
            session_update(
                "hort_session=; Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT"
            ),
            Some(None)
        );
        assert_eq!(session_update("hort_oidc=state; Path=/api/auth/oidc"), None);
        assert_eq!(session_update("garbage"), None);
    }

    #[test]
    fn keeps_redirects_to_the_server_inside_the_app() {
        let server = "https://h.example";
        let local = |v: &str| local_location(&HeaderValue::from_str(v).unwrap(), server);
        assert_eq!(local("https://h.example/login?x=1"), "/login?x=1");
        assert_eq!(local("/library"), "/library");
        assert_eq!(
            local("https://idp.example/authorize"),
            "https://idp.example/authorize"
        );
    }

    #[test]
    fn strips_browser_identity_from_requests() {
        assert!(!forwarded_request_header("origin"));
        assert!(!forwarded_request_header("cookie"));
        assert!(!forwarded_request_header("sec-fetch-site"));
        assert!(forwarded_request_header("content-type"));
        assert!(forwarded_request_header("accept-language"));
        // Offline changes are sent again with the same key (ADR 0086).
        assert!(forwarded_request_header("idempotency-key"));
    }
}
