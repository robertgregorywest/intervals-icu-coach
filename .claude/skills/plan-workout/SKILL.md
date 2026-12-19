---
name: plan-workout
description: Plan, build and schedule a single cycling/running workout on Intervals.icu — decide the session, reuse a library workout when one fits, otherwise compose it. Use when the user asks to plan, build, or design a workout or intervals session. For a broader training conversation (load review, week/block planning, race readiness), suggest the athlete run /coaching-session.
---

# plan-workout

Decides the session for the day with the athlete and the context stack loaded, agrees it, and
writes it to the calendar — the same whether you arrived from a `coaching-session` or the athlete
asked you directly.

## Session-start moves

Sync `docs/personal/` before reading anything in it — follow `docs/agents/personal-sync.md` (from
the project root); skip it if a `coaching-session` in this conversation already synced.

Read `docs/agents/icu-cli.md` (from the project root) before your first CLI call — working
directory, piping, `describe`. You run at its **Build** tier — or **Build, replacing an event**
when the athlete has agreed in this conversation that the session replaces a planned one.

**Reuse, don't repeat.** If you arrived from a `coaching-session` (or already pulled them this turn), the `get_coaching_context` snapshot and the personal files (`steering.md`, `season.md`) are already in context — reuse them, don't re-fetch. `list_workout_library` is _not_ usually among them, so run it regardless. Invoked cold, do both calls in parallel:

1. **`get_coaching_context`** — today's snapshot: FTP, **MAP** and **`mapZones`** (the canonical coaching zones), load and the wellness trend. Pass `days` up to 30 when planning a longer block. Don't ask the athlete for FTP, MAP, zones, or current fitness — read them. If `map` is null, follow `mapWarning` — ask the athlete for a current MAP estimate before prescribing %MAP-anchored work.
2. **`list_workout_library`** — surfaces the workouts the athlete has curated. Each carries a **`purpose`** saying what it is _for_ — select on that, not on the name. `hasTemplate: true` means `sync_workout_library` maintains it, so its watts track the athlete's current tests. Reusing a library workout is almost always preferable to composing fresh.

The athlete's coaching philosophy is the tracked **`coaching-philosophy` skill** — read `.claude/skills/coaching-philosophy/SKILL.md` for pillars, intensity anchor, execution rules, biases, and "never" rules (drill into its topic subfiles as needed) unless it's already in context. Personal overrides live in **`docs/personal/steering.md`** (they **win on conflict** — apply them and say so) and the current season in **`docs/personal/season.md`**. The philosophy skill ships with the repo. A missing `season.md` means a first season: send the athlete to `/coaching-session` to write it before planning. A missing `steering.md` is an empty Steering — nothing overrides the philosophy.

## Decision tree

```
User asks for a workout
    │
    ▼
get_coaching_context  +  list_workout_library     (parallel)
    │
    ▼
Does a library workout fit the intent?            → library-vs-compose.md
    │
    ├── Yes → schedule that item
    │
    └── No  → compose fresh. Ask: should it be saved to the library?
    │
    ▼
Replacing a planned event? (agree it with the athlete, note its id)
    │
    ▼
Agreed?  →  write it  →  confirm from the tool's response
```

**Agree before writing.** When the athlete's request already names the session and the date
("put the openers in for Saturday"), that is the agreement — write it. When you chose the
session, or changed the one they named beyond what they asked, show it first — the library item,
or the composed steps with their watts and the session's length — and write on their yes.

## Building it

Read only the files the session needs (this skill's folder):

- [power-conversion.md](power-conversion.md) — reason in %MAP/%FTP, emit absolute watts at the
  API boundary.
- [session-patterns.md](session-patterns.md) — structure norms by session type (Z2, threshold,
  VO2, sweet spot, recovery, race-prep).
- [syntax-cheatsheet.md](syntax-cheatsheet.md) — the workout-text syntax Intervals.icu expects,
  what a step label's first word declares, and when a step carries a cadence.
- [vo2-preloaded-shorts.md](vo2-preloaded-shorts.md) as the session calls for.

**Label every work step from the vocabulary** in `syntax-cheatsheet.md` — its first word is what
declares the step as the session's intent, and a work step labelled outside the vocabulary is
invisible to the execution review. `create_workout` warns when a step prescribed at or above 88% FTP
carries no work word; if that warning comes back on a step that was meant to be judged, relabel and
write again.

**Lighten within the intent** when `get_coaching_context` flags readiness (fatigue, soreness, poor
sleep): fewer reps or a lower band, the same session type.

**Writing it.**

- **Library item** — `schedule_library_workout`, which copies its description verbatim.
- **Composed** — `create_workout`.
- **Replacing an agreed event** — write onto that id with `update_event --yes`: `steps` for a
  composed session, or the library item's `description` from `get_workout_library_item`.
- **Saving to the library** — write `templates/workouts/<seedId>.md`, then run
  `sync_workout_library`.

Confirm what was written from the tool's response, not from the draft.

## Constraints

- **Never** invent FTP/MAP — always derive from `get_coaching_context`.
- **Defer** to library workouts when the intent matches. Calibration drift between library and ad-hoc is real.
- **Respect** the `coaching-philosophy` skill and the personal `docs/personal/` docs: bias, execution rules, "never" rules, weekly volume caps. `docs/personal/steering.md` overrides the philosophy on conflict.
