import { ApiError } from "@qp/api-client";
import type { ApiQuery } from "@qp/app/api-query";
import { ErrorState, NotFound, SkeletonLines } from "@qp/ui/feedback";
import type { JSX } from "@solidjs/web";
import { Show, type Accessor } from "solid-js";

import { t } from "~/lib/i18n";

/** A page about a record shows nothing of one that is gone, also not what it knew before. */
export const isGone = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404;

/**
 * The place of something that is read from the API, in each state it can be in:
 * on its way, there, not refreshed, failed, or not to be found. The rest of the
 * page goes on working in all of them. An empty list is an answer, so its words
 * are up to `children`.
 */
export function Loaded<T>(props: {
  query: ApiQuery<T>;
  /** As large as what will be there. Three lines without it. */
  skeleton?: JSX.Element;
  /** The screen's own words for the API's codes. */
  codes?: Record<string, string>;
  /** The way back for a record that is not there, such as a button to the list. */
  back?: JSX.Element;
  children: (data: Accessor<NonNullable<T>>) => JSX.Element;
}): JSX.Element {
  return (
    <>
      <Show when={props.query.error}>
        {(error) => (
          <Show
            when={!isGone(error())}
            fallback={<NotFound text={t("states.notFound")} action={props.back} />}
          >
            <ErrorState
              error={error()}
              codes={props.codes}
              stale={props.query.data !== undefined}
              onRetry={() => props.query.refetch()}
            />
          </Show>
        )}
      </Show>
      <Show when={props.query.isPending}>
        <div aria-busy="true">{props.skeleton ?? <SkeletonLines count={3} />}</div>
      </Show>
      {/* A record that is gone is not to be read any more. */}
      <Show when={!isGone(props.query.error) && (props.query.data as NonNullable<T> | undefined)}>
        {(data) => (
          <div
            aria-busy={props.query.isPrevious ? "true" : undefined}
            data-loaded=""
            class={{ "opacity-60": props.query.isPrevious }}
          >
            {props.children(data)}
          </div>
        )}
      </Show>
    </>
  );
}
