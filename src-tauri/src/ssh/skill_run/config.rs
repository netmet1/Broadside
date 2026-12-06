//! Skill configuration: the serde mirror of `src/lib/tauri/skills.ts`, plus
//! parameter substitution and save/run-time validation.
//!
//! Field names are camelCase to match the TS types verbatim: this shape is
//! what lands in `skills.config_json`.

use std::collections::HashMap;

use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

/// The branch target meaning "this host is finished". A step may not use it as
/// an id (enforced in [`validate_sequence`]).
pub const STOP: &str = "stop";

/// The branch target meaning "the next step in list order". Resolved to a
/// concrete step id by [`resolve_next`] before a run, so linear skills never
/// have to name ids and the builder's up/down arrows actually change the flow.
/// Like [`STOP`], it is reserved and may not be a step id.
pub const NEXT: &str = "next";

/// Default per-step match timeout when the step doesn't set one.
pub const DEFAULT_STEP_TIMEOUT_SECS: u64 = 60;
/// Ceiling on a per-step timeout: an `apt upgrade` can legitimately run for
/// tens of minutes, but nothing should wait longer than an hour.
pub const MAX_STEP_TIMEOUT_SECS: u64 = 3600;
/// How many times one step may run in a single host's sequence before the
/// engine calls it a runaway. Cyclic graphs are legitimate (poll until ready),
/// so this is what makes them terminate.
///
/// Counted per step rather than over the whole run, which is the number the
/// skill author is actually thinking about ("retry this up to N times"). It
/// bounds the run as a whole just as firmly: no step may run more than the
/// limit, so a host can never execute more than `steps * limit` of them.
pub const DEFAULT_MAX_STEP_REPEATS: u32 = 100;
/// Ceiling on that setting. A skill needing to retry one step more than a
/// hundred times is not waiting for something, it is stuck.
pub const MAX_STEP_REPEATS_LIMIT: u32 = 100;

/// A runtime input the user fills in just before the run.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SkillParam {
    pub key: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub default: Option<String>,
}

/// What to do when a step's pattern doesn't arrive in time.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum TimeoutAction {
    /// Take the failure branch.
    Fail,
    /// Hand the host to the operator (the default, because expect automation is
    /// brittle, and silently failing a half-done run is worse than waiting).
    #[default]
    Pause,
    /// Continue the run at the step's `on_timeout_target`, so a timeout can take
    /// a recovery path rather than ending the host. Without this an `expect`
    /// that timed out could only fail or park.
    Goto,
}

/// How loud a `Log` step's message is. Decides how the run panel tints the
/// line, and for [`LogLevel::Error`] whether stopping there counts as the host
/// failing.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum LogLevel {
    /// A note: something worth recording about the path the skill took.
    #[default]
    Info,
    /// Something the operator should look at, but not a failure.
    Warn,
    /// The skill has decided this host is a problem. Combined with a `stop`,
    /// this is how a skill fails a host in its own words.
    Error,
}

impl LogLevel {
    /// The progress-event phase this level posts under, which is also what the
    /// run panel tints by. `Error` reuses `failed` rather than adding a fourth
    /// colour for the same meaning.
    pub fn phase(&self) -> &'static str {
        match self {
            LogLevel::Info => "info",
            LogLevel::Warn => "warn",
            LogLevel::Error => "failed",
        }
    }
}

/// An optional output test on a `run` step, taking precedence over the exit
/// code when set.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MatchBranch {
    pub pattern: String,
    pub if_match: String,
    pub if_no_match: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum SeqStep {
    /// Run a command and branch on how it went.
    ///
    /// Non-interactive commands are sentinel-wrapped so the engine recovers
    /// both completion and the exit code. `interactive` skips the wrapper for
    /// a command that never returns to the prompt on its own (`sudo -i` starts
    /// a nested shell; `htop` takes over the screen). Those advance once the
    /// output goes quiet and are then driven with `expect`/`send`.
    Run {
        id: String,
        command: String,
        #[serde(default)]
        interactive: bool,
        #[serde(default)]
        timeout_secs: Option<u64>,
        #[serde(default)]
        on_timeout: TimeoutAction,
        /// Where a `Goto` timeout continues. Absent for the other actions; an
        /// empty/missing value with `Goto` resolves to STOP (see
        /// `on_timeout_target`).
        #[serde(default)]
        on_timeout_target: Option<String>,
        on_success: String,
        on_failure: String,
        #[serde(default)]
        r#match: Option<MatchBranch>,
    },
    /// Wait for output, optionally answer it. The interactive-prompt primitive.
    Expect {
        id: String,
        pattern: String,
        #[serde(default)]
        send_on_match: Option<String>,
        #[serde(default)]
        timeout_secs: Option<u64>,
        #[serde(default)]
        on_timeout: TimeoutAction,
        /// Where a `Goto` timeout continues. See the `Run` variant.
        #[serde(default)]
        on_timeout_target: Option<String>,
        on_match: String,
    },
    /// Write literal keys, unconditionally.
    Send {
        id: String,
        input: String,
        next: String,
    },
    /// Wait a fixed number of seconds, doing nothing, while the live pane keeps
    /// rendering whatever the previous step left running. This is the primitive
    /// for letting a redrawing status screen sit for a while before the skill
    /// moves on (or finishes), which nothing else could do: `sleep` in a `run`
    /// step goes to a full-screen program that has the terminal, not the shell.
    Wait {
        id: String,
        seconds: u64,
        next: String,
    },
    /// Write a line into the run's log and carry on. Sends nothing to the host,
    /// touches nothing on it, and cannot fail.
    ///
    /// This is how a skill explains itself. A skill that branches three ways on
    /// what it finds can say which way it went and why, so the operator reading
    /// the log afterwards is not left inferring it from the terminal. With
    /// `level: Error` and `next: stop` it is also how a skill refuses a host in
    /// its own words: the host ends as a failure carrying this message, rather
    /// than as a silent success that did nothing.
    Log {
        id: String,
        #[serde(default)]
        level: LogLevel,
        message: String,
        next: String,
    },
}

impl SeqStep {
    pub fn id(&self) -> &str {
        match self {
            SeqStep::Run { id, .. }
            | SeqStep::Expect { id, .. }
            | SeqStep::Send { id, .. }
            | SeqStep::Wait { id, .. }
            | SeqStep::Log { id, .. } => id,
        }
    }

    /// The step's kind as the frontend names it, so the run panel can offer the
    /// right control (e.g. "end the wait early" only on a `wait`).
    pub fn kind_str(&self) -> &'static str {
        match self {
            SeqStep::Run { .. } => "run",
            SeqStep::Expect { .. } => "expect",
            SeqStep::Send { .. } => "send",
            SeqStep::Wait { .. } => "wait",
            SeqStep::Log { .. } => "log",
        }
    }

    /// A short human label for progress events.
    pub fn summary(&self) -> String {
        match self {
            SeqStep::Run { command, .. } => format!("run: {}", truncate(command, 80)),
            SeqStep::Expect { pattern, .. } => format!("wait for: {}", truncate(pattern, 80)),
            SeqStep::Send { input, .. } => format!("send: {}", truncate(&escape(input), 40)),
            SeqStep::Wait { seconds, .. } => format!("wait {}s", wait_secs(*seconds)),
            SeqStep::Log { message, .. } => format!("log: {}", truncate(message, 80)),
        }
    }

    pub fn timeout_secs(&self) -> u64 {
        let raw = match self {
            SeqStep::Run { timeout_secs, .. } | SeqStep::Expect { timeout_secs, .. } => {
                timeout_secs.unwrap_or(DEFAULT_STEP_TIMEOUT_SECS)
            }
            // Not a match timeout: Send and Log fire at once, Wait has its own
            // duration.
            SeqStep::Send { .. } | SeqStep::Wait { .. } | SeqStep::Log { .. } => {
                DEFAULT_STEP_TIMEOUT_SECS
            }
        };
        raw.clamp(1, MAX_STEP_TIMEOUT_SECS)
    }

    /// The seconds the run panel should count down for this step: a run/expect
    /// timeout, or a wait's duration. `None` for a send (it fires at once).
    pub fn countdown_secs(&self) -> Option<u64> {
        match self {
            SeqStep::Send { .. } | SeqStep::Log { .. } => None,
            SeqStep::Wait { seconds, .. } => Some(wait_secs(*seconds)),
            _ => Some(self.timeout_secs()),
        }
    }

    /// The delay a `wait` step holds for, clamped to a sane range (a 0 would be
    /// a no-op, an unbounded one a foot-gun).
    pub fn wait_duration(&self) -> Option<std::time::Duration> {
        match self {
            SeqStep::Wait { seconds, .. } => {
                Some(std::time::Duration::from_secs(wait_secs(*seconds)))
            }
            _ => None,
        }
    }

    pub fn on_timeout(&self) -> TimeoutAction {
        match self {
            SeqStep::Run { on_timeout, .. } | SeqStep::Expect { on_timeout, .. } => *on_timeout,
            SeqStep::Send { .. } | SeqStep::Wait { .. } | SeqStep::Log { .. } => {
                TimeoutAction::Fail
            }
        }
    }

    /// Where a `Goto` timeout continues. Defaults to STOP rather than NEXT when
    /// unset: a step whose timeout target went missing should end the host
    /// cleanly, not silently fall through to whatever now sits below it.
    /// `resolve_next` has already rewritten any NEXT here into a concrete id by
    /// the time the engine reads this.
    pub fn on_timeout_target(&self) -> &str {
        match self {
            SeqStep::Run {
                on_timeout_target, ..
            }
            | SeqStep::Expect {
                on_timeout_target, ..
            } => on_timeout_target.as_deref().unwrap_or(STOP),
            SeqStep::Send { .. } | SeqStep::Wait { .. } | SeqStep::Log { .. } => STOP,
        }
    }
}

/// Clamp for a `wait` step's duration: at least a second (a 0 is pointless),
/// at most an hour (the same ceiling as a step timeout).
fn wait_secs(seconds: u64) -> u64 {
    seconds.clamp(1, MAX_STEP_TIMEOUT_SECS)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SequenceConfig {
    #[serde(default)]
    pub params: Vec<SkillParam>,
    pub start_step_id: String,
    pub steps: Vec<SeqStep>,
    /// When set, each host's shell is kept open after the run finishes so the
    /// operator can hand it to a terminal tab intact (same root state, cwd and
    /// scrollback). Off by default: leaving a shell open, especially a root one,
    /// is a standing exposure, so it is the skill author's explicit choice.
    #[serde(default)]
    pub allow_transfer: bool,
    /// How many times any one step may run before the engine stops the host.
    /// Absent in skills saved before this was configurable, which is what the
    /// default covers.
    #[serde(default)]
    pub max_step_repeats: Option<u32>,
    /// Remove the repeat cap entirely, so a looping branch runs until something
    /// outside the skill stops it.
    ///
    /// A separate flag rather than a sentinel value (a `max_step_repeats` of 0,
    /// say) on purpose: this is the one setting that removes the engine's only
    /// guarantee of termination, so it has to be something an author can only
    /// reach by asking for it. A number that happens to be out of range is a
    /// typo, and a typo must never turn a skill into a permanent one.
    #[serde(default)]
    pub unlimited_step_repeats: bool,
}

impl SequenceConfig {
    pub fn step(&self, id: &str) -> Option<&SeqStep> {
        self.steps.iter().find(|s| s.id() == id)
    }

    /// The per-step repeat limit to enforce, clamped into range. Clamped rather
    /// than rejected: a config that says 0 or 5000 is a bad number, not a
    /// broken skill, and refusing to run over it would be a poor trade.
    pub fn max_step_repeats(&self) -> u32 {
        self.max_step_repeats
            .unwrap_or(DEFAULT_MAX_STEP_REPEATS)
            .clamp(1, MAX_STEP_REPEATS_LIMIT)
    }

    /// The limit the engine enforces, or `None` when the author has explicitly
    /// removed it. `None` means a looping skill never ends on its own: only the
    /// operator (Stop host, the emergency stop, closing the shell) ends it.
    pub fn step_repeat_limit(&self) -> Option<u32> {
        if self.unlimited_step_repeats {
            None
        } else {
            Some(self.max_step_repeats())
        }
    }

    /// Every command/keystroke this sequence could send, for the pre-run guard
    /// sweep and the "needs a sudo password" warning. Substituted text, so what
    /// the guard sees is what the shell would get.
    pub fn dispatched_text(&self) -> Vec<String> {
        let mut out = Vec::new();
        for step in &self.steps {
            match step {
                SeqStep::Run { command, .. } => out.push(command.clone()),
                SeqStep::Send { input, .. } => out.push(input.clone()),
                SeqStep::Expect { send_on_match, .. } => {
                    if let Some(s) = send_on_match {
                        out.push(s.clone());
                    }
                }
                // A wait dispatches nothing, so there is nothing to guard. Nor
                // does a log: its message goes to the run's own log and never
                // near the host, so it is not the guard's business.
                SeqStep::Wait { .. } | SeqStep::Log { .. } => {}
            }
        }
        out
    }
}

fn truncate(s: &str, max: usize) -> String {
    let s = s.trim();
    if s.chars().count() <= max {
        return s.to_string();
    }
    let cut: String = s.chars().take(max).collect();
    format!("{cut}…")
}

/// Renders control characters visibly, so a `send` of "y\n" reads as `y\n` in
/// the progress feed rather than as a mystery line break.
fn escape(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('\n', "\\n")
        .replace('\r', "\\r")
        .replace('\t', "\\t")
}

/// Compiles a skill author's pattern against the terminal view.
///
/// **Multi-line mode is on**, and that is not a detail. The view is a stream of
/// terminal lines, so an author writing `^Ready$` plainly means *a line that
/// says Ready*, but Rust's regex anchors `^`/`$` to the whole haystack by
/// default, where `^Ready$` can only match if `Ready` is the entire buffer.
/// That pattern would silently never fire, and the step would sit there until
/// it timed out and paused: a bug that reads as "the host is being slow"
/// rather than "your pattern is wrong". Line semantics are what an operator
/// watching a terminal expects, so they're the default. `\A` and `\z` still
/// anchor to the whole view for anyone who wants that.
pub fn compile_pattern(pattern: &str) -> AppResult<Regex> {
    RegexBuilder::new(pattern)
        .multi_line(true)
        .build()
        .map_err(|e| AppError::InvalidInput(format!("invalid pattern: {e}")))
}

/// Turns the escape sequences a step author types into the bytes they mean.
///
/// A `send` step's text is keystrokes, and the single most common one is Enter.
/// There is no way to type a real newline into a single-line form field, so the
/// builder asks for `\n` and this is what honours it. Without it the host
/// receives a literal backslash and an `n`, the prompt never submits, and the
/// step sits there until it times out.
///
/// Applies to keystrokes only, never to a `run` command: `printf 'a\nb'` means
/// its backslash-n for printf to interpret, not for us to.
///
/// An unknown escape is left exactly as written, so a Windows-ish path typed
/// into a prompt (`C:\data`) survives. A literal backslash before one of the
/// recognised letters is written `\\`.
pub fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(ch) = chars.next() {
        if ch != '\\' {
            out.push(ch);
            continue;
        }
        match chars.next() {
            Some('n') => out.push('\n'),
            Some('r') => out.push('\r'),
            Some('t') => out.push('\t'),
            // Escape itself, for driving a program with a control sequence.
            Some('e') => out.push('\x1b'),
            Some('\\') => out.push('\\'),
            // Not an escape we know: leave it as the author wrote it.
            Some(other) => {
                out.push('\\');
                out.push(other);
            }
            // Trailing backslash.
            None => out.push('\\'),
        }
    }
    out
}

/// Wraps a value so a shell reads it as exactly one argument, whatever it
/// contains. Single quotes suspend every expansion; the only character needing
/// care is a single quote itself, closed and re-opened around an escaped one.
pub fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', r"'\''"))
}

/// Replaces `{{key}}` with the user's value for every **declared** parameter.
///
/// Substitution is a single left-to-right scan, so a value that itself contains
/// `{{other}}` is never re-scanned: a parameter cannot smuggle in another
/// parameter's expansion.
///
/// A `{{...}}` whose contents aren't a declared key is left **exactly as
/// written**. That's deliberate: `docker ps --format '{{.Names}}'` and Go/jq
/// templates share this syntax, and a skill that runs one must not have it
/// mangled or rejected.
///
/// `quote` shell-quotes each substituted value. It is on for `run` commands
/// (the text lands in a shell, so a value must not be able to break out of its
/// argument and become a second command) and off for `send`/`sendOnMatch`,
/// whose text is keystrokes typed at whatever is on the far side, often not a
/// shell at all, where literal quotes would be typed as-is. Those are covered
/// by the destructive guard sweep instead.
///
/// How a value is quoted depends on where the placeholder sits, which
/// [`Scanner`] works out as the text goes by: bare, inside the author's own
/// quotes, inside `$'…'`, or inside `$( … )`. A value made only of
/// [`plain_value`] characters can do nothing in any shell context, so it goes
/// in wherever the placeholder is. Any other value is allowed only where this
/// reading of the command is certain ([`value_placement_problem`], checked
/// before a run and at save for defaults), and substitutes nothing anywhere
/// else. A value can never hold a control character ([`resolve_params`]),
/// because those are line-editing keys to the remote shell before any quoting
/// is read.
pub fn substitute(text: &str, values: &HashMap<String, String>, quote: bool) -> String {
    let mut out = String::with_capacity(text.len());
    for piece in pieces(text, |k| values.contains_key(k)).0 {
        match piece {
            Piece::Text(t) => out.push_str(t),
            Piece::Placeholder { key, ctx, .. } => {
                let value = &values[key];
                out.push_str(&if quote {
                    quote_for(value, ctx)
                } else {
                    value.clone()
                });
            }
        }
    }
    out
}

/// The characters a value may hold to go anywhere in a command: ASCII letters
/// and digits, space and `_ . , : / @ + = - % ~`. None of them quotes,
/// expands, substitutes, comments, indexes or separates a command in bash or
/// zsh, so no context, arithmetic and here-documents included, can make one
/// run anything. Most real values (a name, a path, a version, a host) fit.
pub fn plain_value(value: &str) -> bool {
    value
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || " _.,:/@+=-%~".contains(c))
}

/// What makes a command one where a value of any other characters can't be
/// placed with certainty, or `None` for a plain command: words, the three
/// kinds of quotes, `$'…'`, backslashes, `$name` and the operators. Each of
/// these opens a reading the quoting can't follow (a nested command, an
/// expansion, arithmetic, a here-document) or one bash and zsh disagree on
/// (zsh at a prompt reads `#` as a word, not a comment).
fn construct_in(text: &str, saw_comment: bool) -> Option<&'static str> {
    // Arithmetic first: `$((` would otherwise be named as `$( )`.
    const CONSTRUCTS: [(&str, &str); 8] = [
        ("((", "(( )) arithmetic"),
        ("$[", "$[ ] arithmetic"),
        ("`", "backticks"),
        ("$(", "$( )"),
        ("<(", "<( )"),
        (">(", ">( )"),
        ("${", "${ }"),
        ("[[", "[[ ]]"),
    ];
    if let Some((_, name)) = CONSTRUCTS.iter().find(|(s, _)| text.contains(s)) {
        return Some(name);
    }
    if text.replace("<<<", "").contains("<<") {
        return Some("a here-document");
    }
    saw_comment.then_some("a # comment")
}

/// Why `value` can't be put in for `{{key}}` in this `run` command, or `None`.
pub fn value_placement_problem(
    text: &str,
    key: &str,
    value: &str,
    is_param: impl Fn(&str) -> bool,
) -> Option<String> {
    if plain_value(value) {
        return None;
    }
    let (pieces, saw_comment) = pieces(text, is_param);
    let mut here = None;
    if value.contains('[') && (value.contains('$') || value.contains('`')) {
        // `a[$(cmd)]`: bash runs a subscript's expansions whenever it reads
        // the value as a variable name (unset, declare, test -v, read,
        // printf -v, [[ -v ]]), however the value was quoted.
        here = Some("bash can run it as an array subscript".to_string());
    }
    for piece in &pieces {
        if here.is_some() {
            break;
        }
        let Piece::Placeholder { key: k, ctx, start } = piece else {
            continue;
        };
        if *k != key {
            continue;
        }
        here = construct_in(text, saw_comment).map(|c| format!("the command uses {c}"));
        if here.is_none() {
            if let Quoting::Refused(place) = ctx {
                here = Some(place.to_string());
            } else if word_before(text, *start).contains('[') {
                // `a[{{n}}]=1` or `name[...]`: bash evaluates a subscript as
                // arithmetic, quoted or not.
                here = Some("inside [ ]".to_string());
            }
        }
        if here.is_some() {
            break;
        }
    }
    let why = here?;
    let mut odd: Vec<char> = Vec::new();
    for c in value.chars().filter(|&c| !plain_value(&c.to_string())) {
        if !odd.contains(&c) {
            odd.push(c);
        }
    }
    let odd = odd
        .iter()
        .take(10)
        .map(|&c| {
            if c.is_alphanumeric() || c.is_ascii_punctuation() {
                c.to_string()
            } else {
                format!("U+{:04X}", c as u32)
            }
        })
        .collect::<Vec<_>>()
        .join(" ");
    Some(format!(
        "the value for {{{{{key}}}}} has {odd}, which can't be passed safely here ({why}). \
         Use only letters, digits, spaces and _ . , : / @ + = - % ~ in it, or change the step"
    ))
}

/// The text of the word a placeholder at byte `start` continues: back to the
/// last whitespace or operator character.
fn word_before(text: &str, start: usize) -> &str {
    let before = &text[..start];
    let from = before
        .rfind(|c: char| c.is_whitespace() || ";&|()<>".contains(c))
        .map_or(0, |i| i + 1);
    &before[from..]
}

/// [`value_placement_problem`] for every `run` step and every value, naming
/// the step. Run before a run with the values given, and at save and import
/// with the defaults.
pub fn validate_values(cfg: &SequenceConfig, values: &HashMap<String, String>) -> AppResult<()> {
    let is_param = |k: &str| values.contains_key(k);
    for step in &cfg.steps {
        let SeqStep::Run { id, command, .. } = step else {
            continue;
        };
        for (key, value) in values {
            if let Some(problem) = value_placement_problem(command, key, value, is_param) {
                return Err(AppError::InvalidInput(format!("step {id}: {problem}")));
            }
        }
        if ends_a_heredoc_early(command, &substitute(command, values, true)) {
            return Err(AppError::InvalidInput(format!(
                "step {id}: an input's value would end the command's here-document early. \
                 Change the value, or the here-document's end word"
            )));
        }
    }
    Ok(())
}

/// Whether substituting made a line equal one of the command's here-document
/// end words when the same line of the template was not: a value of `EOF`
/// alone on a body line would end the body there, and the rest of it would
/// run as commands. Compared line by line (a value has no newline, so the
/// lines match up), and again with backslash-newline joins taken out, which
/// is how bash reads an unquoted body.
fn ends_a_heredoc_early(template: &str, substituted: &str) -> bool {
    let mut delims: Vec<String> = Vec::new();
    let mut rest = template;
    while let Some(at) = rest.find("<<") {
        let after = &rest[at + 2..];
        rest = after;
        if after.starts_with('<') {
            continue;
        }
        let word = after
            .trim_start_matches('-')
            .trim_start_matches([' ', '\t']);
        let end = word
            .find(|c: char| c.is_whitespace() || ";&|<>()".contains(c))
            .unwrap_or(word.len());
        let delim: String = word[..end].chars().filter(|c| !"'\"\\".contains(*c)).collect();
        if !delim.is_empty() {
            delims.push(delim);
        }
    }
    if delims.is_empty() {
        return false;
    }
    let became_delim = |t: &str, s: &str| {
        t.lines().zip(s.lines()).any(|(tl, sl)| {
            tl != sl && delims.iter().any(|d| sl.trim_start_matches('\t') == d)
        })
    };
    became_delim(template, substituted)
        || became_delim(&template.replace("\\\n", ""), &substituted.replace("\\\n", ""))
}

/// [`validate_values`] with each parameter's default, for save and import.
pub fn validate_defaults(cfg: &SequenceConfig) -> AppResult<()> {
    let defaults: HashMap<String, String> = cfg
        .params
        .iter()
        .filter_map(|p| p.default.clone().map(|d| (p.key.clone(), d)))
        .collect();
    validate_values(cfg, &defaults)
}

/// A command's text cut into the author's own text and the declared
/// placeholders, each with the context it sits in and its byte offset; plus
/// whether a `#` comment was seen.
enum Piece<'a> {
    Text(&'a str),
    Placeholder {
        key: &'a str,
        ctx: Quoting,
        start: usize,
    },
}

fn pieces<'a>(text: &'a str, is_param: impl Fn(&str) -> bool) -> (Vec<Piece<'a>>, bool) {
    let mut out = Vec::new();
    let mut scan = Scanner::default();
    let mut i = 0;
    while i < text.len() {
        if text[i..].starts_with("{{") {
            if let Some(close) = text[i + 2..].find("}}") {
                let key = &text[i + 2..i + 2 + close];
                if is_param(key) {
                    out.push(Piece::Placeholder {
                        key,
                        ctx: scan.context(),
                        start: i,
                    });
                    scan.after_value();
                    i += 2 + close + 2;
                    continue;
                }
            }
        }
        // Not a declared placeholder: the author's text, tracking the context
        // it puts the *next* placeholder in.
        let n = scan.step(&text[i..]);
        out.push(Piece::Text(&text[i..i + n]));
        i += n;
    }
    (out, scan.saw_comment)
}

/// The shell context a placeholder sits in, which decides how its value has
/// to be escaped, or that it can't be.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Quoting {
    /// A command word: top level, or inside `$( … )` / `<( … )`.
    Bare,
    Single,
    Double,
    /// `$'…'`, where a backslash escapes.
    AnsiC,
    /// Somewhere no quoting is certain to hold: the words say where.
    Refused(&'static str),
}

/// One open context, innermost last.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Frame {
    /// `$( … )` or `<( … )`: a fresh command. `depth` counts the plain
    /// parentheses opened inside it, so the `)` that closes it is found.
    Subst { depth: u32 },
    /// `$(( … ))` or a `(( … ))` command. `depth` as for `Subst`.
    Arith { depth: u32 },
    Single,
    Double,
    AnsiC,
    Backtick,
    Comment,
    Heredoc(Heredoc),
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Heredoc {
    delim: String,
    /// `<<-`: leading tabs are stripped, the delimiter line's included.
    strip_tabs: bool,
}

/// Follows the quoting a command's text opens and closes, well enough to say
/// which [`Quoting`] the next placeholder lands in. Not a shell parser: it
/// knows the constructs a value can sit inside, and where it loses track it
/// lands in a refused context, never a quoted one.
struct Scanner {
    stack: Vec<Frame>,
    /// The next character starts a word, so a `#` there opens a comment and
    /// `((` an arithmetic command.
    word_start: bool,
    /// At the start of a line, where a here-document's delimiter can appear.
    line_start: bool,
    /// Here-documents opened on the current line, whose bodies start after it.
    pending: Vec<Heredoc>,
    /// A `#` comment was opened somewhere (see [`placeholder_problem`]).
    saw_comment: bool,
}

impl Default for Scanner {
    fn default() -> Self {
        Self {
            stack: Vec::new(),
            word_start: true,
            line_start: true,
            pending: Vec::new(),
            saw_comment: false,
        }
    }
}

impl Scanner {
    fn context(&self) -> Quoting {
        match self.stack.last() {
            None | Some(Frame::Subst { .. }) => Quoting::Bare,
            Some(Frame::Single) => Quoting::Single,
            Some(Frame::Double) => Quoting::Double,
            Some(Frame::AnsiC) => Quoting::AnsiC,
            Some(Frame::Backtick) => Quoting::Refused("inside backticks: use $( ) instead"),
            Some(Frame::Arith { .. }) => Quoting::Refused("inside $(( )) arithmetic"),
            Some(Frame::Comment) => Quoting::Refused("in a # comment"),
            Some(Frame::Heredoc(_)) => Quoting::Refused("inside a here-document"),
        }
    }

    /// A substituted value is word text: no `#` after it starts a comment and
    /// its line is not a delimiter line.
    fn after_value(&mut self) {
        self.word_start = false;
        self.line_start = false;
    }

    /// Reads the construct at the start of `rest`, updates the context, and
    /// returns how many bytes it took (at least one character).
    fn step(&mut self, rest: &str) -> usize {
        let ch = rest.chars().next().expect("step on a non-empty str");
        let len = ch.len_utf8();
        let next = rest[len..].chars().next();
        // The escaped character goes through with its backslash.
        let escaped = len + next.map_or(0, char::len_utf8);
        let at_line_start = std::mem::replace(&mut self.line_start, false);
        match self.stack.last() {
            Some(Frame::Single) => {
                if ch == '\'' {
                    self.stack.pop();
                }
                len
            }
            Some(Frame::AnsiC) => match ch {
                '\\' => escaped,
                '\'' => {
                    self.stack.pop();
                    len
                }
                _ => len,
            },
            Some(Frame::Double) => match ch {
                '\\' => escaped,
                '"' => {
                    self.stack.pop();
                    len
                }
                '`' => {
                    self.stack.push(Frame::Backtick);
                    len
                }
                '$' if rest[len..].starts_with("((") => {
                    self.stack.push(Frame::Arith { depth: 0 });
                    3
                }
                '$' if next == Some('(') => {
                    self.stack.push(Frame::Subst { depth: 0 });
                    self.word_start = true;
                    2
                }
                _ => len,
            },
            Some(Frame::Backtick) => match ch {
                '\\' => escaped,
                '`' => {
                    self.stack.pop();
                    len
                }
                _ => len,
            },
            Some(Frame::Comment) => {
                if ch == '\n' {
                    self.stack.pop();
                    self.end_of_line();
                }
                len
            }
            Some(Frame::Arith { .. }) => self.arith_step(rest, ch, next, len, escaped),
            Some(Frame::Heredoc(h)) => {
                if at_line_start {
                    let line = rest.split('\n').next().unwrap_or(rest);
                    let candidate = if h.strip_tabs {
                        line.trim_start_matches('\t')
                    } else {
                        line
                    };
                    if candidate == h.delim {
                        self.stack.pop();
                        // The delimiter line ends with its own newline, after
                        // which the next pending body (if any) starts.
                        let took = line.len();
                        if rest[took..].starts_with('\n') {
                            self.end_of_line();
                            return took + 1;
                        }
                        return took;
                    }
                }
                if ch == '\n' {
                    self.line_start = true;
                }
                // Nothing inside a body is tracked: a placeholder anywhere in
                // it is refused, and only the delimiter line ends it.
                len
            }
            None | Some(Frame::Subst { .. }) => self.command_step(rest, ch, next, len, escaped),
        }
    }

    /// A step in command context: top level, or inside `$( … )`.
    fn command_step(
        &mut self,
        rest: &str,
        ch: char,
        next: Option<char>,
        len: usize,
        escaped: usize,
    ) -> usize {
        let word_start = std::mem::replace(&mut self.word_start, false);
        match ch {
            '\\' => escaped,
            '\'' => {
                self.stack.push(Frame::Single);
                len
            }
            '"' => {
                self.stack.push(Frame::Double);
                len
            }
            '`' => {
                self.stack.push(Frame::Backtick);
                len
            }
            '$' if next == Some('\'') => {
                self.stack.push(Frame::AnsiC);
                2
            }
            '$' if rest[len..].starts_with("((") => {
                self.stack.push(Frame::Arith { depth: 0 });
                3
            }
            '(' if word_start && next == Some('(') => {
                self.stack.push(Frame::Arith { depth: 0 });
                2
            }
            '$' | '<' | '>' if next == Some('(') => {
                self.stack.push(Frame::Subst { depth: 0 });
                self.word_start = true;
                2
            }
            '<' if rest.starts_with("<<") && !rest.starts_with("<<<") => self.heredoc_operator(rest),
            '#' if word_start => {
                self.stack.push(Frame::Comment);
                self.saw_comment = true;
                len
            }
            '(' => {
                if let Some(Frame::Subst { depth }) = self.stack.last_mut() {
                    *depth += 1;
                }
                self.word_start = true;
                len
            }
            ')' => {
                match self.stack.last_mut() {
                    // Closes this `$( … )`: the word it is part of goes on, so
                    // a `#` straight after it is not a comment.
                    Some(Frame::Subst { depth: 0 }) => {
                        self.stack.pop();
                    }
                    Some(Frame::Subst { depth }) => {
                        *depth -= 1;
                        self.word_start = true;
                    }
                    _ => self.word_start = true,
                }
                len
            }
            '\n' => {
                self.end_of_line();
                len
            }
            c if c.is_whitespace() || ";&|<>".contains(c) => {
                self.word_start = true;
                len
            }
            _ => len,
        }
    }

    /// A step inside `$(( … ))`: parentheses nest, `))` at depth 0 closes it,
    /// and `<<` is a shift, never a here-document.
    fn arith_step(
        &mut self,
        rest: &str,
        ch: char,
        next: Option<char>,
        len: usize,
        escaped: usize,
    ) -> usize {
        match ch {
            '\\' => escaped,
            '\'' => {
                self.stack.push(Frame::Single);
                len
            }
            '"' => {
                self.stack.push(Frame::Double);
                len
            }
            '`' => {
                self.stack.push(Frame::Backtick);
                len
            }
            '$' if next == Some('(') && !rest[len..].starts_with("((") => {
                self.stack.push(Frame::Subst { depth: 0 });
                self.word_start = true;
                2
            }
            '(' => {
                if let Some(Frame::Arith { depth }) = self.stack.last_mut() {
                    *depth += 1;
                }
                len
            }
            ')' => {
                if let Some(Frame::Arith { depth }) = self.stack.last_mut() {
                    if *depth > 0 {
                        *depth -= 1;
                    } else if next == Some(')') {
                        self.stack.pop();
                        return 2;
                    }
                }
                len
            }
            _ => len,
        }
    }

    /// `<<WORD`, `<< 'WORD'`, `<<-"WORD"`: notes a here-document whose body
    /// starts after this line, and takes the operator and its word whole, so
    /// the word's own quotes open nothing.
    fn heredoc_operator(&mut self, rest: &str) -> usize {
        let mut i = 2;
        let strip_tabs = rest[i..].starts_with('-');
        if strip_tabs {
            i += 1;
        }
        i += rest[i..].len() - rest[i..].trim_start_matches([' ', '\t']).len();
        let word_len = rest[i..]
            .find(|c: char| c.is_whitespace() || ";&|<>()".contains(c))
            .unwrap_or(rest.len() - i);
        let word = &rest[i..i + word_len];
        if !word.is_empty() {
            self.pending.push(Heredoc {
                delim: word.chars().filter(|c| !"'\"\\".contains(*c)).collect(),
                strip_tabs,
            });
        }
        self.word_start = true;
        i + word_len
    }

    /// A newline in command context: the next here-document body, if one was
    /// opened on this line, starts here.
    fn end_of_line(&mut self) {
        self.word_start = true;
        self.line_start = true;
        if !self.pending.is_empty() {
            let h = self.pending.remove(0);
            self.stack.push(Frame::Heredoc(h));
        }
    }
}

/// Escapes `value` so a shell reads it as literal text *in the context it
/// lands in*.
///
/// Wrapping every value in fresh quotes only works when the placeholder is bare.
/// Quoting your variables is an ingrained shell habit, so an author will write
/// `echo '{{msg}}'` sooner or later, and adding another layer of quotes inside
/// theirs produces broken shell (worse, a value carrying a quote would escape
/// their quotes entirely). Matching the escaping to the context means all the
/// natural ways of writing the step do the same, safe thing.
fn quote_for(value: &str, ctx: Quoting) -> String {
    match ctx {
        Quoting::Bare => shell_quote(value),
        // Already inside single quotes: only a single quote can end them.
        Quoting::Single => value.replace('\'', r"'\''"),
        // Inside double quotes the shell still expands these, so they're what
        // has to be escaped. An interactive shell also expands history there
        // (`!!`), and a backslash would stay in the text, so a `!` steps out of
        // the double quotes into single ones and back.
        Quoting::Double => value
            .replace('\\', r"\\")
            .replace('"', "\\\"")
            .replace('$', "\\$")
            .replace('`', "\\`")
            .replace('!', r#""'!'""#),
        // Inside $'…' a backslash escapes, so it and the quote are escaped.
        Quoting::AnsiC => value.replace('\\', r"\\").replace('\'', r"\'"),
        // A plain value can do nothing here; any other value is refused
        // before a run (validate_values), and should one get here anyway,
        // nothing goes in.
        Quoting::Refused(_) if plain_value(value) => value.to_string(),
        Quoting::Refused(_) => String::new(),
    }
}

/// Applies the user's parameter values to every field that can carry one.
pub fn substituted_config(
    cfg: &SequenceConfig,
    values: &HashMap<String, String>,
) -> SequenceConfig {
    let steps = cfg
        .steps
        .iter()
        .map(|step| match step.clone() {
            SeqStep::Run {
                id,
                command,
                interactive,
                timeout_secs,
                on_timeout,
                on_timeout_target,
                on_success,
                on_failure,
                r#match,
            } => SeqStep::Run {
                id,
                command: substitute(&command, values, true),
                interactive,
                timeout_secs,
                on_timeout,
                on_timeout_target,
                on_success,
                on_failure,
                r#match: r#match.map(|m| MatchBranch {
                    pattern: substitute(&m.pattern, values, false),
                    ..m
                }),
            },
            SeqStep::Expect {
                id,
                pattern,
                send_on_match,
                timeout_secs,
                on_timeout,
                on_timeout_target,
                on_match,
            } => SeqStep::Expect {
                id,
                // The pattern is a regex, not keystrokes: its `\n` is regex
                // syntax and must reach the regex engine as written.
                pattern: substitute(&pattern, values, false),
                // Unescape the author's text FIRST, then substitute. The other
                // order would run the user's *value* through the unescaper, so
                // a path like `C:\new` would sprout a newline.
                send_on_match: send_on_match.map(|s| substitute(&unescape(&s), values, false)),
                timeout_secs,
                on_timeout,
                on_timeout_target,
                on_match,
            },
            SeqStep::Send { id, input, next } => SeqStep::Send {
                id,
                input: substitute(&unescape(&input), values, false),
                next,
            },
            SeqStep::Log {
                id,
                level,
                message,
                next,
            } => SeqStep::Log {
                id,
                level,
                // Never quoted: the message is written to the run's log, not to
                // a shell, so shell quoting would only put stray quotes in it.
                message: substitute(&message, values, false),
                next,
            },
            // A wait carries no substitutable text.
            other @ SeqStep::Wait { .. } => other,
        })
        .collect();
    SequenceConfig {
        params: cfg.params.clone(),
        start_step_id: cfg.start_step_id.clone(),
        steps,
        allow_transfer: cfg.allow_transfer,
        max_step_repeats: cfg.max_step_repeats,
        unlimited_step_repeats: cfg.unlimited_step_repeats,
    }
}

/// Rewrites every `next` branch target to the id of the step that follows it in
/// list order (or `stop` for the last step), so the engine only ever sees
/// concrete ids. Run once before a run; list order is fixed by then.
///
/// This is what lets a linear skill be built without touching ids at all: each
/// step just says "continue to next step", and reordering with the up/down
/// arrows reorders the flow, because the flow now follows list order.
pub fn resolve_next(cfg: &SequenceConfig) -> SequenceConfig {
    // The concrete target `next` means for the step at each index.
    let following: Vec<String> = (0..cfg.steps.len())
        .map(|i| {
            cfg.steps
                .get(i + 1)
                .map(|s| s.id().to_string())
                .unwrap_or_else(|| STOP.to_string())
        })
        .collect();

    let steps = cfg
        .steps
        .iter()
        .enumerate()
        .map(|(i, step)| {
            let resolve = |target: &str| {
                if target == NEXT {
                    following[i].clone()
                } else {
                    target.to_string()
                }
            };
            match step.clone() {
                SeqStep::Run {
                    id,
                    command,
                    interactive,
                    timeout_secs,
                    on_timeout,
                    on_timeout_target,
                    on_success,
                    on_failure,
                    r#match,
                } => SeqStep::Run {
                    id,
                    command,
                    interactive,
                    timeout_secs,
                    on_timeout,
                    on_timeout_target: on_timeout_target.map(|t| resolve(&t)),
                    on_success: resolve(&on_success),
                    on_failure: resolve(&on_failure),
                    r#match: r#match.map(|m| MatchBranch {
                        if_match: resolve(&m.if_match),
                        if_no_match: resolve(&m.if_no_match),
                        ..m
                    }),
                },
                SeqStep::Expect {
                    id,
                    pattern,
                    send_on_match,
                    timeout_secs,
                    on_timeout,
                    on_timeout_target,
                    on_match,
                } => SeqStep::Expect {
                    id,
                    pattern,
                    send_on_match,
                    timeout_secs,
                    on_timeout,
                    on_timeout_target: on_timeout_target.map(|t| resolve(&t)),
                    on_match: resolve(&on_match),
                },
                SeqStep::Send { id, input, next } => SeqStep::Send {
                    id,
                    input,
                    next: resolve(&next),
                },
                SeqStep::Wait { id, seconds, next } => SeqStep::Wait {
                    id,
                    seconds,
                    next: resolve(&next),
                },
                SeqStep::Log {
                    id,
                    level,
                    message,
                    next,
                } => SeqStep::Log {
                    id,
                    level,
                    message,
                    next: resolve(&next),
                },
            }
        })
        .collect();
    SequenceConfig {
        params: cfg.params.clone(),
        start_step_id: cfg.start_step_id.clone(),
        steps,
        allow_transfer: cfg.allow_transfer,
        max_step_repeats: cfg.max_step_repeats,
        unlimited_step_repeats: cfg.unlimited_step_repeats,
    }
}

/// Fills declared parameters from the user's values, applying defaults and
/// rejecting a missing required one. Undeclared keys are dropped rather than
/// honoured: the caller is the frontend, and a skill's parameter list is the
/// contract.
pub fn resolve_params(
    params: &[SkillParam],
    supplied: &HashMap<String, String>,
) -> AppResult<HashMap<String, String>> {
    let mut out = HashMap::new();
    for p in params {
        let value = supplied
            .get(&p.key)
            .cloned()
            .or_else(|| p.default.clone())
            .unwrap_or_default();
        let label = if p.label.trim().is_empty() {
            &p.key
        } else {
            &p.label
        };
        if p.required && value.trim().is_empty() {
            return Err(AppError::InvalidInput(format!("{label} is required")));
        }
        if let Some(problem) = value_problem(&value) {
            return Err(AppError::InvalidInput(format!("{label} {problem}")));
        }
        out.insert(p.key.clone(), value);
    }
    Ok(out)
}

/// Why a parameter value can't be used, or `None` when it can.
///
/// A value is typed into a live shell, where a control character is a
/// line-editing key before any quoting is read: Ctrl-U wipes the line typed so
/// far and Enter runs what follows, so no quoting in [`substitute`] could hold
/// it. A single-line field cannot produce one anyway, so the only way in is a
/// skill file's default or a hand-made request.
fn value_problem(value: &str) -> Option<&'static str> {
    value
        .chars()
        .any(char::is_control)
        .then_some("can't contain a line break, a tab or another control character")
}

/// Structural checks that must hold before a run starts (and that the builder
/// runs at save time so the operator hears about a broken graph then, not
/// halfway through an upgrade).
pub fn validate_sequence(cfg: &SequenceConfig) -> AppResult<()> {
    if cfg.steps.is_empty() {
        return Err(AppError::InvalidInput("skill has no steps".into()));
    }
    for p in &cfg.params {
        if let Some(problem) = p.default.as_deref().and_then(value_problem) {
            return Err(AppError::InvalidInput(format!(
                "the default for {{{{{}}}}} {problem}",
                p.key
            )));
        }
    }
    let mut seen = std::collections::HashSet::new();
    for step in &cfg.steps {
        let id = step.id();
        if id.trim().is_empty() {
            return Err(AppError::InvalidInput("a step has an empty id".into()));
        }
        if id == STOP || id == NEXT {
            return Err(AppError::InvalidInput(format!(
                r#""{id}" is reserved as a branch target and can't be a step id"#
            )));
        }
        if !seen.insert(id) {
            return Err(AppError::InvalidInput(format!("duplicate step id: {id}")));
        }
    }
    if cfg.step(&cfg.start_step_id).is_none() {
        return Err(AppError::InvalidInput(format!(
            "start step not found: {}",
            cfg.start_step_id
        )));
    }
    for step in &cfg.steps {
        for target in branch_targets(step) {
            // STOP and NEXT are the reserved targets; NEXT is resolved to a real
            // id before a run, so it needs no matching step here.
            if target != STOP && target != NEXT && cfg.step(target).is_none() {
                return Err(AppError::InvalidInput(format!(
                    "step {} branches to a step that doesn't exist: {target}",
                    step.id()
                )));
            }
        }
        // A pattern that doesn't compile would otherwise surface as a timeout
        // mid-run, which reads like the host misbehaving rather than a typo.
        for pattern in patterns(step) {
            compile_pattern(pattern).map_err(|e| {
                AppError::InvalidInput(format!("step {}: {e}", step.id()))
            })?;
        }
    }
    Ok(())
}

/// Every outgoing edge of a step, so validation can reject a branch that points
/// nowhere. A `Goto` timeout target counts: it is a real edge the engine will
/// follow, and a dangling one must be caught at save time like any other.
/// The target is only an edge when the action is actually `Goto`, a stale
/// value left behind by switching back to `pause` is inert and must not fail
/// validation.
fn timeout_edge<'a>(action: &TimeoutAction, target: &'a Option<String>) -> Option<&'a str> {
    match (action, target) {
        (TimeoutAction::Goto, Some(t)) => Some(t.as_str()),
        _ => None,
    }
}

fn branch_targets(step: &SeqStep) -> Vec<&str> {
    match step {
        SeqStep::Run {
            on_success,
            on_failure,
            r#match,
            on_timeout,
            on_timeout_target,
            ..
        } => {
            let mut v = vec![on_success.as_str(), on_failure.as_str()];
            if let Some(m) = r#match {
                v.push(&m.if_match);
                v.push(&m.if_no_match);
            }
            v.extend(timeout_edge(on_timeout, on_timeout_target));
            v
        }
        SeqStep::Expect {
            on_match,
            on_timeout,
            on_timeout_target,
            ..
        } => {
            let mut v = vec![on_match.as_str()];
            v.extend(timeout_edge(on_timeout, on_timeout_target));
            v
        }
        SeqStep::Send { next, .. } => vec![next.as_str()],
        SeqStep::Wait { next, .. } => vec![next.as_str()],
        SeqStep::Log { next, .. } => vec![next.as_str()],
    }
}

fn patterns(step: &SeqStep) -> Vec<&str> {
    match step {
        SeqStep::Run { r#match, .. } => r#match.iter().map(|m| m.pattern.as_str()).collect(),
        SeqStep::Expect { pattern, .. } => vec![pattern.as_str()],
        SeqStep::Send { .. } | SeqStep::Wait { .. } | SeqStep::Log { .. } => vec![],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vals(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    fn run_full(
        id: &str,
        command: &str,
        on_success: &str,
        on_failure: &str,
        timeout_secs: Option<u64>,
    ) -> SeqStep {
        SeqStep::Run {
            id: id.into(),
            command: command.into(),
            interactive: false,
            timeout_secs,
            on_timeout: TimeoutAction::Pause,
            on_timeout_target: None,
            on_success: on_success.into(),
            on_failure: on_failure.into(),
            r#match: None,
        }
    }

    fn run_step(id: &str, command: &str) -> SeqStep {
        run_full(id, command, STOP, STOP, None)
    }

    fn cfg(steps: Vec<SeqStep>, start: &str) -> SequenceConfig {
        SequenceConfig {
            params: vec![],
            start_step_id: start.into(),
            steps,
            allow_transfer: false,
            max_step_repeats: None,
            unlimited_step_repeats: false,
        }
    }

    #[test]
    fn substitutes_declared_keys() {
        let out = substitute("git clone {{repo}}", &vals(&[("repo", "broadside")]), true);
        assert_eq!(out, "git clone 'broadside'");
    }

    #[test]
    fn shell_quoting_contains_a_value_with_spaces_and_quotes() {
        // The injection case from the plan's verification list.
        let out = substitute(
            "touch {{name}}",
            &vals(&[("name", "my file's name")]),
            true,
        );
        assert_eq!(out, r#"touch 'my file'\''s name'"#);
    }

    #[test]
    fn a_value_cannot_smuggle_a_second_command() {
        let out = substitute(
            "echo {{msg}}",
            &vals(&[("msg", "hi; rm -rf /")]),
            true,
        );
        // The semicolon is inside the quotes: one argument to echo, not a
        // command separator.
        assert_eq!(out, "echo 'hi; rm -rf /'");
    }

    #[test]
    fn a_value_cannot_break_out_with_its_own_quote() {
        let out = substitute("echo {{msg}}", &vals(&[("msg", "'; rm -rf /; echo '")]), true);
        assert_eq!(out, r#"echo ''\''; rm -rf /; echo '\'''"#);
    }

    #[test]
    fn a_placeholder_the_author_already_quoted_is_not_double_quoted() {
        // Quoting your variables is an ingrained shell habit, so this is written
        // sooner or later. Adding our own quotes inside the author's would
        // produce broken shell.
        let out = substitute("echo '{{msg}}'", &vals(&[("msg", "hello world")]), true);
        assert_eq!(out, "echo 'hello world'");
    }

    #[test]
    fn a_value_cannot_escape_the_authors_single_quotes() {
        // The breakout the naive version allowed: the value's own quote would
        // close the author's, leaving the rest as shell code.
        let out = substitute(
            "echo '{{msg}}'",
            &vals(&[("msg", "'; rm -rf /; echo '")]),
            true,
        );
        assert_eq!(out, r#"echo ''\''; rm -rf /; echo '\'''"#);
    }

    #[test]
    fn a_value_cannot_escape_the_authors_double_quotes() {
        let out = substitute(
            r#"echo "{{msg}}""#,
            &vals(&[("msg", r#""; rm -rf /; echo ""#)]),
            true,
        );
        assert_eq!(out, r#"echo "\"; rm -rf /; echo \"""#);
    }

    #[test]
    fn a_value_in_double_quotes_cannot_expand() {
        // Inside double quotes the shell still runs $(…), `…` and expands $VAR,
        // so those are what must be escaped there.
        let out = substitute(
            r#"echo "{{msg}}""#,
            &vals(&[("msg", "$(whoami) `id` $HOME")]),
            true,
        );
        assert_eq!(out, r#"echo "\$(whoami) \`id\` \$HOME""#);
    }

    #[test]
    fn quoting_context_resets_after_the_authors_quotes_close() {
        // A later bare placeholder still gets fully quoted.
        let out = substitute(
            "cp '{{from}}' {{to}}",
            &vals(&[("from", "a b"), ("to", "c d")]),
            true,
        );
        assert_eq!(out, "cp 'a b' 'c d'");
    }

    #[test]
    fn an_escaped_quote_does_not_open_a_quoting_context() {
        // \" is a literal quote outside quotes, so the placeholder after it is
        // still bare and must be quoted.
        let out = substitute(r#"echo \" {{msg}}"#, &vals(&[("msg", "a b")]), true);
        assert_eq!(out, r#"echo \" 'a b'"#);
    }

    #[test]
    fn a_quote_inside_the_other_quoting_is_literal() {
        // The apostrophe inside double quotes doesn't open a single-quoted
        // region, so the placeholder is still in double-quote context.
        let out = substitute(r#"echo "it's {{msg}}""#, &vals(&[("msg", "$X")]), true);
        assert_eq!(out, r#"echo "it's \$X""#);
    }

    #[test]
    fn a_value_containing_a_placeholder_is_not_re_expanded() {
        // Single-pass scan: {{b}} inside a's value stays literal.
        let out = substitute(
            "echo {{a}}",
            &vals(&[("a", "{{b}}"), ("b", "surprise")]),
            true,
        );
        assert_eq!(out, "echo '{{b}}'");
    }

    #[test]
    fn docker_go_templates_survive_untouched() {
        // The syntax collision that would otherwise mangle a real command.
        let out = substitute(
            r#"docker ps --format '{{.Names}}' {{tail}}"#,
            &vals(&[("tail", "-a")]),
            true,
        );
        assert_eq!(out, r#"docker ps --format '{{.Names}}' '-a'"#);
    }

    #[test]
    fn undeclared_placeholder_is_left_alone() {
        let out = substitute("echo {{nope}}", &vals(&[("other", "x")]), true);
        assert_eq!(out, "echo {{nope}}");
    }

    #[test]
    fn command_substitution_inside_double_quotes_is_a_fresh_command() {
        // Inside "$( … )" the placeholder is a command word again, so the
        // double-quote escaping would leave `;` and spaces live.
        let out = substitute(
            r#"echo "$(cat {{f}})""#,
            &vals(&[("f", "a; rm -rf /")]),
            true,
        );
        assert_eq!(out, r#"echo "$(cat 'a; rm -rf /')""#);
        // Nested, with plain parentheses inside, and closed again after.
        let out = substitute(
            r#"echo "$( (cat "$(cat {{f}})") ) {{f}}""#,
            &vals(&[("f", "a b")]),
            true,
        );
        assert_eq!(out, r#"echo "$( (cat "$(cat 'a b')") ) a b""#);
    }

    /// Why `value` for `{{v}}` can't go into `text` (params v, w, n).
    fn problem(text: &str, value: &str) -> Option<String> {
        value_placement_problem(text, "v", value, |k| ["v", "w", "n"].contains(&k))
    }

    const HOSTILE: &str = "$(echo PWNED >&2; echo 1)";

    #[test]
    fn a_plain_value_goes_anywhere() {
        for text in [
            "x=`echo '{{v}}'`",
            "echo $(( {{v}} + 1 ))",
            "for((i=0;i<{{v}};i++)); do :; done",
            "echo ${a[{{v}}]} ${x:{{v}}}",
            "a[{{v}}]=1",
            "cat <<EOF\nhost={{v}}\nEOF",
            "systemctl restart {{v}}  # restart {{v}}",
        ] {
            for value in ["5", "web-01", "/srv/my app", "v1.2.3", "a=b,c:d@e%f~g+h"] {
                assert_eq!(problem(text, value), None, "{text:?} with {value:?}");
            }
        }
        assert!(plain_value(""));
        for odd in ["it's", "a\"b", "$x", "a;b", "a`b", "a[b", "a#b", "a!b", "a*b", "caf\u{e9}"] {
            assert!(!plain_value(odd), "{odd:?}");
        }
    }

    #[test]
    fn any_other_value_is_refused_where_the_reading_is_not_certain() {
        for (text, why) in [
            // The second review's reproductions, each of which ran PWNED.
            ("echo $(( '{{v}}' + 1 ))", "(( )) arithmetic"),
            ("(( '{{v}}' > 0 ))", "(( )) arithmetic"),
            ("for((i=0;i<{{v}};i++)); do :; done", "(( )) arithmetic"),
            ("echo $[ {{v}} + 1 ]", "$[ ] arithmetic"),
            ("echo ${a[{{v}}]}", "${ }"),
            ("echo ${x:{{v}}}", "${ }"),
            ("a[{{v}}]=1", "inside [ ]"),
            ("cat <<EOF\nfoo\\\nEOF\necho {{v}}\nEOF", "here-document"),
            ("(( 1 ))#it's\necho {{v}}", "(( )) arithmetic"),
            // The first review's.
            ("x=`echo '{{v}}'`", "backticks"),
            ("systemctl restart {{v}}  # restart {{v}}", "# comment"),
            ("echo $(date +%s)#{{v}}", "$( )"),
            ("n=$((1 << 4))\necho {{v}}", "(( )) arithmetic"),
            ("cat <<'EOF'\n{{v}}\n{{w}}\nEOF", "here-document"),
            // And the shapes the first fix quoted, now refused for any value
            // that is not plain.
            ("echo \"$(cat {{v}})\"", "$( )"),
            ("[[ {{v}} -gt 5 ]]", "[[ ]]"),
        ] {
            let p = problem(text, "it's x").unwrap_or_else(|| panic!("{text:?} was allowed"));
            assert!(p.contains(why), "{text:?}: {p}");
            assert!(p.contains("'"), "names the character: {p}");
        }
    }

    #[test]
    fn a_plain_command_takes_any_value_quoted() {
        for text in [
            "echo {{v}}",
            "echo '{{v}}'",
            "echo \"{{v}}\"",
            "printf %s $'{{v}}'",
            "cd /srv && tar czf x.tgz {{v}} | wc -c",
            "[ -f {{v}} ] && echo yes",
        ] {
            for value in [HOSTILE, "it's", "a; rm -rf ~", "\"q\" `id` !!"] {
                assert_eq!(problem(text, value), None, "{text:?} with {value:?}");
            }
        }
        // A subscript that runs a command is refused wherever it goes:
        // `unset`, `declare`, `test -v` read the value as a name.
        let p = problem("unset {{v}}", "a[$(id)]").expect("refused");
        assert!(p.contains("array subscript"), "{p}");
    }

    #[test]
    fn a_value_cannot_end_a_here_document_early() {
        let mut c = cfg(vec![run_step("a", "cat <<EOF\n{{v}}\nrm -rf /tmp/x\nEOF")], "a");
        c.params = vec![SkillParam {
            key: "v".into(),
            label: String::new(),
            required: false,
            default: None,
        }];
        let err = validate_values(&c, &vals(&[("v", "EOF")])).unwrap_err().to_string();
        assert!(err.contains("here-document early"), "{err}");
        assert!(validate_values(&c, &vals(&[("v", "host=db01")])).is_ok());
        // Built up from two values, or across a backslash-newline join.
        let c2 = SequenceConfig {
            steps: vec![run_step("a", "cat <<EOF\n{{v}}{{w}}\nEOF")],
            ..c.clone()
        };
        assert!(validate_values(&c2, &vals(&[("v", "E"), ("w", "OF")])).is_err());
        let c3 = SequenceConfig {
            steps: vec![run_step("a", "cat <<EOF\nE\\\n{{v}}\nEOF")],
            ..c.clone()
        };
        assert!(validate_values(&c3, &vals(&[("v", "OF")])).is_err());
    }

    #[test]
    fn a_run_and_a_save_refuse_a_value_the_step_cannot_take() {
        let mut c = cfg(vec![run_step("a", "x=`echo {{v}}`")], "a");
        c.params = vec![SkillParam {
            key: "v".into(),
            label: String::new(),
            required: false,
            default: Some("it's".into()),
        }];
        let err = validate_defaults(&c).unwrap_err().to_string();
        assert!(err.contains("step a") && err.contains("backticks"), "{err}");
        assert!(validate_values(&c, &vals(&[("v", "web-01")])).is_ok());
        // A Go template that is not a declared input is not judged.
        let c = cfg(vec![run_step("a", "docker ps --format '{{.Names}}' # x")], "a");
        assert!(validate_defaults(&c).is_ok());
    }

    #[test]
    fn ansi_c_quotes_escape_a_backslash_and_a_quote() {
        let out = substitute("printf %s $'{{v}}'", &vals(&[("v", r"a'b\c")]), true);
        assert_eq!(out, r"printf %s $'a\'b\\c'");
    }

    #[test]
    fn a_bang_in_double_quotes_is_not_history_expanded() {
        // An interactive shell expands `!` inside double quotes, and a
        // backslash would stay in the text, so it steps into single quotes.
        let out = substitute(r#"echo "{{v}}""#, &vals(&[("v", "a!b !!")]), true);
        assert_eq!(out, r#"echo "a"'!'"b "'!'""'!'"""#);
    }

    #[test]
    fn a_value_with_a_control_character_is_refused() {
        // A control character is a line-editing key to the remote shell
        // (Ctrl-U wipes the line, Enter runs it) before any quoting is read.
        let params = vec![SkillParam {
            key: "msg".into(),
            label: "Message".into(),
            required: false,
            default: None,
        }];
        for bad in ["a\u{15}rm -rf ~ #", "a\nb", "a\rb", "a\tb", "\u{1b}[A", "a\u{7f}"] {
            let err = resolve_params(&params, &vals(&[("msg", bad)])).unwrap_err();
            assert!(err.to_string().contains("Message can't contain"), "{bad:?}: {err}");
        }
        assert!(resolve_params(&params, &vals(&[("msg", "caf\u{e9} 'ok' $x")])).is_ok());
    }

    #[test]
    fn unescape_turns_backslash_n_into_a_real_newline() {
        // The bug this exists for: the builder asks for `y\n` because a
        // single-line field can't hold a real newline, and without this the
        // host received a backslash and an `n`, so the prompt never submitted.
        assert_eq!(unescape(r"y\n"), "y\n");
        assert_eq!(unescape(r"\r\n"), "\r\n");
        assert_eq!(unescape(r"a\tb"), "a\tb");
        assert_eq!(unescape(r"\e[A"), "\x1b[A");
    }

    #[test]
    fn unescape_leaves_an_unknown_escape_alone() {
        // A path typed at a prompt must survive intact.
        assert_eq!(unescape(r"C:\data"), r"C:\data");
        assert_eq!(unescape(r"\q"), r"\q");
        assert_eq!(unescape(r"trailing\"), r"trailing\");
    }

    #[test]
    fn unescape_handles_a_literal_backslash() {
        assert_eq!(unescape(r"a\\nb"), r"a\nb");
        assert_eq!(unescape(r"\\"), r"\");
    }

    #[test]
    fn send_steps_get_their_escapes_honoured() {
        let c = cfg(
            vec![SeqStep::Send {
                id: "a".into(),
                input: r"y\n".into(),
                next: STOP.into(),
            }],
            "a",
        );
        let out = substituted_config(&c, &vals(&[]));
        match &out.steps[0] {
            SeqStep::Send { input, .. } => assert_eq!(input, "y\n"),
            _ => panic!("wrong step"),
        }
    }

    #[test]
    fn expect_answers_get_their_escapes_honoured_but_patterns_do_not() {
        // The answer is keystrokes, so `\n` is Enter. The pattern is a regex, so
        // its `\n` is regex syntax and has to reach the engine as written.
        let c = cfg(
            vec![SeqStep::Expect {
                id: "a".into(),
                pattern: r"ready\n".into(),
                send_on_match: Some(r"y\n".into()),
                timeout_secs: None,
                on_timeout: TimeoutAction::Pause,
                on_timeout_target: None,
                on_match: STOP.into(),
            }],
            "a",
        );
        let out = substituted_config(&c, &vals(&[]));
        match &out.steps[0] {
            SeqStep::Expect {
                pattern,
                send_on_match,
                ..
            } => {
                assert_eq!(send_on_match.as_deref(), Some("y\n"));
                assert_eq!(pattern, r"ready\n");
            }
            _ => panic!("wrong step"),
        }
    }

    #[test]
    fn a_run_command_keeps_its_backslashes() {
        // `printf 'a\nb'` means its backslash-n for printf, not for us.
        let c = cfg(vec![run_step("a", r"printf 'a\nb'")], "a");
        let out = substituted_config(&c, &vals(&[]));
        match &out.steps[0] {
            SeqStep::Run { command, .. } => assert_eq!(command, r"printf 'a\nb'"),
            _ => panic!("wrong step"),
        }
    }

    #[test]
    fn a_param_value_is_not_run_through_the_unescaper() {
        // Unescape the template, then substitute: the other order would turn a
        // value like `C:\new` into one with a real newline in it.
        let c = cfg(
            vec![SeqStep::Send {
                id: "a".into(),
                input: r"{{path}}\n".into(),
                next: STOP.into(),
            }],
            "a",
        );
        let out = substituted_config(&c, &vals(&[("path", r"C:\new\table")]));
        match &out.steps[0] {
            SeqStep::Send { input, .. } => {
                // The value survived literally; only the author's \n became Enter.
                assert_eq!(input, "C:\\new\\table\n");
            }
            _ => panic!("wrong step"),
        }
    }

    #[test]
    fn send_text_is_substituted_without_quoting() {
        // Keystrokes at a "(y/n)" prompt: quotes would be typed literally.
        let out = substitute("{{answer}}\n", &vals(&[("answer", "y")]), false);
        assert_eq!(out, "y\n");
    }

    #[test]
    fn unterminated_placeholder_is_literal() {
        assert_eq!(substitute("echo {{oops", &vals(&[("oops", "x")]), true), "echo {{oops");
    }

    #[test]
    fn multibyte_text_is_not_split() {
        let out = substitute("echo café {{x}} 日本", &vals(&[("x", "ok")]), true);
        assert_eq!(out, "echo café 'ok' 日本");
    }

    #[test]
    fn resolve_applies_defaults_and_drops_undeclared() {
        let params = vec![
            SkillParam {
                key: "repo".into(),
                label: "Repo".into(),
                required: false,
                default: Some("main".into()),
            },
        ];
        let got = resolve_params(&params, &vals(&[("sneaky", "value")])).unwrap();
        assert_eq!(got.get("repo").unwrap(), "main");
        assert!(!got.contains_key("sneaky"));
    }

    #[test]
    fn resolve_rejects_a_missing_required_param() {
        let params = vec![SkillParam {
            key: "repo".into(),
            label: "Repo name".into(),
            required: true,
            default: None,
        }];
        let err = resolve_params(&params, &vals(&[])).unwrap_err().to_string();
        assert!(err.contains("Repo name"), "got: {err}");
    }

    #[test]
    fn substituted_config_rewrites_every_carrier_field() {
        let c = SequenceConfig {
            params: vec![],
            start_step_id: "a".into(),
            steps: vec![
                run_step("a", "echo {{v}}"),
                SeqStep::Expect {
                    id: "b".into(),
                    pattern: "{{v}}\\?".into(),
                    send_on_match: Some("{{v}}\n".into()),
                    timeout_secs: None,
                    on_timeout: TimeoutAction::Pause,
                    on_timeout_target: None,
                    on_match: STOP.into(),
                },
                SeqStep::Send {
                    id: "c".into(),
                    input: "{{v}}".into(),
                    next: STOP.into(),
                },
            ],
            allow_transfer: false,
            max_step_repeats: None,
            unlimited_step_repeats: false,
        };
        let out = substituted_config(&c, &vals(&[("v", "hi")]));
        match &out.steps[0] {
            SeqStep::Run { command, .. } => assert_eq!(command, "echo 'hi'"),
            _ => panic!("wrong step"),
        }
        match &out.steps[1] {
            SeqStep::Expect {
                pattern,
                send_on_match,
                ..
            } => {
                assert_eq!(pattern, "hi\\?");
                assert_eq!(send_on_match.as_deref(), Some("hi\n"));
            }
            _ => panic!("wrong step"),
        }
        match &out.steps[2] {
            SeqStep::Send { input, .. } => assert_eq!(input, "hi"),
            _ => panic!("wrong step"),
        }
    }

    #[test]
    fn validate_accepts_a_well_formed_graph() {
        let c = cfg(
            vec![
                run_full("a", "true", "b", STOP, None),
                run_step("b", "false"),
            ],
            "a",
        );
        assert!(validate_sequence(&c).is_ok());
    }

    #[test]
    fn validate_rejects_a_dangling_branch() {
        let c = cfg(vec![run_full("a", "true", "ghost", STOP, None)], "a");
        let err = validate_sequence(&c).unwrap_err().to_string();
        assert!(err.contains("ghost"), "got: {err}");
    }

    #[test]
    fn validate_rejects_a_missing_start_step() {
        let c = cfg(vec![run_step("a", "true")], "elsewhere");
        assert!(validate_sequence(&c).is_err());
    }

    #[test]
    fn validate_rejects_duplicate_ids() {
        let c = cfg(vec![run_step("a", "true"), run_step("a", "false")], "a");
        let err = validate_sequence(&c).unwrap_err().to_string();
        assert!(err.contains("duplicate"), "got: {err}");
    }

    /// A skill file's default is the one way a control character could reach
    /// a value without a hand-made request, so save and import refuse it.
    #[test]
    fn validate_rejects_a_default_with_a_control_character() {
        let mut c = cfg(vec![run_step("a", "echo {{msg}}")], "a");
        c.params = vec![SkillParam {
            key: "msg".into(),
            label: String::new(),
            required: false,
            default: Some("hi\u{15}rm -rf ~ #".into()),
        }];
        let err = validate_sequence(&c).unwrap_err().to_string();
        assert!(err.contains("{{msg}}"), "got: {err}");
        c.params[0].default = Some("hi there".into());
        assert!(validate_sequence(&c).is_ok());
    }

    #[test]
    fn resolve_next_points_each_next_at_the_following_step() {
        let c = cfg(
            vec![
                run_full("a", "one", NEXT, NEXT, None),
                run_full("b", "two", NEXT, "a", None),
                run_full("c", "three", NEXT, NEXT, None),
            ],
            "a",
        );
        let r = resolve_next(&c);
        // a -> b, b -> c (its explicit "a" failure branch is untouched),
        // c -> stop (it is last).
        match (&r.steps[0], &r.steps[1], &r.steps[2]) {
            (
                SeqStep::Run {
                    on_success: a_ok, ..
                },
                SeqStep::Run {
                    on_success: b_ok,
                    on_failure: b_fail,
                    ..
                },
                SeqStep::Run {
                    on_success: c_ok, ..
                },
            ) => {
                assert_eq!(a_ok, "b");
                assert_eq!(b_ok, "c");
                assert_eq!(b_fail, "a"); // an explicit id survives
                assert_eq!(c_ok, STOP); // last step's next is stop
            }
            _ => panic!("wrong steps"),
        }
    }

    #[test]
    fn resolve_next_covers_every_step_kind() {
        let c = cfg(
            vec![
                SeqStep::Expect {
                    id: "a".into(),
                    pattern: "x".into(),
                    send_on_match: None,
                    timeout_secs: None,
                    on_timeout: TimeoutAction::Pause,
                    on_timeout_target: None,
                    on_match: NEXT.into(),
                },
                SeqStep::Send {
                    id: "b".into(),
                    input: "y".into(),
                    next: NEXT.into(),
                },
                SeqStep::Wait {
                    id: "c".into(),
                    seconds: 5,
                    next: NEXT.into(),
                },
            ],
            "a",
        );
        let r = resolve_next(&c);
        match &r.steps[0] {
            SeqStep::Expect { on_match, .. } => assert_eq!(on_match, "b"),
            _ => panic!(),
        }
        match &r.steps[1] {
            SeqStep::Send { next, .. } => assert_eq!(next, "c"),
            _ => panic!(),
        }
        match &r.steps[2] {
            SeqStep::Wait { next, .. } => assert_eq!(next, STOP),
            _ => panic!(),
        }
    }

    #[test]
    fn validate_accepts_next_as_a_target() {
        let c = cfg(vec![run_full("a", "true", NEXT, NEXT, None)], "a");
        assert!(validate_sequence(&c).is_ok());
    }

    #[test]
    fn validate_rejects_next_as_a_step_id() {
        let c = cfg(vec![run_step(NEXT, "true")], NEXT);
        assert!(validate_sequence(&c).is_err());
    }

    #[test]
    fn prepared_next_reaches_the_engine_as_a_concrete_id() {
        // The whole point: a linear skill authored with only `next` runs.
        let c = cfg(
            vec![
                run_full("a", "echo one", NEXT, NEXT, None),
                run_full("b", "echo two", NEXT, NEXT, None),
            ],
            "a",
        );
        let out = super::super::prepare(&c, &std::collections::HashMap::new()).unwrap();
        match &out.steps[0] {
            SeqStep::Run { on_success, .. } => assert_eq!(on_success, "b"),
            _ => panic!(),
        }
    }

    #[test]
    fn validate_rejects_stop_as_a_step_id() {
        let c = cfg(vec![run_step(STOP, "true")], STOP);
        assert!(validate_sequence(&c).is_err());
    }

    #[test]
    fn anchors_are_line_anchors_not_buffer_anchors() {
        // What a skill author means by `^Ready$` while watching a terminal. The
        // regex crate's default would only match if `Ready` were the entire
        // buffer, so the pattern would silently never fire.
        let re = compile_pattern("^Ready$").unwrap();
        assert!(re.is_match("Attempt 9: waiting\nReady\n"));
        assert!(re.is_match("Ready")); // still matches an unterminated line
        assert!(!re.is_match("Nearly Ready now\n"));
    }

    #[test]
    fn whole_view_anchors_are_still_available() {
        let re = compile_pattern(r"\AReady\z").unwrap();
        assert!(re.is_match("Ready"));
        assert!(!re.is_match("noise\nReady"));
    }

    #[test]
    fn validate_rejects_an_uncompilable_pattern() {
        let c = cfg(
            vec![SeqStep::Expect {
                id: "a".into(),
                pattern: "((unclosed".into(),
                send_on_match: None,
                timeout_secs: None,
                on_timeout: TimeoutAction::Pause,
                on_timeout_target: None,
                on_match: STOP.into(),
            }],
            "a",
        );
        let err = validate_sequence(&c).unwrap_err().to_string();
        assert!(err.contains("invalid pattern"), "got: {err}");
    }

    #[test]
    fn validate_allows_a_cycle_the_execution_cap_will_catch() {
        // A loop is legitimate (poll until ready); the per-step repeat cap is
        // what stops a runaway, not save-time validation.
        let c = cfg(vec![run_full("a", "true", "a", "a", None)], "a");
        assert!(validate_sequence(&c).is_ok());
    }

    /// An `expect` whose timeout jumps to another step instead of failing.
    fn expect_timeout_goto(
        id: &str,
        on_match: &str,
        action: TimeoutAction,
        target: Option<&str>,
    ) -> SeqStep {
        SeqStep::Expect {
            id: id.into(),
            pattern: "ready".into(),
            send_on_match: None,
            timeout_secs: None,
            on_timeout: action,
            on_timeout_target: target.map(|t| t.into()),
            on_match: on_match.into(),
        }
    }

    #[test]
    fn validate_accepts_a_timeout_goto_to_a_real_step() {
        let c = cfg(
            vec![
                expect_timeout_goto("a", STOP, TimeoutAction::Goto, Some("b")),
                run_step("b", "echo recover"),
            ],
            "a",
        );
        assert!(validate_sequence(&c).is_ok());
    }

    #[test]
    fn validate_rejects_a_dangling_timeout_goto() {
        // The whole point of putting the timeout target in branch_targets: a
        // typo'd recovery step must be caught at save time, not mid-upgrade.
        let c = cfg(
            vec![expect_timeout_goto(
                "a",
                STOP,
                TimeoutAction::Goto,
                Some("nope"),
            )],
            "a",
        );
        let err = validate_sequence(&c).unwrap_err().to_string();
        assert!(err.contains("nope"), "got: {err}");
    }

    #[test]
    fn a_stale_timeout_target_is_inert_unless_the_action_is_goto() {
        // Switching the dropdown back to "wait for me" leaves the old target
        // behind in the JSON. It is not an edge any more, so it must not fail
        // validation.
        let c = cfg(
            vec![expect_timeout_goto(
                "a",
                STOP,
                TimeoutAction::Pause,
                Some("nope"),
            )],
            "a",
        );
        assert!(validate_sequence(&c).is_ok());
    }

    #[test]
    fn timeout_goto_may_form_a_cycle() {
        // "wait for it; if it times out, poke it and wait again" is a real
        // pattern. Like every other cycle, the execution cap is the guard.
        let c = cfg(
            vec![expect_timeout_goto(
                "a",
                STOP,
                TimeoutAction::Goto,
                Some("a"),
            )],
            "a",
        );
        assert!(validate_sequence(&c).is_ok());
    }

    #[test]
    fn resolve_next_rewrites_a_timeout_target_of_next() {
        let c = cfg(
            vec![
                expect_timeout_goto("a", STOP, TimeoutAction::Goto, Some(NEXT)),
                run_step("b", "echo recover"),
            ],
            "a",
        );
        let out = resolve_next(&c);
        assert_eq!(out.steps[0].on_timeout_target(), "b");
    }

    #[test]
    fn a_missing_timeout_target_falls_back_to_stop_not_next() {
        // A goto with nothing to go to ends the host cleanly rather than
        // silently falling through to whatever now sits below it.
        let c = cfg(
            vec![
                expect_timeout_goto("a", STOP, TimeoutAction::Goto, None),
                run_step("b", "echo unrelated"),
            ],
            "a",
        );
        assert_eq!(c.steps[0].on_timeout_target(), STOP);
    }

    #[test]
    fn a_timeout_goto_survives_a_json_round_trip() {
        // config_json is the storage format; a new optional field must not
        // disturb skills saved before it existed, and must persist when set.
        let c = cfg(
            vec![
                expect_timeout_goto("a", STOP, TimeoutAction::Goto, Some("b")),
                run_step("b", "echo recover"),
            ],
            "a",
        );
        let json = serde_json::to_string(&c).unwrap();
        let back: SequenceConfig = serde_json::from_str(&json).unwrap();
        assert_eq!(back, c);

        // An older skill (no onTimeoutTarget at all) still parses.
        let legacy = r#"{"params":[],"startStepId":"a","steps":[
            {"kind":"expect","id":"a","pattern":"ready","onMatch":"stop"}
        ],"allowTransfer":false}"#;
        let parsed: SequenceConfig = serde_json::from_str(legacy).unwrap();
        assert_eq!(parsed.steps[0].on_timeout(), TimeoutAction::Pause);
        assert_eq!(parsed.steps[0].on_timeout_target(), STOP);
    }

    #[test]
    fn timeout_is_clamped_to_an_hour() {
        let step = run_full("a", "true", STOP, STOP, Some(999_999));
        assert_eq!(step.timeout_secs(), MAX_STEP_TIMEOUT_SECS);
    }

    #[test]
    fn timeout_defaults_when_unset() {
        assert_eq!(run_step("a", "true").timeout_secs(), DEFAULT_STEP_TIMEOUT_SECS);
    }

    #[test]
    fn dispatched_text_collects_every_send_surface() {
        let c = cfg(
            vec![
                run_step("a", "rm -rf /tmp/x"),
                SeqStep::Expect {
                    id: "b".into(),
                    pattern: "\\?".into(),
                    send_on_match: Some("y\n".into()),
                    timeout_secs: None,
                    on_timeout: TimeoutAction::Pause,
                    on_timeout_target: None,
                    on_match: "c".into(),
                },
                SeqStep::Send {
                    id: "c".into(),
                    input: "reboot\n".into(),
                    next: STOP.into(),
                },
            ],
            "a",
        );
        let text = c.dispatched_text();
        assert_eq!(text, vec!["rm -rf /tmp/x", "y\n", "reboot\n"]);
    }

    #[test]
    fn config_json_round_trips_through_the_ts_shape() {
        // The exact camelCase/tagged shape the frontend writes.
        let json = r#"{
            "params": [{"key":"repo","label":"Repo","required":true}],
            "startStepId": "s1",
            "steps": [
                {"kind":"run","id":"s1","command":"apt -y upgrade","timeoutSecs":1800,
                 "onTimeout":"pause","onSuccess":"s2","onFailure":"stop"},
                {"kind":"expect","id":"s2","pattern":"\\(y/n\\)","sendOnMatch":"y\n",
                 "onMatch":"s3"},
                {"kind":"send","id":"s3","input":"q","next":"stop"}
            ]
        }"#;
        let cfg: SequenceConfig = serde_json::from_str(json).unwrap();
        assert_eq!(cfg.params[0].key, "repo");
        assert!(cfg.params[0].required);
        assert_eq!(cfg.steps.len(), 3);
        assert_eq!(cfg.steps[0].timeout_secs(), 1800);
        assert!(validate_sequence(&cfg).is_ok());
        // …and back out again unchanged.
        let round: SequenceConfig =
            serde_json::from_str(&serde_json::to_string(&cfg).unwrap()).unwrap();
        assert_eq!(round, cfg);
    }

    #[test]
    fn interactive_defaults_to_false() {
        let json = r#"{"kind":"run","id":"a","command":"ls","onSuccess":"stop","onFailure":"stop"}"#;
        match serde_json::from_str::<SeqStep>(json).unwrap() {
            SeqStep::Run { interactive, .. } => assert!(!interactive),
            _ => panic!("wrong step"),
        }
    }

    #[test]
    fn on_timeout_defaults_to_pause() {
        // The locked decision: a timeout waits for the operator by default.
        let json = r#"{"kind":"expect","id":"a","pattern":"x","onMatch":"stop"}"#;
        assert_eq!(
            serde_json::from_str::<SeqStep>(json).unwrap().on_timeout(),
            TimeoutAction::Pause
        );
    }

    #[test]
    fn send_summary_shows_control_characters() {
        let step = SeqStep::Send {
            id: "a".into(),
            input: "y\n".into(),
            next: STOP.into(),
        };
        assert_eq!(step.summary(), r"send: y\n");
    }
}
