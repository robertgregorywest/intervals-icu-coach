# The Personal repo is a separate private repo checked out inside the clone

An athlete's Steering, Season, Coaching log, track records and eval scenarios live in their
**Personal repo**: its own private git repo, checked out at `docs/personal/`, which this repo
gitignores. Every Install of that athlete clones the public repo, then clones the Personal repo into
`docs/personal/`. The `setup-coaching` skill does both, and every skill that reads the folder pulls
first (`docs/agents/personal-sync.md`). A Personal repo with no remote is allowed; skills then skip
the pull.

## Considered options

- **A fork of this repo holding the personal files** — rejected: the athlete's training history
  would sit one `git push` away from a public fork, and taking upstream changes would mean merging
  into their own data.
- **Files outside the clone, found through an environment variable** — rejected: every skill and
  the track-record loader would have to resolve a path that varies per machine, and the eval
  harness copies `docs/personal/` by a fixed path.
- **Untracked files in a gitignored folder** (the earlier bootstrap) — rejected: nothing synced
  them between machines, and nothing kept their history.

## Consequences

- One fixed path for skills, the loader and the evals; the private data is never in this repo's
  history.
- Two repos to commit. "Commit everything" covers both (`CLAUDE.md`).
- Reading that folder depends on a pull succeeding, so a stale or diverged checkout stops coaching
  instead of being silently coached from.
