# ADR-0003: Huma describes the API, problems carry a code, Orval writes the client

Date: 2026-12-31
Status: accepted

## Context

Two web apps, and later native ones, talk to one API. Written by hand on both sides, the two drift apart: a field is renamed here and read there. Clients also have to react to *which* thing went wrong. A 409 can
mean "that address is taken" or "the last administrator", and comparing English sentences breaks with each better wording and each translation.

## Options considered

### Where the description comes from

| Option | Outcome |
|---|---|
| Comments in the code (`swag`) | Eliminated. A comment can say anything, and only OpenAPI 2.0 is stable there. |
| Description first, Go code generated from it (`ogen`, `oapi-codegen`) | Eliminated. Safe, but each small change starts in a long YAML file, and handlers follow the generator's shape. |
| Connect or gRPC | Eliminated. Good between services; for public pages it gives up plain HTTP caching and what every tool can read. |
| **Huma v2 on chi** | **Chosen.** The Go types are the description, OpenAPI 3.1. Huma checks the input by it, so it cannot be wrong without a request failing. It sits on the router we have. |

### Errors

| Option | Outcome |
|---|---|
| A format of our own | Eliminated. There is a standard. |
| RFC 9457 problems, told apart by `type` addresses | Eliminated. Addresses nobody opens, and long to compare. |
| **RFC 9457 problems with a `code`** | **Chosen.** `code` is short, stable and part of the API. `detail` is for people and may change. |

### The TypeScript client

| Option | Outcome |
|---|---|
| `openapi-typescript` with `openapi-fetch` | Eliminated. Small and well known, but it needs the compiler of TypeScript 5 as a library, and that form ended with 7. |
| `@hey-api/openapi-ts` | Eliminated. Good, but still before 1.0, and it uses the compiler as a library too. |
| **Orval** | **Chosen.** One function per operation, types beside it, sent through a function of ours that knows tokens and errors. |

**No older TypeScript is brought in for the sake of one tool.** Two compilers in one repository judge the same code differently, and the old one gets no more corrections. A tool that needs it is replaced.

## Decision

- Every operation is registered with Huma. `qp openapi` writes the description to `packages/api-client/openapi.json`, which is committed. The TypeScript code made from it is not.
- `make drift`, also in the CI, fails when the committed description is not the one of the code.
- Every error body is a problem with `code`. A failed check of one field also has `errors`, with where it was. What nobody foresaw is a 500 whose cause stands only in the log, found by the request id.
- 429 and 503 send `Retry-After`.
- With a session, a 401 means that it is over, and nothing else: the client then refreshes and asks once more. Whatever else is refused has another status. Only signing in answers a wrong password with 401 (`invalid_credentials`), since there is no session yet.
- Orval could also write hooks for solid-query. They are not made: the apps read and save through hooks of their own, which know the session and what to do offline.

## Consequences

- A change of the API shows in the diff of `openapi.json`, and the apps no longer compile where they used what is gone.
- Taking away or renaming a `code` breaks clients, like taking away a field.
- Names of Go types and of operations are seen outside: `memory/huma-schemas.md`.
- Unknown fields are refused. An app must not be newer than its API, so the API is released first.

## References

- `apps/api/internal/transport/http/httperr`, `apps/api/internal/app/openapi_test.go`, `packages/api-client`
- [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457), [Huma](https://huma.rocks), [Orval](https://orval.dev)
