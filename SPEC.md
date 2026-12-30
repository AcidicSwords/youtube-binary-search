# Video Cartography — Canonical Specification

## 1. Authority

This document specifies Video Cartography package release **9.4.1**. `package.json` defines the release version. The implementation and release gates test this specification. Any disagreement among code, tests, interface text and this document is a defect.

The objective is a stable video-comprehension instrument, not an editing suite or framework. Completion preserves these laws:

1. source time remains authoritative;
2. Timeline Space remains positive and invertible;
3. depth comes from composition of small primitives;
4. direct manipulation accepts intuition and resolves to exact canonical state;
5. advanced mechanisms remain optional;
6. ordinary video-player functionality remains intact;
7. operators exclude alternatives and leave one contiguous Active Span residue;
8. no operation mutates an unrelated state dimension;
9. one semantic consequence has one implementation even when multiple routes reach it.

No derived Timeline coordinate, visual lane, gradient, hover, preview, iframe drift, or transient comparison is source truth.

## 2. State and ownership

### 2.1 Canonical source-scoped state

A loaded Session owns:

- source duration;
- Range;
- Current;
- Current Neighborhood and Current Neighborhood basis;
- an optional Active Span with bounds, orientation, and endpoint frames;
- optional Focus and its return Range;
- configured Step Distance;
- Guide version 10 Groups, Pins, Sections, labels, membership, Show on Timeline,
  Use Weights, and Section Weighting;
- bounded Undo history and Redo future.

The application owns the loaded source identity and the current Session. Guide persistence is keyed by source identity. Session history never crosses a source boundary.

### 2.2 Persisted preferences

Preferences may persist independently from a source:

- Automatic Context and Context Duration as independent values;
- Step Distance mode and values;
- Panorama Inner Offset, Outer Offset, and cycling-rate spread;
- Nudge quantum when no exact media frame is available;
- Shift playback fixed wish and Textured Playback choice;
- Panorama enabled state and side visibility.

Valid saved preferences remain authoritative across release upgrades. Migration may translate a valid legacy representation into the current representation; it may not silently replace a valid choice with a new default.

With no saved choice, Automatic Context is off and Context Duration is 5 s.
Older preferences encoded On as a positive duration and Off as zero. Preserve
the positive duration within the 0.25–300 s bounds. Restore zero as Off with
5 s available for Ripple. Once saved separately, the boolean controls
automatic observation even when the duration changes.

### 2.3 Transient owners

The following are intentionally absent from Session history and Guide persistence:

- Cursor and media-player drift;
- active Context or Playback transport;
- requested and confirmed playback-rate runtime;
- pending Step and Nudge gesture accumulators;
- Current, Range, Pin, or Section drag state;
- selected Timeline operand and Guide Selection;
- selected/aligned Pin indicators;
- Matrix Shift latch, Guide Extend Span latch, and physical modifier state;
- weight relaxation;
- offered Chapters and Chapter-lane visibility;
- open panels, dialogs, cluster menus, hover, focus, and preview state;
- Panorama Frame transition revision, Panorama Cycle phase, and side-player synchronization.
- active Ripple identity, Ripple Observation Address, and Ripple Context Window;
- source-generation-scoped Traversal Prospects;
- Ghost Anchor, Ghost Candidate, frozen Trace/Prospect read, and wheel accumulator.

Each transient has one owner and one settlement or cancellation boundary. A timer cannot checkpoint state after its source or gesture owner has changed.

### 2.4 Minimal transforms

An operation is defined both by what it changes and what it preserves. Presentation-only actions issue no semantic checkpoint. Media events update only media-owned facts unless a defined transport settlement converts observation into one Session transaction. Guide metadata changes issue no player command unless Current or Range also changes as an explicit consequence.

## 3. Source geometry

### 3.1 Source Time

Every durable temporal value is a finite source Address. Source order and duration are immutable for one loaded source. All accepted state must satisfy:

```text
0 ≤ Address ≤ duration
Range.start ≤ Current ≤ Range.end
Range.start < Range.end, except the empty unloaded state
```

An interface may clip a pointer candidate as it meets a physical boundary. An exact Guide edit accepts the entered Address or refuses it.

The 0.04 s threshold applies to resolvable motion and minimum extents in Source Time. Test a Step or Refine destination **after** inverting the projection. Range membership, Pin identity, and the boundaries of adjacent Weight contributions stay exact. Floating-point roundoff on a round trip may be reconciled at the boundary.

### 3.2 Range, Current Neighborhood, Current, and Cursor

**Range** is the contiguous source universe currently admissible to ordinary navigation. Full Video is `[0, duration]`. A proper Range excludes at least one full-video boundary.

**Current Neighborhood** is an ordered neighborhood `{L, C, R}` with a basis of `range` or `movement`:

```text
Range.start ≤ L ≤ C ≤ R ≤ Range.end
Current = C
```

Refine descends within this neighborhood. Reopen restores `{Range.start, Current, Range.end}`. Step translates a neighborhood by a Timeline-space distance while retaining a valid bounded frame. Direct Go seeds a movement-scale neighborhood from departure to destination.

**Current** is committed semantic position. **Cursor** is observed physical position. Polling Cursor must not rewrite Current. A defined transaction—Go, Step, Refine, or Playback settlement—owns any semantic conversion.

### 3.3 Subtractive Active Span

Range begins as the admissible universe. Navigation and search exclude alternatives from the current relation. The **Active Span** is the positive contiguous residue that survives those exclusions.

It stores:

- ordered source bounds `start < end`;
- directed `departure` and `arrival`;
- active side and direction;
- the operator and medium that established it;
- endpoint frames sufficient for Switch End.

It does not store a persistent path, visited-address ledger, exclusion tree, or object set. Composition resolves to the same two-bound representation.

Refine and Step answer different questions about departure.

- Plain Refine keeps the departure while it lies outside the movement from Current to target. A reversal reaching or crossing it draws the complete immediate movement. Local Refine always draws that movement.
- Step edits the arrival about a fixed departure. It can shorten the Active Span to zero and extend it on the other side. A pending gesture keeps the original departure across repeats and reversals. Once an empty span settles, the next Step begins at Current.

A pending Step sequence keeps `visitedMinimum` and `visitedMaximum`. After each
move the displayed Active Span and history label show what stopping here
would keep. Another repeat measures from the original frame and anchor.
Between taps, the preview uses the same frame, anchor and visited extent.
It can show a destination with no Active Span when Step reaches the anchor.
Each settled sequence creates one Undo transaction. The net direction
determines the Step label. A return to departure with positive visited extent
is **Step Reversal**. It retains that extent with a deterministic active side.
Settlement then discards the transient envelope.

Reopen restores excluded discrimination alternatives. Undo restores prior canonical state. Release clears the active residue. None requires a new persistent path type.

### 3.4 Timeline Space

For every operative Section contribution:

```text
Effective Weight at Source Address t = product of participating Weights at t
Timeline(t) = integral from 0 to t of Effective Weight
```

Allowed Weights are positive, so every segment relation is positive. The resulting map is continuous, strictly increasing, and singly invertible.

The canonical Weight ladder is:

```text
0.125×, 0.25×, 0.5×, 0.75×, 1×,
1.25×, 1.5×, 1.75×, 2×, 4×
```

Each segment owns its Start up to, but excluding, its End. The last segment includes the final Address. Even a gap or overlap shorter than a Step receives its own contribution.

Overlaps compose by multiplication. Their logarithms add, so composition is order-independent and requires no Section priority. `1×` contributes identity.

Measure local displacements by integrating between the two Addresses. Invert from the same origin. This preserves a small Focus even when the absolute coordinates of its edges would round to the same number.

Timeline extent measures map distance. A Section with source duration `d` under one isolated Weight `w` receives `w × d` Timeline units. Playback duration remains `d`.

### 3.5 Focus and viewport

Focus installs an acquired Section or Active Span as Range and saves the previous Range for Unfocus. The focused extent also becomes the viewport, so it fills the drawn Timeline at every Weight.

Viewport changes presentation only. It cannot alter source↔Timeline conversion, Step, Refine, Reach, Weight, or Weight relaxation. Spatial Range-boundary edits that would change the world defining Focus are refused with a reason. Exact editing of a focused retained Section may rebase that Focus through the Guide’s canonical operation.

## 4. Retained topology and effective projection

### 4.1 Pins and Sections

A Pin owns one Source Address and identity. A Section owns two Pin IDs, an optional title, one Group ID, one canonical Section Weighting, provenance, and timestamps. Its resolved extent is the ordered pair of its endpoint Addresses and must have positive duration.

Shared Pin identity is topology. Moving one shared Pin updates every referencing Section. Coincident Pin Addresses do not imply shared identity. Moving a Section translates only its two endpoint Pins; unrelated interior Pins do not move. Structural bounds prevent a move from collapsing or reversing any incident Section.

Deleting a referenced Pin requires an explicit cascade that dissolves all referencing Sections in the same transaction. Unlinking one shared endpoint creates a new endpoint Pin at the same Address. Relinking is permitted only when:

- the source Pin has one Section reference;
- source and target are distinct and coincident at commit;
- replacement preserves positive geometry;
- it creates no duplicate Section in the destination Group;
- labels do not conflict.

Pointer proximity alone never links. A visible snap candidate must remain inside the threshold until its arm delay completes, and release then commits movement and linking as one semantic consequence.

In Guide, confirming Link explicitly chooses a target identity in Range. Hidden Pins belong to Guide and remain eligible. Only a unique compatible Pin at the source Address may be preselected. A choice by itself does nothing. Both routes make the source coincident with the target and join in one transaction. Failure discards both changes.

### 4.2 Groups

Every Section belongs to exactly one ordinary Group. Group labels are unique. A new Guide begins with one Group. Any nonempty valid partition survives edits and reloads, including a partition whose original Group was removed.

Two independent relations exist:

- **Show on Timeline** — zero or one Group supplies Section wires and endpoint Pins;
- **Use Weights** — any number of Groups may make their Section Weightings operative.

No Group shown is valid. Hiding the shown Group does not promote another Group and does not change Use Weights. Landmarks may therefore disappear while their Weights remain operative.

Group deletion uses one plan shared by confirmation, mutation, status, tooltip, and tests:

```js
{
  allowed,
  reason,
  heirGroupId,
  movedSectionIds
}
```

The last Group cannot be deleted. A deletion that would create a duplicate Section in the heir Group is refused. Otherwise all member Sections move to the actual reported heir; no conventional Group name may substitute for that identity.

### 4.3 One effective projection

One immutable projection is built for a render or semantic operation. Its contributors and piecewise segments are resolved after:

1. Group Use Weights state;
2. canonical Section Weighting;
3. the current weight relaxation.

The same projection supplies:

- source→Timeline and Timeline→source mapping;
- Timeline distance and spatial midpoint;
- Step and Refine metric;
- adaptive Reach;
- hit testing and pointer-to-source drag conversion;
- Range-handle and retained-object spatial movement;
- section and Pin placement;
- spatial readouts;
- exact source-time Source-Time Grid;
- topography Weight Gradient contributors;
- optional Textured Playback Weight.

An operation or drag captures the projection it begins with. Its geometry cannot change underneath its pointer or repeat sequence. A projection-changing action must wait for, settle, cancel, or refuse an active direct-manipulation owner.

### 4.4 Weight-relaxation law

The only transient bypass state is:

```ts
type WeightRelaxation =
  | null
  | { kind: "all" }
  | { kind: "section"; sectionId: string };
```

`X` invokes **Relax Weights**:

- an acquired Timeline Section resolves scope `{kind: "section", sectionId}`;
- any other selection state resolves `{kind: "all"}`;
- the same resolved scope invokes Restore Weights;
- a different scope transfers the single bypass;
- the command changes no stored Section Weighting, Guide state, player setting,
  history, or persisted preference.

Guide Selection alone never supplies the Section scope. Bare Timeline Go clears the acquired operand before navigation, making complete-map scope directly reachable.

Weight relaxation is source-scoped. Source replacement clears it. Deleting its
target clears it. An invalid target self-clears. Show on Timeline and Use
Weights changes do not mutate it. Undo and Redo do not own it. Release preserves
it.

An active Current, Range, Pin, or Section drag causes `X` to refuse safely. Pending Step and Nudge settle before the projection changes. Active playback continues. `X` issues no direct media command; an explicitly Textured Playback may request a new rate later because its policy reads the changed effective projection.

### 4.5 Weight Gradient and Source-Time Grid

The Weight Gradient reads the piecewise Effective Weight in
`projection.segments`. The ruler queries the same intervals via
`segmentAtSource()`, including each interval’s participating Section IDs.

- Below `1×` the map is violet. Above `1×` it is teal. Neutral is uncolored.
- Opacity increases with the magnitude of the base-two logarithm of the
  product. A fade to neutral or the opposite sign stays inside its interval.
- For example, a `2×` Section containing a `0.75×` Section yields `1.5×`
  throughout their overlap. A `0.5×` inner Section instead yields `1×`.
  Both factors remain inspectable even when their product is neutral.
- Source-Time Grid lines begin at uniform Source-Time increments and are
  projected through the exact map. Their settled spacing is metric evidence.
  When spacing changes, each moving line represents the same source instant
  throughout its motion. The ruler and all actions use the new projection
  immediately. This animation has no transport or history effect.

With complete-map relaxation, segments are identity, Source-Time Grid lines are
evenly spaced, no compression or expansion class is present, and no colored
Weight Gradient remains. Stored Section wires and Guide Weighting values remain
visible and unchanged. With Section-scoped relaxation, only that contribution
disappears; overlapping effective Sections remain.

## 5. Operator grammar

### 5.1 Exact matrix

The visible, physical, keyboard, preview, and documented matrix is exactly:

```text
Q  Refine Backward    W  Reopen            E  Refine Forward
A  Step Backward      S  Switch End   D  Step Forward
R  Release            T  Retain               F  Focus / Unfocus
```

The semantic rows are:

1. discriminate;
2. traverse or change viewpoint;
3. resolve the current relation into absence, retained structure, or active scope.

The canonical action identities and shifted meanings are:

| ID | Key | Visible action | Shift meaning |
| --- | --- | --- | --- |
| `refine-backward` | `Q` | Refine Backward | Local Refine Backward |
| `reopen` | `W` | Reopen | unchanged |
| `refine-forward` | `E` | Refine Forward | Local Refine Forward |
| `step-backward` | `A` | Step Backward | Previous Pin |
| `switch-end` | `S` | Switch End | unchanged |
| `step-forward` | `D` | Step Forward | Next Pin |
| `release` | `R` | Release | unchanged |
| `retain` | `T` | Retain Pin | Retain Section |
| `focus-toggle` | `F` | Focus / Unfocus | unchanged |

Relax Weights is an auxiliary `X` action inside Operators and outside the square matrix. Weighting is edited on its Section in Guide.

### 5.2 Shift ownership

Three inputs may supply Shift semantics:

- physical Shift is global for the current action and consumes no latch;
- the Matrix Shift latch belongs only to Matrix Refine, Step, and Retain;
- Guide Extend Span belongs only to Guide/Chapter composition.

Only the matching latched owner may be consumed, and only when that latch actually supplied a modified action:

```js
consumeShiftLayer(owner)
```

An unrelated plain action preserves both latches. Matrix and Guide cannot consume one another. Source transition clears both.

Matrix labels, keycaps and previews follow the effective Shift layer. Only
button activation uses the latch. Letter and arrow shortcuts always read
physical modifiers. A plain `D` therefore Steps even with Next Pin displayed.

### 5.3 Refine Backward / Refine Forward

Refine targets the Timeline-space midpoint from Current toward the corresponding Current Neighborhood side and descends to finer Current Neighborhood. It uses the effective projection.

Plain Refine retains the Active Span departure while the target remains on the same traversed side and the departure remains outside the new Current-to-target movement. A reversal that reaches or crosses the retained departure draws the complete immediate movement instead.

`Shift+Q` and `Shift+E` perform **Local Refine**. Local Refine uses the same midpoint but always retains the immediate Current-to-target traversal. Refine changes neither Guide topology nor Weight.

### 5.4 Reopen

Reopen sets Current Neighborhood to `{Range.start, Current, Range.end}` and basis to Range. It preserves Current, Active Span, Focus, Guide, Weight, selection, and weight relaxation. It is unavailable when Current Neighborhood already spans Range.

### 5.5 Step Backward / Step Forward

Step moves a configured distance through Timeline Space using the effective projection. The target is clipped to Range. The source-time displacement therefore varies with density while the requested map distance remains stable.

Reach may be:

- fixed directional Timeline units, linked by the interface for symmetric ordinary use; or
- adaptive `1/32`, `1/16`, or `1/8` of the active Range’s effective Timeline width.

Adaptive Reach recomputes when Range, Weight, participation, or Weight relaxation changes. The manual limits of 0.25 to 300 Timeline units apply only to a fixed setting. The source displacement threshold applies in both modes.

Pressed, held, repeated, and quickly tapped routes use one Step gesture owner.
A mouse or key press acts immediately. A touch acts on release or after a
stationary 250 ms hold. For all three, the first repeat after pressing is at
250 ms for mouse or keyboard and 350 ms for touch. The 100 ms cadence counts
from the start of each repeat, including its rendering work. A delayed timer
runs one Step. A tap leaves a 240 ms window after release for a compatible
tap to join the same gesture. A repeated hold settles on release. The pending
Active Span shows what stopping would keep. History and Automatic Context
settle once. A reversal retains the transient visited envelope as specified
in §3.3.

Escape stops Step where it is, including between taps. It settles the
visible movement once without starting Automatic Context. Releasing the key
or pointer later has no further effect. Blur and document hiding also end
the gesture silently. One Undo recovers the departure.

Shifted Step traverses to the previous or next visible Pin stop or synthetic Range boundary. It uses Step’s same Active Span and endpoint-frame law; it is not a separate Go operation.

Visible Pins at one Address provide one stop in either direction. The matrix
shows their count. Arrival chooses no Pin identity. To edit one, choose it in
the cluster or Guide. An explicit Carry keeps its acquired operand.
At a synthetic Range stop there is no new Pin. Keep the Timeline Selection
and name it as the continuing Nudge target alongside the boundary.

Selecting or retaining an Active Span as a Section records the identity
that owns its two ends. Extending to an already enclosed passage preserves
that identity. Retaining a Panorama Window leaves the working passage alone.

### 5.6 Switch End

Switch End requires an Active Span. It makes the opposite bound Current, flips
the Active End and orientation, and restores the Endpoint Frame owned by that
bound. It preserves the Active Span extent, Range, Guide, Section Weightings,
Focus, and Weight relaxation.

### 5.7 Release

Release clears:

- the Active Span, if present;
- the Timeline Selection.

It preserves Current, Current Neighborhood, Range and Focus, Guide Selection, Pins, Sections, Groups, Weight, weight relaxation, Panorama preferences, and playback preferences.

Clearing a semantic Active Span creates one Undoable Session transaction. Clearing only presentation selection succeeds without history.

### 5.8 Retain

Retain has exactly two forms:

```text
T         Retain Pin      operand: Current
Shift+T   Retain Section  operand: Active Span
```

The visible label follows physical or Matrix Shift state, never the accidental presence of an Active Span:

- unshifted label: `Retain Pin`;
- unshifted metadata: `Current <Address> → Pin`;
- shifted label: `Retain Section`;
- shifted metadata: `<Active Span> → Section`.

Plain Retain remains available while an Active Span exists and still retains
Current as a Pin. Shifted Retain is disabled without a positive Active Span. An
exact duplicate creates no second object or history; it selects and reports the
existing Pin or Section. A newly retained Section enters the Group shown on the
Timeline. When none is shown, it enters the original Group if it survives,
otherwise the first remaining Group.

Before retention the source object is always called an Active Span. Section names only the retained result.

### 5.9 Focus / Unfocus

An acquired Timeline Section supplies Focus when it still matches the Active Span or when there is no Active Span. A different positive Active Span supplies its own Focus. Coincidence alone cannot acquire a Section. Focus saves the previous Range and installs the chosen extent as Range and viewport. Current remains if already inside. Otherwise it moves to the projected midpoint. Focus changes neither Weight nor weight relaxation.

Unfocus restores the saved Range and keeps Current within it. Both operations reopen the Current Neighborhood across the resulting Range and discard any Active Span that no longer fits. Focused spatial boundary edits that cannot be represented truthfully are refused rather than approximated.

### 5.10 Go

Go commits an exact known source Address, seeds movement-scale Current Neighborhood, and leaves the positive departure-to-arrival residue. Bare Timeline ground performs Go within Range. Plain Go releases Timeline Selection. Alt+Go keeps it for Carry. Pin activation performs the same canonical movement while acquiring that Pin.

A Guide destination outside a focused Range may leave Focus or open Full Video as part of one reported transaction so the exact retained Address becomes admissible. Go to the existing Current is a no-op; Reopen is the explicit way to discard local scale at the same Current.

### 5.11 Undo and Redo

Every semantic operator commits the smallest complete transaction. Undo restores the checkpoint immediately before it; Redo restores the displaced state. A new semantic transaction clears the Redo future.

Metadata-only presentation, weight relaxation, panel state, previews, Chapters, transport ticks, rate events, Panorama Cycle, and playback wraps do not enter Session history. A changed Guide transaction is persisted after acceptance when recovery permits safe writing.

## 6. Selection and direct manipulation

### 6.1 Selection domains

`timelineSelection` is the Timeline Selection. `guideSelection` is Guide Selection. Timeline acquisition also focuses the matching Guide row; Guide Selection alone does not manufacture a spatial operand.

If an Active Span’s endpoints align with Pins, every visible aligned Pin is
indicated. If the acquired exact Section supplies the extent, its two endpoint
identities are known and selected. Geometry alone never chooses one identity
arbitrarily from coincident Pins.

Visual channels remain independent:

- quiet marker for identity;
- background fill for Timeline Selection;
- inset edge for Active Span relation;
- focus ring for keyboard focus;
- outline/glow for transient snap source, target, and armed state.

No channel may erase another state’s meaning.

### 6.2 Timeline pointer grammar

| Target | Click | Drag |
| --- | --- | --- |
| bare Timeline ground | clear Timeline operand, then Go | none |
| Current marker | no generic Go | preview candidate, commit one Step |
| single Pin | acquire exact Pin and move Current | move that Pin |
| Pin cluster | open a vertical, wheel-scrollable exact-choice menu | drag the chosen Pin from its menu row |
| Section wire | acquire the Section, make it the Active Span and center Current spatially | move a Pin at either end or translate both Pins from the middle |
| Range boundary | keyboard or pointer acquisition | change Range when Focus permits |

Section wire roles come from its end regions and middle. The Timeline does not draw redundant Start/midpoint/End node controls.

`Shift+click` modifies only bare Timeline ground: it acquires Ripple instead of
ordinary Go. Retained Pins, Sections, Range handles, Current, cluster menus, and
their descendants keep their own Shift meanings. Ripple pointer inversion uses
the same effective Timeline Projection as Go; there is no second hit-testing
map.

A click that does not cross the drag threshold remains a click. Drag settlement suppresses the synthetic trailing click. Each gesture captures its origin model, history, future, and effective projection; cancellation restores that origin exactly.

Pin and Section manipulation previews through the Panorama. A Pin uses its Step neighborhood. A Section uses its Start, midpoint, and End. An Active Span established by selecting a Section follows that Section’s own endpoint identities through Switch End, Unlink and edits. A loose Active Span follows a coincident moved bound. Retaining a selected passage reuses its known Pins.

### Current drag and Nudge as Step

Dragging Current previews a Step while Session Current stays at departure.
Release commits one Step to the source candidate. A stationary press,
a return within the movement threshold, or cancellation restores the origin.
A drag, a Nudge or a side picture already supplies an Address. Step keeps
that Address exactly and measures the displacement on the captured map
for the Neighborhood. A directional Step specified by distance uses the
inverse map to find its arrival.

This law preserves the established residue: moving Current extends or shortens the same traversal instead of inventing a fresh neighborhood around the landing point. Bare Timeline Go is the distinct route for that goal.

### Nudge

Nudge is one source-time operation reached by Timeline wheel, off-map wheel, keyboard comma/period, and Guide decrement/increment controls.

The target rule is:

- a Pin, a named Pin in a cluster menu or the end grip of a wire targets that Pin
- the body of a wire targets the Section
- an unresolved cluster has no single target
- bare Timeline targets Current
- elsewhere outside form controls, the Timeline Selection or, absent one, Current

Within a wheel gesture the first quantum holds its Timeline target at the
pointer’s position. Movement of the object alone cannot change the target.
Moving the pointer or beginning a new gesture resolves the target again.

Shift-wheel selects the dominant of `deltaX` and `deltaY`. Wheel right or up moves forward; left or down moves backward. High-resolution deltas accumulate until the quantum threshold is crossed, and one event may produce multiple quanta. Browser default is prevented only after a valid target is acquired.

Nudge Current invokes Step law while preserving a configured source-time quantum. Nudge Pin and Nudge Section invoke the same Guide movement operations as direct manipulation. One wheel series or held repetition creates one Undo transaction after its settlement timer.

A held Nudge stays open through the first system repeat. Release begins
the tap window. Escape settles immediately and ignores further repeats
until a new press.

When the adapter proves an exact frame duration, that duration is the quantum and the interface may call it a frame. Otherwise the configured source-time quantum is reported honestly.

### Exact Guide editing

Guide Address fields accept finite seconds or valid `MM:SS` / `HH:MM:SS` timecode. Non-leading timecode fields must be below 60. Exact Address fields reject anything outside
Range, any collapsed/reversed Section geometry, and any invalid structural relation. They never silently substitute a boundary value for the typed value.

Typing a valid candidate may preview it through the same Panorama Frame as a drag. Commit routes through `moveGuidePin` or `moveGuideSection` and one checkpoint. Guide decrement/increment controls route through Nudge and repeat while held.

### 6.3 Guide composition and Carry

A plain Guide click replaces the Active Span with the clicked Pin or Section
relation. Physical Shift or Guide Extend Span grows it to the minimum contiguous
extent containing the selected Chapter, Pin, or Section. Composition stores the
resulting extent, not an object set.

Alt with a spatial navigation operator may Carry the acquired Timeline Pin or Section by the same effective Timeline-space displacement as Current. Structural and source bounds clip or refuse the retained-object movement without changing the underlying navigation law. Carry is optional and creates no second operator family.

Predictions and committed moves apply the same Carry transition to the
proposed Session. Repeated Steps translate from their opening map and object.
A refusal preserves the navigation. A successful edit shares its Undo.

## 7. Panorama

### Panorama Frame

The Panorama Frame is the stable Tail–Center–Lead presentation outside ordinary Panorama playback. It is a projection of canonical or direct-manipulation state, never a second semantic model.

Every valid Frame satisfies:

```text
Range.start ≤ Tail ≤ Center ≤ Lead ≤ Range.end
```

An edge collapsed onto Center conveys no distinct observation and may make that side unavailable.

#### Frame ownership

Frame ownership has one priority order:

1. active direct manipulation supplies its exact candidate Frame;
2. otherwise an active Ripple or enabled Automatic Context supplies its bounded Context Frame;
3. otherwise the last applicable operator supplies its Frame;
4. ordinary playback hands presentation to Panorama Cycle rather than Panorama Frame.

Operator Frames use the effective projection:

- Step, Pin, Go, and fallback: the configured backward Step destination, Current, and forward Step destination;
- Refine Backward/Forward and Local Refine: the next directional Refine targets around Current;
- Reopen: the directional midpoints available from the reopened Current Neighborhood;
- selected Section: Start, the active midpoint, and End while Current owns that relation.

Direct Pin editing uses the Step neighborhood around its candidate Address. Direct Section endpoint or whole-Section editing uses candidate Start, midpoint, and End.

#### Slideshow transitions

One sequencer owns settled Frame identity and revision. A new semantic movement may produce one directional transition: forward movement reads toward Lead; backward movement reads toward Tail. Semantic state commits before this presentation chapter.

Republishing the same Frame does not create another transition. A moving Context Cursor does not change the identity of its fixed-edge Frame. Reduced-motion preference may remove the visual transition without changing any Frame Address.

A Frame is a request to the players. During a seek its Addresses follow
the current operator immediately. A busy or mismatched side cannot start
a Step from its picture. A Step already held continues on the same map
while its pictures catch up. At a fine separation the allowed side drift
is at most half that separation, for both Step availability and placement
recovery. No wall-clock deadline proves that a picture has arrived.

#### Persistent Context framing

With Automatic Context enabled, the Context Frame owns Tail and Lead
before, during and after its Center observation. Each side clips independently
at Range. Tail shows the first Address and Lead the last. Center follows
Current at rest or Cursor during observation. A held Ghost Candidate supplies
the provisional center.

Ripple temporarily frames its Observation Address in either setting. When
Ripple ends, Automatic Context restores the Window around Current if enabled.
Otherwise the last applicable operator supplies the Frame.

### Panorama Cycle

Panorama Cycle is the live Tail/Lead relation during ordinary Panorama playback. Its configured relation is:

```text
0 < Inner Offset x < Outer Offset y
```

The conservative high-coherence defaults are:

```js
{ inner: 0.25, outer: 2.5, rate: 0.25 }
```

At Center `1×`, the default rate pair is:

```text
Tail 0.75× | Center 1× | Lead 1.25×
```

Wider offsets and stronger supported symmetric pairs remain selectable. Existing saved preferences remain unchanged. Valid legacy side settings migrate to one bounded symmetric relation.

For confirmed Center rate `c` and Side Rate Step `s` the outward rates are

```text
Tail = c − s      Center = c      Lead = c + s
```

The roles exchange on contraction. Each side must be able to take **both** rates. Of the symmetric pairs available on the participating players, choose the step nearest the preference, taking the smaller step on a tie. Keep the preference intact. If the known Center ladder has no pair, Center continues alone. A provisional single rate leaves the offer unknown. If a participating decoder cannot match the shared request, its picture follows the nearest usable rate with placement as needed. Show only the rates actually observed.

One second of wall time opens or closes the offset by `s` source seconds. At the defaults, the journey from 0.25 s to 2.5 s takes 9 s each way. The operational sides share the smaller available Outer Offset. A side with less room than Inner Offset parks at the Range boundary. Its confirmed picture can still offer Step. If all visible sides lack room, Center reports Parked and disables Freeze and Stretch. Hidden, collapsed and unavailable sides do not hold up the other side.

A turn, change of speed or moving Range edge first resolves elapsed time under the previous bounds and speed. Only subsequent motion uses the new bounds and speed. A Center stall suspends that clock. The last motion into the stall counts. The first running observation resumes from there even if no poll occurred during the wait. A side that buffers rejoins the ongoing Cycle. The players follow this relation. A pending, blocked or misplaced side cannot supply a Step destination.

When both sides offer a live Step, the Panorama Window spans their observed Addresses. Each boundary uses the Effective Projection independently. Equal offsets in Source Time need not occupy equal distances on the Timeline.

Freeze Panorama preserves attained offsets, clears waiting state, and places frozen sides at Center rate without rewriting the configured bounds or phase direction. Stretch Panorama continues the Cycle from the held separation and withdraws the Window Retain choice. Freeze and Cycle phase create no Session checkpoint.

The frozen Window readout and the Guide’s Panorama Window source both sample Tail and Lead against one fresh Center reading. Losing either destination prevents retention. A successful Retain creates an ordinary Section and one Undo checkpoint. The readout leaves the form’s title and source untouched. Playback, phase, rate and Active Span continue undisturbed. Undo of the later Playback settlement keeps the Section. The next Undo reverses the Retain if no other edits intervened.

Panorama runtime suspends while Context, pending Step, direct manipulation, or an incompatible Playback policy/actual rate owns observation. Stale side-player events cannot revive a hidden, collapsed, unavailable, or superseded side.

## 8. Context and Playback

### 8.1 Context transport

Context is transient source-contiguous Center observation around a semantic anchor. It plays at `1×` from its clipped start toward its clipped end, leaves Current unchanged, and keeps the Context Panorama Frame stable. A following semantic command may replace it without creating an intermediate history entry.

Changing Context Duration during observation keeps its anchor. For Ripple this is the Ripple Observation Address. For a held Ghost scan it is the Candidate. Only the replacement window can complete. Turning Automatic Context off ends automatic observation and leaves an active Ripple running. Editing Duration alone never enables Automatic Context.

Context follows the same navigation when the page is scrolled. Hiding the document ends observation.

Context duration and Panorama offsets are independent. Similar numeric displacement does not create shared state ownership.

### 8.1b Ripple observation and Traversal Prospects

Ripple is acquired by `Shift+click` on bare Timeline ground. The pointed
coordinate is inverted through the current effective Timeline Projection into a
Ripple Observation Address. That Address does not become Current. The shared
Context derivation independently clips `address - duration/2` and
`address + duration/2` to the active Range; the resulting exact boundaries form
the Ripple Context Window.

Ripple reuses the one Context transport and Panorama Context Frame. Repeated
Ripple acquisition while its Context is playing retargets that owner without a
stop/start seam. Current, Current Neighborhood, Active Span, Range, Focus,
Guide, both selections, Section Weightings, weight relaxation, semantic history,
and Traversal Trace remain unchanged. Ripple introduces no Ripple-specific
Timeline object; non-Current observation is shown by the ordinary Cursor owned
by Context.

Only successful Context completion publishes prospects. Start is appended before
End, then newest-first availability exposes End before Start, with every endpoint
from the last completed Ripple ahead of older Ripple batches. Entries carry
unique identity, Ripple batch identity, and source generation; coincident
Addresses remain distinct occurrences. Availability is filtered by Range without
deletion. Completion clears active Ripple identity and retains both prospects.
Retarget, Escape, takeover, and source replacement publish nothing. No prospect
is persisted, stored in Session, entered into semantic history, or appended to
Traversal Trace.

### 8.2 Explicit Playback ownership

A Playback transport contains:

```ts
{
  observationPolicy: "panorama" | "center-only",
  ratePolicy:
    | { kind: "fixed", wish: number }
    | { kind: "textured" },
  requestedRate: number,
  actualRate: number
}
```

Plain `Space` creates:

```text
observationPolicy = panorama
ratePolicy = fixed 1×
```

`Shift+Space` creates:

```text
configured fixed wish: observationPolicy = center-only, ratePolicy = fixed
Textured Playback:     ratePolicy = textured; observationPolicy is Panorama
                       only with a complete symmetric side-rate triplet
```

Observation policy does not derive from numeric rate. A fixed Shift wish that resolves to `1×` remains Center only.

A native Center Play event may create an ordinary Panorama Playback session at the adapter’s actual native rate. If that actual rate is incompatible with the fixed side relation, the Panorama suspends; ordinary Center playback continues.

### 8.3 Rate authority

Three rate facts remain distinct:

- **wish** — persisted fixed intent, or the Textured log-compressed target;
- **requested** — the nearest currently offered rate sent to the adapter;
- **actual** — the rate confirmed by the adapter’s playback-rate event.

The actual-rate event updates only transport runtime and Panorama availability. It creates no new semantic Playback transaction.

Fixed wishes resolve against positive offered rates in logarithmic distance, because rate distance is multiplicative. An exact tie prefers the offer nearer `1×`, then a deterministic numeric tie. If available rates expand, the fixed wish is retained and an active fixed Shift playback retunes when a closer offer appears.

Textured Playback requests:

```text
wish = 1 - 0.25 × log₂(effective Weight at Cursor)
```

The media adapter’s offered rates provide the real bounds. Textured Playback is
the sole playback mode that reads effective projection Weight. Its Panorama
remains eligible while the players support a symmetric Tail/Center/Lead rate
triplet. At ladder ends Center continues alone.

### 8.4 Retry, wrap, and settlement

Retry preserves the active observation and rate policies and re-resolves the
current offer. Each pass gets one retry if the decoder misses its entry.
An unconfirmed Context contributes no Ripple endpoints.

YouTube can return a preceding keyframe for a requested Address. At rest,
Cursor can show this displacement. Neither a stationary keyframe nor an
unchanged clock left over from before a paused seek creates a Native Go.
During Playback, frames before entry and a stale End from a
preceding lap contribute no watched passage. While a wrap awaits its first
sample, Range Start supplies the next operator, rate and Panorama relation.
Pause before the first Play confirmation cancels that request.

A proper-Range wrap:

1. rebases the same transport at Range Start;
2. preserves observation policy;
3. resolves the stored fixed wish again or derives Textured Playback Weight at Range Start;
4. requests that rate;
5. preserves Panorama availability or suspension from explicit ownership and actual compatibility;
6. adds no history.

No stale pre-retune transport object may own the wrap.

Playback settlement uses the transport’s departure, parent Current Neighborhood, return model, current Cursor, and completed cycles to commit at most one semantic transaction. Watched coverage extends or preserves existing Active Span coverage and never shortens it. A completed proper-Range cycle covers the Range. Full-video playback stops at source end.

### 8.4b Ghost Traversal and the Traversal Trace

Video Cartography distinguishes four temporal orders: source time, Timeline Space, semantic history, and the Traversal Trace — the order in which the reader actually encountered source Addresses. Only the fourth records where the reader has been, as opposed to what the world was.

Traversal Trace is an append-only, source-scoped ledger of traversal records. A record holds directed units: a jump has only the two Addresses occupied, while a span was continuously observed and may be recalled at any Address inside it. A route writes to it when the reader comes to occupy a different Address; editing the world without moving — renaming, reweighting, creating a Pin, toggling a Group — writes nothing, and programmatic placement never writes.

A detected native seek during Playback separates two watched passages. Ghost can recall the departure and arrival of the seek. The seek contributes no interior Addresses. This distinction belongs to Traversal Trace. Playback still settles once and the Active Span remains contiguous.

Semantic history and the Traversal Trace are different orders, and traversing one is a route through the other: an Undo or Redo that puts the reader at a different Address writes one occurrence like any other movement, and one that only changes the world writes nothing. A held or coalesced gesture writes one sequence that keeps its reversals, because collapsing a Step run to its endpoints erases the shape the reader remembers. A Current drag writes one movement: the ground under the pointer is a search for a place, exactly as a Ghost scan is, and only the release is an arrival.

Hold `G` for Ghost Traversal. Arming alone captures no Anchor, writes no
history and leaves Playback running. The first Left/Right press or whole
wheel notch settles pending work, captures Current as the fixed Anchor and
freezes the projection, Effective Step Distance and one readable stream.

```text
past LIFO ← Current → future LIFO
```

Past is stored chronologically and read backward from the newest occurrence of
Current. Future prospects are stored transiently and exposed newest-first. Thus
the last completed Ripple is the first Ripple forward Ghost traverses. A new
gesture always resolves a new stream; no cross-gesture cursor continues.

Left or wheel down reads backward. Right or wheel up reads forward.
Each plain arrow press or wheel notch reads one occurrence. Native arrow
repeat is ignored. Either input can continue a scan begun with the other.
Release `G` to accept or press Escape to cancel. Reversing is
fluid across the historical/future boundary and never switches reader, action,
or presentation. Trace directions may move either way through source time.
Watched passages are subdivided by the frozen Step law, so expanded ground
yields finer recall while watched boundaries stay exact. A long passage keeps
its full reach. The frozen read stores runs of positions on each constant-Weight
segment and resolves a requested position as needed. An Address the active
Range excludes is unavailable rather than clamped, and Ghost never leaves
Focus, widens Range, or opens Full Video.

Ghost restores no historical Pins, Sections, Groups, Weights, titles, visibility, Focus, Range, Step Distance, topography state or Guide selection. What it produces is an ordinary Active Span between the Anchor and the recalled Address, so Switch End, Retain, Release and Focus act on it exactly as they would on any other.

With Automatic Context enabled, successive Ghost Candidates retarget one
Context Window. Motion and sound can help the reader recognize a moment.
The observation appends no Traversal Trace evidence. Escape stops it and
restores the Anchor. With Automatic Context off, recall stays silent.

The scan is transient: accepted Session Current and semantic history remain at
the Anchor while a Ghost Candidate, preview Active Span, and preview Current
Neighborhood follow the frozen read. Cancellation changes nothing and consumes
nothing. Releasing a historical Candidate commits one semantic transaction and
appends the ordinary Anchor-to-Candidate traversal. That new occurrence becomes
the newest historical pivot for the next gesture; no special Ghost Trace kind or
cross-gesture read state exists.

Releasing over a Traversal Prospect reruns canonical Go against the accepted
Session. Only successful Go commits Current, ordinary Neighborhood and Active
Span, one semantic-history entry, and one ordinary Traversal Trace movement;
only then is the selected prospect consumed by exact identity. That movement is
now on the backward side of Ghost's stream, while the other Ripple endpoint
remains on the forward side. A refused or cancelled Go leaves semantic state
and the prospect unchanged.

### 8.5 Native-player accessibility

A single Play button occupies the middle of Center at rest. It starts the participating phases in the same gesture and yields the picture once Playback is running. Native seek, captions, settings, volume, quality and fullscreen controls remain accessible.

Keyboard focus on a button, form control, menu item, slider, or other native Space owner keeps its native activation. Reader-background `Space` remains the universal playback toggle.

A focused control keeps only the keys it can act on, which is a question about the keystroke and not about the element's tag. Text entry — a text field, a number field, or an editable region — keeps every key while the caret is in it, and `Escape` returns them. Every other control keeps its own activation key and nothing further: a checkbox, a selector, or any other chosen-from control never absorbs an operator letter merely by holding focus. Working in a side panel therefore never disarms the map, and no hotkey requires clicking the Timeline first to revive it. A selector's open list is the browser's own surface and owns the keyboard until it closes.

## 9. Guide lifecycle and persistence

### 9.1 Creation, duplicates, and deletion

Following a Section endpoint in Guide reveals its Pin. Following an ownership entry on a Pin reveals that Section. Both follow identity across Group visibility and leave the Session, Timeline Selection and playback unchanged. Keyboard focus follows the newly revealed row. Unlink opens the new independent Pin for editing.

Retain Pin retains Current as an explicit Pin. Retain Section retains a positive Active Span using existing exact endpoint Pins when available or creates endpoint Pins. Duplicate identity is determined canonically, not by visual proximity. Duplicate Retain selects the existing object.

Guide renames, Weight changes, Group changes, Pin moves, Section moves, unlink/link, and deletion are ordinary Session transactions and use the same operations from every surface. Deleting the Section targeted by weight relaxation clears that bypass presentation. Deleting a focused Section leaves Focus through the same containing-Range law as other exits.

### 9.2 Chapters

Chapters are transient candidates parsed from offered text. They may be
previewed, navigated with Go, composed into an Active Span, or explicitly
retained with their title. They never enter Guide persistence, Section
Weighting, Effective Projection, or Pin traversal before retention.
The Chapter containing Cursor, or Current at rest, owns the location mark.
A cut belongs to the Chapter it starts. The last Chapter includes the source
end. A rejected offer leaves the previous partition intact.

### 9.3 Recovery result

Loading Guide data returns an explicit result:

```ts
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

Current data is inspected before older fallbacks. A valid record for the video and duration loads intact. Recognizable damaged records may be repaired. Preserve the original before replacing a record that loses or changes data during repair.

If a higher-priority record is unreadable and an older record is valid:

- the unreadable evidence is quarantined under a distinct key before fallback can be rewritten as current;
- preservation is reported only when the quarantine write succeeds;
- failure sets `safeToRewriteCurrent = false` and disables destructive overwrite for that source in the current session;
- a migrated or sanitized Guide is rewritten only when original evidence is safe.

An empty Guide status distinguishes “no saved Guide existed” from “saved data could not be recovered.” Storage read and quarantine-write failures follow the same non-destructive rule.

### 9.4 Persistence boundary

Accepted Guide edits save against the last known revision of this video. Leaving an unchanged Guide performs no write. A competing revision keeps the existing save and puts the local edit in a separate Conflict copy. A failed write is reported and its draft survives source changes within the open page. A recovery result that forbids rewrite remains authoritative for the session.

Preferences persist separately and do not rewrite source Guide data.

### 9.5 Guide files

Export the retained Guide, including source identity, as versioned JSON.
Reject an incompatible file before confirmation. A valid import replaces the
Guide as one reversible edit and keeps Current and Range. Preserve the
previous saved Guide before replacement. Saved copies use the same validation
and confirmation as file import.

## 10. Source-boundary integrity

### 10.1 Generation-owned loading

Every requested source receives an immutable request:

```ts
{
  generation,
  videoId,
  startSeconds,
  metadataStartedAt
}
```

Generation increments for every request. The YouTube adapter snapshot reports its actual loaded `videoId` when available. Initialization requires all of:

- request generation and video ID still match the current request;
- adapter loaded video ID matches the request;
- duration is finite and positive.

A stale state, duration, or CUED event from source A cannot initialize source B. Metadata retries retain the same immutable generation and identity.

### 10.2 One source-transition boundary

The source transition boundary resolves each owner before preparing the new video.

- settle or cancel the active Step sequence according to its existing law;
- settle Nudge before its timer can checkpoint;
- cancel Current, Pin, Section, and Range drags to their origins;
- settle old Playback when safe and cancel Context;
- cancel active Ripple and clear all source-scoped Traversal Prospects; an
  incomplete observation has published no batch;
- clear native Go, programmatic placement, player-pause claims, and metadata retry;
- close dialogs and Pin-cluster menus;
- persist safe settled Guide changes;
- clear Chapters, Timeline selection, Guide Selection, aligned Pins, Shift layers, direct preview, Panorama runtime, and weight relaxation;
- reset source identity, Session, transport, offers, and physical side sources;
- only then ask the adapter to prepare the new source.

Player error and ordinary source replacement use the same boundary. No old Address, retained ID, timer, transport, preview, or history entry may reach the new Session.

## 11. Route convergence

Every visible route is an adapter to one semantic consequence:

- Matrix click and keyboard keys call the same Refine, Reopen, Step, Switch End, Release, Retain, and Focus operations;
- Timeline Pin click and Guide Pin Go call the same exact movement;
- Timeline Section click and Guide Section selection install the same Active Span;
- Timeline and Guide Pin/Section movement call the same Guide kernel operations;
- Timeline wheel, off-map wheel, keyboard, and Guide controls call one Nudge operation and settlement owner;
- typed Address and pointer movement differ only in candidate acquisition and boundary policy, then converge on the same canonical move;
- Retain duplicate detection has one identity rule;
- Group deletion copy and mutation consume one deletion plan;
- geometry, Weight Gradient, navigation, preview, and Textured Playback consume one effective projection.
- bare Shift-click Ripple and bare click Go consume the same pointer inversion;
- prospect settlement consumes canonical Go and ordinary traversal recording.

Previews are dry runs or pure projections. They cannot maintain parallel target arithmetic. When commit occurs, the same operation that supplied the preview consequence owns the canonical state transition.

Hover and keyboard focus expose the same consequence without seeking media.
Refine shows the departure it preserves or redraws. Reopen shows the new
directional targets on the existing ticks. Switch End identifies the opposite
endpoint and its restored scale. Focus and Relax Weights each show their own
operand, even when the Active Span differs from the acquired Section.

## 12. Invariants and completion gate

The following are release invariants:

- source time is the only stored temporal coordinate;
- Range, Current Neighborhood, Active Span, Pins, Sections, Context, and Panorama Frames remain source-contiguous;
- Effective Weight and every Effective Projection segment are positive;
- source↔Timeline mapping is continuous and invertible;
- at most one Group is shown on the Timeline, while any number may Use Weights;
- Section Weighting is retained Guide state; weight relaxation is transient comparison state;
- all effective spatial consumers agree on one projection;
- the physical matrix has three equal rows and columns, with Retain at row 3 column 2;
- Retain label, preview, availability, key route, and pointer route agree with Shift state;
- Release clears both the semantic residue and Timeline Selection without collateral mutation;
- observation policy is explicit and independent from rate;
- actual playback rate comes from the media adapter;
- Panorama suspension never prevents ordinary Center playback or native controls;
- each gesture owner creates at most one Undo checkpoint;
- source generations and transition boundary prevent cross-source state;
- damaged Guide evidence is never overwritten without successful preservation;
- new Panorama defaults do not overwrite valid saved settings or restrict available settings;
- advanced layers can be ignored without making the ordinary player incomplete.

The complete release proof is a clean locked install followed by:

```bash
npm ci
npm run verify
```

After this gate passes, further work is driven by observed use rather than speculative modes or abstractions.
