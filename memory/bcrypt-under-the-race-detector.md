---
name: bcrypt-under-the-race-detector
description: Why the Makefile leaves blowfish out of the race detector: the integration tests took nine times as long
metadata:
  type: project
---

bcrypt is slow on purpose, and the race detector makes it far slower: the integration tests took 397 s instead of 42 s, and requests ran into time limits.
`-gcflags=golang.org/x/crypto/blowfish=-race=false` leaves out that one package, which shares nothing between goroutines. Use `make test-api` and
`make test-integration`, or `RACE` from the Makefile, and not a bare `go test -race`.
