/**
 * Connect a lot of held tabs without starting every SSH login at once: what a
 * held workspace's Connect and the Sessions menu's **Connect all workspaces**
 * go through (snapshots open held past Settings > Sessions' limit).
 *
 * Local shells start at once; they cost nothing on the network. SSH sessions
 * start at most {@link MAX_IN_FLIGHT} at a time and at most {@link PER_HOST}
 * to one host, and the next one starts the moment one is up, refused, or
 * waiting on a host-key answer. The per-host cap is the one that matters: sshd
 * starts dropping new connections at random once ten to it are still logging
 * in (its default MaxStartups 10:30:100), so a snapshot with a dozen tabs on
 * one box would lose some of them to a burst. A session still connecting after
 * {@link SLOT_MS} gives its slot up, so one slow host cannot stall the rest.
 *
 * Fixed numbers, not a setting: they only decide how fast a held snapshot
 * comes up, and the person who would tune them is better served by a queue
 * that moves on as soon as each login settles.
 *
 * Progress is one toast, updated in place, with Stop. Tabs left waiting when
 * stopped keep their own Reconnect.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { TerminalPhaseKind } from "@/components/TerminalView";
import type { TermSession } from "@/pages/terminals/session";

export const MAX_IN_FLIGHT = 6;
export const PER_HOST = 3;
const SLOT_MS = 15_000;
/** A started tab that never reports `connecting` (it went straight to a state
 * this does not watch for) is let go after this. */
const START_MS = 3_000;
const TOAST_ID = "paced-connect";

type Flying = { host: string; since: number; seen: boolean };

export type PacedConnect = {
  /** Start these tabs: local ones now, SSH ones paced. Tabs already queued or
   * started are not added twice. */
  connect: (ids: readonly string[]) => void;
  /** For the page's phase callback: every pane reports here. */
  notePhase: (id: string, phase: TerminalPhaseKind) => void;
  /** SSH tabs still waiting or still logging in. */
  left: number;
};

export function usePacedConnect({
  sessions,
  phases,
  reconnect,
}: {
  /** Every open tab, in every workspace. */
  sessions: readonly TermSession[];
  phases: ReadonlyMap<string, TerminalPhaseKind>;
  /** Start one tab's connect (bumps its retry nonce). */
  reconnect: (id: string) => void;
}): PacedConnect {
  const latest = useRef({ sessions, phases, reconnect });
  useLayoutEffect(() => {
    latest.current = { sessions, phases, reconnect };
  });

  const waiting = useRef<string[]>([]);
  const flying = useRef(new Map<string, Flying>());
  // The phase of every tracked tab, as it is reported. The page's own map lags
  // a render behind the report that triggers a pump.
  const phaseOf = useRef(new Map<string, TerminalPhaseKind>());
  // This run's tally, for the toast.
  const run = useRef({ total: 0, failed: 0 });
  const [left, setLeft] = useState(0);

  const stop = useCallback(() => {
    const dropped = waiting.current.length;
    for (const id of waiting.current) phaseOf.current.delete(id);
    waiting.current = [];
    // The ones mid-login finish on their own; nothing more starts, and no
    // closing toast either.
    toast.dismiss(TOAST_ID);
    if (dropped > 0) {
      toast.info(
        `Stopped. ${dropped} SSH ${dropped === 1 ? "session was" : "sessions were"} not started; ${dropped === 1 ? "its tab offers" : "their tabs offer"} Reconnect.`,
      );
    }
    run.current = { total: 0, failed: 0 };
    setLeft(flying.current.size);
  }, []);

  const pump = useCallback(() => {
    const { sessions, reconnect } = latest.current;
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const now = Date.now();

    for (const [id, f] of flying.current) {
      const p = phaseOf.current.get(id);
      let done = false;
      if (!byId.has(id)) done = true;
      else if (p === "connecting") {
        if (!f.seen) flying.current.set(id, { ...f, seen: true });
        done = now - f.since > SLOT_MS;
      } else if (f.seen || now - f.since > START_MS) {
        done = true;
        if (p === "failed" || p === "closed") run.current.failed += 1;
      }
      if (done) {
        flying.current.delete(id);
        phaseOf.current.delete(id);
      }
    }

    const perHost = new Map<string, number>();
    for (const f of flying.current.values()) {
      perHost.set(f.host, (perHost.get(f.host) ?? 0) + 1);
    }
    const rest: string[] = [];
    for (const id of waiting.current) {
      const s = byId.get(id);
      const p = phaseOf.current.get(id);
      // Closed meanwhile, or connected some other way (its own Reconnect).
      if (!s || s.type !== "ssh" || (p !== "closed" && p !== "failed")) {
        phaseOf.current.delete(id);
        continue;
      }
      const host = String(s.host.id);
      if (
        flying.current.size >= MAX_IN_FLIGHT ||
        (perHost.get(host) ?? 0) >= PER_HOST
      ) {
        rest.push(id);
        continue;
      }
      reconnect(id);
      flying.current.set(id, { host, since: now, seen: false });
      perHost.set(host, (perHost.get(host) ?? 0) + 1);
    }
    waiting.current = rest;

    const n = rest.length + flying.current.size;
    setLeft(n);
    const { total, failed } = run.current;
    if (total === 0) return;
    if (n > 0) {
      toast.loading(
        `Connecting SSH sessions: ${total - n} of ${total} done, ${rest.length} waiting.`,
        {
          id: TOAST_ID,
          duration: Infinity,
          action: { label: "Stop", onClick: stop },
        },
      );
    } else {
      run.current = { total: 0, failed: 0 };
      const msg =
        failed === 0
          ? `All ${total} SSH ${total === 1 ? "session" : "sessions"} connected.`
          : `${total - failed} of ${total} SSH sessions connected. ${failed} did not: their tabs offer Try again.`;
      // The update merges into the loading toast, so Stop is taken off by
      // name or it stays on a finished run.
      const done = { id: TOAST_ID, action: undefined };
      if (failed === 0) toast.success(msg, { ...done, duration: 4000 });
      else toast.warning(msg, { ...done, duration: 8000 });
    }
  }, [stop]);

  const connect = useCallback(
    (ids: readonly string[]) => {
      const { sessions, phases, reconnect } = latest.current;
      const byId = new Map(sessions.map((s) => [s.id, s]));
      const queued = new Set(waiting.current);
      let added = 0;
      for (const id of ids) {
        const s = byId.get(id);
        if (!s) continue;
        if (s.type !== "ssh") {
          reconnect(id);
          continue;
        }
        if (queued.has(id) || flying.current.has(id)) continue;
        // A tab that has not reported yet is one still mounting onto its
        // closed banner: closed is what it is about to say.
        phaseOf.current.set(id, phases.get(id) ?? "closed");
        waiting.current.push(id);
        queued.add(id);
        added += 1;
      }
      run.current.total += added;
      pump();
    },
    [pump],
  );

  const notePhase = useCallback(
    (id: string, phase: TerminalPhaseKind) => {
      if (!phaseOf.current.has(id)) return;
      phaseOf.current.set(id, phase);
      pump();
    },
    [pump],
  );

  // The slot timeouts need a clock while anything is in flight.
  useEffect(() => {
    if (left === 0) return;
    const t = window.setInterval(pump, 1000);
    return () => window.clearInterval(t);
  }, [left, pump]);

  return { connect, notePhase, left };
}
