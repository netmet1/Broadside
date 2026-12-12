import { useHint, useStatus } from "@/lib/status";

/**
 * The red count at the end of the Terminals status line: sessions that are down
 * in workspaces other than the one on screen. The workspace strip shows how
 * many tabs each workspace holds but not whether any has dropped, so without
 * this a session that died behind another workspace went unseen until you
 * switched to it. Only a number, in the red a down tab wears; the hint says
 * what it counts and where. Clicking goes to the first workspace it names.
 */
export function DownElsewhere({
  count,
  workspaceNames,
  onGo,
}: {
  count: number;
  /** The workspaces holding them, in strip order. */
  workspaceNames: string[];
  onGo: () => void;
}) {
  const hint = useHint();
  const { clearHint } = useStatus();
  const where =
    workspaceNames.length === 1
      ? `another workspace (${workspaceNames[0]})`
      : `other workspaces (${workspaceNames.join(", ")})`;
  const text = `${count} ${
    count === 1 ? "session is" : "sessions are"
  } down in ${where}. Click to go to ${workspaceNames[0]}`;
  return (
    <>
      {" · "}
      <button
        type="button"
        // The hint goes with the click: going there usually takes the count
        // away, and a button that unmounts under the pointer never gets the
        // pointer-leave that would clear it (smoke 97-9 D4).
        onClick={() => {
          clearHint();
          onGo();
        }}
        aria-label={text}
        className="inline-flex items-center gap-1 font-medium text-red-500 tabular-nums hover:underline dark:text-red-400"
        {...hint(text)}
      >
        <span
          aria-hidden="true"
          className="inline-block h-1.5 w-1.5 rounded-full bg-current"
        />
        {count}
      </button>
    </>
  );
}
