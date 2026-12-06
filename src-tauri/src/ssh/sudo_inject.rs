//! Sudo password auto-fill for interactive PTY sessions (D-065, reverses the
//! PTY exemption stated in D-026).
//!
//! The [`SudoInjector`] is a pure state machine that watches the bytes the
//! operator (or PTY Broadcast) types and the bytes the remote shell emits, and
//! answers a sudo password prompt with the host's stored sudo password. It
//! injects **once per prompt** and stops after a rejection (`Sorry, try
//! again.`), handing control back to the operator; this is the "inject once,
//! then hand off" rule (avoids burning sudo's retry limit / PAM faillock).
//!
//! Detection is hybrid:
//!   * **Tier A**: the sudo-specific `[sudo] password for <user>:` prompt
//!     injects regardless of what was typed (catches history-recalled sudo,
//!     where the keystrokes are just arrow keys), but only when `<user>` is the
//!     user this session logged in as. A prompt for anybody else is not asking
//!     for this host's stored password.
//!   * **Tier B**: a generic `…password:` prompt injects only when a
//!     `sudo`/`doas` command was just submitted (armed), and never when the
//!     candidate line is the command echo (so a command like
//!     `sudo x # password:` can't trick us into typing the password as a
//!     command), nor when it is a `[sudo]` prompt for another user.
//!
//! **Nested logins pause it for the rest of the session.** Once a command that
//! opens a shell somewhere else runs (`ssh`, `su`, `docker exec`, ... see
//! [`guard::opens_nested_login`]), the far end of this PTY may be a different
//! machine or user, and a sudo prompt there would be answered with this host's
//! password. So nothing more is injected until the session is opened again;
//! the caller tells the operator once ([`take_paused`](SudoInjector::take_paused)).
//! Two views of the command are checked: the line as typed (pasted text with
//! its bracketed-paste markers taken off), and, where the shell integration
//! runs, the line as the shell echoed it when the command started
//! ([`on_command_started`](SudoInjector::on_command_started)), which is what
//! history recall and Tab completion really put there. A login hidden behind
//! an alias, a function or a script is seen by neither; the username check
//! above is what remains then.
//!
//! The password lives only here in the backend; it is never echoed to the UI
//! nor placed in the remote argv (D-026 no-leak rule).

use crate::guard;

/// Remote output kept for prompt matching. A sudo prompt is short and arrives
/// at the tail; 512 bytes spans any reasonable chunk boundary.
const TAIL_CAP: usize = 512;
/// Cap on the accumulated input line so a session that never sends a newline
/// (e.g. a full-screen app swallowing keystrokes) can't grow unbounded.
const INPUT_CAP: usize = 4096;
/// A real password prompt line is short. Anything longer is treated as command
/// output, not a prompt: a guard for the generic (Tier B) match.
const MAX_PROMPT_LEN: usize = 64;
/// Bracketed paste wraps pasted text in these when the shell asks for it
/// (bash and zsh do by default). They are framing, not part of the line: kept,
/// they would make a pasted `ssh db-01` read as `\x1b[200~ssh db-01`.
const PASTE_MARKERS: [&[u8]; 2] = [b"\x1b[200~", b"\x1b[201~"];

/// Watches one PTY session's input/output and answers sudo password prompts.
/// Inert when constructed with `None` (root host, or no stored sudo password).
pub struct SudoInjector {
    password: Option<String>,
    /// The user this session logged in as; Tier A answers only its prompt.
    username: String,
    /// A nested login was typed: nothing more is injected in this session.
    paused: bool,
    /// Latched when `paused` was set; drained by
    /// [`take_paused`](Self::take_paused) so the caller can say so once.
    paused_now: bool,
    /// A sudo/doas command was just submitted, Tier B may answer the prompt.
    armed: bool,
    /// A rejection was seen; stop injecting until the next sudo command.
    suppressed: bool,
    /// We injected during the current sudo cycle, so a following rejection is
    /// *our* password being wrong (not the operator's own typing).
    did_inject: bool,
    /// Latched when an injected password was rejected; drained by
    /// [`take_rejected`](Self::take_rejected) so the caller can warn once.
    rejected: bool,
    /// The last command submitted while armed, to recognise (and skip) its
    /// echo so we never type the password as a command (Tier B safety).
    armed_cmd: String,
    input_line: Vec<u8>,
    out_tail: String,
}

impl SudoInjector {
    pub fn new(password: Option<String>, username: &str) -> Self {
        Self {
            password,
            username: username.to_string(),
            paused: false,
            paused_now: false,
            armed: false,
            suppressed: false,
            did_inject: false,
            rejected: false,
            armed_cmd: String::new(),
            input_line: Vec::new(),
            out_tail: String::new(),
        }
    }

    /// Returns (and clears) whether an *injected* password was just rejected.
    /// The caller uses this to warn the operator "possible wrong sudo password"
    /// once per rejection. Never set for the operator's own mistyped password.
    pub fn take_rejected(&mut self) -> bool {
        std::mem::take(&mut self.rejected)
    }

    /// Returns (and clears) whether auto-fill was just paused by a nested
    /// login, so the caller can tell the operator once per session.
    pub fn take_paused(&mut self) -> bool {
        std::mem::take(&mut self.paused_now)
    }

    /// A command started running, as the shell integration saw it echoed on
    /// screen (see [`crate::omni::OmniParser::take_began`]). Catches the nested
    /// logins the typed keys do not spell out: recalled from history, finished
    /// with Tab.
    pub fn on_command_started(&mut self, command: &str) {
        if self.password.is_none() || self.paused {
            return;
        }
        if guard::opens_nested_login(command) {
            self.pause();
        }
    }

    fn pause(&mut self) {
        self.paused = true;
        self.paused_now = true;
        self.armed = false;
        self.armed_cmd.clear();
    }

    /// Feed bytes the operator / PTY Broadcast typed. Updates the arm state on
    /// each completed line (Enter is `\r` interactively, `\n` from broadcast).
    ///
    /// The line editing keys a shell honours are applied as they arrive, so a
    /// corrected line is read as the shell will run it: Backspace removes a
    /// character, Ctrl-W a word, Ctrl-U and Ctrl-C the whole line. Escape
    /// sequences (arrow keys, history) are kept as they are and make the line
    /// unreadable, which is the honest answer.
    pub fn on_input(&mut self, data: &[u8]) {
        if self.password.is_none() || self.paused {
            return;
        }
        for &b in data {
            match b {
                b'\r' | b'\n' => self.submit_line(),
                0x7f | 0x08 => {
                    // One character, not one byte: drop UTF-8 continuation
                    // bytes along with their lead byte.
                    while let Some(last) = self.input_line.pop() {
                        if last & 0xC0 != 0x80 {
                            break;
                        }
                    }
                }
                0x17 => {
                    while self.input_line.last() == Some(&b' ') {
                        self.input_line.pop();
                    }
                    while self.input_line.last().is_some_and(|&c| c != b' ') {
                        self.input_line.pop();
                    }
                }
                0x15 | 0x03 => self.input_line.clear(),
                _ if self.input_line.len() < INPUT_CAP => {
                    self.input_line.push(b);
                    if let Some(m) = PASTE_MARKERS
                        .iter()
                        .find(|m| self.input_line.ends_with(m))
                    {
                        self.input_line.truncate(self.input_line.len() - m.len());
                    }
                }
                _ => {}
            }
        }
    }

    fn submit_line(&mut self) {
        let line = String::from_utf8_lossy(&self.input_line).trim().to_string();
        self.input_line.clear();
        if line.is_empty() {
            return;
        }
        // Stale prompt text from a prior command must not satisfy the next
        // match.
        self.out_tail.clear();
        if guard::opens_nested_login(&line) {
            self.pause();
            return;
        }
        if guard::rewrite_for_sudo(&line).needs_password {
            self.armed = true;
            self.suppressed = false;
            self.did_inject = false; // fresh cycle for the new sudo command
            self.armed_cmd = line;
        } else {
            // A non-sudo command: stop expecting a generic password prompt.
            // (Tier A still self-arms on the `[sudo]` prompt.)
            self.armed = false;
            self.armed_cmd.clear();
        }
    }

    /// Feed remote output bytes. Returns the payload to write back to the
    /// channel (the password + newline) when a sudo prompt should be answered,
    /// or `None`.
    pub fn on_output(&mut self, data: &[u8]) -> Option<String> {
        if self.paused {
            return None;
        }
        let password = self.password.clone()?;
        self.out_tail.push_str(&String::from_utf8_lossy(data));
        self.trim_tail();

        let lower = self.out_tail.to_ascii_lowercase();
        // Rejection → hand off; don't inject again until a new sudo command
        // re-arms us.
        if lower.contains("sorry, try again") || lower.contains("incorrect password") {
            // Only warn when it was *our* injected password that bounced.
            if self.did_inject {
                self.rejected = true;
            }
            self.did_inject = false;
            self.suppressed = true;
            self.armed = false;
            self.out_tail.clear();
            return None;
        }
        if self.suppressed {
            return None;
        }

        // A prompt waits on its own line, after at most a space. A line that
        // already ended (a newline after the colon) is output: `cat` of a file
        // or an `echo` whose last line reads like a prompt, never sudo itself.
        let trimmed = self.out_tail.trim_end_matches([' ', '\t']);
        if !trimmed.ends_with(':') {
            return None; // prompt not fully printed yet, or not a prompt
        }
        let last_line = trimmed.rsplit(['\n', '\r']).next().unwrap_or(trimmed).trim();
        let last_lower = last_line.to_ascii_lowercase();

        // Tier A: the unambiguous sudo prompt, inject regardless of arming,
        // but only for the user this session logged in as. Every other user's
        // password is somebody else's.
        const SUDO_PROMPT: &str = "[sudo] password for ";
        let prompt_at = last_line.rfind(SUDO_PROMPT);
        let prompt_user = prompt_at
            .and_then(|at| last_line[at + SUDO_PROMPT.len()..].strip_suffix(':'))
            .map(str::trim);
        // Nor the screen's echo of a line still being typed: typing
        // `echo [sudo] password for joe:` would otherwise get the password
        // typed into the command line, on screen and into history.
        let typing = String::from_utf8_lossy(&self.input_line);
        let echo_of_typing =
            prompt_at.is_some_and(|at| typing.trim_end().ends_with(&last_line[at..]));
        let tier_a = prompt_user == Some(self.username.as_str()) && !echo_of_typing;
        // Tier B: a generic password prompt, but only when armed, short enough
        // to be a prompt (not output), not the echo of the command itself, and
        // not a `[sudo]` prompt, which Tier A has already decided on.
        let is_echo = !self.armed_cmd.is_empty() && last_line.contains(&self.armed_cmd);
        let tier_b = self.armed
            && prompt_user.is_none()
            && !is_echo
            && last_line.len() <= MAX_PROMPT_LEN
            && last_lower.contains("password");

        if tier_a || tier_b {
            self.armed = false;
            self.did_inject = true;
            self.out_tail.clear();
            return Some(format!("{password}\n"));
        }
        None
    }

    /// Keep only the last `TAIL_CAP` bytes of the output tail, on a char
    /// boundary.
    fn trim_tail(&mut self) {
        if self.out_tail.len() <= TAIL_CAP {
            return;
        }
        let mut cut = self.out_tail.len() - TAIL_CAP;
        while cut < self.out_tail.len() && !self.out_tail.is_char_boundary(cut) {
            cut += 1;
        }
        self.out_tail = self.out_tail.split_off(cut);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PW: &str = "hunter2";

    fn armed_injector() -> SudoInjector {
        SudoInjector::new(Some(PW.to_string()), "joe")
    }

    #[test]
    fn inert_without_password() {
        let mut s = SudoInjector::new(None, "joe");
        s.on_input(b"sudo whoami\n");
        assert_eq!(s.on_output(b"[sudo] password for joe: "), None);
    }

    #[test]
    fn tier_a_injects_on_sudo_prompt() {
        let mut s = armed_injector();
        s.on_input(b"sudo whoami\n");
        assert_eq!(
            s.on_output(b"[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
    }

    #[test]
    fn tier_a_injects_even_without_input_arming() {
        // History-recalled sudo: keystrokes are arrow keys, never "sudo".
        let mut s = armed_injector();
        s.on_input(b"\x1b[A\r"); // Up then Enter
        assert_eq!(
            s.on_output(b"[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
    }

    #[test]
    fn prompt_split_across_chunks() {
        let mut s = armed_injector();
        s.on_input(b"sudo id\n");
        assert_eq!(s.on_output(b"[sudo] password for joe"), None); // no colon yet
        assert_eq!(s.on_output(b": "), Some(format!("{PW}\n")));
    }

    #[test]
    fn the_echo_of_a_line_being_typed_is_not_a_prompt() {
        // Typed one key at a time, each echoed back: the moment the colon is
        // echoed the screen line reads like a prompt for this user.
        let mut s = armed_injector();
        let line = b"echo '[sudo] password for joe:";
        for i in 0..line.len() {
            s.on_input(&line[i..=i]);
            assert_eq!(s.on_output(&line[i..=i]), None, "answered at byte {i}");
        }
        s.on_input(b"'\r");
        assert_eq!(s.on_output(b"'\r\n[sudo] password for joe:\r\n$ "), None);
        // Printed output whose last line reads like a prompt has a newline
        // after it, even when the shell's own prompt is still to come.
        let mut s = armed_injector();
        s.on_input(b"cat notes.txt\r");
        assert_eq!(s.on_output(b"[sudo] password for joe:\r\n"), None);
        s.on_input(b"sudo cat notes.txt\r");
        assert_eq!(s.on_output(b"Password:\n"), None);
        // Typed ahead while a real prompt arrives: still answered.
        let mut s = armed_injector();
        s.on_input(b"sudo ls\r");
        s.on_input(b"abc");
        assert_eq!(
            s.on_output(b"[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
    }

    #[test]
    fn tier_b_generic_prompt_only_when_armed() {
        let mut s = armed_injector();
        // Not armed (no sudo typed): a bare "Password:" must NOT be answered
        // (could be ssh/su/mysql).
        s.on_input(b"ssh other-host\n");
        assert_eq!(s.on_output(b"Password: "), None);

        // Armed: a custom sudo prompt without "[sudo]" is answered.
        let mut s = armed_injector();
        s.on_input(b"sudo -p 'Password: ' whoami\n");
        assert_eq!(s.on_output(b"Password: "), Some(format!("{PW}\n")));
    }

    #[test]
    fn does_not_type_password_into_command_echo() {
        // A command whose echo ends in "password:" must not trick Tier B into
        // typing the password as a shell command.
        let mut s = armed_injector();
        s.on_input(b"sudo cat /etc/shadow # password:\n");
        // sudo creds cached → no prompt, only the echo comes back.
        assert_eq!(s.on_output(b"sudo cat /etc/shadow # password:"), None);
    }

    #[test]
    fn inject_once_then_hand_off_on_rejection() {
        let mut s = armed_injector();
        s.on_input(b"sudo whoami\n");
        assert_eq!(
            s.on_output(b"[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
        // Wrong password → sudo prints "Sorry, try again." and re-prompts. We
        // must NOT inject again.
        assert_eq!(
            s.on_output(b"\r\nSorry, try again.\r\n[sudo] password for joe: "),
            None
        );
        // …and the rejection is flagged once so the UI can warn.
        assert!(s.take_rejected());
        assert!(!s.take_rejected()); // drained
        // Even a fresh prompt chunk stays suppressed until re-armed.
        assert_eq!(s.on_output(b"[sudo] password for joe: "), None);
    }

    #[test]
    fn operator_typed_wrong_password_is_not_flagged_as_our_rejection() {
        // No sudo command armed + no injection: a "Sorry, try again." from the
        // operator fumbling their own password must NOT raise our warning.
        let mut s = armed_injector();
        s.on_input(b"ls\n");
        assert_eq!(s.on_output(b"\r\nSorry, try again.\r\n"), None);
        assert!(!s.take_rejected());
    }

    #[test]
    fn re_arms_for_a_new_command_after_success() {
        let mut s = armed_injector();
        s.on_input(b"sudo whoami\n");
        assert_eq!(
            s.on_output(b"[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
        // Success: command output flows, no re-prompt.
        assert_eq!(s.on_output(b"\r\nroot\r\njoe@host:~$ "), None);
        // Later, a new sudo command (timestamp expired) prompts again → inject.
        s.on_input(b"sudo reboot\n");
        assert_eq!(
            s.on_output(b"[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
    }

    #[test]
    fn broadcast_newline_arms_the_same_way() {
        // PTY Broadcast writes the whole "cmd\n" in one call.
        let mut s = armed_injector();
        s.on_input(b"sudo -k; sudo systemctl restart nginx\n");
        assert_eq!(
            s.on_output(b"[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
    }

    #[test]
    fn no_inject_on_ordinary_output() {
        let mut s = armed_injector();
        s.on_input(b"ls -la\n");
        assert_eq!(s.on_output(b"total 8\r\ndrwxr-xr-x  2 joe joe\r\n"), None);
    }

    #[test]
    fn tier_a_answers_only_the_session_users_prompt() {
        // Not typed: a file shown with cat, or a nested shell recalled from
        // history, asking for somebody else's password.
        let mut s = armed_injector();
        s.on_input(b"cat notes.txt\r");
        assert_eq!(s.on_output(b"[sudo] password for mallory: "), None);
        // Typed sudo arms Tier B, which still leaves a [sudo] prompt for
        // another user to Tier A.
        let mut s = armed_injector();
        s.on_input(b"sudo whoami\r");
        assert_eq!(s.on_output(b"[sudo] password for mallory: "), None);
        assert_eq!(s.on_output(b"[sudo] password for joe2: "), None);
        assert_eq!(
            s.on_output(b"\r\n[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
    }

    #[test]
    fn a_nested_login_pauses_auto_fill_for_the_session() {
        let mut s = armed_injector();
        s.on_input(b"ssh db-01\r");
        assert!(s.take_paused());
        assert!(!s.take_paused(), "said once");
        // On db-01, with the same user name: still this host's password, so no.
        assert_eq!(s.on_output(b"[sudo] password for joe: "), None);
        // Back out and sudo again: the session stays paused until reopened.
        s.on_input(b"exit\r");
        s.on_input(b"sudo ls\r");
        assert_eq!(s.on_output(b"[sudo] password for joe: "), None);
        assert_eq!(s.on_output(b"Password: "), None);
        assert!(!s.take_paused());
    }

    #[test]
    fn which_lines_are_nested_logins() {
        for line in [
            "ssh db-01",
            "ssh -t db-01 sudo -i",
            "/usr/bin/ssh db-01",
            "mosh db-01",
            "telnet 10.0.0.1",
            "su - app",
            "sudo su -",
            "sudo docker exec -it web bash",
            "docker run --rm -it alpine sh",
            "kubectl exec -it web-0 -- sh",
            "podman attach web",
            "vagrant ssh",
            "gcloud compute ssh vm-1",
            "aws ssm start-session --target i-123",
            "cd /srv && ssh db-01",
            "FOO=1 exec ssh db-01",
            "true; ssh db-01",
            "nohup sudo ssh db-01",
            "tmux attach -t work",
            "tmux a",
            "screen -dr",
            "screen -x ops",
        ] {
            assert!(guard::opens_nested_login(line), "{line} was missed");
        }
        for line in [
            "ssh-keygen -t ed25519",
            "ssh-add -l",
            "scp a.txt db-01:",
            "rsync -a x/ db-01:x/",
            "git push",
            "docker ps",
            "kubectl get pods",
            "echo ssh db-01",
            "sudo apt update",
            "tmux",
            "tmux ls",
            "screen -S build",
            "ls -la",
        ] {
            assert!(!guard::opens_nested_login(line), "{line} was taken for a login");
        }
    }

    #[test]
    fn a_pasted_nested_login_pauses_auto_fill() {
        // Bracketed paste: the markers are framing, not the first word.
        let mut s = armed_injector();
        s.on_input(b"\x1b[200~ssh db-01\x1b[201~\r");
        assert!(s.take_paused());
        // Pasted, then corrected with Backspace before Enter.
        let mut s = armed_injector();
        s.on_input(b"\x1b[200~ssh db-01x\x1b[201~\x7f\r");
        assert!(s.take_paused());
        // A pasted sudo still arms.
        let mut s = armed_injector();
        s.on_input(b"\x1b[200~sudo -p 'Password: ' ls\x1b[201~\r");
        assert!(!s.take_paused());
        assert_eq!(s.on_output(b"Password: "), Some(format!("{PW}\n")));
    }

    #[test]
    fn a_nested_login_the_shell_echoed_pauses_auto_fill() {
        // Recalled from history: the keys are an arrow and Enter, and only
        // the shell's echo of the command says what ran.
        let mut s = armed_injector();
        s.on_input(b"\x1b[A\r");
        assert!(!s.take_paused());
        s.on_command_started("ssh deploy@build-07");
        assert!(s.take_paused());
        assert_eq!(s.on_output(b"[sudo] password for joe: "), None);
        // An ordinary command does not.
        let mut s = armed_injector();
        s.on_command_started("sudo systemctl restart nginx");
        assert!(!s.take_paused());
        assert_eq!(
            s.on_output(b"[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
        // Inert without a password.
        let mut s = SudoInjector::new(None, "joe");
        s.on_command_started("ssh db-01");
        assert!(!s.take_paused());
    }

    #[test]
    fn line_editing_is_applied_before_reading_the_line() {
        // Backspace fixes a typo into `ssh db`.
        let mut s = armed_injector();
        s.on_input(b"sshx\x7f db\r");
        assert!(s.take_paused());
        // A multi-byte character is one Backspace.
        let mut s = armed_injector();
        s.on_input("\u{e9}\x7fssh db\r".as_bytes());
        assert!(s.take_paused());
        // Ctrl-U clears what came before.
        let mut s = armed_injector();
        s.on_input(b"ls\x15ssh db\r");
        assert!(s.take_paused());
        // Ctrl-C cancels the ssh line, so nothing was opened.
        let mut s = armed_injector();
        s.on_input(b"ssh db\x03ls\r");
        assert!(!s.take_paused());
        assert_eq!(
            s.on_output(b"[sudo] password for joe: "),
            Some(format!("{PW}\n"))
        );
        // Ctrl-W takes words back off the end.
        let mut s = armed_injector();
        s.on_input(b"ssh db\x17\x17ls\r");
        assert!(!s.take_paused());
    }

    #[test]
    fn long_password_line_is_not_a_prompt() {
        // A line that mentions "password:" but is long is command output.
        let mut s = armed_injector();
        s.on_input(b"sudo grep secret /etc/app\n");
        let long = b"db_admin_password: correct-horse-battery-staple-extra-long-value-here:";
        assert_eq!(s.on_output(long), None);
    }
}
