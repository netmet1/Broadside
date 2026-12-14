//! VT stream interpretation for the MultiTerminal aggregate view (D-061).
//!
//! Each live PTY session is a full interactive VT byte stream, cursor moves,
//! colors, prompt redraws, echoed keystrokes. You cannot pour N of those into
//! one pane and get something readable. This module feeds one session's bytes
//! through a [`vte`] parser plus a minimal screen model and emits **completion-
//! delimited command blocks**: MultiTerminal stays quiet while a command runs,
//! then drops the whole block in, in completion order (the Broadcast-tab shape,
//! D-003, but driven through the live shells).
//!
//! Command boundaries come from OSC 133 shell-integration markers (D-061
//! Option B) the session's shell is set up to emit on connect:
//!   - `OSC 133 ; A`            prompt start
//!   - `OSC 133 ; B`            command start (user input begins)
//!   - `OSC 133 ; C`            command output begins
//!   - `OSC 133 ; D [; <exit>]` command finished (optional exit code)
//!
//! Full-screen / redrawing apps (vi, less, htop, top, tmux, watch, …) must NOT
//! be mirrored; their output is screen-painting garbage. Detection is
//! **behaviour-based, never a program-name list** (D-061): the alternate-screen
//! escape every full-screen app emits, plus a heuristic for main-screen
//! redrawers (`watch`, some `top` builds, spinners) that don't use it.

use std::time::Instant;

use serde::Serialize;
use vte::{Params, Parser, Perform};

use crate::ssh::ShellCapability;

/// Min cursor-repositioning events before the redraw heuristic can fire, keeps
/// ordinary commands (which emit a few) from being misflagged.
const REDRAW_MIN: u32 = 8;
/// Redraw events must outnumber committed lines by this factor to count as an
/// in-place redrawer rather than normal scrolling output.
const REDRAW_RATIO: usize = 3;

/// How much of a command echo is kept, between `OSC 133 ; B` and `C`. The echo
/// is the remote host's to send, and a cursor move is a number: `ESC[65535C`
/// followed by one character would otherwise lay out 65535 blank cells, and a
/// host that never sends `C` could repeat it until the app ran out of memory.
/// A typed command line is far inside these. Past them the echo is dropped, not
/// the session: the block still opens and closes on its markers.
const CMD_MAX_COLS: usize = 2048;
/// Lines of a laid-out echo kept, the last ones: the line that runs is the
/// last one the shell drew.
const CMD_MAX_LINES: usize = 64;
/// Bytes of the raw echo kept, the first ones.
const CMD_MAX_BYTES: usize = 16 * 1024;

/// Why a block is (or isn't) mirrored as text.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Interactivity {
    /// Ordinary command, mirror its output lines.
    #[default]
    Normal,
    /// Switched to the alternate screen (vi, less, htop, tmux, man, …).
    AltScreen,
    /// Heavy in-place redraw on the main screen (watch, some top builds, spinners).
    Redraw,
}

impl Interactivity {
    /// True when the block should show the "interactive, not mirrored" notice
    /// instead of its captured output.
    pub fn is_interactive(&self) -> bool {
        !matches!(self, Interactivity::Normal)
    }
}

/// A completed command, ready to render as one color-tinted block in
/// MultiTerminal.
#[derive(Debug, Clone, Serialize)]
pub struct CommandBlock {
    /// The command text, when known (captured between OSC 133 `B` and `C`).
    pub command: Option<String>,
    /// Committed output lines, plain text (escape sequences stripped). Empty
    /// for interactive blocks, the UI shows the notice instead.
    pub lines: Vec<String>,
    /// Exit status from `OSC 133 ; D ; <code>`, when the shell reported one.
    pub exit_code: Option<i32>,
    /// How long the command ran (output-start to done), in milliseconds.
    pub duration_ms: Option<u64>,
    /// Whether/why this block is interactive (don't mirror its output).
    pub interactivity: Interactivity,
}

/// vte performer + minimal screen model for one session. Builds the current
/// line cell-by-cell so carriage-return overwrites (progress bars) collapse to
/// their final text, accumulates lines into the active command block, and
/// finalises a [`CommandBlock`] on each `OSC 133 ; D`.
#[derive(Default)]
struct Performer {
    /// Current line under construction, one char per cell, so `\r`/`\b`
    /// overwrites land in place rather than appending.
    cells: Vec<char>,
    /// Cursor column within `cells`.
    col: usize,
    /// Between `B` and `C`: echoed keystrokes are the command, not output.
    capturing_cmd: bool,
    /// Captured command text.
    command: String,
    /// The same echo laid out on the line the way the terminal shows it, so a
    /// readline redraw (history recall, `!!`, a correction mid-line) replaces
    /// text instead of piling up after it. Finished lines, then the current
    /// one. For [`OmniParser::take_began`] only.
    cmd_lines: Vec<String>,
    cmd_cells: Vec<char>,
    cmd_col: usize,
    /// The screen column the command starts at: the prompt's width, which a
    /// redraw (`\r`, then the cursor moved right past the prompt) counts in.
    cmd_origin: usize,
    /// Between `C` and `D`: printed text is the command's output.
    in_output: bool,
    /// Committed output lines for the active block.
    lines: Vec<String>,
    /// Interactivity verdict for the active block.
    interactivity: Interactivity,
    /// When the active command's output began (for the duration badge).
    started: Option<Instant>,
    /// Cursor-repositioning / erase events seen during the active block.
    redraws: u32,
    /// Completed blocks, drained by the owning [`OmniParser`].
    out: Vec<CommandBlock>,
    /// The command text of each command whose output began (`OSC 133 ; C`),
    /// drained by [`OmniParser::take_began`].
    began: Vec<String>,
}

impl Performer {
    /// Commits the current line into the active block's output (if any) and
    /// resets the line buffer.
    fn commit_line(&mut self) {
        let text: String = self.cells.iter().collect();
        if self.in_output {
            self.lines.push(text.trim_end().to_string());
        }
        self.cells.clear();
        self.col = 0;
    }

    fn on_prompt_start(&mut self) {
        // A fresh prompt means the previous command is over. If output was
        // still open (shell emitted A but not D, or the user hit Ctrl-C),
        // flush what we have so the block isn't lost.
        if self.in_output {
            self.end_output(None);
        }
        self.capturing_cmd = false;
        self.command.clear();
    }

    fn start_cmd_capture(&mut self) {
        // Where the cursor is on screen: after the prompt that was just
        // printed, or, for a prompt redrawn mid-capture, on the copy.
        let at = if self.capturing_cmd { self.cmd_col } else { self.col };
        let origin = at.min(CMD_MAX_COLS);
        self.capturing_cmd = true;
        self.command.clear();
        self.cmd_lines.clear();
        self.cmd_cells = vec![' '; origin];
        self.cmd_col = origin;
        self.cmd_origin = origin;
    }

    fn start_output(&mut self) {
        self.capturing_cmd = false;
        // The laid-out lines, then the raw echo: a reader checking for a
        // command looks at both, so a redraw the layout gets wrong is still
        // seen in the raw text, and the other way round.
        let mut began: Vec<String> = std::mem::take(&mut self.cmd_lines);
        began.push(std::mem::take(&mut self.cmd_cells).into_iter().collect());
        // The first line's columns before the command are the prompt's.
        if let Some(first) = began.first_mut() {
            *first = first.chars().skip(self.cmd_origin).collect();
        }
        began.push(self.command.clone());
        let began: Vec<&str> = began.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
        self.began.push(began.join("\n"));
        self.cmd_col = 0;
        self.in_output = true;
        self.cells.clear();
        self.col = 0;
        self.lines.clear();
        self.interactivity = Interactivity::Normal;
        self.started = Some(Instant::now());
        self.redraws = 0;
    }

    fn end_output(&mut self, exit_code: Option<i32>) {
        if !self.cells.is_empty() {
            self.commit_line();
        }
        // Main-screen redrawers that never touched the alternate screen: lots
        // of cursor repositioning, few real lines.
        if self.interactivity == Interactivity::Normal
            && self.redraws >= REDRAW_MIN
            && (self.redraws as usize) > self.lines.len().saturating_mul(REDRAW_RATIO)
        {
            self.interactivity = Interactivity::Redraw;
        }
        let command = {
            let c = self.command.trim();
            (!c.is_empty()).then(|| c.to_string())
        };
        let lines = if self.interactivity.is_interactive() {
            Vec::new()
        } else {
            std::mem::take(&mut self.lines)
        };
        let duration_ms = self.started.take().map(|s| s.elapsed().as_millis() as u64);
        self.out.push(CommandBlock {
            command,
            lines,
            exit_code,
            duration_ms,
            interactivity: self.interactivity.clone(),
        });
        // Reset for the next command.
        self.in_output = false;
        self.cells.clear();
        self.col = 0;
        self.lines.clear();
        self.command.clear();
        self.interactivity = Interactivity::Normal;
        self.redraws = 0;
    }

    /// The cursor and editing sequences readline uses to redraw the line being
    /// typed, applied to the laid-out copy of the command echo: move (`C`,
    /// `D`, `G`), erase (`K`, `X`), delete (`P`) and insert (`@`) characters.
    fn cmd_csi(&mut self, params: &Params, action: char) {
        let first = params
            .iter()
            .next()
            .and_then(|p| p.first().copied())
            .unwrap_or(0) as usize;
        let n = first.max(1);
        let col = self.cmd_col;
        let cells = &mut self.cmd_cells;
        // Every move stops at the edge of what is kept (CMD_MAX_COLS).
        match action {
            'C' => self.cmd_col = col.saturating_add(n).min(CMD_MAX_COLS),
            'D' => self.cmd_col = col.saturating_sub(n),
            'G' => self.cmd_col = (n - 1).min(CMD_MAX_COLS),
            'K' => match first {
                0 => cells.truncate(col),
                1 => cells.iter_mut().take(col + 1).for_each(|c| *c = ' '),
                _ => cells.clear(),
            },
            'X' => cells.iter_mut().skip(col).take(n).for_each(|c| *c = ' '),
            'P' => {
                if col < cells.len() {
                    let end = (col + n).min(cells.len());
                    cells.drain(col..end);
                }
            }
            '@' => {
                if col < cells.len() {
                    let n = n.min(CMD_MAX_COLS - col);
                    cells.splice(col..col, std::iter::repeat(' ').take(n));
                    cells.truncate(CMD_MAX_COLS);
                }
            }
            _ => {}
        }
    }
}

impl Perform for Performer {
    fn print(&mut self, c: char) {
        if self.capturing_cmd {
            if self.command.len() < CMD_MAX_BYTES {
                self.command.push(c);
            }
            // At the edge the character is dropped and the cursor stays.
            if self.cmd_col < CMD_MAX_COLS {
                if self.cmd_col < self.cmd_cells.len() {
                    self.cmd_cells[self.cmd_col] = c;
                } else {
                    self.cmd_cells.resize(self.cmd_col, ' ');
                    self.cmd_cells.push(c);
                }
                self.cmd_col += 1;
            }
            return;
        }
        if self.col < self.cells.len() {
            self.cells[self.col] = c;
        } else {
            while self.cells.len() < self.col {
                self.cells.push(' ');
            }
            self.cells.push(c);
        }
        self.col += 1;
    }

    fn execute(&mut self, byte: u8) {
        if self.capturing_cmd {
            // The command echo ends at OSC C. Its control bytes only move the
            // cursor on the laid-out copy.
            match byte {
                b'\r' => self.cmd_col = 0,
                b'\n' => {
                    let line: String = std::mem::take(&mut self.cmd_cells).into_iter().collect();
                    if self.cmd_lines.len() >= CMD_MAX_LINES {
                        self.cmd_lines.remove(0);
                    }
                    self.cmd_lines.push(line);
                    self.cmd_col = 0;
                }
                0x08 => self.cmd_col = self.cmd_col.saturating_sub(1),
                _ => {}
            }
            return;
        }
        match byte {
            b'\n' => self.commit_line(),
            b'\r' => self.col = 0,
            0x08 => self.col = self.col.saturating_sub(1), // backspace
            b'\t' => {
                let next = ((self.col / 8) + 1) * 8;
                while self.col < next {
                    self.print(' ');
                }
            }
            _ => {}
        }
    }

    fn osc_dispatch(&mut self, params: &[&[u8]], _bell_terminated: bool) {
        if params.is_empty() || params[0] != b"133".as_slice() {
            return;
        }
        match params.get(1).copied() {
            Some(b"A") => self.on_prompt_start(),
            Some(b"B") => self.start_cmd_capture(),
            Some(b"C") => self.start_output(),
            Some(b"D") => {
                let code = params
                    .get(2)
                    .and_then(|b| std::str::from_utf8(b).ok())
                    .and_then(|s| s.trim().parse::<i32>().ok());
                if self.in_output {
                    self.end_output(code);
                }
            }
            _ => {}
        }
    }

    fn csi_dispatch(&mut self, params: &Params, intermediates: &[u8], _ignore: bool, action: char) {
        if self.capturing_cmd && intermediates.is_empty() {
            self.cmd_csi(params, action);
            return;
        }
        if !self.in_output {
            return;
        }
        // Private DEC modes: ESC [ ? <n> h|l, the alternate-screen toggle.
        if intermediates.first() == Some(&b'?') {
            let first = params
                .iter()
                .next()
                .and_then(|p| p.first().copied())
                .unwrap_or(0);
            if action == 'h' && matches!(first, 1049 | 47 | 1047) {
                self.interactivity = Interactivity::AltScreen;
            }
            return;
        }
        // Cursor repositioning + screen/line erase feed the redraw heuristic.
        if matches!(action, 'H' | 'f' | 'A' | 'B' | 'd' | 'J' | 'K') {
            self.redraws = self.redraws.saturating_add(1);
        }
    }
}

/// One-time shell setup, sent over the PTY right after the shell opens, that
/// makes the remote shell emit the OSC 133 markers this module parses (D-061
/// Option B). It detects the shell at runtime and installs the right prompt
/// hooks; bash and zsh are fully supported, and the other Bourne-family shells
/// (POSIX sh / ash / dash / ksh) parse the whole `if/elif/fi` without error,
/// take neither branch, and rely on the [`OmniParser::flush`] fallback.
///
/// It is **not** safe to send to every shell. fish, csh and tcsh are not
/// Bourne-family: they fail on this at parse time and abort the entire command
/// line, so the tab shows a parse error *and* loses the `clear`, MOTD reprint
/// and last-login re-echo that [`shell_setup_command`] appends to the same
/// line. Gate on [`crate::ssh::shell_can_parse_integration`] before sending it
/// (X4).
///
/// Why it's shaped this way:
/// - One single line (`;`-joined) so it's a single command: the hooks it
///   installs take effect on the *next* prompt, never around this setup line.
/// - Octal escapes (`\033`/`\007`) not `\e`: portable across every `printf`.
/// - PROMPT_COMMAND is **prepended** (not clobbered) and `__omni_precmd` reads
///   `$?` first, so a user's existing PROMPT_COMMAND can't corrupt the exit
///   code we report.
/// - The bash branch's `$'...'`-free / the zsh branch's `$(...)`-deferred forms
///   mean a POSIX shell can *parse* the whole `if/elif/fi` without error even
///   though it executes neither branch.
///
/// Markers: `A` prompt-start, `B` prompt-end, `C` output-start, `D;<exit>` done.
pub const SHELL_INTEGRATION: &str = r#"if [ -n "$BASH_VERSION" ]; then __omni_first=1; __omni_pe=1; __omni_precmd() { local s=$?; [ -n "$__omni_first" ] && __omni_first= || printf '\033]133;D;%s\007' "$s"; __omni_pe=; printf '\033]133;A\007'; }; __omni_preexec() { [ -n "$__omni_pe" ] && return; __omni_pe=1; printf '\033]133;C\007'; }; PROMPT_COMMAND="__omni_precmd${PROMPT_COMMAND:+;$PROMPT_COMMAND}"; trap __omni_preexec DEBUG; PS1="$PS1"'\[\033]133;B\007\]'; elif [ -n "$ZSH_VERSION" ]; then autoload -Uz add-zsh-hook; __omni_precmd() { printf '\033]133;D;%s\007\033]133;A\007' "$?"; }; __omni_preexec() { printf '\033]133;C\007'; }; add-zsh-hook precmd __omni_precmd; add-zsh-hook preexec __omni_preexec; PS1="$PS1%{$(printf '\033]133;B\007')%}"; fi"#;

/// Takes the setup line back out of the shell's own history.
///
/// The line is written with a space in front of it, which is the whole of what
/// used to keep it out. That works on a host whose `HISTCONTROL` contains
/// `ignorespace` or `ignoreboth`, which Debian and Ubuntu set in the stock
/// `.bashrc`, and nowhere else: a host that sets `ignoredups`, or sets nothing
/// at all, records all thousand characters, and an `Up` arrow walks
/// straight into them. It is not a line the operator typed and it should not be
/// in the record of what they did.
///
/// bash adds a line to its history when it *reads* it, before any of it runs, so
/// nothing the line itself does (`set +o history`, an assignment to
/// `HISTCONTROL`) can keep it out: by the time it is executing it is already in.
/// What is left is to delete the entry, and this is that, riding on the same
/// line so it costs no extra round trip and cannot drift out of step with it.
///
/// Why it is shaped this way:
/// - **The number is read off the entry, not taken from `HISTCMD`.**
///   `history -d "$HISTCMD"` deletes the right line on bash 5.2 and the one
///   *before* it on older bash. A tool that quietly eats the operator's last
///   command is far worse than one that leaves a long line in their history.
/// - **Nothing is deleted that cannot be seen to be ours.** Where the leading
///   space already worked, nothing of ours is in the list and the last entry is
///   the operator's own previous command. The `case` is the guard that stops
///   this from deleting that.
/// - **Leading whitespace comes off before the digits are taken**, because
///   `history` right-aligns its numbers, and a `HISTTIMEFORMAT` (common on the
///   same hosts that need this at all) puts a date between the number and the
///   command.
/// - **It is guarded on `$BASH_VERSION`**, like the rest of this line, so a
///   POSIX shell parses the lot and takes no branch. zsh has no way to delete a
///   history entry at all, so zsh keeps only the leading space, and that works
///   there only for an operator who has set `HIST_IGNORE_SPACE`.
/// - **There is no `!` anywhere in it**, which is why the negated character
///   classes are written `[^...]` rather than the POSIX `[!...]`. A guard on
///   `$BASH_VERSION` is a *runtime* guard, and zsh expands history in the
///   lexer, before it decides anything: `![:space:]` reads as a reference to
///   an event named `[`, zsh answers `event not found: [` and discards **the
///   whole line**, taking the OSC 133 integration, the `clear` and the MOTD
///   down with it. That is the entire feature gone on every zsh host, caused
///   by a block zsh was never going to run. Bash reads `^` as the same
///   negation, and bash is the only shell that ever executes this, so the
///   POSIX spelling bought nothing and cost every zsh host.
///
/// **It is off until the operator asks for it** (Settings -> Security), and the
/// asymmetry is the reason. The leading space is a request the shell is free to
/// ignore; this is a write to somebody else's machine. Wrong in the quiet
/// direction, the cost is a long line in a history list: the operator presses
/// Up, sees it, and turns the switch on. Wrong in the other direction, a tool
/// they never configured has been deleting entries from what may be the audit
/// record of a box that is not theirs, and nothing on screen ever said so. A
/// visible, self-correcting failure is the one to default to. Off means the
/// leading space is the whole of it, which is where this started.
const HISTORY_SCRUB: &str = r#"if [ -n "$BASH_VERSION" ]; then __omni_hl=$(history 1); case "$__omni_hl" in *__omni_precmd*) __omni_hl=${__omni_hl#"${__omni_hl%%[^[:space:]]*}"}; history -d "${__omni_hl%%[^[:digit:]]*}" 2>/dev/null;; esac; unset __omni_hl; fi"#;

/// The integration line ready to write to a PTY (newline-terminated, so the
/// remote shell executes it).
pub fn shell_integration_command() -> String {
    format!("{SHELL_INTEGRATION}\n")
}

/// The full one-time setup line sent on PTY connect (D-063, T1): installs the
/// OSC 133 integration, clears the screen, reprints the MOTD, and re-echoes the
/// real captured `Last login:` line, so the terminal looks like a fresh login
/// without the visible setup command. It's a single line, so the integration's
/// preexec guard suppresses any MultiTerminal block for the clear/MOTD/echo.
///
/// [`ShellCapability::ParseSafe`] drops the OSC 133 line and sends only the
/// clear/MOTD/last-login tail, which every Bourne shell reads even though it
/// installs no hooks.
///
/// `scrub_history` is the operator's answer to [`HISTORY_SCRUB`], and it is
/// false unless they have said otherwise: the line is left in a bash history
/// that records it, and the leading space is all that keeps it out anywhere.
/// True is the operator asking for the entry to be deleted as well. It reaches
/// no shell that is not being sent the integration anyway.
///
/// **`None` means write nothing at all**, and that is the whole point of the
/// silent variants. Dropping only the OSC 133 half is not enough to leave a
/// host alone: the tail is still `clear; cat …` followed by a newline, and on
/// pfSense's `rc.initial` console menu that newline is a menu selection, which
/// is exactly why the menu printed itself twice. A shell we cannot drive gets
/// no bytes, and its login screen is left as the host drew it.
pub fn shell_setup_command(
    last_login: Option<&str>,
    capability: ShellCapability,
    scrub_history: bool,
) -> Option<String> {
    if !capability.sends_setup() {
        return None;
    }
    // Leading space so shells with `ignorespace`/`ignoreboth` in HISTCONTROL
    // (the Debian/Ubuntu default) don't record this long line in shell history;
    // otherwise an Up-arrow in the terminal recalls the whole setup line.
    // [`HISTORY_SCRUB`] is the answer for every other bash.
    let mut cmd = String::from(" ");
    if capability.with_integration() {
        cmd.push_str(SHELL_INTEGRATION);
        cmd.push_str("; ");
        if scrub_history {
            // In front of the `clear`, so anything it has to say (a bash too old
            // for `history -d`, a shell with history switched off) is wiped by
            // the same line it is part of and never reaches the pane.
            cmd.push_str(HISTORY_SCRUB);
            cmd.push_str("; ");
        }
    }
    cmd.push_str("clear; cat /run/motd.dynamic /etc/motd 2>/dev/null");
    if let Some(ll) = last_login {
        // Single-quote the captured line, escaping any single quotes, so any
        // content is shell-safe. `\\n` reaches printf literally as `\n`.
        let safe = ll.replace('\'', r"'\''");
        cmd.push_str("; printf '%s\\n' '");
        cmd.push_str(&safe);
        cmd.push('\'');
    }
    cmd.push('\n');
    Some(cmd)
}

/// Extracts the real, terminated `Last login:` line from the initial login
/// banner (T1). Returns None until the line is fully received.
pub fn extract_last_login(banner: &str) -> Option<String> {
    let idx = banner.find("Last login:")?;
    let rest = &banner[idx..];
    let end = rest.find('\n')?; // require a terminated line
    Some(rest[..end].trim().trim_end_matches('\r').to_string())
}

/// One session's VT interpreter. Feed it the raw PTY bytes; collect completed
/// [`CommandBlock`]s.
pub struct OmniParser {
    parser: Parser,
    perf: Performer,
}

impl Default for OmniParser {
    fn default() -> Self {
        Self::new()
    }
}

impl OmniParser {
    pub fn new() -> Self {
        Self {
            parser: Parser::new(),
            perf: Performer::default(),
        }
    }

    /// Feeds raw bytes and returns any blocks that completed within them.
    pub fn feed(&mut self, bytes: &[u8]) -> Vec<CommandBlock> {
        // vte 0.13 advances one byte at a time.
        for &b in bytes {
            self.parser.advance(&mut self.perf, b);
        }
        std::mem::take(&mut self.perf.out)
    }

    /// The command text of every command that started running in the bytes
    /// fed since the last call, as the screen echoed it: what history recall,
    /// Tab completion and paste actually put on the line, which the typed
    /// keystrokes alone do not say. Empty text when the shell drew nothing
    /// between `B` and `C`. For the sudo auto-fill's nested-login check.
    pub fn take_began(&mut self) -> Vec<String> {
        std::mem::take(&mut self.perf.began)
    }

    /// Force-finalises an in-progress block (timeout fallback for shells
    /// without integration, or session close). Returns the flushed block, if
    /// output was open.
    pub fn flush(&mut self) -> Option<CommandBlock> {
        if self.perf.in_output {
            self.perf.end_output(None);
            return self.perf.out.pop();
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Builds an `OSC 133 ; <args>` sequence (BEL-terminated).
    fn osc(args: &str) -> Vec<u8> {
        let mut v = vec![0x1b, b']'];
        v.extend_from_slice(b"133;");
        v.extend_from_slice(args.as_bytes());
        v.push(0x07);
        v
    }

    /// Feeds a list of byte chunks and returns all completed blocks.
    fn run(chunks: &[&[u8]]) -> Vec<CommandBlock> {
        let mut p = OmniParser::new();
        let mut blocks = Vec::new();
        for c in chunks {
            blocks.extend(p.feed(c));
        }
        blocks
    }

    #[test]
    fn simple_command_block() {
        let blocks = run(&[
            &osc("A"),
            &osc("B"),
            b"uptime",
            &osc("C"),
            b"14:02 up 9 days\r\n",
            &osc("D;0"),
        ]);
        assert_eq!(blocks.len(), 1);
        assert_eq!(blocks[0].command.as_deref(), Some("uptime"));
        assert_eq!(blocks[0].lines, vec!["14:02 up 9 days"]);
        assert_eq!(blocks[0].exit_code, Some(0));
        assert_eq!(blocks[0].interactivity, Interactivity::Normal);
        // A completed command carries a duration (output-start to done).
        assert!(blocks[0].duration_ms.is_some());
    }

    #[test]
    fn nonzero_exit_code_captured() {
        let blocks = run(&[&osc("C"), b"boom\r\n", &osc("D;1")]);
        assert_eq!(blocks.len(), 1);
        assert_eq!(blocks[0].exit_code, Some(1));
    }

    #[test]
    fn exit_code_optional() {
        let blocks = run(&[&osc("C"), b"ok\r\n", &osc("D")]);
        assert_eq!(blocks.len(), 1);
        assert_eq!(blocks[0].exit_code, None);
        assert_eq!(blocks[0].lines, vec!["ok"]);
    }

    #[test]
    fn carriage_return_overwrites_collapse() {
        // A progress bar that rewrites the line in place should commit only the
        // final text.
        let blocks = run(&[
            &osc("C"),
            b"progress 10%\rprogress 100%\r\n",
            &osc("D;0"),
        ]);
        assert_eq!(blocks[0].lines, vec!["progress 100%"]);
    }

    #[test]
    fn multiple_output_lines() {
        let blocks = run(&[&osc("C"), b"a\r\nb\r\nc\r\n", &osc("D;0")]);
        assert_eq!(blocks[0].lines, vec!["a", "b", "c"]);
    }

    #[test]
    fn partial_last_line_committed() {
        // Output with no trailing newline before D still commits the line.
        let blocks = run(&[&osc("C"), b"no newline", &osc("D;0")]);
        assert_eq!(blocks[0].lines, vec!["no newline"]);
    }

    #[test]
    fn alt_screen_marks_interactive_and_drops_output() {
        // vi/less/htop switch to the alternate screen; we must not mirror the
        // screen-painting garbage.
        let mut seq = osc("C");
        seq.extend_from_slice(b"\x1b[?1049h"); // enter alt screen
        seq.extend_from_slice(b"\x1b[2J\x1b[H garbage repaint ");
        seq.extend_from_slice(b"\x1b[?1049l"); // leave alt screen
        let blocks = run(&[&seq, &osc("D;0")]);
        assert_eq!(blocks.len(), 1);
        assert_eq!(blocks[0].interactivity, Interactivity::AltScreen);
        assert!(blocks[0].lines.is_empty());
    }

    #[test]
    fn old_style_alt_screen_47_detected() {
        let mut seq = osc("C");
        seq.extend_from_slice(b"\x1b[?47h painting \x1b[?47l");
        let blocks = run(&[&seq, &osc("D;0")]);
        assert_eq!(blocks[0].interactivity, Interactivity::AltScreen);
    }

    #[test]
    fn redraw_heuristic_flags_main_screen_redrawer() {
        // A `watch`-style app that clears + repositions on the main screen many
        // times with almost no committed lines.
        let mut seq = osc("C");
        for _ in 0..12 {
            seq.extend_from_slice(b"\x1b[H\x1b[2Jstatus\r");
        }
        seq.extend_from_slice(b"\r\n");
        let blocks = run(&[&seq, &osc("D;0")]);
        assert_eq!(blocks[0].interactivity, Interactivity::Redraw);
        assert!(blocks[0].lines.is_empty());
    }

    #[test]
    fn ordinary_output_with_a_few_escapes_stays_normal() {
        // Colorful but normal output (a couple of SGR/erase) must not trip the
        // redraw heuristic.
        let blocks = run(&[
            &osc("C"),
            b"\x1b[32mline one\x1b[0m\r\n\x1b[Kline two\r\n",
            &osc("D;0"),
        ]);
        assert_eq!(blocks[0].interactivity, Interactivity::Normal);
        assert_eq!(blocks[0].lines, vec!["line one", "line two"]);
    }

    #[test]
    fn new_prompt_flushes_dangling_block() {
        // Ctrl-C: output opened, never got a D, then a fresh prompt (A) arrives.
        let blocks = run(&[
            &osc("A"),
            &osc("B"),
            b"sleep 100",
            &osc("C"),
            b"partial output\r\n",
            &osc("A"), // next prompt, flushes the previous block
        ]);
        assert_eq!(blocks.len(), 1);
        assert_eq!(blocks[0].command.as_deref(), Some("sleep 100"));
        assert_eq!(blocks[0].lines, vec!["partial output"]);
        assert_eq!(blocks[0].exit_code, None);
    }

    #[test]
    fn flush_finalises_in_progress_block() {
        let mut p = OmniParser::new();
        assert!(p.feed(&osc("C")).is_empty());
        assert!(p.feed(b"still running\r\n").is_empty());
        let flushed = p.flush().expect("a block should flush");
        assert_eq!(flushed.lines, vec!["still running"]);
        // Nothing left to flush.
        assert!(p.flush().is_none());
    }

    #[test]
    fn no_markers_yields_no_blocks() {
        // Shell without integration: bytes flow but nothing is delimited until
        // a flush (timeout fallback handles those sessions).
        let blocks = run(&[b"random output with no osc 133\r\n"]);
        assert!(blocks.is_empty());
    }

    #[test]
    fn command_with_arguments_captured() {
        let blocks = run(&[
            &osc("B"),
            b"systemctl status nginx",
            &osc("C"),
            b"active (running)\r\n",
            &osc("D;0"),
        ]);
        assert_eq!(
            blocks[0].command.as_deref(),
            Some("systemctl status nginx")
        );
    }

    #[test]
    fn a_command_is_reported_when_it_starts() {
        let mut p = OmniParser::new();
        // A Tab-completed line: the shell echoes the completion it inserted.
        p.feed(&osc("B"));
        p.feed(b"ss");
        p.feed(b"h db-01");
        assert!(p.take_began().is_empty(), "not started yet");
        p.feed(&osc("C"));
        let began = p.take_began();
        assert_eq!(began.len(), 1);
        assert!(began[0].lines().all(|l| l == "ssh db-01"), "{began:?}");
        assert!(p.take_began().is_empty(), "drained");
    }

    /// The laid-out copy of a command echo, line by line (the raw echo is the
    /// last line of what `take_began` gives).
    fn laid_out(parts: &[&[u8]]) -> Vec<String> {
        let mut p = OmniParser::new();
        p.feed(&osc("B"));
        for part in parts {
            p.feed(part);
        }
        p.feed(&osc("C"));
        let began = p.take_began();
        began[0].lines().map(str::to_string).collect()
    }

    #[test]
    fn a_redrawn_command_line_is_laid_out_not_piled_up() {
        // Up twice: readline backs up over `ls /` and writes the older line.
        let lines = laid_out(&[b"ls /", b"\x08\x08\x08\x08ssh db-01"]);
        assert_eq!(lines[0], "ssh db-01", "{lines:?}");
        // Shorter recall over a longer line: the rest is erased with CSI K.
        let lines = laid_out(&[b"echo a-long-line", b"\r$ ssh db\x1b[K"]);
        assert_eq!(lines[0], "$ ssh db", "{lines:?}");
        // `xssh db-01`, Ctrl-A, Ctrl-D: back to the start, delete one char.
        let lines = laid_out(&[b"xssh db-01", b"\x1b[10D", b"\x1b[P"]);
        assert_eq!(lines[0], "ssh db-01", "{lines:?}");
        // History expansion: `!!` then the shell prints what it expanded to.
        let lines = laid_out(&[b"!!", b"\r\n", b"ssh db-01"]);
        assert_eq!(&lines[..2], ["!!", "ssh db-01"], "{lines:?}");
        // Insert at the start.
        let lines = laid_out(&[b"sh db", b"\x1b[5D", b"\x1b[@s"]);
        assert_eq!(lines[0], "ssh db", "{lines:?}");
    }

    #[test]
    fn a_hostile_echo_cannot_grow_the_capture_without_bound() {
        // A host that moves the cursor far right before every character, and
        // inserts and breaks lines, and never sends `C`.
        let mut p = OmniParser::new();
        p.feed(&osc("B"));
        for _ in 0..2_000 {
            p.feed(b"\x1b[65535C!\x1b[G\x1b[65535@x\x1b[65535G!\r\n");
        }
        let perf = &p.perf;
        assert!(perf.cmd_cells.len() <= CMD_MAX_COLS, "{}", perf.cmd_cells.len());
        assert!(perf.cmd_col <= CMD_MAX_COLS);
        assert!(perf.cmd_lines.len() <= CMD_MAX_LINES);
        assert!(perf.cmd_lines.iter().all(|l| l.chars().count() <= CMD_MAX_COLS));
        assert!(perf.command.len() <= CMD_MAX_BYTES);
        // The capture still ends on its marker, and a normal command after it
        // is laid out as before.
        p.feed(&osc("C"));
        assert_eq!(p.take_began().len(), 1);
        p.feed(&osc("D;0"));
        let lines = laid_out(&[b"ls /", b"\x08\x08\x08\x08ssh db-01"]);
        assert_eq!(lines[0], "ssh db-01", "{lines:?}");
    }

    #[test]
    fn a_redraw_counts_the_prompt_in() {
        // What bash 5.2 sends for Up twice: back to column 0 with \r, right
        // past the two-column prompt, then the older line over the newer.
        let mut p = OmniParser::new();
        p.feed(b"$ ");
        p.feed(&osc("B"));
        p.feed(b"ls /\r\x1b[C\x1b[Cssh db-01\r\n");
        p.feed(&osc("C"));
        let began = p.take_began();
        assert_eq!(began[0].lines().next(), Some("ssh db-01"), "{began:?}");
        assert!(crate::guard::opens_nested_login(&began[0]));
    }

    #[test]
    fn integration_snippet_has_all_markers_and_both_shells() {
        let s = SHELL_INTEGRATION;
        // All four OSC 133 markers are emitted somewhere.
        for m in ["133;A", "133;C", "133;B", "133;D"] {
            assert!(s.contains(m), "integration missing {m}");
        }
        // Both supported shells are branched on, POSIX falls through.
        assert!(s.contains("BASH_VERSION"));
        assert!(s.contains("ZSH_VERSION"));
        assert!(s.contains("PROMPT_COMMAND"));
        assert!(s.contains("add-zsh-hook"));
        // Octal escapes (portable printf), not \e.
        assert!(s.contains(r"\033") && s.contains(r"\007"));
        // Single line so the hooks install around the next prompt, not this one.
        assert!(!s.contains('\n'));
        // PROMPT_COMMAND is prepended, never clobbered.
        assert!(s.contains(r#"PROMPT_COMMAND="__omni_precmd${PROMPT_COMMAND:+"#));
    }

    #[test]
    fn integration_command_is_newline_terminated() {
        let c = shell_integration_command();
        assert!(c.ends_with('\n'));
        assert_eq!(c.trim_end_matches('\n'), SHELL_INTEGRATION);
    }

    #[test]
    fn setup_command_clears_reprints_motd_and_last_login() {
        let c = shell_setup_command(
            Some("Last login: Mon Jun 15 from 1.2.3.4"),
            ShellCapability::Full,
            true,
        )
        .expect("bash is written to");
        assert!(c.starts_with(' ')); // leading space keeps it out of shell history
        assert!(c.contains("133;A")); // integration is in there
        assert!(c.contains("clear; cat /run/motd.dynamic /etc/motd 2>/dev/null"));
        assert!(c.contains("printf '%s\\n' 'Last login: Mon Jun 15 from 1.2.3.4'"));
        assert!(c.ends_with('\n'));
        // Single line so the preexec guard suppresses any MultiTerminal block.
        assert!(!c.trim_end_matches('\n').contains('\n'));
    }

    #[test]
    fn the_setup_line_takes_itself_back_out_of_bash_history() {
        let c = shell_setup_command(Some("Last login: Mon Jun 15"), ShellCapability::Full, true)
            .expect("bash is written to");
        assert!(c.contains("history -d"));
        // Guarded, so a POSIX shell parses it and runs none of it.
        assert!(c.contains(r#"if [ -n "$BASH_VERSION" ]; then __omni_hl="#));
        // Only ever deletes an entry it can see is ours: on a host where the
        // leading space already worked, the last entry is the operator's.
        assert!(c.contains("case \"$__omni_hl\" in *__omni_precmd*)"));
        // Ahead of the clear, so anything it says is wiped by the same line.
        let scrub = c.find("history -d").expect("scrub is on the line");
        let clear = c.find("clear;").expect("clear is on the line");
        assert!(scrub < clear, "the scrub has to run before the screen is kept");
        // And it is not sent to a shell that was never given the integration.
        let tail = shell_setup_command(None, ShellCapability::TailOnly, true)
            .expect("fish still gets its tail");
        assert!(!tail.contains("history -d"));
    }

    /// Turning the setting off takes the deletion out and leaves everything
    /// else, including the leading space that was the whole mechanism before
    /// any of this existed.
    #[test]
    fn the_scrub_can_be_switched_off_without_losing_the_rest_of_the_line() {
        let c = shell_setup_command(Some("Last login: Mon Jun 15"), ShellCapability::Full, false)
            .expect("bash is still written to");
        assert!(!c.contains("history -d"));
        assert!(!c.contains("__omni_hl"));
        assert!(c.starts_with(' '), "the space is what is left when it is off");
        assert!(c.contains("133;A"));
        assert!(c.contains("clear; cat /run/motd.dynamic /etc/motd 2>/dev/null"));
        assert!(c.contains("printf '%s\\n' 'Last login: Mon Jun 15'"));
        assert!(!c.trim_end_matches('\n').contains('\n'));
    }

    /// The regression that took the whole line out on zsh.
    ///
    /// zsh expands history in its lexer, so one `!` in a block guarded on
    /// `$BASH_VERSION` was enough for zsh to answer `event not found` and throw
    /// the line away unrun: no integration, no clear, no MOTD, and the raw
    /// setup line left on screen. Nothing we write to a shell may contain one.
    #[test]
    fn nothing_we_type_at_a_host_contains_a_bang() {
        for (name, line) in [
            ("integration", SHELL_INTEGRATION.to_string()),
            ("scrub", HISTORY_SCRUB.to_string()),
            (
                "setup",
                shell_setup_command(Some("Last login: Mon Jun 15"), ShellCapability::Full, true)
                    .expect("bash is written to"),
            ),
            (
                "setup, no scrub",
                shell_setup_command(Some("Last login: Mon Jun 15"), ShellCapability::Full, false)
                    .expect("bash is written to"),
            ),
            (
                "tail",
                shell_setup_command(None, ShellCapability::TailOnly, true)
                    .expect("fish still gets its tail"),
            ),
        ] {
            assert!(
                !line.contains('!'),
                "{name} carries a `!`, which zsh reads as a history reference                  and answers by discarding the entire line"
            );
        }
    }

    #[test]
    fn setup_command_without_last_login_omits_printf() {
        let c =
            shell_setup_command(None, ShellCapability::Full, true).expect("bash is written to");
        assert!(c.contains("clear; cat /run/motd.dynamic"));
        assert!(!c.contains("printf '%s"));
    }

    #[test]
    fn parse_safe_shells_still_get_the_whole_line() {
        // sh/dash/ksh read the `if/elif/fi` fine and simply take neither
        // branch, so the line is sent in full and the OmniParser::flush
        // fallback is what gets a block out of them.
        let c =
            shell_setup_command(Some("Last login: Mon Jun 15"), ShellCapability::ParseSafe, true)
                .expect("sh is written to");
        assert!(c.contains("133;A"));
        assert!(c.contains("clear; cat /run/motd.dynamic /etc/motd 2>/dev/null"));
    }

    #[test]
    fn fish_keeps_its_fresh_login_without_the_integration() {
        // X4, and the reason TailOnly is its own tier: fish aborts the whole
        // line at parse time, so it gets the clear, the MOTD and its last-login
        // and never the OSC 133 half. Folding it in with the silent tiers would
        // have quietly taken the fresh-login presentation back off it.
        let c =
            shell_setup_command(Some("Last login: Mon Jun 15"), ShellCapability::TailOnly, true)
                .expect("fish is written to");
        assert!(!c.contains("133;A"));
        assert!(!c.contains("BASH_VERSION"));
        assert!(c.contains("clear; cat /run/motd.dynamic /etc/motd 2>/dev/null"));
        assert!(c.contains("printf '%s\\n' 'Last login: Mon Jun 15'"));
        assert!(c.ends_with('\n'));
        assert!(!c.trim_end_matches('\n').contains('\n'));
    }

    #[test]
    fn a_shell_we_cannot_drive_is_sent_nothing_at_all() {
        // The pfSense fix. Not "the integration is dropped", *nothing* is
        // built, because the clear/MOTD tail alone is what the console menu was
        // reading as a menu selection.
        for cap in [ShellCapability::Unsupported, ShellCapability::Unreadable] {
            assert_eq!(shell_setup_command(Some("Last login: Mon"), cap, true), None);
            assert_eq!(shell_setup_command(None, cap, true), None);
        }
    }

    #[test]
    fn setup_command_escapes_single_quotes() {
        let c = shell_setup_command(Some("it's here"), ShellCapability::Full, true)
            .expect("bash is written to");
        assert!(c.contains(r"'it'\''s here'"));
    }

    #[test]
    fn extract_last_login_needs_a_terminated_line() {
        assert_eq!(extract_last_login(""), None);
        assert_eq!(extract_last_login("Last login: partial"), None); // no newline yet
        assert_eq!(
            extract_last_login("banner\r\nLast login: Mon from 1.2.3.4\r\nuser@host:~$ ")
                .as_deref(),
            Some("Last login: Mon from 1.2.3.4"),
        );
    }
}
