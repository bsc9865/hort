//! Sign-in through the system browser (ADR 0083): the server sends the browser back to
//! `http://127.0.0.1:<port>/callback?code=…&state=…` (RFC 8252 loopback redirect). Works with
//! single sign-on, passkeys and password managers, none of which the app has to know about.

use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

pub struct Callback {
    pub code: String,
    pub state: String,
}

pub async fn bind() -> Result<TcpListener, String> {
    TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|e| e.to_string())
}

/// Waits for the browser's callback; other requests (favicon) get a 404.
pub async fn wait(
    listener: TcpListener,
    page: &str,
    timeout: Duration,
) -> Result<Callback, String> {
    let accept = async {
        loop {
            let (mut socket, _) = listener.accept().await.map_err(|e| e.to_string())?;
            let mut buffer = vec![0u8; 8192];
            let read = tokio::time::timeout(Duration::from_secs(5), socket.read(&mut buffer))
                .await
                .map_err(|_| "timeout".to_string())
                .and_then(|r| r.map_err(|e| e.to_string()));
            let Ok(read) = read else { continue };
            let head = String::from_utf8_lossy(&buffer[..read]);
            match parse_callback(&head) {
                Some(callback) => {
                    let body = page.as_bytes();
                    let response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n\
                         Content-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = socket.write_all(response.as_bytes()).await;
                    let _ = socket.write_all(body).await;
                    let _ = socket.shutdown().await;
                    return Ok(callback);
                }
                None => {
                    let _ = socket
                        .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                        .await;
                }
            }
        }
    };
    tokio::time::timeout(timeout, accept)
        .await
        .map_err(|_| "timeout".to_string())?
}

fn parse_callback(head: &str) -> Option<Callback> {
    let line = head.lines().next()?;
    let mut parts = line.split(' ');
    if parts.next()? != "GET" {
        return None;
    }
    let target = parts.next()?;
    let url = reqwest::Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    if url.path() != "/callback" {
        return None;
    }
    let mut code = None;
    let mut state = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "code" => code = Some(value.into_owned()),
            "state" => state = Some(value.into_owned()),
            _ => {}
        }
    }
    Some(Callback {
        code: code?,
        state: state?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_callback_request() {
        let head = "GET /callback?code=abc%2Bd&state=s1 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
        let callback = parse_callback(head).unwrap();
        assert_eq!(callback.code, "abc+d");
        assert_eq!(callback.state, "s1");
        assert!(parse_callback("GET /favicon.ico HTTP/1.1\r\n").is_none());
        assert!(parse_callback("POST /callback?code=a&state=b HTTP/1.1\r\n").is_none());
        assert!(parse_callback("GET /callback?code=a HTTP/1.1\r\n").is_none());
    }

    #[tokio::test]
    async fn answers_the_browser_and_returns_the_code() {
        let listener = bind().await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let waiting = tokio::spawn(wait(listener, "<p>done</p>", Duration::from_secs(5)));
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        stream
            .write_all(b"GET /callback?code=c&state=s HTTP/1.1\r\nHost: x\r\n\r\n")
            .await
            .unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).await.unwrap();
        assert!(answer.starts_with("HTTP/1.1 200"));
        assert!(answer.ends_with("<p>done</p>"));
        let callback = waiting.await.unwrap().unwrap();
        assert_eq!(
            (callback.code.as_str(), callback.state.as_str()),
            ("c", "s")
        );
    }
}
