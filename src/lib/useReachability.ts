import { useEffect, useState } from "react";

import {
  DEFAULT_PROBE_INTERVAL_SECS,
  PROBE_INTERVAL_OFF,
  getHost,
  probeHostReachable,
} from "@/lib/tauri/hosts";

/** How much history the pill reports over, in milliseconds.
 *
 * Two minutes, which at the default three-second interval is 40 probes. Long
 * enough that a single dropped packet does not read as an outage, short enough
 * that what it says is about now rather than about the last hour. */
export const REACHABILITY_WINDOW_MS = 120_000;

/** One probe and when it happened. */
type Sample = { at: number; ok: boolean };

/** What the pill shows before the first probe answers. */
const PENDING: Reachability = {
  ok: 0,
  total: 0,
  percent: 0,
  last: null,
  pending: true,
  everMissed: false,
};

export type Reachability = {
  /** Probes that answered, within the window. */
  ok: number;
  /** Probes made, within the window. */
  total: number;
  /** `ok / total` as a whole percentage. 0 when nothing has been asked yet. */
  percent: number;
  /** True until the first probe lands, i.e. `total` is 0 and the figures mean
   * nothing yet. The pill still draws in this state, and draws as "down": the
   * pane has just lost its connection, so down is the truth until something
   * says otherwise, and a pill that appeared out of nowhere a few seconds later
   * would be a worse answer than one that was there from the start. */
  pending: boolean;
  /** How the most recent probe went. `null` before the first one lands.
   *
   * Kept separate from the percentage on purpose, and it is what the color
   * follows. The percentage is a reliability figure over two minutes, so a
   * machine that has just finished rebooting reads very low on it for another
   * two minutes: at three seconds a host that came back ten seconds ago is
   * 3/40, which is 7% and would paint red at the exact moment the operator
   * wanted to be told to reconnect. What they asked for was a pill that turns
   * green when the host is ready, and "ready" is the state of the last probe.
   */
  last: boolean | null;
  /** Whether any probe has missed since this pane started asking.
   *
   * The difference between "this host never went away" and "this host went away
   * and is back", which the port alone cannot tell you and which is the whole
   * reason the pill misleads during a reboot. Type `reboot` and your login
   * shell is killed first, so the pane drops to its banner while sshd is still
   * listening and still accepting connections for another ten or twenty
   * seconds. Every probe in that window truthfully answers "the port is open",
   * the pill goes green, and it reads as "already back, that was fast".
   *
   * So the pill says which of the two it is looking at. Until something misses,
   * it is reporting a host that has not gone down yet, and it says so.
   *
   * Deliberately not a promise that the machine rebooted. A pane can drop for
   * reasons the machine knows nothing about (a network blip, a laptop lid, a
   * shell that exited), and in every one of those this stays false forever,
   * which is correct: nothing went away, so nothing came back.
   *
   * Sticky, and not part of the two-minute window: this is a fact about what
   * has happened since probing started, not a measurement of the recent past,
   * and a reboot that finishes and then sits there quietly for two minutes must
   * not go back to claiming the host never left. */
  everMissed: boolean;
};

/** One host's poll, shared by every closed pane watching that host. */
type HostPoll = {
  listeners: Set<(ok: boolean) => void>;
  intervalMs: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** The latest answer and when it landed, handed to a pane that joins
   * between probes so its pill does not wait a whole interval for a word. */
  last: Sample | null;
};

const polls = new Map<number, HostPoll>();

/**
 * Join the poll for `hostId`, starting it if nobody is asking yet. Returns the
 * leave function; the poll stops when its last pane leaves.
 *
 * One poll per host, not one per pane, because every probe is a connection
 * that never logs in, and OpenSSH 9.8 and later count those against the
 * address they came from (`PerSourcePenalties`, on by default). A snapshot of
 * eight tabs to one host, each asking every three seconds, got this machine
 * refused ("Not allowed at this time") within ten seconds, so the Reconnect
 * the pill was there to time could not get in. One probe per host per
 * interval stays well under that, even at the one-second setting.
 */
function watchHost(
  hostId: number,
  intervalMs: number,
  listener: (ok: boolean) => void,
): () => void {
  let poll = polls.get(hostId);
  if (poll) {
    poll.listeners.add(listener);
    // The newest reading of the host's setting wins from the next probe on.
    poll.intervalMs = intervalMs;
    const last = poll.last;
    if (last && Date.now() - last.at < poll.intervalMs) {
      // Later, not now: the caller is still inside its effect.
      queueMicrotask(() => {
        if (polls.get(hostId)?.listeners.has(listener)) listener(last.ok);
      });
    }
  } else {
    const fresh: HostPoll = {
      listeners: new Set([listener]),
      intervalMs,
      timer: undefined,
      last: null,
    };
    poll = fresh;
    polls.set(hostId, fresh);
    // Awaited, not fired on an interval, so probes cannot overlap: a host that
    // is off swallows the connection rather than refusing it, so each probe
    // against a dead machine runs for its full timeout.
    const run = async () => {
      let ok = false;
      try {
        ok = await probeHostReachable(hostId);
      } catch {
        // A probe that could not be made is a probe that did not answer. The
        // host being deleted mid-reboot is the realistic case.
        ok = false;
      }
      // Everyone left while it was in the air: this poll is over.
      if (polls.get(hostId) !== fresh) return;
      fresh.last = { at: Date.now(), ok };
      for (const l of [...fresh.listeners]) l(ok);
      fresh.timer = setTimeout(() => void run(), fresh.intervalMs);
    };
    // Straight into the first probe, with no wait: the pane has just lost its
    // connection, and the first thing anyone wants to know is whether the host
    // is already back.
    void run();
  }
  const joined = poll;
  return () => {
    joined.listeners.delete(listener);
    if (joined.listeners.size === 0 && polls.get(hostId) === joined) {
      clearTimeout(joined.timer);
      polls.delete(hostId);
    }
  };
}

/**
 * Ask a host, on a repeat, whether its SSH port is accepting connections.
 *
 * Runs only while `enabled`, which is only while a pane sits on its Reconnect
 * button: this is a poll, and a poll that outlives its reason is a poll nobody
 * remembers turning on. Everything is dropped when it stops, so a tab that
 * reconnects and drops again starts a fresh window rather than showing the
 * failures from last time as though they were current.
 *
 * The interval is the host's own (1-10s, default 3), read when the probing
 * starts rather than passed in from the session's open-time snapshot of the
 * host, so an operator who decides mid-reboot that they want to be asked more
 * often gets it on the next pane rather than the next restart. A host set to
 * off returns null from here, i.e. no pill.
 *
 * The probe itself is shared per host (see `watchHost`): ten closed panes on
 * one machine still ask it once per interval. Each pane keeps its own window
 * and `everMissed`, counted from when it started listening.
 */
export function useReachability(
  hostId: number | null,
  enabled: boolean,
): Reachability | null {
  // Null when there is nothing to probe, which is a local shell or a pane that
  // is not sitting closed. Used as the identity of "what is being watched": when
  // it changes, everything known about the last thing is wrong.
  const target = enabled && hostId !== null ? hostId : null;

  const [state, setState] = useState<Reachability | null>(
    target === null ? null : PENDING,
  );

  // Reset during render rather than in the effect, which is React's own way of
  // adjusting state when an input changes and the only way that does not trip
  // the compiler's set-state-in-effect rule. It also gets the timing right,
  // which the effect did not: a pane that reconnects and drops again must not
  // show last time's failures for the frame between the two, and an effect runs
  // after that frame has already been painted.
  //
  // The pending value rather than null, so the pill is there from the first
  // frame. A host that is off swallows the connection rather than refusing it,
  // so the first real answer can take the whole timeout to arrive, and the pill
  // would otherwise be missing for several seconds on exactly the hosts it was
  // put there for.
  const [watched, setWatched] = useState(target);
  if (watched !== target) {
    setWatched(target);
    setState(target === null ? null : PENDING);
  }

  useEffect(() => {
    if (!enabled || hostId === null) return;

    // The window is a local of this effect, not a ref. The effect re-runs on
    // exactly the changes that invalidate it -- a different host, or probing
    // stopping and starting -- so a fresh array per run is the behaviour wanted
    // rather than bookkeeping to be got right, and a ref could not be cleared
    // beside the `setState` above without reaching into one during render.
    let samples: Sample[] = [];
    // Sticky for the life of this effect, which is the life of one closed pane
    // watching one host. Reset with everything else when the pane reconnects or
    // moves on, see the comment above `samples`.
    let missed = false;

    // `cancelled` as well as leaving the poll: the host read below can resolve
    // after this effect is torn down, and must not join a poll then.
    let cancelled = false;
    let leave: (() => void) | undefined;

    const record = (ok: boolean) => {
      const now = Date.now();
      const kept = [
        ...samples.filter((s) => now - s.at < REACHABILITY_WINDOW_MS),
        { at: now, ok },
      ];
      samples = kept;
      if (!ok) missed = true;
      const good = kept.filter((s) => s.ok).length;
      setState({
        ok: good,
        total: kept.length,
        percent: Math.round((good / kept.length) * 100),
        last: ok,
        pending: false,
        everMissed: missed,
      });
    };

    void (async () => {
      let secs = DEFAULT_PROBE_INTERVAL_SECS;
      try {
        const host = await getHost(hostId);
        secs = host.probe_interval_secs ?? DEFAULT_PROBE_INTERVAL_SECS;
      } catch {
        // Fall back to the default rather than not probing at all: the reason
        // to read the host was the interval, and not knowing it is no reason to
        // stop answering the question the operator is actually asking.
      }
      if (cancelled) return;
      // Turned off for this host. Null rather than an empty window, so the pane
      // draws no pill at all: a pill reading nothing is a worse answer than no
      // pill, and an operator who asked for it off asked for the space back.
      //
      // This is read here rather than gated by the caller from the session's
      // open-time snapshot of the host, for the same reason the interval is: the
      // setting is meant to take effect on the host, not on the tabs that
      // happened to be open when it was changed. The cost is that the pill draws
      // in its pending state until the host row comes back, which is one local
      // database read and lands well inside a frame.
      if (secs === PROBE_INTERVAL_OFF) {
        setState(null);
        return;
      }
      // Shared with every other closed pane on this host (see watchHost). The
      // first pane to ask starts it with an immediate probe; a pane that joins
      // later gets the latest answer if it is still fresh.
      leave = watchHost(hostId, secs * 1000, (ok) => {
        if (!cancelled) record(ok);
      });
    })();

    return () => {
      cancelled = true;
      leave?.();
    };
  }, [hostId, enabled]);

  return state;
}
