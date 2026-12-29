# Video Cartography

Video Cartography is a spatial comprehension workspace for video: **see the
phases; map the whole**. It makes a linear source available through four related
surfaces without changing the source itself:

- **Panorama** places nearby Tail, Center, and Lead phases in perceptual relation.
- **Temporal Topography** maps the whole ordered source into navigable Timeline
  Space.
- **Guide** retains discovered Addresses as Pins and relations as Sections.
- **Operator Matrix** supplies a small grammar for discriminating, traversing,
  retaining, and focusing those relations.

The source remains authoritative. The instrument changes how its order can be
perceived, traversed, and represented—not what the source contains.

## Design laws

- Source Time is authoritative.
- Timeline Space is positive, continuous, ordered, and invertible.
- Depth comes from composition of small primitives, not bundled modes.
- Direct manipulation accepts perceptual intent and settles exact canonical state.
- Ordinary video-player capability remains accessible.
- Advanced mechanisms are optional.
- Operators exclude alternatives and leave one contiguous Active Span residue.
- No operation mutates an unrelated state dimension.
- One semantic consequence has one implementation, even when several routes
  reach it.

## One source, three temporal relations

**Source Time** says where material exists. **Timeline Space** says how much map
distance that material occupies. **Traversal Trace** says in what order the
reader actually encountered it. Semantic history is separate again: it records
changes to the working state, not the route through the source.

Range bounds ordinary operation. Current is the committed Address. The Current
Neighborhood provides a Backward Bound and Forward Bound around Current. Each
navigation operation excludes alternatives and leaves an **Active Span**: one
positive contiguous relation with an Active End and an Endpoint Frame at each
end. Reopen restores Range-level discrimination; Switch End restores the
opposite Endpoint Frame; Release removes provisional relation without erasing
retained knowledge.

## Panorama

```text
Tail | Center | Lead
```

Center is the audible, actualized phase. Tail and Lead are optional muted views
of nearby phases. Their co-presence expresses temporal relation, not literal
simultaneity.

Outside playback, the Panorama Frame presents the relation most relevant to the
last operation. Step and Go show directional Step destinations; Refine and
Reopen show directional midpoint candidates; a Section shows Start, its spatial
midpoint, and End; Pin manipulation shows the candidate and its neighborhood.
Automatic Context can hold the clipped Window boundaries in view between
moves. The default leaves the operator’s destinations visible. A deliberate
Ripple temporarily frames the pointed Address in either setting.

During Panorama Playback, Tail and Lead cycle symmetrically between Inner and
Outer Offsets. Freeze preserves the attained relation; Stretch continues from
it. A side that is hidden, unavailable, or cannot maintain the minimum relation
does not participate in the cycle barrier. The conservative new-user defaults
are `0.25–2.5 s` and `0.75× | 1× | 1.25×`; the wider settings remain available
and existing preferences remain valid.

## Temporal Topography

Each Section owns a positive **Section Weighting**. A Group’s **Use Weights**
state decides whether its Sections participate. At an Address, participating
Weights multiply into **Effective Weight**. Integrating that positive relation
produces Timeline Space, so no source region can collapse, reverse, or become
unreachable.

One **Effective Projection** serves every spatial consumer: Timeline geometry,
Weight Gradient, Source-Time Grid, hit testing, drag conversion, Step, Refine,
adaptive Reach, spatial readouts, and Textured Playback. Focus installs the
chosen extent as Range and fills the viewport with it. The same projection
still measures every distance inside it. Fixed playback ignores Weight.

The violet/teal Weight Gradient communicates compression or expansion
perceptually. The projected Source-Time Grid communicates its exact spatial
consequence. `X` performs transient **Relax Weights** for an acquired Section or
the complete map; a second `X` restores the same scope. Relaxation never edits a
Section Weighting, enters history, or persists.

## Guide

A Pin owns identity and one Address. A Section is an edge between two Pin
identities, with one Group, title, and Section Weighting. Shared Pin identity
makes connected Sections move together; merely coincident Pins remain
independent. Unlink duplicates identity at the same Address. Deliberate armed
snap on drag can link it again.

Every Section belongs to exactly one Group. At most one Group is shown on the
Timeline, including the valid state in which none is shown. Any number of Groups
may independently **Use Weights**, even while hidden. New Guides start with
`Group 1`; saved user labels are preserved exactly.

These are separate relations: **Show on Timeline** governs presentation;
**Use Weights** governs participation in Effective Projection.

Guide Selection supports inspection and composition. Timeline Selection is the
spatial operand for direct manipulation, Carry, and Section-scoped Relax
Weights. Chapters are transient source structure until explicitly retained.

## Operator Matrix

The visible, physical, and semantic geometry is exactly:

```text
Q  Refine Backward    W  Reopen          E  Refine Forward
A  Step Backward      S  Switch End      D  Step Forward
R  Release            T  Retain          F  Focus / Unfocus
```

The rows form a progression:

1. discriminate—Refine, restore the wider Neighborhood, Refine;
2. traverse or change viewpoint—Step, Switch End, Step;
3. resolve—remove the provisional relation, retain it as structure, or make it
   the active world.

`T` retains Current as a Pin. `Shift+T` retains a positive Active Span as a
Section. Shift also selects Local Refine and retained-Pin Step traversal. The
Matrix Shift latch, physical Shift, Guide Extend Span latch, and Alt Carry
modifier are distinct owners. Only a matrix button consumes its Shift latch.
The shifted keycaps show which keyboard chords perform the same actions.

A prediction should expose the next distinction. Compare the departure
preserved by Refine with the one drawn by Local Refine. Reopen offers new
midpoints, Switch End restores the opposite endpoint’s scale, and a pending
Step shows what a reversal would leave. Focus and Relax Weights can name
different extents at the same moment.

Carry translates the acquired retained object through the exact displacement of
a compatible traversal, within structural bounds and in the same transaction.
It does not define a second movement kernel. Ghost and Relax/Restore live inside
Operators but outside the square because they inspect traversal order and
projection participation rather than occupying a matrix role.

## Observation and traversal

Current is committed semantic position. Cursor is the Address being observed by
media away from Current. Candidate is an uncommitted destination. Keeping those
roles distinct prevents observation from becoming accidental navigation.

Plain `Space` requests a `1×` Panorama. Fixed Shift Playback uses the configured
rate and remains Center-only, even at `1×`. Textured Playback intentionally reads
Effective Weight. It keeps Panorama when the player offers a complete symmetric
Tail–Center–Lead rate triplet and falls back to Center-only otherwise. The
confirmed player rate—not the requested rate—is authority.

Automatic Context starts off. Enabling it lets the reader hear a Current or
Ghost Candidate already reached. **Ripple** remains available either way.
A Shift-click on bare Timeline ground inverts through the Effective Projection and observes
the ordinary clipped Context Window without moving Current. It uses the ordinary
Cursor and introduces no Ripple-specific Timeline object. Only successful
completion publishes End then Start as newest-first, source-scoped Traversal
Prospects. Cancellation, retarget, takeover, and source replacement publish
nothing.

Traversal Trace is the append-only chronology of accepted Current-changing
routes and watched passages. Context and Ripple observation add no evidence.
Hold `G` and use Left/Right or the wheel to scan one frozen Ghost read.

```text
past LIFO ← Current → future LIFO
```

Past is chronological evidence read backward; futures are unresolved Ripple
prospects exposed newest-first. The scan is provisional and reversible.
Historical settlement records the ordinary Anchor-to-Candidate movement, making
the new occurrence the next pivot. Future settlement uses canonical Go and
consumes the exact prospect only after success. Ghost never restores an old
Guide, Range, Focus, Weighting, or semantic world.

## Operational cycle

```text
load and play the source
→ perceive nearby phases through Panorama
→ Refine, Step, Go, or manipulate directly
→ verify the contiguous Active Span through Context and Panorama Frame
→ Retain locations and relations in Guide
→ shape Timeline Space with Section Weightings
→ compare through Relax/Restore and Focus when useful
→ observe possible futures with Ripple
→ traverse realized past and unresolved futures with Ghost
```

The application remains complete as an ordinary YouTube player, keyboard-driven
Center player, player plus Operators, player plus Guide, or the complete
instrument. It is not a non-linear editor, automatic summary, or claim that a
reader’s map is inherent in the source.
