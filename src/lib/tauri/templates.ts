import { invoke } from "@tauri-apps/api/core";

import type { TwoUpSplit } from "@/lib/gridShape";

/**
 * Session templates: a saved arrangement of terminal sessions, edited and
 * opened on the Templates tab.
 *
 * The TS mirror of `src-tauri/src/db/templates.rs`. A template is an ordered
 * list of references, plus, optionally, how its grid shares the pane. The
 * grid's shape is always the operator's own Grid settings applied to the
 * number of sessions, exactly as the Terminals tab does it.
 */

/** The sizes saved from a grid that was dragged (see GridSizes, which is how
 * a workspace keeps them).
 *
 * `heights`: each row's height in lines of the terminal font, top to bottom.
 * `widths`: one per session, in order, as a fraction of the grid's width; 0
 * for a session that shares what its row has left.
 * `rows` and `cols`: relative row heights and two column sizes, from a layout
 * saved before rows and tiles had sizes of their own. Read for those (see
 * layoutWidths and sizesFromLayout); written empty.
 * `tileHeights`: one per session, in order, its own height in lines when it
 * is shorter than its row; 0 for one as tall as its row.
 * `tileCols` / `tileRows`: every tile's size from a drag with the tiles
 * resized together, in characters and lines. */
export type TemplateLayout = {
  rows: number[];
  cols: number[];
  widths?: number[];
  heights?: number[];
  tileHeights?: number[];
  tileCols?: number | null;
  tileRows?: number | null;
  /** How two sessions share the pane. Unset follows View > Stack top /
   * bottom. */
  split?: TwoUpSplit;
};

/** How a template refers to a host it cannot carry across machines. Not the id,
 * which names a row in one database; not the whole host, whose color, tags,
 * notes and credentials are the receiving machine's business. */
export type HostRef = {
  label: string;
  hostname: string;
  port: number;
  username: string;
};

/** One session in a template, in the order it opens.
 *
 * A `host` item with no `hostId` is a placeholder: a reference that did not
 * resolve on this machine, kept so the operator can point it at a real host
 * rather than discovering the file was refused. */
export type TemplateItem =
  | { kind: "host"; hostId?: number | null; ref: HostRef }
  | { kind: "shell"; shellId: string; label: string }
  | { kind: "profile"; profileId: string; label: string };

/** What a template does when Broadside starts. `launch` opens the tabs and
 * leaves every pane on its Reconnect button; `connect` goes on to open the
 * shells, which is the one the editor guards. */
export type TemplateStartup = "off" | "launch" | "connect";

export type Template = {
  id: number;
  name: string;
  /** `#rrggbb`, or empty for none. */
  color: string;
  items: TemplateItem[];
  startup: TemplateStartup;
  layout: TemplateLayout | null;
  created_at: string;
  updated_at: string;
};

export type TemplateInput = {
  name: string;
  color: string;
  items: TemplateItem[];
  startup: TemplateStartup;
  layout?: TemplateLayout | null;
};

/** The backend's ceiling on how many sessions one template may hold. Kept in
 * step with `MAX_ITEMS` in db/templates.rs. The editor's own warning fires far
 * below it: this is the wall, that is the advice. */
export const MAX_TEMPLATE_ITEMS = 64;

/** How many sessions a template may hold before the editor says something.
 * Not a limit, a remark: opening nine terminals at once is a real thing to
 * want and a real thing to do by accident. */
export const BUSY_TEMPLATE_ITEMS = 8;

export function listTemplates(): Promise<Template[]> {
  return invoke<Template[]>("list_templates");
}

export function getTemplate(id: number): Promise<Template> {
  return invoke<Template>("get_template", { id });
}

/** The one template set to open at launch, or null. */
export function startupTemplate(): Promise<Template | null> {
  return invoke<Template | null>("startup_template");
}

/** With `after`, the new template goes directly below that one (Duplicate);
 * otherwise at the end of the list. */
export function createTemplate(
  input: TemplateInput,
  after?: number,
): Promise<Template> {
  return invoke<Template>("create_template", { input, after: after ?? null });
}

/** Saves the list's order after a drag. It is also the order several ticked
 * templates open in. */
export function reorderTemplates(ids: number[]): Promise<void> {
  return invoke<void>("reorder_templates", { ids });
}

export function updateTemplate(
  id: number,
  input: TemplateInput,
): Promise<Template> {
  return invoke<Template>("update_template", { id, input });
}

export function deleteTemplate(id: number): Promise<number> {
  return invoke<number>("delete_template", { id });
}

/** Writes the template to a file, refreshing each host reference from the
 * database first so it says what the host is called now. Host ids are stripped
 * on the way out. */
export function exportTemplate(id: number, path: string): Promise<void> {
  return invoke<void>("export_template", { id, path });
}

/** Reads a template file and matches its host references against this machine's
 * hosts. Does not save: the result is loaded into the editor, and unmatched
 * references arrive as placeholders rather than failing the import. */
export function readTemplateFile(path: string): Promise<TemplateInput> {
  return invoke<TemplateInput>("read_template_file", { path });
}
