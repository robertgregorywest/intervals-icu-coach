---
name: setup-coaching
description: Set up coach mode on this machine — dependencies, API key, and the athlete's Personal repo (new athlete, new machine, or a check of an existing Install).
disable-model-invocation: true
---

# setup-coaching

Brings this clone to a working **Install**: dependencies installed, a valid Intervals.icu key in
`.env`, and the athlete's **Personal repo** checked out at `docs/personal/` (see `GLOSSARY.md`, and
ADR 0016 for why it is a separate repo). Every step is **idempotent**: look first, act only on
what is missing, so a half-finished setup resumes and a finished one becomes a health check.

Fix what cannot lose data. Anything that touches the athlete's files or git history is
**reported** with the command that would fix it, and left for the athlete to decide.

Run the steps in order; each ends when its check passes. A failed check stops the run with what to
do next.

## 1. Node

`node --version` reports 20 or later. Otherwise stop and point the athlete at
<https://nodejs.org> (or their version manager).

## 2. Dependencies

`node_modules/` exists. If not, run `npm ci` and say so.

## 3. API key

1. If `.env` is missing, copy `.env.example` to `.env`.
2. The key is a secret: the athlete types it, never the chat. If `INTERVALS_API_KEY` still holds
   the placeholder or is empty, ask them to set it in `.env` (Intervals.icu → Settings → API) and
   say when done. `INTERVALS_ATHLETE_ID=0` means the key's own athlete; leave it.
3. Done when `./bin/icu get_athlete` returns the athlete. Name them back for confirmation. A
   rejected key stops here, before any repo or remote exists.

## 4. Personal repo

Detect the starting state of `docs/personal/`:

| State                          | Path                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| Absent or empty                | Ask: "Do you already have a Personal repo?" — yes → **New machine**, no → **New athlete** |
| A folder with files, no `.git` | **Adopt**                                                                                 |
| A git repo                     | **Check**                                                                                 |

### New athlete

1. `git init -b main docs/personal`.
2. Write the first commit's two files and commit them (`init: Personal repo`):
   - `.gitignore` with `.DS_Store`.
   - `README.md`: a few lines saying this is the athlete's Personal repo for
     intervals-icu-coach, checked out at `docs/personal/` of their clone, holding Steering,
     Season, Coaching log and records — written by the coaching skills.
3. **Remote** — offer, in order:
   - `gh auth status` succeeds → offer `gh repo create <name> --private --source docs/personal --push`
     (suggest `intervals-icu-personal`; the athlete picks the name).
   - Otherwise ask for the URL of an empty private repo they created, then
     `git -C docs/personal remote add origin <url>` and `git -C docs/personal push -u origin main`.
   - Or **local-only**, as an explicit choice: say that their other machines cannot share it and
     the coaching skills will skip the pull before reading it.
4. Create no `season.md` or `steering.md`: `/coaching-session` writes the Season with the athlete
   on its first run, and an absent Steering is a valid empty one.

Done when `docs/personal` has its first commit and, unless local-only, an upstream it has pushed to.

### New machine

1. Find the URL: when `gh auth status` succeeds, list candidates with
   `gh repo list --visibility private --limit 200 --json nameWithOwner,url` filtered to names
   containing `personal` or `intervals`, and offer them; otherwise ask.
2. If `docs/personal/` exists but is empty, remove the empty directory. Then
   `git clone <url> docs/personal`.

Done when `git -C docs/personal log -1` shows their history and `steering.md` / `season.md` are
present if their repo has them.

### Adopt

The athlete's files are already here, unversioned. Never move, overwrite or delete them.

1. Show what is there (`ls -A docs/personal`), then `git init -b main docs/personal`.
2. Add the `.gitignore` and `README.md` from **New athlete** step 2 when absent; commit everything
   (`init: Personal repo`).
3. Set up the remote as in **New athlete** step 3.

### Check

Report each finding with its fix; run nothing that changes their files or history.

- **Upstream**: `git -C docs/personal rev-parse --abbrev-ref @{u}`. None → report local-only, and
  offer the remote options from **New athlete** step 3.
- **Working tree**: `git -C docs/personal status --porcelain` non-empty → list the files; the
  athlete commits or discards them.
- **Sync**: with an upstream, `git -C docs/personal pull --ff-only`. A failure (diverged, no
  network) → report its output.

## 5. Public clone

`git fetch origin` then compare `HEAD` with `origin/main`. When behind and `git status --porcelain`
is empty, offer `git pull --ff-only`; with local changes, report them and leave the pull to the
athlete.

## 6. Workout library (optional)

`./bin/icu get_coaching_context` supplies the anchors; take MAP and FTP only from it, never as
numbers the athlete types in. A null `athlete.ftp` → skip the step, and say setting FTP in
Intervals.icu unlocks it. A null `map` (no MAP ramp test in 90 days) → sync with FTP alone: the
MAP-based templates are skipped, and say their first MAP ramp test adds them.

When offered: `./bin/icu describe sync_workout_library` for its arguments, run it with
`dryRun: true`, show what it would create and update in their Intervals.icu library, and run it
for real only on a yes. On the **Check** path, skip this step unless asked.

## 7. Hand-off

Summarise what was set up, fixed, and left for the athlete. Then:

- The `coaching-philosophy` skill is the shared base every Install reads; their Steering
  overrides it where they differ, and setup never edits it.
- Next: `/coaching-session`. With no `season.md` yet, it writes the Season with them first.
