import { invoke } from "@tauri-apps/api/core";

import type { TemplateItem, TemplateLayout } from "@/lib/tauri/templates";

/**
 * Workspace snapshots: every open workspace saved under one name, opened again
 * as a set. The TS mirror of `src-tauri/src/db/snapshots.rs`.
 */

export type SnapshotWorkspace = {
  name: string;
  /** `#rrggbb`, or empty for none. */
  color: string;
  named: boolean;
  layout: TemplateLayout | null;
  /** Tabs one at a time, or the grid. Absent in a snapshot taken before each
   * workspace had its own, which then opens the way a new workspace would. */
  view?: "tabs" | "grid";
  items: TemplateItem[];
};

export type Snapshot = {
  id: number;
  name: string;
  /** The snapshot's own color, `#rrggbb`, or empty for none. */
  color: string;
  /** Which workspace was on screen, an index into `workspaces`. */
  active: number;
  workspaces: SnapshotWorkspace[];
  created_at: string;
  updated_at: string;
};

export type SnapshotInput = {
  name: string;
  active: number;
  workspaces: SnapshotWorkspace[];
};

export function listSnapshots(): Promise<Snapshot[]> {
  return invoke<Snapshot[]>("list_snapshots");
}

export function createSnapshot(input: SnapshotInput): Promise<Snapshot> {
  return invoke<Snapshot>("create_snapshot", { input });
}

/** Take the snapshot again: its contents replaced with `input`'s. */
export function updateSnapshot(id: number, input: SnapshotInput): Promise<Snapshot> {
  return invoke<Snapshot>("update_snapshot", { id, input });
}

/** A new name and color; the contents stay as they were. */
export function editSnapshot(
  id: number,
  name: string,
  color: string,
): Promise<Snapshot> {
  return invoke<Snapshot>("edit_snapshot", { id, name, color });
}

export function deleteSnapshot(id: number): Promise<number> {
  return invoke<number>("delete_snapshot", { id });
}
