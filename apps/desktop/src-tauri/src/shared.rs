//! The folder the iPhone app shares with its share extension (ADR 0087): an App Group
//! container. iOS tells only Objective-C code where it is, so `main.mm` passes it in before the
//! app starts. Elsewhere there is none and the app keeps its settings in its own folder.

use std::ffi::{c_char, CStr};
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
