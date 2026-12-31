import {
  useApiMutation as useSave,
  type ApiMutation as Save,
  type ApiMutationOptions as SaveOptions,
} from "@qp/app/api-mutation";
import { merge } from "solid-js";

import { mayDo, useMe } from "~/lib/account";

export interface ApiMutationOptions<V, T> extends Omit<SaveOptions<V, T>, "isPermitted"> {
  /** What the caller needs for this. The API checks again. */
  permission?: string;
}

export interface ApiMutation<V> extends Save<V> {
  /** Whether the caller lacks the permission, for certain. Hide the button then. */
  readonly isForbidden: boolean;
}

/** Every save of this app: that of @qp/app, which is blocked while a permission is missing or not known yet. */
export function useApiMutation<V, T>(options: ApiMutationOptions<V, T>): ApiMutation<V> {
  const me = options.permission ? useMe() : undefined;
  const isPermitted = (): boolean =>
    !me || (me.data !== undefined && mayDo(me.data, options.permission));
  return merge(useSave<V, T>(merge(options, { isPermitted })), {
    get isForbidden() {
      return me?.data !== undefined && !isPermitted();
    },
  });
}
