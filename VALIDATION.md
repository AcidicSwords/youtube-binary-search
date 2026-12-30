# Video Cartography — Release Validation

This document states the final proofs for version 9.4.1. A green test that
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
- With an empty Guide on a wide screen, loading a source opens Operators.
  Retain a Pin. The matrix stays put. Reload with the saved Pin in a fresh
  page and check that Guide opens. Explicit rail choices take precedence.
- Hover Refine and hold Shift. Compare the two departures at the same
  midpoint. Focus Reopen and check that the proposed ticks survive a poll.
  Focus Switch End and check the opposite Address and restored scale.
  Leaving restores the last status. Errors remain visible. No media commands
  or history entries result from preview alone.
- Plain `T` retains Current as a Pin even when an Active Span exists.
- Shifted `T` retains a positive Active Span as a Section.
- Duplicate retention selects the exact object without new state or history.
- Keyboard, matrix button, Guide, Timeline, and direct-manipulation routes
  converge on one consequence.
- Matrix Shift, physical Shift, Extend Span, and Carry retain separate ownership.
- Press Escape mid-Step, between taps and while holding a Guide increment.
  Leave the key or pointer down. Verify no further motion or delayed
  Context, then release and Undo the movement once.
- Arming the matrix changes five keycaps. Press plain `D` while the button
  reads `⇧D` Next Pin. It still Steps and leaves the latch armed.
- Reversing a held Step by rolling to the opposite key settles once on release.
  Reverse during the 240 ms tap window. Compare the pending extent with the
  final Active Span and confirm one Undo restores the origin.
- An edited Active Span and a previously acquired Section keep independent
  roles for Focus and Relax Weights.

Proof basis: `operator-grammar-tests.mjs`, `operator-coherence-tests.mjs`,
`route-correspondence-tests.mjs`, `interaction-smoke.mjs`,
`guide-composition-smoke.mjs`.

### Effective Projection and Weighting

- Every Section Weighting is positive and every overlap composes
  multiplicatively.
- Source↔Timeline conversion closes across every composed segment.
- A short overlap or gap keeps its own contribution, even below 0.04 s.
- Step and Refine test the inverted source displacement against 0.04 s.
- Focus installs Range and fits it to the viewport. The mapping law is unchanged.
- Geometry, Weight Gradient, Source-Time Grid, hit testing, drag conversion,
  Step, Refine, Reach, spatial readouts, and Textured Playback consume the same
  Effective Projection.
- Complete-map Relax Weights produces identity geometry, an evenly spaced
  Source-Time Grid, and no colored Weight Gradient while retained wires and
  Weightings stay exact.
- Section-scoped relaxation removes only that contribution; Restore Weights is
  exact and creates no history.
- Fixed Playback ignores Weight; Textured Playback reads Effective Weight.
- Check a hidden `2×` contribution across a visible `0.75×` interval.
  Reading Current must explain `1.5×`, with expansion throughout. Relax
  and Restore without shifting the track or changing the saved Guide.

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
- Reveal a Section’s End, inspect its Pin, follow the Start of a hidden
  Section and return. Check Current, Range, Active Span, Focus, Timeline
  Selection, visibility, playback and Undo. Keyboard focus follows the row.
- Unlink, choose Link in the Pin editor and cancel. Confirm a valid target
  at a different Address. One Undo must restore the separate identities,
  both Addresses and the original working passage.
- Unlink B’s Start at A’s End. With A selected, move B and verify that
  A’s working end holds. Traverse the tied stop from both sides and
  explicitly acquire one Pin before nudging.
- Timeline and Guide dragging use the same Pin/Section movement kernels.
- Invalid exact edits are refused without partial mutation.
- Recovery quarantines damaged higher-priority evidence and never overwrites it
  when preservation fails.
- Reload while a Pin Nudge or carried Step awaits settlement. The edit
  must reach storage or the unsaved-work warning before leaving the page.
- Removing the original Group survives movement, Undo and Redo, and recovery.
- Import validates the video and complete Guide before replacement. Previous
  versions and concurrent edits remain recoverable from Files.

Proof basis: `group-tests.mjs`, `guide-session-completion-tests.mjs`,
`group-coherence-tests.mjs`, `nudge-tests.mjs`,
`guide-recovery-smoke.mjs`, `guide-transfer-smoke.mjs`,
`guide-composition-smoke.mjs`.

### Playback, Context, and Panorama

- Retrying a failed API connection preserves the latest load request.
- Plain Space and the centered Play control start the same `1×` Panorama.
  The control clears the picture during Playback.
- Fixed Shift Playback remains Center-only, including a `1×` wish.
- Textured Playback requests a rate from Effective Weight and retains Panorama
  only with a complete symmetric side-rate triplet.
- An unsupported triplet falls back to Center-only without ending Playback;
  Panorama returns when compatibility returns.
- Requested and actual rates remain distinct; adapter events own actual rate.
- Retry and proper-Range wrap preserve active observation and rate policy.
  The first watched passage begins at the actual departure. Later laps
  begin at Range Start. Request Pause just before Range End and delay
  confirmation past the final playing sample. Playback settles once at
  Range End without a seek or a new Play.
- Watch 0–2 s, scrub to 72 s while playing, and stop at 74 s. With a 10 s
  Step, Ghost goes back to 72, 2 and 0. Playback settles once.
- A paused native seek followed immediately by Play or an operator has one
  ordered settlement. The next command reads the displayed Address.
- Waiting at a preceding keyframe creates no Native Go. An early Pause
  cancels a late Play. A delayed wrap never recounts the preceding lap.
  Play, Go and Play again. Duplicating the first Pause callback must leave
  the second pass running. A later native Pause must still settle it once.
- A late Play while paused leaves a held Ghost provisional. A native start
  can be confirmed after its event. A lost notification during a requested
  Play, Pause, cancellation or Ripple still permits confirmation from a
  matching clock. Delayed End and Buffering notifications
  can neither repeat a crossing nor suppress the next one.
- Fresh preferences and a legacy zero start with Automatic Context off and
  5 s available to Ripple. A saved positive duration keeps automatic
  observation on unless explicitly switched off. Change Duration while off
  and reload. Check that both the duration and Off survive.
- Start a Ripple while off. Toggle Automatic Context twice. Check that the
  same observation continues and that operator framing returns at settlement.
- Context derives one independently clipped Window and changes no semantic state.
  A missed entry stops after one retry. Only reaching End after entry
  can complete Ripple.
- Panorama Frame and Cycle remain separate; Freeze/Stretch preserve the attained
  relation and do not change Session state.
- New-user defaults are `0.25–2.5 s` and `0.75× | 1× | 1.25×`; wider settings
  and saved values remain valid.
- At a change of rate or bounds, the elapsed leg uses its previous speed
  and bounds. A blocked or stale side cannot own Step or delay Center indefinitely.
- If a paused Frame already shows the two Inner Offsets, start both sides
  without another seek. Require placement for a 20 ms difference, an
  unconfirmed source, a cue or an outstanding move to a different Address.
- Defer all three clocks by one Nudge. Each requested time must be marked
  pending. A fresh press on a stale picture cannot start a Step. A side
  parked on the wrong keyframe gets one retry for that reading.
- Confirm that one normal poll uses the same Center sample for both offsets,
  Cursor and Retain. A fresh activation rechecks the available pictures.
- Interrupt a side twice, the second time during correction. Leave its
  rate alone during the second wait. Turn, Freeze or resume while it
  waits. Restore its Step only with a fresh picture on the correct side.
- Compare a Window straddling a `4×` boundary at equal Source-Time offsets.
  Relax and Restore change the width ratio from 4 to 1 and back. Freeze
  controls Retain eligibility. Losing an edge cancels eligibility.
- Retain a frozen Window from the readout and from the Guide. Each saves
  the pictured pair without a media command. Undo Playback keeps the
  Section. Undo Retain removes it. A duplicate creates no checkpoint.
- Center a 0.49 s Focus with Inner Offset 0.25 s. Both sides park and
  still offer Step. Freeze becomes available as soon as one has room.
- Native YouTube controls remain pointer- and keyboard-accessible.

Proof basis: `transport-tests.mjs`, `youtube-tests.mjs`,
`transport-coherence-smoke.mjs`, `step-gesture-smoke.mjs`, `context-smoke.mjs`, all
`panorama-*-tests.mjs`, `panorama-render-smoke.mjs`.

### Traversal, Ghost, and Ripple

- Traversal Trace is append-only chronology.
- Every accepted Current-changing route records one appropriate occurrence;
  observation and world-only edits record none.
- Ghost freezes `past LIFO ← Current → future LIFO` for one held gesture.
  Hold `G`, move with Left and Right, then reverse with the wheel. Check that
  each press reads one occurrence. Escape restores the Anchor. Releasing
  `G` over a different Candidate accepts one movement.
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
  Click Lead, then press `Space` to observe. Tab to Lead and press `Space`
  to Step. The two routes differ only in who holds keyboard focus.
- Hover Lead during Freeze and press `X` twice. The preview must track the
  right edge of the Window on both maps. If Lead buffers, its prediction
  disappears. An informative Refine picture offers no Step. Switch focus
  directly from Lead to Tail. Its marker must arrive on the first paint.
- Hold a pointer over bare ground. Relax, Restore, Focus and Unfocus.
  The ruler must name the new Address under the same pixel. Click before
  the grid settles. Check the arrival against that reading.
- Drag a Range handle across Current. Cancel and verify the opening
  picture. Repeat and release beyond the last move. Confirm one Undo
  restores the opening Range and the next Timeline click works.
- With an overlap pushing a wire's source midpoint to 20% of its width,
  drag the dot, undo, then drag the nearby end. The first drag translates
  the Section. The second moves the shared endpoint alone.
- Turn Shift-wheel twice at a wire end. Even when the first turn reveals
  bare ground, the second moves the same Pin. One Undo restores both ends.
  Nudge a Pin past another Pin in Guide and repeat the key. The row changes
  position and the next increment still reaches the original Pin.
- Tab to a Pin and use `X` to bring it into a cluster. Press Space, then
  use `X` again. Current must have reached that Pin and focus must follow it.
  Carry a Pin to a second one in a cluster. If both now share a time and the
  cluster changed position, its menu must still focus the one just chosen.
- With keyboard focus on a short Section, restore a Weight that moves that
  wire to a deeper lane. Its grip stays visible inside the scrolling band.
- Offer Chapters, focus a Chapter row and hover a second row. Check
  the preview against the weighted map and confirm that leaving the second
  restores the first. Replace the offer with invalid text and verify the
  original list and marks survive. Retain a Chapter twice from the keyboard
  and confirm the same saved row receives focus.
- Dense Guide structure remains locally scrollable and does not push Panorama,
  Operators, or Timeline off the application surface.
- Reduced motion preserves meaning without requiring animation.
- When the track scrolls away, check that the compact marks follow the
  projected positions while the deck remains reachable.

Proof basis: `lexicon-audit.mjs`, `project-audit.mjs`,
`browser-smoke.mjs`, `interaction-smoke.mjs`, `timeline-render-smoke.mjs`,
`panorama-render-smoke.mjs`, `map-reading-smoke.mjs`, `metadata-smoke.mjs`.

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
