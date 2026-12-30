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

/** What it was about, as far as the log says it by name. */
export function aboutOf(
  entry: AuditEntry,
  nameOfGroup: (id: string) => string | undefined,
): string {
  const { permission, group, group_id, name } = entry.changes ?? {};
  if (typeof permission === "string") return permission;
  if (typeof group === "string") return group;
  if (typeof group_id === "string") return nameOfGroup(group_id) ?? "";
  if (typeof name === "string") return name;
  return (entry.subject_type === "group" && nameOfGroup(entry.subject_id ?? "")) || "";
}

/** Who it was. Whoever left keeps no name here (PRV-4). */
export function actorOf(entry: AuditEntry): string {
  if (entry.actor_kind === "cli") return w("cli");
  if (entry.actor_kind === "system") return w("system");
  return entry.actor_name || entry.actor_email || w("gone");
}
