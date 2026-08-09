# Video Cartography — Release Validation

This document states the final proofs for version 9.2.0. A green test that
preserves obsolete behavior is a defect; authority flows from `CLOCKWORK.md`,
`LEXICON.md`, and the operator grammar into implementation and tests.

## Reproducible gate

Use Node.js 20 or newer from a clean checkout:

```bash
npm ci
npm run verify
```

`verify` must finish without console errors, unhandled rejections, stale suite
references, skipped required browser proofs, or a dirty generated dependency
state.

## Semantic acceptance

### Source and Session

- Source Time is the only durable temporal coordinate.
- Range, Current Neighborhood, Active Span, Pins, Sections, Context, and
  Panorama Frames remain source-contiguous.
- Current is committed; Cursor is observed; Candidate is provisional.
- One gesture creates at most one semantic checkpoint.
- Every operator mutates only its declared dimensions.
- Source replacement clears all source-scoped state and makes stale callbacks
  inert.

Proof basis: `tests.mjs`, `core-regression-tests.mjs`,
`semantic-boundary-tests.mjs`, `semantic-composition-tests.mjs`,
`state-integrity-tests.mjs`, `source-boundary-smoke.mjs`.

### Operator Matrix and routes

The DOM, CSS, keyboard, preview, docs, and frozen fixture must agree exactly:

```text
Q  Refine Backward    W  Reopen          E  Refine Forward
A  Step Backward      S  Switch End      D  Step Forward
R  Release            T  Retain          F  Focus / Unfocus
```

- Rows and columns are equal within browser-layout tolerance.
- Plain `T` retains Current as a Pin even when an Active Span exists.
- Shifted `T` retains a positive Active Span as a Section.
- Duplicate retention selects the exact object without new state or history.
- Keyboard, matrix button, Guide, Timeline, and direct-manipulation routes
  converge on one consequence.
- Matrix Shift, physical Shift, Extend Span, and Carry retain separate ownership.

Proof basis: `operator-grammar-tests.mjs`, `operator-coherence-tests.mjs`,
`route-correspondence-tests.mjs`, `interaction-smoke.mjs`,
`guide-composition-smoke.mjs`.

### Effective Projection and Weighting

- Every Section Weighting is positive and every overlap composes
  multiplicatively.
- Source↔Timeline conversion closes across every composed segment.
- Focus changes the viewport, never the mapping law.
- Geometry, Weight Gradient, Source-Time Grid, hit testing, drag conversion,
  Step, Refine, Reach, spatial readouts, and Textured Playback consume the same
  Effective Projection.
- Complete-map Relax Weights produces identity geometry, an evenly spaced
  Source-Time Grid, and no colored Weight Gradient while retained wires and
  Weightings stay exact.
- Section-scoped relaxation removes only that contribution; Restore Weights is
  exact and creates no history.
- Fixed Playback ignores Weight; Textured Playback reads Effective Weight.

Proof basis: `timeline-projection-tests.mjs`,
`section-topography-tests.mjs`, `weighting-invariance-tests.mjs`,
`focus-viewport-tests.mjs`, `section-weighting-smoke.mjs`,
`timeline-render-smoke.mjs`.

### Guide

- New Guides begin with `Group 1`; existing labels, including saved `Map`, are
  preserved.
- Every Section belongs to exactly one Group.
- Show on Timeline and Use Weights remain independent.
- At most one Group is shown; showing none is valid.
- Pin identity, coincidence, Link, and Unlink remain distinct.
- Timeline and Guide dragging use the same Pin/Section movement kernels.
- Invalid exact edits are refused without partial mutation.
- Recovery quarantines damaged higher-priority evidence and never overwrites it
  when preservation fails.

Proof basis: `group-tests.mjs`, `guide-session-completion-tests.mjs`,
`group-coherence-tests.mjs`, `nudge-tests.mjs`,
`guide-recovery-smoke.mjs`, `guide-composition-smoke.mjs`.

### Playback, Context, and Panorama

- Plain Space is fixed `1×` Panorama Playback.
- Fixed Shift Playback remains Center-only, including a `1×` wish.
- Textured Playback requests a rate from Effective Weight and retains Panorama
  only with a complete symmetric side-rate triplet.
- An unsupported triplet falls back to Center-only without ending Playback;
  Panorama returns when compatibility returns.
- Requested and actual rates remain distinct; adapter events own actual rate.
- Retry and proper-Range wrap preserve active observation and rate policy.
- Context derives one independently clipped Window and changes no semantic state.
- Panorama Frame and Cycle remain separate; Freeze/Stretch preserve the attained
  relation and do not change Session state.
- New-user defaults are `0.25–2.5 s` and `0.75× | 1× | 1.25×`; wider settings
  and saved values remain valid.
- Native YouTube controls remain pointer- and keyboard-accessible.

Proof basis: `transport-tests.mjs`, `youtube-tests.mjs`,
`transport-coherence-smoke.mjs`, `context-smoke.mjs`, all
`panorama-*-tests.mjs`, `panorama-render-smoke.mjs`.

### Traversal, Ghost, and Ripple

- Traversal Trace is append-only chronology.
- Every accepted Current-changing route records one appropriate occurrence;
  observation and world-only edits record none.
- Ghost freezes `past LIFO ← Current → future LIFO` for one held gesture.
- Ghost scan and cancellation change no semantic state, history, Trace, or
  prospect identity.
- Historical settlement appends ordinary Anchor-to-Candidate movement and the
  new occurrence becomes the next pivot.
- Future settlement reruns canonical Go, consumes the exact identity only after
  success, and becomes newest past.
- Ripple uses Effective Projection, ordinary Context, Cursor, and Panorama.
- Ripple has no dedicated Timeline marker or transport.
- Prospects publish only on successful Context completion. Cancel, retarget,
  takeover, and source replacement publish nothing.
- Completed prospects are source-scoped, newest-first, exact-identity objects;
  Focus filters without deleting them.

Canonical sequence:

```text
Trace A → B → C, Current C
Ripple 1 completes Start1/End1
Ripple 2 completes Start2/End2
future order: End2, Start2, End1, Start1
Ghost backward settles B
Trace becomes A → B → C → B
next backward read: C, B, A
```

Proof basis: `traversal-trace-tests.mjs`,
`traversal-prospects-tests.mjs`, `ripple-random-tests.mjs`,
`ghost-tests.mjs`, `ghost-smoke.mjs`, `ripple-smoke.mjs`,
`ripple-render-smoke.mjs`, `cross-interaction-stress.mjs`.

### UI, accessibility, and language

- Every visible term agrees with `LEXICON.md`.
- Every button’s label, tooltip, availability, accessible name, and status match
  its actual consequence.
- Valid actions are not hidden by stale selection or focus state.
- Fine and coarse hit regions correspond to what is drawn.
- Reader hotkeys resume after iframe interaction without a Timeline click.
- Dense Guide structure remains locally scrollable and does not push Panorama,
  Operators, or Timeline off the application surface.
- Reduced motion preserves meaning without requiring animation.

Proof basis: `lexicon-audit.mjs`, `project-audit.mjs`,
`browser-smoke.mjs`, `interaction-smoke.mjs`, `timeline-render-smoke.mjs`,
`panorama-render-smoke.mjs`, `metadata-smoke.mjs`.

## Ripple takeover basis

Each takeover begins with an incomplete Ripple and then invokes one ordinary
owner: Step, Refine, Go, Nudge, Current drag, Playback, Focus, Retain, or source
replacement. For every route:

- the new owner gains control;
- Current changes only if that owner normally changes it;
- no unpublished Ripple endpoints enter `traversalProspects`;
- no stale Context completion can publish later;
- no second history or Trace consequence appears.

The stress basis is intentionally bounded: it proves the ownership distinction
without multiplying redundant permutations.

## Final-use journeys

Run these against the exact release commit at a 1440p-class viewport and once at
the narrow responsive breakpoint. Use real native Center controls during the
playback journey.

1. **Navigation:** Refine → Step → reverse → Switch End → Reopen → Release →
   Retain → Focus. Confirm one contiguous residue and predictable previews.
2. **Guide:** Retain → Groups → Weighting → Pin drag → Section drag → Link →
   Unlink → delete → Undo. Confirm shared identity and exact recovery.
3. **Topography:** overlapping Groups with independent Show on Timeline and Use
   Weights → Relax/Restore Weights for one Section → Relax/Restore all Weights → Focus. Confirm one map.
4. **Observation:** Playback → Freeze → Stretch → Context → Fixed Shift →
   Textured supported/unsupported triplets. Confirm policy continuity and native
   control access.
5. **Ripple/Ghost:** complete several Ripples, cancel and retarget incomplete
   ones, scan history/futures with reversals, cancel, settle history, settle one
   future, then replace source. Confirm the canonical stream and clean boundary.

Record any defect as evidence about an owner or relation. Correct only the
demonstrated consequence, then rerun the complete clean gate.
