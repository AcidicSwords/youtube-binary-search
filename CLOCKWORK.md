# Video Cartography Clockwork

This is the compact authority for how state crosses module boundaries. Every
relation has one owner, one consequence, and explicit protected dimensions.
`LEXICON.md` owns names; `SPEC.md` and `IMPLEMENTATION.md` expand the laws here.

## Governing relation

Preserve consequencefully different state; compress consequence-equivalent
machinery; route equivalent interactions through one relation; and expose
across module boundaries every distinction required by downstream composition.

Source Time is authoritative. The Session describes one reader in Source Time;
the Guide retains named structure in it; Effective Projection maps it into
positive, invertible Timeline Space; operators transform exactly one declared
relation; transports observe without silently rewriting semantics; Panorama
presents that observation. Multiple routes to one consequence converge before
mutation.

## Session commitment

- **Owner** `session.js`
- **Inputs** canonical operator intent, current Session, Range
- **Relation** validate, checkpoint once, apply one semantic transaction
- **Outputs** committed Current, Current Neighborhood, Active Span, selections
- **Allowed mutations** only the dimensions named by the invoked operator
- **Protected non-effects** media state, preferences, Guide unless retention is
  explicit, projection inputs unless Weighting is edited
- **Proofs** `tests.mjs`, `semantic-boundary-tests.mjs`, `state-integrity-tests.mjs`

## Guide retention

- **Owner** `guide.js`; transaction boundary in `session.js`
- **Inputs** explicit Retain Pin or Retain Section, existing canonical identity
- **Relation** reuse exact Pins and duplicates; otherwise create retained state
- **Outputs** Group, Pin, or Section identity and synchronized selections
- **Allowed mutations** Guide and the corresponding retained selection
- **Protected non-effects** Current, Range, Active Span, projection geometry
  except when a Section Weighting or Group Use Weights state changes
- **Proofs** `group-tests.mjs`, `guide-session-completion-tests.mjs`,
  `guide-composition-smoke.mjs`

Group presentation and participation are independent: **Show on Timeline**
selects at most one drawn Group, while any number of Groups may **Use Weights**.

An Address alone can settle movement. Only identity settles which Pin to edit.
A shared Pin owns every incident end. Two unlinked Pins at the same Address
remain one traversal stop and separate edit targets.

## Effective Projection

- **Owner** `timeline-projection.js`
- **Inputs** Range, Group Use Weights state, Section Weightings, transient Weight
  relaxation
- **Relation** compile one positive, invertible Source-Time↔Timeline-Space map
- **Outputs** segments with their Effective Weight and contributor IDs, forward and inverse transforms
- **Allowed mutations** none; the projection is derived and immutable
- **Protected non-effects** stored Weightings, Guide identity, Current, history
- **Consumers** geometry, Weight Gradient, Source-Time Grid, hit testing, drag
  conversion, Step, Refine, adaptive Reach, spatial readouts, Textured Playback
- **Proofs** `timeline-projection-tests.mjs`, `weighting-invariance-tests.mjs`,
  `section-weighting-smoke.mjs`, `map-reading-smoke.mjs`

## Step and Refine

- **Owner** `session.js`; projection supplied by `app.js`
- **Inputs** Current Neighborhood, direction, Effective Projection; Step also
  reads Step Distance
- **Relation** Refine chooses a projected midpoint; Step advances a projected
  distance. Refine keeps the departure until it reaches or crosses it. Step
  edits the arrival about that departure. Shift selects Local Refine or
  retained-Pin Step traversal. The matrix latch affects buttons only.
- **Outputs** Current, Current Neighborhood, Active Span. During Step the
  pending span shows what stopping would keep. Taps can join the same gesture
  for 240 ms after release.
- **Allowed mutations** those three Session dimensions and one history entry
- **Protected non-effects** Range, Guide structure, Weighting, preferences
- **Proofs** `operator-coherence-tests.mjs`, `semantic-composition-tests.mjs`,
  `step-gesture-tests.mjs`

## Direct manipulation and Nudge

- **Owner** gesture orchestration in `app.js`; canonical mutation in `session.js`
  or `guide.js`
- **Inputs** pointer/keyboard displacement, one acquired object, projection when
  the gesture is spatial
- **Relation** preview freely, then resolve once to the same exact operation used
  by buttons and keys
- **Outputs** Current, Range boundary, Pin, Section endpoint, or whole Section
  displacement. The held map and Frame read the same candidate. Release
  accepts the last displacement once. Cancel restores the opening pictures.
- **Allowed mutations** only the acquired object and linked canonical relations
- **Protected non-effects** unrelated Guide objects, playback policy, Weighting
- **Proofs** `nudge-tests.mjs`, `interaction-smoke.mjs`,
  `transaction-integrity-smoke.mjs`, `timeline-render-smoke.mjs`,
  `transport-coherence-smoke.mjs`

## Focus

- **Owner** `session.js`; viewport derivation in `timeline-projection.js`
- **Inputs** acquired Timeline Section or positive Active Span, Range, Current,
  Effective Projection
- **Relation** save the previous Range, install the extent as Range and viewport,
  and reopen the Current Neighborhood within it. Keep Current when inside.
  Unfocus restores the saved Range and keeps Current within its bounds.
- **Outputs** Focus, Range, Current Neighborhood and the corresponding viewport
- **Allowed mutations** those dimensions, any Active Span falling outside the
  new Range, and one semantic-history entry
- **Protected non-effects** source duration and order, Guide, Weighting,
  Weight relaxation, prospect identity
- **Proofs** `focus-viewport-tests.mjs`, `system-coherence-tests.mjs`

## Carry

- **Owner** `session.js/carryRetainedThrough` composes Guide movement with
  navigation. `app.js` supplies the acquired operand and opening projection.
- **Inputs** acquired retained Pin or Section and the exact Timeline-Space
  displacement produced by a compatible navigation operation
- **Relation** translate the retained object through the same displacement,
  clipped by its structural and source bounds
- **Outputs** moved retained object plus the ordinary navigation result
- **Allowed mutations** acquired object and navigation-owned Session dimensions
- **Protected non-effects** unrelated Guide objects and operator laws.
  Shared Pins still determine every incident Section, including hidden ones.
- **Proofs** `guide-composition-smoke.mjs`, `map-reading-smoke.mjs`,
  `semantic-boundary-tests.mjs`, `cross-interaction-stress.mjs`

## Relax and Restore Weights

- **Owner** transient state in `app.js`; resolution in `timeline-projection.js`
- **Inputs** acquired Section or complete-map scope
- **Relation** omit the scoped Weighting contribution, or restore it, without
  editing retained data
- **Outputs** a newly compiled Effective Projection
- **Allowed mutations** transient weight-relaxation state only
- **Protected non-effects** Section Weightings, Guide, semantic history,
  playback transport identity
- **Proofs** `section-weighting-smoke.mjs`, `semantic-boundary-tests.mjs`

## Playback

- **Owner** `transport.js`; orchestration in `app.js`; actual rate in `youtube.js`
- **Inputs** ordinary/Shift invocation, Fixed or Textured setting, fixed wish,
  Effective Weight, offered and actual rates, complete symmetric Panorama rates
- **Relation** resolve observation policy and rate policy atomically. Fixed Shift
  is Center-only. Textured Shift reads Effective Weight and retains Panorama only
  when a complete symmetric side-rate triplet exists.
- **Outputs** one Playback transport. Sample Center before paint during
  visible playback. The rate policy, Panorama, Cursor and projected operator
  targets share that sample. A redraw between samples uses the same
  observation. Activation or a new seek can require a fresh sample.
- **Allowed mutations** transport and environmental player request
- **Protected non-effects** Current until observation settles, Active Span,
  Guide, Weighting, semantic history
- **Proofs** `transport-tests.mjs`, `transport-coherence-smoke.mjs`,
  `panorama-runtime-tests.mjs`

## Panorama

- **Owner** `panorama.js`; pure cycle in `panorama-geometry.js`
- **Inputs** Center observation, available symmetric rates, Inner/Outer Offsets,
  Side Rate Step, Range
- **Relation** both offsets open or close by the same Side Rate Step per
  second of running wall time. Resolve elapsed motion before a turn or change
  to the shared bounds. Freeze holds the offsets. Stretch resumes from them.
- **Outputs** Panorama Cycle, panes, and the Panorama Window between the
  two currently available Step destinations. Freeze makes it retainable.
- **Allowed mutations** Panorama runtime state. An explicit Retain from the
  frozen Window or Guide creates an ordinary Section with its own Undo checkpoint.
- **Protected non-effects** Current, Active Span, Weightings and Trace.
  Retain leaves the moving comparison and Playback transaction intact.
- **Proofs** `panorama-*-tests.mjs`, `panorama-render-smoke.mjs`, `transport-coherence-smoke.mjs`

## Context

- **Owner** `transport.js`; orchestration in `app.js`
- **Inputs** observation Address, Context Duration, Range
- **Relation** independently clip both Context Window boundaries and observe it.
  Automatic Context starts off. Ripple can request the same duration at any
  time without enabling automatic observation.
- **Outputs** Context transport, ordinary Cursor, Panorama Context Frame
- **Allowed mutations** transient observation state
- **Protected non-effects** Current, Active Span, Guide, history, Traversal Trace
- **Proofs** `context-smoke.mjs`, `transport-tests.mjs`

## Ghost

- **Owner** `app.js`; evidence in `traversal-trace.js`; prospects in
  `traversal-prospects.js`
- **Inputs** fixed Ghost Anchor, newest matching historical occurrence, frozen
  valid prospects, held `G` with Left/Right or wheel down/up
- **Relation** `past LIFO ← Current → future LIFO`. Each gesture freezes one
  stream and scans a provisional Candidate. Gestures never continue one
  another. Historical settlement appends the ordinary Anchor→Candidate movement,
  making that new occurrence the next pivot. Future settlement uses canonical Go
  and consumes the exact prospect only after success.
- **Outputs** scan preview, then one ordinary committed movement and Active Span
- **Allowed mutations** preview state during scan; canonical Go/Trace/history at
  settlement; exact prospect consumption for a future
- **Protected non-effects** scanning and cancellation change no semantic state;
  Ghost restores no historical world
- **Proofs** `traversal-trace-tests.mjs`, `ghost-tests.mjs`, `ghost-smoke.mjs`,
  `ripple-random-tests.mjs`

## Ripple

- **Owner** identity and settlement in `app.js`; shared Context transport in
  `transport.js`; prospects in `traversal-prospects.js`
- **Inputs** bare-Timeline Shift-click Address, Context Duration, Range, source
  generation
- **Relation** invert with Effective Projection, retarget ordinary Context, and
  show its ordinary Cursor. Publish End then Start as newest-first prospects only
  after successful completion. Cancellation, retarget, takeover, or source
  replacement publishes nothing.
- **Outputs** transient observation identity and, on completion, two exact
  source-scoped prospects
- **Allowed mutations** Context/Cursor/Panorama observation, then prospect state
- **Protected non-effects** Current, Neighborhood, Active Span, Focus, Guide,
  Weightings, history, Traversal Trace; no Ripple-specific Timeline object
- **Proofs** `traversal-prospects-tests.mjs`, `ripple-random-tests.mjs`,
  `ripple-smoke.mjs`, `ripple-render-smoke.mjs`

## Source replacement

- **Owner** generation boundary in `app.js`; loaded identity in `youtube.js`
- **Inputs** one accepted new loaded-source generation
- **Relation** invalidate stale callbacks, settle observation owners, and clear
  every source-scoped semantic and transient object exactly once
- **Outputs** a clean Session/Guide/transport/Panorama/Trace/prospect generation
- **Allowed mutations** the complete declared source transition
- **Protected non-effects** no callback or player event from the old generation
  may mutate the new one
- **Proofs** `youtube-tests.mjs`, `source-boundary-smoke.mjs`,
  `state-integrity-tests.mjs`
