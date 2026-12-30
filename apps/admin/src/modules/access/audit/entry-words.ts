import type { AuditEntry } from "@qp/api-client";
import { createTranslator } from "@qp/ui";

import { words } from "./messages.en";

const w = createTranslator(words);

/** What can be filtered by. */
export const ACTIONS = Object.keys(words.actions);

const known = (list: Record<string, string>, name: string): string =>
  Object.hasOwn(list, name) ? list[name]! : name;

/** In words; one that a later part of the API adds is shown as it is written there. */
export const actionOf = (action: string): string => known(words.actions, action);
export const keyOf = (key: string): string => known(words.keys, key);

/** What it was done to, by the name it has now, or had when it was deleted. */
export function subjectOf(entry: AuditEntry): string {
  if (entry.subject_name) return entry.subject_name;
  if (entry.subject_type === "user") return w("goneUser");
  if (entry.subject_type !== "group") return entry.subject_type;
  const name = entry.changes?.name;
  return typeof name === "string" ? name : w("goneGroup");
}

/** The permission or the group that somebody or something got or lost. */
export function detailOf({ changes = {} }: AuditEntry): string {
  const { permission, group, group_id, group_name } = changes;
  if (typeof permission === "string") return permission;
  if (group_id !== undefined) return typeof group_name === "string" ? group_name : w("goneGroup");
  return typeof group === "string" ? group : "";
}

/** Who it was. Whoever left keeps no name here (PRV-4). */
export function actorOf(entry: AuditEntry): string {
  if (entry.actor_kind === "cli") return w("cli");
  if (entry.actor_kind === "system") return w("system");
  return entry.actor_name || entry.actor_email || w("goneUser");
}
