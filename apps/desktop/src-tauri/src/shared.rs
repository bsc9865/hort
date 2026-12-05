//! The folder the iPhone app shares with its share extension (ADR 0087): an App Group
//! container. iOS tells only Objective-C code where it is, so `main.mm` passes it in before the
//! app starts. Elsewhere there is none and the app keeps its settings in its own folder.

use std::ffi::{c_char, c_void, CStr, CString};
use std::path::PathBuf;
use std::sync::OnceLock;

// The App Group is `group.io.github.bsc9865.hort` (entitlements of both targets, main.mm and
// ShareViewController.swift).

static APP_GROUP_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Called by `gen/apple/Sources/hort-desktop/main.mm` with the App Group container.
///
/// # Safety
/// `path` must be null or point to a NUL-terminated string that stays valid during the call.
#[no_mangle]
pub unsafe extern "C" fn hort_set_app_group_dir(path: *const c_char) {
    if path.is_null() {
        return;
    }
    // SAFETY: checked for null above; the caller guarantees a NUL-terminated string.
    let path = unsafe { CStr::from_ptr(path) }
        .to_string_lossy()
        .into_owned();
    let _ = APP_GROUP_DIR.set(PathBuf::from(path));
}

pub fn app_group_dir() -> Option<PathBuf> {
    APP_GROUP_DIR.get().cloned()
}

/// `main.mm` calls it once with the URL of the finished sign-in, or with an error.
type WebAuthDone =
    unsafe extern "C" fn(context: *mut c_void, url: *const c_char, error: *const c_char);
/// Opens the system sign-in window (`hort_web_auth` in `main.mm`).
type WebAuthStart =
    unsafe extern "C" fn(url: *const c_char, context: *mut c_void, done: WebAuthDone);

static WEB_AUTH: OnceLock<WebAuthStart> = OnceLock::new();

/// Called by `main.mm` on the iPhone, so the app can sign in through the browser (ADR 0087).
#[no_mangle]
pub extern "C" fn hort_set_web_auth(start: WebAuthStart) {
    let _ = WEB_AUTH.set(start);
}

type Reply = tokio::sync::oneshot::Sender<Result<String, String>>;

#[cfg_attr(desktop, allow(dead_code))]
unsafe extern "C" fn web_auth_done(context: *mut c_void, url: *const c_char, error: *const c_char) {
    // SAFETY: `context` is the box made in `web_auth`, handed back exactly once.
    let reply = unsafe { Box::from_raw(context.cast::<Reply>()) };
    let text = |value: *const c_char| {
        // SAFETY: a NUL-terminated string from main.mm, valid during this call.
        (!value.is_null()).then(|| {
            unsafe { CStr::from_ptr(value) }
                .to_string_lossy()
                .into_owned()
        })
    };
    let result = match text(url) {
        Some(url) => Ok(url),
        None => Err(text(error).unwrap_or_else(|| "cancelled".into())),
    };
    let _ = reply.send(result);
}

/// Opens `url` in the system sign-in window and returns the `hort-app://` URL it ends at.
#[cfg_attr(desktop, allow(dead_code))]
pub async fn web_auth(url: &str) -> Result<String, String> {
    let start = WEB_AUTH.get().ok_or("unsupported")?;
    let url = CString::new(url).map_err(|_| "invalid".to_string())?;
    let (sender, receiver) = tokio::sync::oneshot::channel::<Result<String, String>>();
    let context = Box::into_raw(Box::new(sender)).cast::<c_void>();
    // SAFETY: main.mm copies the URL during the call and calls `web_auth_done` once with
    // `context`.
    unsafe { start(url.as_ptr(), context, web_auth_done) };
    receiver.await.map_err(|_| "cancelled".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_folder_it_was_given() {
        let path = c"/tmp/hort-group";
        // SAFETY: a valid C string literal.
        unsafe { hort_set_app_group_dir(path.as_ptr()) };
        assert_eq!(app_group_dir(), Some(PathBuf::from("/tmp/hort-group")));
        // Null is ignored.
        unsafe { hort_set_app_group_dir(std::ptr::null()) };
        assert_eq!(app_group_dir(), Some(PathBuf::from("/tmp/hort-group")));
    }
}
