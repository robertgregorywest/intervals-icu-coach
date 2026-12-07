# Syncing `docs/personal/` before reading it

Shared by every skill that reads `docs/personal/` (`steering.md`, `season.md`, the coaching log,
the track records).

`docs/personal/` is its own git repo, written from more than one machine, so a local copy can be
behind: a stale log means a stale `reviewed-through` watermark and missing decisions, and a log
write later fails to push. Before reading any file in it, run

```
git -C <repo root>/docs/personal pull --ff-only
```

and read its output. A Personal repo with no upstream (`git -C <repo root>/docs/personal rev-parse
@{u}` fails) is local-only by choice: skip the pull and say so once. If the pull fails (diverged history, uncommitted changes, no network), stop and tell
the athlete before reading the files; don't coach off a copy that may be stale.

Once per conversation: a skill handed off from another that already synced skips it.
