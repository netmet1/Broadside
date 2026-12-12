//! Saying why a server hung up before the SSH handshake began.
//!
//! A server that will not talk to us may write one plain line and close, ahead
//! of the `SSH-2.0-...` version string. OpenSSH 9.8 and later do this to an
//! address it is penalising (`PerSourcePenalties`, on by default): "Not allowed
//! at this time". russh reads that line as a preliminary, discards it, then
//! meets the close and reports a bare `Disconnected`, which reads like a network
//! fault and sends the operator looking in the wrong place. So when a connect
//! ends that way, we ask once more ourselves, read the first line, and put it in
//! the message.

use std::time::Duration;

use tokio::io::AsyncReadExt;

/// How long the second look may take, connect and read together. Short: it only
/// runs on a connect that has already failed.
const LOOK_TIMEOUT: Duration = Duration::from_secs(3);

/// Longest line worth quoting back. A real refusal is a few words.
const MAX_QUOTED: usize = 120;

/// What OpenSSH writes to an address it is penalising.
const OPENSSH_PENALTY: &str = "Not allowed at this time";

/// The message for a connect that ended in `Disconnected` before the handshake:
/// the server's own words if it sent any, the plain fact if it did not.
pub(crate) async fn disconnected_message(hostname: &str, port: u16) -> String {
    match first_line(hostname, port).await {
        Some(line) => refusal_message(&line).unwrap_or_else(|| "Disconnected".into()),
        None => "Disconnected".into(),
    }
}

/// Connects and reads up to the first line break or the close, whichever
/// comes first. `None` if nothing arrived.
async fn first_line(hostname: &str, port: u16) -> Option<String> {
    let look = async {
        let mut stream = tokio::net::TcpStream::connect((hostname, port)).await.ok()?;
        let mut buf = Vec::with_capacity(256);
        let mut chunk = [0u8; 256];
        while buf.len() < 256 && !buf.contains(&b'\n') {
            let n = stream.read(&mut chunk).await.ok()?;
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&chunk[..n]);
        }
        let line = buf.split(|b| *b == b'\n').next().unwrap_or_default();
        Some(String::from_utf8_lossy(line).into_owned())
    };
    tokio::time::timeout(LOOK_TIMEOUT, look).await.ok().flatten()
}

/// Turns the server's first line into a message, or `None` when it says
/// nothing worth repeating: empty, or a normal `SSH-` version line (the server
/// is talking now, so whatever closed the first connect has passed).
///
/// The line is the server's text, so only printable ASCII is kept, and only so
/// much of it.
fn refusal_message(line: &str) -> Option<String> {
    let clean: String = line
        .chars()
        .filter(|c| c.is_ascii_graphic() || *c == ' ')
        .take(MAX_QUOTED)
        .collect();
    let clean = clean.trim();
    if clean.is_empty() || clean.starts_with("SSH-") {
        return None;
    }
    if clean == OPENSSH_PENALTY {
        return Some(format!(
            "The server refused the connection: \"{clean}\". OpenSSH does this for \
             a while to an address that made too many connections that did not log \
             in, or failed to. Wait a minute, then try again."
        ));
    }
    Some(format!("The server refused the connection: \"{clean}\""))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_openssh_penalty_line_is_explained() {
        let m = refusal_message("Not allowed at this time\r").unwrap();
        assert!(m.contains("\"Not allowed at this time\""), "{m}");
        assert!(m.contains("Wait a minute"), "{m}");
        // The pane's button reads Try again or Reconnect, by how it ended.
        assert!(m.contains("then try again"), "{m}");
    }

    #[test]
    fn another_refusal_is_quoted_without_the_explanation() {
        let m = refusal_message("Too many users\r").unwrap();
        assert_eq!(m, "The server refused the connection: \"Too many users\"");
    }

    #[test]
    fn a_version_line_or_nothing_says_nothing() {
        assert_eq!(refusal_message("SSH-2.0-OpenSSH_10.2\r"), None);
        assert_eq!(refusal_message(""), None);
        assert_eq!(refusal_message("\r"), None);
    }

    #[test]
    fn the_quoted_text_is_printable_and_short() {
        let m = refusal_message(&format!("bad\u{1b}[31m{}", "x".repeat(500))).unwrap();
        assert!(!m.contains('\u{1b}'), "{m}");
        assert!(m.len() < MAX_QUOTED + 60, "{}", m.len());
    }

    #[tokio::test]
    async fn a_closed_port_gives_the_plain_word() {
        // Port 9 (discard) is virtually never bound locally.
        assert_eq!(disconnected_message("127.0.0.1", 9).await, "Disconnected");
    }
}
