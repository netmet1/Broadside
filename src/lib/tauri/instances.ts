import { getIdentifier } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";

/** How many other copies of Broadside were already running on this data folder
 * when this one started. A test build with its own data folder is not counted. */
export function otherInstanceCount(): Promise<number> {
  return invoke("other_instance_count");
}

/** The released app's identifiers, Windows then macOS. The same list as
 * `RELEASE_IDENTIFIERS` in src-tauri/src/credentials/keyring_store.rs; any
 * other identifier is a test build with a data folder (and saved passwords)
 * of its own. */
const RELEASE_IDENTIFIERS = ["com.broadside.app", "com.broadside.desktop"];

/** Whether this is a test build, kept apart from the installed Broadside.
 * False when the identifier cannot be read, so the released app's wording is
 * the one that shows. */
export async function isTestBuild(): Promise<boolean> {
  try {
    return !RELEASE_IDENTIFIERS.includes(await getIdentifier());
  } catch {
    return false;
  }
}
