# Video Cartography — Glossary

This reader-facing glossary is derived from the normative naming authority in
`LEXICON.md`. If wording differs, the lexicon wins.

- **Source** — the authoritative linear audiovisual sequence.
- **Source Time** — the coordinate in which durable temporal facts are stored.
- **Address** — one finite position in Source Time.
- **Range** — the contiguous source extent admissible to ordinary operation.
- **Current** — the committed semantic Address.
- **Cursor** — the transient Address currently being observed away from Current.
- **Candidate** — an uncommitted Address proposed by an active gesture.
- **Current Neighborhood** — Backward Bound, Current, and Forward Bound at the
  present discrimination scale.
- **Active Span** — the positive contiguous provisional relation left by
  navigation, selection, or composition.
- **Active End** — the Active Span end currently occupied by Current.
- **Endpoint Frame** — the Current Neighborhood and Neighborhood Basis associated
  with an Active Span end and restored by Switch End.
- **Timeline Space** — the positive, continuous, invertible spatial coordinate
  derived from Source Time.
- **Effective Projection** — the single Source-Time↔Timeline-Space map after Use
  Weights, Section Weightings, and Weight relaxation are resolved.
- **Temporal Topography** — the source presented through the Effective
  Projection, Weight Gradient, Source-Time Grid, and retained topology.
- **Section Weighting** — the positive factor stored on one Section.
- **Weight** — one currently operative Section Weighting contribution.
- **Effective Weight** — the product of participating Weights at an Address.
- **Timeline Allocation Factor** — projected Timeline extent divided by its
  Source-Time extent.
- **Weight Gradient** — the violet/teal perceptual field that communicates the
  sign and strength of compression or expansion.
- **Source-Time Grid** — regular Source-Time lines projected into Timeline Space;
  their spacing is exact metric evidence.
- **Timeline Ruler** — sparse labelled Addresses for reading source position.
- **Relax Weights / Restore Weights** — transiently omit or restore one selected
  Section contribution or all contributions without editing retained state.
- **Pin** — a retained Address with identity and optional title.
- **Section** — a retained positive edge between two Pin identities, with one
  Group and Section Weighting.
- **Group** — one flat partition of Sections. **Show on Timeline** controls the
  sole visible Group; **Use Weights** independently controls participation.
- **Timeline Selection** — the Pin or Section acquired from the Timeline for
  spatial actions.
- **Guide Selection** — the Group, Pin, Section, or Chapter inspected in Guide.
- **Retain Pin / Retain Section** — `T` retains Current as a Pin; `Shift+T`
  retains a positive Active Span as a Section.
- **Unlink / Link** — split one shared endpoint identity at the same Address /
  merge an independent endpoint into a Pin chosen in Guide or armed by a drag.
- **Refine** — move to a projected midpoint on one side of Current.
- **Local Refine** — shifted Refine retaining only the immediate movement.
- **Reopen** — restore the Current Neighborhood to Range.
- **Step** — move a configured distance through Timeline Space.
- **Step Reversal** — a coalesced Step that returns to its departure after
  visiting a positive envelope; that envelope becomes the Active Span.
- **Go** — move directly to a known Source Address.
- **Nudge** — move Current or retained topology by a precise Source-Time quantum.
- **Switch End** — make the opposite Active Span end Current and restore its
  Endpoint Frame.
- **Release** — clear the Active Span and Timeline Selection without collateral
  mutation.
- **Focus / Unfocus** — install a Section or Active Span as Range and viewport /
  restore the saved Range.
- **Extend Span** — grow the Active Span to include a selected Guide object.
- **Carry** — translate the Timeline Selection through the same Timeline-Space
  displacement as a compatible traversal, in the same transaction.
- **Panorama** — Tail, Center, and Lead presented as one local perceptual surface.
- **Panorama Frame** — the stable operator, Context, or direct-manipulation
  Tail–Center–Lead presentation outside Panorama Playback.
- **Panorama Cycle** — bounded expansion and contraction of operational Tail and
  Lead offsets during Panorama Playback.
- **Panorama Window** — the source relation bounded by Tail and Lead.
- **Freeze Panorama / Stretch Panorama** — preserve attained Cycle offsets /
  continue the Cycle from that relation.
- **Context Window** — the independently Range-clipped source interval used by
  Context Playback.
- **Automatic Context** — optional observation around Current or a Ghost
  Candidate. It starts off and creates no traversal evidence.
- **Context Duration** — the requested Source-Time length of the Context
  Window, shared by Automatic Context and Ripple. The default is five seconds.
- **Playback** — voluntary observation that can settle an Active Span. A native
  seek can separate watched passages within one Playback transaction.
- **Observation Policy** — explicit ownership by Panorama or Center-only.
- **Rate Policy** — Fixed or Textured derivation of a requested Center rate.
- **Requested Rate** — the offered rate sent to the adapter; not proof of
  acceptance.
- **Actual Rate** — the rate confirmed by the adapter’s rate event.
- **Textured Playback** — Shift playback whose requested Center rate reads
  Effective Weight. It keeps Panorama only with a complete symmetric side-rate
  triplet and otherwise continues Center-only.
- **Traversal Trace** — the append-only, source-scoped chronology of accepted
  reader movement and observed passages.
- **Trace Position** — one readable historical position in a frozen Ghost read.
- **Ghost Anchor / Ghost Candidate** — Current where a Ghost gesture begins /
  the uncommitted Address being previewed.
- **Ghost** — hold `G` and use Left/Right or the wheel to scan
  `past LIFO ← Current → future LIFO`.
  Historical settlement appends ordinary movement; future settlement uses Go.
- **Ripple** — bare-Timeline Shift-click observation through ordinary Context.
  It remains available with Automatic Context off and uses the ordinary Cursor.
- **Traversal Prospect** — a transient future identity published only after a
  Ripple completes successfully and available to Ghost newest-first.
- **Ripple Start Prospect / Ripple End Prospect** — the exact clipped Context
  boundaries; End is offered before Start for the newest completed Ripple.
- **Chapter** — transient creator-authored source structure that becomes durable
  only through explicit retention.
- **Load Generation** — immutable source-request identity used to reject stale
  player and metadata events.
- **Source-transition boundary** — the one boundary that settles or cancels all
  old-source owners before initializing the replacement source.
- **Guide Recovery** — non-destructive versioned loading that quarantines damaged
  evidence before fallback and refuses unsafe overwrite.
- **Semantic History / Undo / Redo** — committed Session transactions, distinct
  from Traversal Trace and transient presentation.
