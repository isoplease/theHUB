//! The taskbar strip as part of PixelPerch's dock.
//!
//! PixelPerch (github.com/isoplease/PixelPerch) replaces Windows' taskbar
//! with its own dock. With its "theHUB on the dock" setting on, it keeps room
//! at the dock's end for our strip:
//!
//! 1. We write how wide the strip wants to be (DIP) and a point on the screen
//!    it is on (physical px; only that dock keeps room) to `hub.json` and post
//!    `PixelPerch.theHUB` to every `PixelPerchBar` window.
//! 2. PixelPerch keeps that room after its clock and writes where it is
//!    (physical px, one entry per dock, and whether the dock is out) to
//!    `slot.json`.
//! 3. The strip loop in `main.rs` reads `slot.json` and puts the strip there.
//!
//! Both files are in `%LOCALAPPDATA%\PixelPerch-theHUB`. Each side writes its
//! process id, so a side that crashed is ignored by the other.

use std::{
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};

/// The strip's width in PixelPerch's dock (DIP): the grow button alone.
pub const COLLAPSED_WIDTH: u32 = 48;
/// The whole strip in PixelPerch's dock (DIP); `TaskbarDock` is this wide.
pub const EXPANDED_WIDTH: u32 = 400;

/// Where a strip goes on one of PixelPerch's docks (physical px).
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize)]
pub struct Slot {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    /// The dock is out; tucked away or gone, the strip hides with it.
    pub shown: bool,
}

impl Slot {
    pub fn width(&self) -> u32 {
        (self.right - self.left).max(1) as u32
    }

    pub fn height(&self) -> u32 {
        (self.bottom - self.top).max(1) as u32
    }

    /// Whether the slot lies on the monitor `(left, top, right, bottom)`.
    pub fn on(&self, monitor: (i32, i32, i32, i32)) -> bool {
        let (x, y) = ((self.left + self.right) / 2, (self.top + self.bottom) / 2);
        x >= monitor.0 && x < monitor.2 && y >= monitor.1 && y < monitor.3
    }
}

#[derive(serde::Deserialize)]
struct Slots {
    pid: u32,
    slots: Vec<Slot>,
}

fn folder() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("PixelPerch-theHUB"))
}

/// `slot.json`'s text read: PixelPerch's process and its slots.
fn parse_slots(text: &str) -> Option<(u32, Vec<Slot>)> {
    let s: Slots = serde_json::from_str(text).ok()?;
    let slots = s.slots.into_iter().filter(|s| s.right > s.left && s.bottom > s.top).collect();
    Some((s.pid, slots))
}

/// How often PixelPerch's process is looked at while its file is the same.
const ALIVE_EVERY: Duration = Duration::from_secs(2);

/// `slot.json` as last read, whether its process was alive, and when that was looked at.
static LAST_READ: Mutex<Option<(String, bool, Instant)>> = Mutex::new(None);

/// The slots PixelPerch's docks keep for us now; empty when it doesn't run,
/// its setting is off, or its dock runs down a side of the screen.
pub fn slots() -> Vec<Slot> {
    let Some(text) = folder().and_then(|f| std::fs::read_to_string(f.join("slot.json")).ok()) else {
        return Vec::new();
    };
    let Some((pid, slots)) = parse_slots(&text) else {
        return Vec::new();
    };
    let Ok(mut last) = LAST_READ.lock() else {
        return Vec::new();
    };
    let alive = match last.as_ref() {
        Some((seen, alive, at)) if *seen == text && at.elapsed() < ALIVE_EVERY => *alive,
        _ => {
            let alive = win::alive(pid);
            *last = Some((text, alive, Instant::now()));
            alive
        }
    };
    if alive { slots } else { Vec::new() }
}

/// What was last asked for, so the file is written only when it changes.
static ASKED: Mutex<Option<String>> = Mutex::new(None);

/// `hub.json`'s text. Without `at` every dock keeps room.
fn request_text(pid: u32, width: u32, at: Option<(i32, i32)>) -> String {
    let at = at.map(|(x, y)| format!(",\"at\":[{x},{y}]")).unwrap_or_default();
    format!("{{\"pid\":{pid},\"width\":{width}{at}}}")
}

/// Asks PixelPerch for `width` DIP at the end of its dock on the screen the
/// point `at` is on; 0 gives the room back.
/// Harmless when PixelPerch doesn't run: it reads the file when it starts.
pub fn ask(width: u32, at: Option<(i32, i32)>) {
    let Ok(mut asked) = ASKED.lock() else { return };
    let text = request_text(std::process::id(), width, at);
    if asked.as_deref() == Some(text.as_str()) {
        return;
    }
    let Some(dir) = folder() else { return };
    let tmp = dir.join("hub.json.tmp");
    let written = std::fs::create_dir_all(&dir)
        .and_then(|_| std::fs::write(&tmp, &text))
        .and_then(|_| std::fs::rename(&tmp, dir.join("hub.json")));
    if written.is_ok() {
        *asked = Some(text);
        win::tell_pixelperch();
    }
}

mod win {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn FindWindowExW(parent: isize, after: isize, class: *const u16, title: *const u16) -> isize;
        fn PostMessageW(window: isize, message: u32, wparam: usize, lparam: isize) -> i32;
        fn RegisterWindowMessageW(name: *const u16) -> u32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> isize;
        fn GetExitCodeProcess(process: isize, code: *mut u32) -> i32;
        fn CloseHandle(handle: isize) -> i32;
    }

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn alive(pid: u32) -> bool {
        const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
        const STILL_ACTIVE: u32 = 259;
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if process == 0 {
                return false;
            }
            let mut code = 0u32;
            let running = GetExitCodeProcess(process, &mut code) != 0 && code == STILL_ACTIVE;
            CloseHandle(process);
            running
        }
    }

    /// Tells every dock of PixelPerch's to read `hub.json` again.
    pub fn tell_pixelperch() {
        let class = wide("PixelPerchBar");
        let name = wide("PixelPerch.theHUB");
        unsafe {
            let message = RegisterWindowMessageW(name.as_ptr());
            if message == 0 {
                return;
            }
            let mut window = 0;
            for _ in 0..16 {
                window = FindWindowExW(0, window, class.as_ptr(), std::ptr::null());
                if window == 0 {
                    break;
                }
                PostMessageW(window, message, 0, 0);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pixelperchs_slots_are_read_and_empty_ones_dropped() {
        let text = r#"{"pid":9,"slots":[{"left":1500,"top":1020,"right":1548,"bottom":1080,"shown":true},{"left":5,"top":5,"right":5,"bottom":9,"shown":true}]}"#;
        let (pid, slots) = parse_slots(text).expect("readable");
        assert_eq!(pid, 9);
        assert_eq!(slots, vec![Slot { left: 1500, top: 1020, right: 1548, bottom: 1080, shown: true }]);
        assert_eq!((slots[0].width(), slots[0].height()), (48, 60));
        assert!(parse_slots("{\"pid\":9").is_none());
    }

    #[test]
    fn the_request_says_which_screen_the_strip_is_on() {
        assert_eq!(request_text(7, 400, Some((-960, 540))), r#"{"pid":7,"width":400,"at":[-960,540]}"#);
        assert_eq!(request_text(7, 0, None), r#"{"pid":7,"width":0}"#);
    }

    #[test]
    fn a_slot_belongs_to_the_monitor_its_middle_is_on() {
        let slot = Slot { left: 1500, top: 1020, right: 1548, bottom: 1080, shown: true };
        assert!(slot.on((0, 0, 1920, 1080)));
        assert!(!slot.on((1920, 0, 3840, 1080)));
    }
}
