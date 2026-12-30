# Video Cartography — Canonical Implementation

This document describes the release behavior implemented by version 9.4.0. It
is a module and ownership map, not a history of earlier designs.

## Ownership

| Owner | Sole responsibility |
|---|---|
| `range-geometry.js` | Pure Range, Current Neighborhood, Refine, Step-neighborhood, and interval geometry |
| `session.js` | Canonical semantic model, operator transactions, endpoint frames, Undo/Redo, Focus, and Guide transactions |
| `guide.js` | Pin graph, Section and Group lifecycle, canonical Section Weightings, validation, migration, and Group-deletion planning |
| `guide-storage.js` | Per-video write serialization, revision checks and separate saved copies |
| `operator-grammar.js` | Frozen proof fixture for matrix identities, keys, areas, and shifted meanings |
| `timeline-projection.js` | One positive source-time ↔ Timeline-Space map compiled from the effective contributors |
| `transport.js` | Transient Context and Playback state, observation policy, requested-rate policy, and retry/wrap rebasing |
| `youtube.js` | YouTube player construction, actual media snapshots, actual-rate events, and adapter commands |
| `step-gesture.js` | Step press, repeat, release, and one-transaction gesture timing |
| `panorama-frame.js` | Pure Panorama Frame ownership, identity, direction, and transition descriptions |
| `panorama-geometry.js` | Pure Panorama offsets, cycling phases, bounds, and rate pairs |
| `panorama.js` | Tail/Lead players, placement, Panorama transitions, Cycle runtime, Freeze/Stretch, and stale-event rejection |
| `chapters.js` | Parsing offered chapter Addresses into transient candidate extents |
| `traversal-trace.js` | The append-only encounter ledger and frozen historical Ghost reads |
| `traversal-prospects.js` | Immutable transient Ripple prospect identity, newest-first availability, exact consumption, and clearing |
| `dom.js` | Compare properties and attributes before changing the DOM during repeated observations |
| `view.js` | DOM projection, timeline Weight Gradient and Source-Time Grid, Guide rows, operator labels, and accessible state |
| `app.js` | Composition, interaction acquisition, source generations, persistence, transient ownership, and adapter effects |

The pure semantic modules do not read the DOM or issue media commands. The
Panorama controller receives resolved source Addresses; it does not import Guide
topology or operator arithmetic. The YouTube adapter is the only module that
constructs `YT.Player`.

## Canonical model and transactions

Source time is the only stored temporal coordinate. A Session model contains
duration, Range, Current within a Current Neighborhood, the optional Active Span,
Focus, Step Distance, Guide, and the last semantic operator. Pins and Section
endpoints are source Addresses. Timeline coordinates, lanes, gradients, hover
state, open panels, and weight relaxation are never stored in the model.

A semantic mutation follows one route:

```text
snapshot the current model
→ apply one pure candidate mutation
→ reconcile Focus and Active-Span endpoint frames
→ validate Range and Guide invariants
→ append at most one history checkpoint
→ publish adapter effects from the accepted result
```

Session history is bounded to 100 entries. A new commit clears the Redo future.
Presentation-only consequences do not manufacture history: releasing only an
Timeline Selection and toggling weight relaxation are examples.

The Active Span is the contiguous residue left by excluding alternatives.
Its compact endpoint representation records bounds, orientation, active side,
and endpoint frames; no persistent Path or exclusion ledger exists. Refine,
Step, Switch End, direct manipulation, retained extents, and Playback all
resolve to that same representation. Reopen and Undo restore previously
excluded alternatives or prior state. Release clears the residue without
deleting retained topology.

Step commits its first movement immediately and amends that transaction for the
rest of the gesture. The pending gesture alone records `visitedMinimum` and
`visitedMaximum`. Settlement labels the transaction by net direction; if it
returns to its departure after visiting a positive extent, `Step Reversal`
retains that extent as the same contiguous Active Span. The envelope is
then discarded. Each accepted move calls `settleStepSequence()` to show
the surviving extent now. `DEFAULT_STEP_GESTURE_TIMING` supplies the 250 ms
hold delay, 100 ms repeat cadence and 240 ms tap settlement window.
`stopRepeatingMovement()` ends a held or pending Step or Nudge on Escape,
blur or hiding the document. Only a live gesture accepts its repeats.

## Operator routes

The physical, visible, and keyboard matrix is exactly:

```text
Q  Refine Backward    W  Reopen            E  Refine Forward
A  Step Backward      S  Switch End   D  Step Forward
R  Release            T  Retain               F  Focus / Unfocus
```

`Shift+Q/E` invokes Local Refine, `Shift+A/D` traverses to the previous or next
visible Pin stop, `T` retains Current as a Pin, and `Shift+T` retains a positive
Active Span as a Section. Button and key routes call the same functions.
Duplicate Retain selects the exact existing result rather than creating another.

The matrix and Guide each own an independent one-shot Shift latch. Physical
Shift is global and consumes neither latch. `consumeShiftLayer(owner)` clears
only the latch that supplied the modified action. The Matrix latch changes
button activation and the five affected keycaps. Direct letter and arrow
shortcuts read physical modifiers. Alt carries an acquired
retained object through compatible movement without changing the base operator.

`view.js` reads operator consequences from the same projected model as the
matrix. `refineActiveSpanRelation()` identifies the departure. Reopen uses
`getTargets()` on the proposed Neighborhood, and Switch End reads the restored
Endpoint Frame. Focus tests whether the selected Section matches the current
Active Span. Relax Weights needs only its acquired identity. The preview
shares the status line's space while leaving its text and live region intact.
Errors take precedence.

Release clears a semantic Active Span through Session and separately
clears the Timeline Selection. The semantic change is Undoable; a
selection-only release is not. Bare Timeline Go clears the acquired operand
before navigating. Guide Selection remains independent in both cases.

## One effective projection

`createTimelineProjection()` compiles one immutable map for a render or
operation:

```text
Groups with Use Weights enabled and their Sections
→ apply the current Weight-relaxation scope
→ discard neutral 1× contributors
→ split source time at effective Section boundaries
→ multiply covering positive factors per segment
→ integrate Effective Weight into Timeline Space
→ expose one forward/inverse mapping and effective contributors
```

Every canonical Section Weighting belongs to the `0.125×–4×` ladder and every
segment product is positive. Timeline Space is therefore continuous, strictly
increasing, and singly invertible. Overlaps compose by multiplication without
priority or stored hierarchy.

The ordinary path multiplies Weights directly. In a stack of hundreds of
Sections an intermediate product can exhaust the exponent range even if
the final product is neutral. Recompute that interval by summing base-two
logarithms before applying the numeric limits. Keep the resulting density
at least the smallest normal JavaScript number. Reserve seven bits of
headroom above the largest full-map distance for percentages. Beyond
these limits allocations saturate. Further changes can become
indistinguishable until Weights are relaxed. The stored values never change.

The projection exposes its effective `segments`, `weightContributors`, and
resolved `weightRelaxation`, together with source/timeline conversion,
distance, midpoint, Step target, Pin-stop ordering, projected extents, and
`segmentAtSource()` and `effectiveWeightAtSource()`. Step, Refine, adaptive Reach, hit testing, drag conversion,
spatial readouts, exact Source-Time Grid, Weight Gradient, and explicitly Textured Playback
all consume this same object. No consumer rereads raw Guide Weightings to decide
what counts.

For local motion, `displacement(from, to)` and `sourceAtOffset(from, delta)`
walk that same partition from a source origin. Subtracting two absolute
coordinates can lose an entire compressed passage to rounding. The view
converts between source Addresses and fractions using its own start as the
origin. Step, Refine, Carry and watched passages use the occupied Address.

Focus sets Range and reopens the Current Neighborhood. The viewport fits
that Range to the Timeline. It uses the same integral and inverse. Adaptive
Reach reads the resulting Range width. Fixed Reach keeps its map distance.

The application reuses a projection while Guide identity, duration, focused
extent and Weight relaxation are unchanged. A passing Cursor leaves the map,
Pin targets and Section lanes intact. `presentationModel()` supplies the
prospective Playback result or Ghost Candidate to the readouts and Frames.
Only settlement can promote it to accepted Session state.

### Relax and Restore Weights

The application owns one source-scoped transient value:

```js
null
{ kind: "all" }
{ kind: "section", sectionId }
```

`X` resolves its scope from the acquired Timeline Section, otherwise the whole
map. Repeating the same scope invokes Restore Weights; choosing another transfers
the one relaxation. The value is neither persisted nor recorded in history. It
self-clears when its target disappears and clears at the source boundary.
Active direct manipulation must finish or cancel first; pending Step and Nudge
settle before the map changes. Playback continues. The command itself issues no
player command, although Textured Playback may read the changed projection
on a later tick.

Because `view.js` draws Weight Gradient from `projection.segments`,
complete-map relaxation yields an even Source-Time Grid and no colored Weight
Gradient while stored Section wires and Guide Weighting values remain intact. A
Section-scoped relaxation removes only that contributor; overlapping
contributors remain.

## Guide graph, Groups, and exact editing

Sections reference two Pin identities and store one Section Weighting and one Group
identity. Shared Pins are the graph. Moving a Pin updates every referencing
Section. Moving a Section translates only its two endpoint Pins. Unlink clones
one Section endpoint at the same Address; Link later merges an independent
one-Section endpoint into a valid Pin target. No hidden relationship or return
target is stored.

Weighting changes are single Guide selector transactions. Weighting has no matrix
route and no press-and-hold gesture; every edit calls the one Session
`setGuideSectionWeighting()` transaction.

The spatial Link gesture uses the same Pin drag as ordinary movement. A target
within 16 pixels is only a candidate until the pointer remains on it for 450 ms;
release before arming performs movement only. Once armed, release calls the
canonical `linkGuidePins` transaction. The expanded Pin editor also offers
Link for a single owner. It filters targets through `canLinkPins` and Range
membership, including hidden Pins. The transaction moves exactly, joins on
identity and rebases the working Section in one disposable draft. A rejected
join discards the move. Undo restores the complete pre-edit state.

Groups form a flat Section partition. `shownGroupId` is nullable, so zero or
one Group may be shown on the Timeline; any number of Groups may independently
Use Weights. Hidden Groups that Use Weights still contribute to the map.
In product terms, **Show on Timeline** governs presentation and **Use Weights**
governs participation in Effective Projection.
The original Group initializes a Guide. Deletion, validation and recovery
require a nonempty partition. Removing the original Group leaves it absent
through further edits, Undo and Redo, and subsequent loads.
`groupDeletionPlan()` is the one authority for permission, reason, heir Group,
and moved Section identities; kernel mutation, confirmation, tooltip, status,
and tests consume that plan. A collision in the actual heir refuses deletion.

Guide is the exact editor. A typed Address is parsed as seconds or canonical
timecode and is rejected—not silently clamped—when malformed, outside Range, or
structurally impossible. Enter applies one canonical Pin or Section movement;
Escape restores the committed value. Guide increments, keyboard Nudge,
Shift-wheel, and direct-manipulation Nudge converge on the same transaction.
Spatial dragging remains on Timeline.

## Persistence and recovery

Guide persistence is keyed by video. Older records are migrated through the
Guide kernel. Valid current records round-trip without changing identity.
User preferences have a separate versioned key and include
Step Distance, Nudge, Context, Shift playback, Panorama settings, and pane
visibility. Temporal Topography bypass, open surfaces, selections, Chapters, and Panorama
runtime are transient.

`readPreferences()` restores `automaticContext` and `contextDuration`
independently. It infers the old switch from a positive saved duration only
when the boolean is absent. A fresh profile and an old zero both yield Off
and a 5 s duration for Ripple.

While `railMode` is `auto`, source initialization selects Guide on wide screens
if at least one Pin or Section exists, otherwise Operators. Later edits leave
that choice alone. Opening or closing a rail explicitly overrides the default.

Guide loading returns an explicit recovery result:

```js
{
  guide,
  sourcePrefix,
  exact,
  sanitized,
  discardedCount,
  unreadableHigherPriorityRecords,
  quarantineSucceeded,
  safeToRewriteCurrent
}
```

Candidates are inspected newest first. A complete current record bypasses
repair. A malformed envelope, unknown schema or incompatible video identity
allows an older candidate to be tried. Before repair or fallback can replace
the current record, the original bytes must survive in a separate quarantine
entry. A storage read or quarantine failure disables destructive persistence.

An unchanged Guide snapshot needs no write. A save captures the immutable
snapshot, its video key and the last exact stored string. A Web Lock for that
key serializes the revision check and write. Any mismatch sends this tab’s
edits to a separate Conflict copy. Browsers without Web Locks compare and
write synchronously, then read back. That fallback can detect a competing
write already visible at either check. It cannot guarantee atomicity.
Pending and failed saves stay in memory by video across source switches.

Files exports the retained Guide as JSON. Import and saved copies share
strict source, schema and geometry checks. Confirmation preserves the prior
saved version before `replaceGuide()` creates one checkpoint. If a focused
Section loses its identity or extent, Focus keeps the same Range and return
Range independently of the replaced Section.

## Source-generation boundary

Every load produces an immutable request containing `generation`, `videoId`,
`startSeconds`, and `metadataStartedAt`. Generations increase monotonically.
Initialization requires a current request, a matching loaded `videoId` and a
finite, positive duration. If video data omits the ID, the adapter checks
the player’s current URL with the same parser as Load. It never substitutes
the requested ID. An old CUED event from source A cannot initialize B.
The player poll rechecks the prepared request even if CUED arrived before the
identity or metadata. With confirmed identity and a delayed duration, Center
can accept native Play while the reader waits for valid bounds.

After initialization, Center events and polls still reject a reading that
identifies another video. During that gap, a direct action can use the last
matching Cursor. Source replacement clears that sample. A callback from a
different identified video cannot restore audio for a pending still.

Load may leave Center cued at its entry with a poster. A subsequent movement
needs a still. On a confirmed source, the adapter temporarily mutes Center,
seeks and immediately pauses if a cued or ended seek could start playback.
A further movement replaces that pending still. The adapter restores sound
only if it muted Center. A paused seek already stays paused. Tail and Lead
stay muted and request their own pictures as soon as each source is ready.
A prepared entry can stand in for a missing clock only on its matching cue.
A delayed or duplicated Pause callback cannot stop a pass the adapter
currently reports as playing or buffering. A matching poll can confirm
an expected Play or Pause even if the message is late or lost. The first
confirmed Play enters the same observation path as later polls. An idle
clock on its own cannot promote a still to native Playback.
A Play event needs a matching player state before it can take over a
gesture. The poll can confirm the start if its event came first. An End
notification asks the same poll to check the boundary. If the clock has
already wrapped, this notification cannot restart the new pass. During
Playback the same observation stops and resumes the sides with Center.
A side losing or regaining a picture rechecks the Window immediately.
That change of availability does not drive the Cycle.

Before preparing a new video, `transitionSourceBoundary()` resolves all owners
of the old source in one place. It cancels Current, Pin, Section, and Range
drags to their origins; settles Nudge and pending Step; safely settles active
Context or Playback; persists settled Guide changes; clears native Go and
programmatic placement; closes transient dialogs and Pin clusters; cancels active
Ripple and clears every Traversal Prospect; clears Chapters,
selection, Guide Selection, Shift latches, Panorama runtime, and weight relaxation;
then creates a fresh Session and prepares the new source. Player errors use the same
boundary. No source Address, identity, timer, or history checkpoint may cross it.

## Nudge and direct manipulation

One wheel handler owns Timeline and off-map Shift-wheel. It resolves only the
target differently: the exact Timeline object under the pointer, or elsewhere
the Timeline Selection and then Current. It chooses the dominant wheel
axis, treats right/up as forward, accumulates high-resolution deltas, calculates
multiple quanta when earned, and uses one target-keyed settlement timer. Browser
scroll is prevented only after a valid Shift-Nudge target exists. Form controls
retain their own wheel behavior. A stationary pointer retains its Timeline
target during a wheel series. A new pointer position resolves the grip again.
A closed cluster leaves the wheel unclaimed.

The cluster index describes one layout. After Carry or a change of scale,
resolve the Pin by identity in the new layout before returning keyboard focus.
A menu can scroll to the chosen member without moving the page. Reattaching
a control can blur it even when the node is still connected.

Nudge Current uses the same sparse visited envelope and settlement law as Step,
so a round trip retains one positive `Step Reversal` residue. Pin and Section
round trips restore their exact origin and leave history alone. An increment
updates the open editor in place while the Guide keeps the same order.
Crossing another Address sorts the affected list and restores keyboard focus.

Current drag is a Step gesture. Pin drag changes that Pin. A Section wire uses
its end quarters for endpoint Pins and its middle for whole-Section translation.
A quarter narrows when the projected source midpoint enters it, reserving
one dot width for each grip where space allows. A clipped end has no grip.
Preview, drag and Shift-wheel use the same hit test. Every gesture snapshots one origin,
amends it while moving, and checkpoints once on release. Escape or a
pointer cancellation restores the origin.

The ruler and Go invert the same pixel. Keep the fractional release coordinate
for the matching pointer click, since a browser can round the click itself.
A stationary pointer keeps its screen coordinate across a change of projection.
A held grip keeps its source Address and the projection captured on press.
During a Range drag, only the boundary marks on the ruler need updating.

Each drag updates the map and requested Frame immediately. Place the first
picture, then send at most one new placement every 160 ms while moving.
When motion stops the pending placement reads the latest candidate.
Release uses its own coordinate and clears the pending placement. Cancel
clears it too. Both give the next operation control of the pictures.

## Traversal Trace and Ghost Traversal

`traversal-trace.js` is pure: no DOM, no media, no Session, no persistence. It holds
one append-only ledger per source.

```js
{ kind: "atomic" | "sequence" | "continuous",
  cause, createdAt,
  units: [{ kind: "jump" | "passage", from, to }] }
```

`app.js` owns every decision about *when* to write. One route, one shape: a
single movement is atomic; a held or coalesced gesture is a sequence that keeps
its reversals, because collapsing a Step run to its endpoints erases the shape
the reader remembers; watched source time is continuous, so any Address inside
it may be recalled. A unit of no extent is refused by the ledger itself, which
is what keeps an inert operation — a rename, a Weight, an Undo of either — out
of the stream without every caller having to test for it. Undo and Redo write
when they move the reader and not otherwise: semantic history and the Traversal Trace are
different orders, and traversing one is a route through the other.

Within Playback, `observePlaybackPosition()` keeps one confirmed position
and records only discontinuities, indexed by Range lap. The IFrame API
does not identify every seek. The detector allows the elapsed time at the
confirmed rate plus 2.5 s of forward slack, or 0.75 s of backward jitter.
Buffering suspends elapsed credit. A smaller seek may look continuous.
At settlement `recordPlaybackSpans()` splits each lap at these jumps.
Ghost can recall both ends of each jump and subdivides only the passages.

A gesture resolves one readable stream once, at the moment it begins:

```text
past LIFO ← Current → future LIFO
```

`beginGhostRead()` chooses the newest historical occurrence matching Current.
If Current has no matching occurrence it supplies the pivot between the
available past and future. Watched passages retain exact boundaries. Inside
each constant-Weight segment a run stores its first position, stride and
count. The read supports indexed lookup without allocating every position.
Past positions remain chronological and are read backward; valid Ripple
prospects form the newest-first future side. The gesture also freezes Range,
projection, and effective Step Distance. Reversing changes one index in the same
stream. A later gesture always resolves a fresh stream.

With `G` held, the first plain Left/Right keydown or complete wheel notch
enters `moveGhost()`. Native repeats are filtered. Both routes use the same
read, discard partial wheel motion at each accepted input and defer acceptance
until release of `G`. Escape discards the provisional Candidate.

`session.js` supplies `ghostTraverse`, which amends the preview per occurrence,
and `settleGhostSequence`, which resolves its surviving extent before checkpoint.
Historical settlement records the ordinary Anchor-to-Candidate movement through
`recordTraversal()`. The new occurrence is therefore the next gesture’s newest
pivot without a Ghost-specific Trace kind or cross-gesture read state.

With Automatic Context enabled, each Ghost Candidate retargets one Context
Window. Recognition appends no Traversal Trace evidence.

## Ripple observation and prospect settlement

`app.js` acquires Ripple only from bare Timeline `Shift+click`, after retained
objects have kept their own pointer ownership. It uses the effective
`timelineProjection()` inverse, then `deriveContextWindow()` and `startContext()`;
there is no Ripple-specific projection, transport, or player path. Its active
identity holds source generation, Observation Address, and exact clipped
start/end. Repeated acquisition retargets the one playing Context. Because
publication has not occurred, the superseded observation leaves no batch to
remove.

Only successful Context completion calls `appendRippleProspects()`, recording
Start then End with unique IDs. Availability reverses insertion order and
filters generation and Range without deletion, so End precedes Start and the
last completed Ripple precedes every older batch. A Ghost gesture combines that
newest-first stack with its one frozen historical read.
During scan, `ghostTraverse()` uses the same Ghost Candidate presentation for
historical and future positions.
On release, `goTo()` runs again against accepted Session; successful `accept()`
creates one ordinary Go history/Active Span/Trace consequence, then
`consumeTraversalProspect()` removes the exact selected ID. Cancellation or
refusal restores Current and consumes nothing.

Ripple completion clears active identity but keeps prospects. Escape, retarget,
operator takeover, and source replacement settle the shared Context without
publishing. The ordinary Cursor shows non-Current observation; Ripple adds no
dedicated Timeline DOM or paint. Focus only filters availability. Source
replacement clears the source-scoped collection.

## Playback and media authority

A Playback transport explicitly separates presentation from rate:

```js
observationPolicy: "panorama" | "center-only"
ratePolicy: { kind: "fixed", wish } | { kind: "textured" }
requestedRate
actualRate
```

Plain Space requests Panorama with fixed `1×`. Fixed Shift Playback requests
Center-only with the configured wish; even a `1×` fixed wish stays Center-only.
Textured Shift Playback derives its Center request from Effective Weight and
keeps Panorama only where a complete symmetric side-rate triplet is available.
A native YouTube start is materialized as an explicit Playback transport rather
than inferred from player motion.

The stored wish is user intent. `resolveOfferedRate()` selects among the current
adapter offers by multiplicative/log-space distance, with ties toward `1×`.
`requestedRate` is the resulting command candidate. Only the YouTube
`onPlaybackRateChange` event confirms `actualRate`. Panorama availability derives
from the explicit observation policy plus a complete symmetric triplet around
the confirmed Center rate; a native rate change suspends or restores the sides
without opening another semantic transaction.

Textured Playback reads `1 - 0.25 * log2(effectiveWeight)` before offered-rate
resolution; the adapter supplies real limits. When offers expand, a fixed
Center-only playback re-resolves its stored wish. Retry preserves both policies
and reapplies their current requested rate. Proper-Range wrap rebases the same
transport, preserves observation, resolves the fixed wish or Textured Effective
Weight at Range Start, requests that rate, and creates no history.

While the transport is playing in a visible document, sample before paint.
The 100 ms poll covers startup, stills, buffering, hidden documents and
environments without animation frames. It yields to a pending visible frame.
One Center reading serves the rate policy, Panorama, Cursor and projected
operator consequences. The reported time remains distinct from
the intended entry during pre-roll or a wrap. Each running side supplies its
rate offer and picture from one sample. Reproject the same observation when
a hover or Weight change redraws the map between ticks. Read again after
placement and on activation. A reported media clock can lead the image
actually presented. The display adds no easing to these observations.

One centered Play button reaches the participating players in the same
synchronous gesture. The surrounding control layer passes every other
press to Center. Only Center joins the iframe Tab order. Muted projections
offer Step on their panes.

A rate acknowledgement can precede Play. The previous paused reading
cannot cancel the three requests or start the Cycle. A side that actually
advances beyond its allowance waits for Center. Until then the Window
offers no destination. At rest a Range change can keep a paused picture
when the source and exact old and new Addresses agree and no placement or
pause is pending. A nearby keyframe still needs a placement.

## Panorama Frame and Panorama Cycle

Outside ordinary playback, the application resolves one Panorama Frame per
semantic movement. Ownership priority is direct manipulation, then a running
Context transport or enabled Automatic Context, then the last applicable
operator. Ripple borrows the Context Frame even when navigation is silent.
Step is the default;
Refine and Reopen show their next weighted midpoints; a selected Section shows
Start/midpoint/End while Current owns that midpoint. Pin manipulation centers
the Pin between weighted Step destinations, and Section manipulation supplies
its exact three-point extent. The Panorama controller receives only those source
Addresses.

`panorama-frame.js` gives each Frame a stable identity and direction. The runtime
coalesces rapid arrivals in one directional cue on the header. Semantic
commits are immediate. A Frame supplies the only destinations for its
sides. A completed transport resolves that Frame at the arrival even if
the decoder has yet to acknowledge Pause. The dormant Cycle cannot seek
to its own offsets on the way there.

A still needs a player reporting a picture within 0.04 s of the requested
Address. A distinct side also needs at least half its separation from Center.
This keeps even one default Nudge distinguishable. If a side remains parked
on the wrong keyframe, retry once for that reading and leave the cue visible
until the clock catches up. A new target supersedes the wait immediately.

During ordinary Panorama playback, Frame ownership yields to Panorama Cycle. The
conservative default is:

```js
{ inner: 0.25, outer: 2.5, rate: 0.25 }
```

At Center `1×`, Tail/Center/Lead therefore request `0.75× / 1× / 1.25×` while
cycling between 0.25 and 2.5 source seconds. The available settings remain
wider. `resolveCycleStep()` finds the nearest symmetric pair usable on both
legs of the cycle. The confirmed Center rate sets the middle of this pair.
The difference from Center governs the change in offset per wall second.

A Frame can already hold one or both opening pictures. For example, with
Context Duration at 0.5 s, each Context edge can coincide with its Inner
Offset. Each paused side can start in place if its last placement, loaded
source and clock all agree with the request. Check the clock within one
microsecond, independently of the wider drift allowance during motion. An
unconfirmed picture still needs placement. Play reaches each participating
side in the same gesture either way.

`advanceCycle()` first evaluates the elapsed leg under its own speed and
bounds. It then clips to the room shared by the operational sides and rebases
at a turn or parameter change. On a Center stall, account for any last
motion and pause moving sides at their existing rates. A side that is
also buffering is stationary. Let its request finish. If it starts while
Center still waits, its Play event or the next poll holds the picture.
When Center starts again, the same leg continues from that offset,
however long it took to resume. If the user presses Freeze then Stretch before the player confirms
the first rate change, issue the second request anyway. The player may
still be reporting the outward rates with a change to Center rate pending.

A side with too little room parks. A side waiting for a source, buffering
or blocked by the player cannot supply a live Step target.
A new placement needs its directional rate even while it is buffering.
Once a side has moved past that placement, keep its rate through a
second wait. On the next moving sample, compare it with the current
leg. A turn or Freeze may have happened in the meantime.
If either Center or a side buffers, the side can recover its offset with
a bounded rate adjustment while the picture keeps playing. A misplaced or crossed
side may require a new placement. A fresh placement already two source
seconds behind can justify a longer rate correction on the retry, up to
four seconds of drift. A crossed Lead can aim ahead by its observed
shortfall within that limit. Tail can advance only as far as Inner Offset.
Neither correction changes the Cycle or offers the predicted Address as
a destination. At a shared closing edge Lead parks at Range End and Tail
follows the mirror `2 × Center − End` where possible.

The Timeline projects the two observed Step Addresses, each through the
same map as Cursor. The side clock must be on the correct side of Center
and within the smaller of 0.28 s and half its target separation. This is
the same tolerance used to correct drift. It limits what the clock can
offer while a decoder catches up. The IFrame API gives no timestamp for
the last picture actually painted. A live Step takes the sampled side Address
and settles Playback at the Center sampled with it. A later clock read
can already be too close to Lead to permit the Step.

For either Window Retain command, `frozenWindow()` samples both pictured
Step destinations against a single fresh Center. `saveExtentAsSection()`
commits only those Addresses to the Guide without settling Playback.
`completePlayback()` includes the updated Guide in its return model,
so Undo can retract Playback and the earlier Retain independently.

Freeze holds the attained offsets. Stretch resumes in
the same direction, using half the separation as the shared offset when the
players disagree slightly. Neither action adds a history entry or changes a
preference. A frozen Window becomes a Section only through explicit Retain.

Context, Step Distance, Panorama offsets, and Weight have separate owners. Context and
live Panorama displacement remain source-time geometry. Weight affects only
Timeline-derived addresses and explicitly Textured Playback.
