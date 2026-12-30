---
name: plan-strength-training
description: Plan, schedule or review a gym / strength session on Intervals.icu, and reason about how strength supports the bike. Use when the user asks for a gym / lifting / S&C session, mentions squats/deadlifts/step-ups/jumps, asks how many gym sessions to run, or how strength transfers to the standing start or the pursuit.
---

# plan-strength-training

Turns a **brief** into exercise lines, agrees them with the athlete and schedules them as a
`WeightTraining` event. The "why" of strength is the `coaching-philosophy` skill's
[strength pillar](../coaching-philosophy/strength.md).

## 1. Take the brief

Usually a `coaching-session` hands over with the week already laid out. Its brief is settled: the
**day**, **force or power**, the **phase**, the hard rides around it, any readiness cut, and the last
logged top set. The context snapshot and personal files are in this conversation too; reuse them.

Fill a gap from what is already loaded, then from `season.md` (block, frequency, strength targets)
and `steering.md` (overrides win). An exercise named in the brief is a request to honour; the rest of
the session is still yours to build in step 3.

**Asked directly, with no day agreed?** Then the context isn't loaded either: sync `docs/personal/`
(`docs/agents/personal-sync.md`), read `season.md` and `steering.md`, call `get_coaching_context`, and
place the session by the execution rules in `.claude/skills/coaching-philosophy/SKILL.md` before
going on.

Done when day, force or power, and phase are each stated.

## 2. Load the menu and the history

Every time, before drafting:

- Read [sessions.md](sessions.md) (the slots for each phase) and [exercises.md](exercises.md) (what
  can fill them, with cues).
- Read `docs/agents/icu-cli.md` if this conversation hasn't, then `get_events` from the start of the
  current block and list each `WeightTraining` event's exercises. You run at its **Build** tier, or
  **Build, replacing an event** when the athlete has agreed that the session replaces a planned one.

The history answers two questions: what load and reps the **main lift** builds on, and which
**rotation** the other slots are on. The draft itself comes from the slots, not from last week's text.

Done when you can name the main lift's last prescription and the exercise each slot last held.

## 3. Draft the session

Fill the phase's slots in order, top to bottom:

- **Fast before heavy, heavy before the rest.** Jumps open the session straight after the warm-up,
  while the nervous system is fresh; then the main lift, hinge, single-leg, trunk.
- **The main lift stays, the other slots rotate.** The main lift progresses by the season's plan.
  Every other slot changes exercise at each new block, and within a week the two sessions hold
  different exercises in the same slot.
- **Every exercise comes from [exercises.md](exercises.md).** Suggest one from outside it as a
  question to the athlete, before it goes in a draft.
- **Dose by RPE and bar speed**, with reps, sets and range from the phase
  ([periodization.md](periodization.md)). Write kg only where `steering.md` tracks a lift in kg.
- **Subtract for readiness or a key ride close by**: drop the last set of each lift, or a point of
  RPE. The bike is the priority.

Done when the lines run in slot order, every exercise is in the library, and each non-main slot
matches the current rotation.

## 4. Agree it, then write it

Show the athlete the exercise lines, with one line on what changed since the last session of this
type. A brief that says the session is "agreed" has agreed the day and intent; the lines still get
shown. Write once they say yes.

- `create_strength_workout` with name, date, description and an `externalId` such as
  `strength-2026-08-05`, so a re-plan upserts. To replace a planned event the athlete agreed to
  drop, use `update_event --yes` on its id instead.
- **Name** it with `Force` or `Power`, as [sessions.md](sessions.md) does: the forecast reads heavy or
  light from the name.
- **Description**: a short note first (timing, warm-up, the load reference), then one exercise per
  line as `Exercise sets×reps @ RPE (cue)`. Start lines with the exercise name; a leading `- ` turns
  a line into a workout step.

Done when the tool's response shows the session as agreed.

## Reasoning about strength

For a question rather than a session (transfer to the standing start, why jumps, how the dose moves
through the year), read [principles.md](principles.md) and [periodization.md](periodization.md), and
take the season's actual limiter and target from `season.md`.
