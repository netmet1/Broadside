//! Key repeat on macOS.
//!
//! Holding a letter key on a Mac shows the accent picker instead of repeating
//! it (the "press and hold" feature), and for a key with no accents, such as
//! vim's `j`, it does nothing at all: one `j`, then silence until the key is
//! let go. Text fields want that; a terminal does not, so Terminal.app, iTerm2
//! and the rest switch it off for themselves, and so does this.
//!
//! The setting is registered as a default for this app only, not written: it
//! lasts while Broadside runs, changes nothing in any other app, and a
//! `defaults write` the user makes for Broadside still wins over it.

use objc2::runtime::AnyObject;
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSUserDefaults};

/// Call before the first window takes a key.
pub fn disable_press_and_hold() {
    let key = NSString::from_str("ApplePressAndHoldEnabled");
    let no = NSNumber::new_bool(false);
    let value: &AnyObject = &no;
    let defaults = NSDictionary::<NSString, AnyObject>::from_slices(&[&*key], &[value]);
    // SAFETY: a string key and an NSNumber value, both property-list types,
    // which is all registerDefaults: asks of its dictionary.
    unsafe { NSUserDefaults::standardUserDefaults().registerDefaults(&defaults) };
}
