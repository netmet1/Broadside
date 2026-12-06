import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type { ShellCapability, ShellIntegrationPref } from "@/lib/shells";
import type { PresentedKey } from "@/lib/tauri/ssh";

export type PtyOpenResult =
  // `login_shell` is what the connect-time probe read, or null when it could
  // not tell. Null is "unknown", never "unsupported"; `capability` is what
  // says which, and it is the probe's own verdict, before the per-host override
  // is applied.
  // `integration` is the override that was in force for this open, so the pane
  // can say what actually happened rather than what the probe would have
  // decided on its own. Same pair the Hosts and rail chips resolve.
  | {
      status: "opened";
      login_shell: string | null;
      capability: ShellCapability;
      integration: ShellIntegrationPref;
    }
  | { status: "unknown_key"; key: PresentedKey }
  | {
      status: "key_mismatch";
      stored_fingerprint: string;
      presented: PresentedKey;
    }
  | { status: "auth_failed"; message: string }
  | { status: "unreachable"; message: string }
  | { status: "no_credentials" };

export type PtyClosed = {
  session_id: string;
  exit_code: number | null;
  message: string | null;
};

export function ptyOpen(args: {
  sessionId: string;
  hostId: number;
  cols: number;
  rows: number;
}): Promise<PtyOpenResult> {
  return invoke<PtyOpenResult>("pty_open", args);
}

export function ptyWrite(sessionId: string, data: string): Promise<void> {
  return invoke<void>("pty_write", { sessionId, data });
}

/** Raw bytes for the session: xterm's `onBinary`, a binary string with one byte
 *  per character. Kept apart from {@link ptyWrite}, whose text is sent as
 *  UTF-8, which would turn a byte over 127 into two. */
export function ptyWriteBytes(sessionId: string, binary: string): Promise<void> {
  const data = Array.from(binary, (ch) => ch.charCodeAt(0) & 0xff);
  return invoke<void>("pty_write_bytes", { sessionId, data });
}

export function ptyResize(
  sessionId: string,
  cols: number,
  rows: number,
): Promise<void> {
  return invoke<void>("pty_resize", { sessionId, cols, rows });
}

export function ptyClose(sessionId: string): Promise<void> {
  return invoke<void>("pty_close", { sessionId });
}

/** What is open in the backend right now, on every tab: what a page reload
 * closes. `terminals` counts every PTY session (SSH, local shell, serial and
 * skill-run shells); `sftp` every SFTP connection. */
export type OpenSessions = { terminals: number; sftp: number };

export function openSessionCount(): Promise<OpenSessions> {
  return invoke<OpenSessions>("open_session_count");
}

/** Base64-decoded terminal output for one session.
 *
 * The session is named here rather than checked by the caller, and the filter
 * runs *before* the decode. That ordering is the whole reason the id is an
 * argument: `pty:data` is a broadcast, so every mounted pane's listener runs
 * for every chunk of every session. Decoding first and discarding afterwards
 * meant N panes each ran an `atob` and a per-byte copy over bytes that N-1 of
 * them were about to throw away, which made the cost of one chunk scale with
 * how many terminals happened to be open. A string comparison first makes it
 * O(1) in the pane count.
 */
export function onPtyData(
  sessionId: string,
  handler: (bytes: Uint8Array) => void,
): Promise<UnlistenFn> {
  return listen<{ session_id: string; data_b64: string }>(
    "pty:data",
    (event) => {
      if (event.payload.session_id !== sessionId) return;
      const raw = atob(event.payload.data_b64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      handler(bytes);
    },
  );
}

export function onPtyClosed(
  handler: (closed: PtyClosed) => void,
): Promise<UnlistenFn> {
  return listen<PtyClosed>("pty:closed", (event) => handler(event.payload));
}

/** The stored sudo password was auto-filled at a prompt for this session
 * (D-065). Carries no secret: just enough to surface a transparency toast. */
export type PtySudo = {
  session_id: string;
  host_label: string;
  hostname: string;
  port: number;
};

export function onPtySudo(
  handler: (payload: PtySudo) => void,
): Promise<UnlistenFn> {
  return listen<PtySudo>("pty:sudo", (event) => handler(event.payload));
}

/** An auto-filled sudo password was rejected by sudo (the stored password is
 * probably wrong). Same payload shape as {@link PtySudo}; no secret. */
export function onPtySudoRejected(
  handler: (payload: PtySudo) => void,
): Promise<UnlistenFn> {
  return listen<PtySudo>("pty:sudo-rejected", (event) =>
    handler(event.payload),
  );
}

/** Sudo auto-fill stopped for the rest of this session: a line that opens a
 * shell on another machine or as another user (`ssh`, `su`, `docker exec`)
 * was typed in it. Same payload shape as {@link PtySudo}; no secret. */
export function onPtySudoPaused(
  handler: (payload: PtySudo) => void,
): Promise<UnlistenFn> {
  return listen<PtySudo>("pty:sudo-paused", (event) => handler(event.payload));
}

/** Why a block isn't mirrored as text (D-061). `normal` blocks carry output
 * lines; the others are full-screen/redrawing TUI apps shown as a notice. */
export type BlockInteractivity = "normal" | "alt_screen" | "redraw";

/** One completed command on a session, for the MultiTerminal aggregate view
 * (D-061). Emitted when the command finishes (OSC 133 `D`) or on session close. */
export type PtyBlock = {
  session_id: string;
  /** Command text captured from the shell, when known. */
  command: string | null;
  /** Output lines (plain text). Empty when interactive. */
  lines: string[];
  /** Exit status, when the shell reported one. */
  exit_code: number | null;
  /** How long the command ran (ms), output-start to done. */
  duration_ms: number | null;
  interactivity: BlockInteractivity;
};

export function onPtyBlock(
  handler: (block: PtyBlock) => void,
): Promise<UnlistenFn> {
  return listen<PtyBlock>("pty:block", (event) => handler(event.payload));
}

/** Records a Terminals-rail broadcast in the shared command history. The rail
 * keeps no run reports of its own, so this is the only trace it leaves: enough
 * for Up/Down recall to be the same list as the PTY Broadcast page's. */
export function railLogCommand(
  command: string,
  hosts: { id: number | null; label: string }[],
): Promise<void> {
  return invoke<void>("rail_log_command", { command, hosts });
}

/** Records an MultiTerminal dispatch in the shared command history, rendered as
 * `MultiTerminal <hosts> <command>` with the hosts tinted live (D-061 sub-4). */
export function omniLogCommand(
  command: string,
  hosts: { id: number | null; label: string }[],
): Promise<void> {
  return invoke<void>("omni_log_command", { command, hosts });
}

/** One persisted MultiTerminal block (survives restarts). `host_id` resolves the
 * live colour; `label` is the snapshot fallback. */
export type StoredOmniBlock = {
  id: number;
  ts: string;
  host_id: number | null;
  label: string;
  command: string | null;
  lines: string[];
  exit_code: number | null;
  duration_ms: number | null;
  interactivity: BlockInteractivity;
};

export type OmniBlockInput = Omit<StoredOmniBlock, "id">;

/** Persists a block; resolves to its new row id (used for per-block delete). */
export function omniBlocksAdd(block: OmniBlockInput): Promise<number> {
  return invoke<number>("omni_blocks_add", { block });
}

/** Deletes one persisted MultiTerminal block by id. Returns rows removed. */
export function omniBlocksDelete(id: number): Promise<number> {
  return invoke<number>("omni_blocks_delete", { id });
}

/** The persisted MultiTerminal block log, oldest first. */
export function omniBlocksList(limit: number): Promise<StoredOmniBlock[]> {
  return invoke<StoredOmniBlock[]>("omni_blocks_list", { limit });
}

/** Clears the persisted MultiTerminal block log. Returns rows removed. */
export function omniBlocksClear(): Promise<number> {
  return invoke<number>("omni_blocks_clear");
}

/** One persisted PTY-broadcast dispatch (D-059). `host_id` resolves the live
 * colour (D-061 sub-4); null for rows saved before it existed. */
export type StoredPtyDispatch = {
  host_id: number | null;
  label: string;
  color: string;
  ok: boolean;
  message: string | null;
};

export type StoredPtyRun = {
  run_id: string;
  ts: string;
  command: string;
  results: StoredPtyDispatch[];
};

/** Persists one PTY-broadcast dispatch run (also records the command in the
 * shared recall history). */
export function ptyHistoryAdd(args: {
  runId: string;
  ts: string;
  command: string;
  results: StoredPtyDispatch[];
}): Promise<void> {
  return invoke<void>("pty_history_add", {
    runId: args.runId,
    ts: args.ts,
    command: args.command,
    results: args.results,
  });
}

/** Persisted PTY dispatch history, oldest run first (survives restarts). */
export function ptyHistoryList(maxRuns: number): Promise<StoredPtyRun[]> {
  return invoke<StoredPtyRun[]>("pty_history_list", { maxRuns });
}

/** Clears the persistent PTY dispatch history. Returns rows removed. */
export function ptyHistoryClear(): Promise<number> {
  return invoke<number>("pty_history_clear");
}
