---
name: docs-site-image
description: Why the documents have an image of their own, and why tasks/ is watched by name
metadata:
  type: project
---

The official image of mkdocs-material 9 ships a `serve` that never notices a change. `docs/Dockerfile-dev` installs the same versions on a plain Python image, and there it works.
mkdocs does not follow links when it watches, so `tasks/`, which comes in through one, is named with `--watch`.
