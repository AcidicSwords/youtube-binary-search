# Video Cartography

**A spatial comprehension workspace for video.** See the phases. Map the whole.

Video Cartography keeps YouTube Source Time exact while adding three optional
ways to work with it:

- **Panorama** relates nearby Tail, Center, and Lead phases.
- **Temporal Topography** projects the ordered source into positive, invertible
  Timeline Space.
- **Guide** retains Addresses as Pins and relations as Sections.

The Center remains an ordinary YouTube player. Native seeking, captions,
settings, volume, and fullscreen stay accessible.

## Start

Paste a YouTube URL or video ID and choose **Load**. URL start times are honored.
Plain `Space` plays or pauses a `1×` Panorama. `Shift+Space` invokes either:

- **Fixed Shift Playback:** Center-only at the configured rate.
- **Textured Playback:** Effective Weight selects Center rate; Panorama remains
  when the player supports the symmetric Tail/Center/Lead rate triplet.

The confirmed player rate is authoritative. Unsupported side rates fall back to
Center-only without ending playback.

## Panorama

```text
Tail | Center | Lead
```

Outside playback, the three panes preview the relation relevant to the active
operation: Step and Go destinations, Refine/Reopen candidates, Section
Start–midpoint–End, Pin neighborhoods, or direct-manipulation candidates.
Automatic Context temporarily shows its clipped Window boundaries while Center
follows Current or the ordinary Cursor.

During Panorama Playback the sides cycle between Inner and Outer Offsets.
**Freeze Panorama** preserves the attained relation; **Stretch Panorama**
continues from it. New users begin with:

```text
Inner 0.25 s · Outer 2.5 s
Tail 0.75× | Center 1× | Lead 1.25×
```

These defaults do not restrict the available settings or replace saved values.

## Timeline and Guide

Section Weightings allocate Timeline Space while source order and duration stay
authoritative. Overlaps compose multiplicatively. The Weight Gradient shows
compression or expansion; the Source-Time Grid shows the exact projected
spacing. Drawing, hit testing, dragging, Step, Refine, Reach, spatial readouts,
and Textured Playback all consume the same Effective Projection.

`X` **Relax Weights** for the acquired Timeline Section, or for the complete map
when no Section is acquired. Press it again on that scope to **Restore Weights**.
This comparison is transient and never edits retained Section Weightings.

A Pin owns one Address and identity. A Section connects two Pin identities and
owns one Group and Section Weighting. Shared endpoint identity moves connected
Sections together; Unlink makes an independent Pin, and a deliberate armed snap
can link it again. One Group may be shown on the Timeline; independently, any
number may **Use Weights**. New Guides begin at `Group 1`.
**Show on Timeline** governs presentation; **Use Weights** governs projection
participation.

## Operators

```text
Q  Refine Backward    W  Reopen          E  Refine Forward
A  Step Backward      S  Switch End      D  Step Forward
R  Release            T  Retain          F  Focus / Unfocus
```

- `Q/E` refine toward a projected midpoint; Shift performs Local Refine.
- `A/D` or arrows Step through Timeline Space; Shift traverses retained Pins.
- `W` restores the Current Neighborhood to Range.
- `S` switches Active End and restores its Endpoint Frame.
- `R` releases the Active Span and Timeline Selection.
- `T` retains Current as a Pin; `Shift+T` retains a positive Active Span as a
  Section. Exact duplicates are selected, not recreated.
- `F` focuses the acquired Section or Active Span; invoke again to unfocus.

Direct dragging and Guide controls resolve through the same operations as keys
and buttons. Nudge is exact Source-Time adjustment. Alt **Carry** translates the
acquired retained object through the same displacement as compatible traversal.
Guide **Extend Span** is a separate one-shot composition action.

## Ripple and Ghost

`Shift+click` bare Timeline ground to **Ripple**-observe an Address through the
ordinary Context transport. Current does not move. The ordinary Cursor shows
the observation; there is no Ripple-specific Timeline marker. Only a completed
observation publishes its End and Start as newest-first future prospects.

Hold `G` and wheel to scan one frozen stream:

```text
past LIFO ← Current → future LIFO
```

Scanning changes nothing. Historical settlement records one ordinary movement
and becomes the newest past occurrence. Future settlement uses ordinary Go and
consumes only the exact prospect after success. Escape cancels without settling.

## Shortcuts

| Keys | Action |
| --- | --- |
| `Space` | Play/pause `1×` Panorama |
| `Shift+Space` | Fixed or Textured Playback |
| `Shift+click` bare Timeline | Ripple observation |
| `Q` / `E` | Refine backward / forward |
| `Shift+Q` / `Shift+E` | Local Refine backward / forward |
| `A` / `D`, `←` / `→` | Step backward / forward |
| `Shift+A` / `Shift+D`, `Shift+←` / `Shift+→` | Previous / next Pin |
| `W` / `S` | Reopen / Switch End |
| `R` / `T` / `Shift+T` / `F` | Release / Retain Pin / Retain Section / Focus |
| `X` | Relax or restore scoped Weights |
| `Z` / `C` | Undo / Redo |
| `[` / `]` | Decrease / increase Step Distance |
| `,` / `.` | Nudge backward / forward |
| `I` / `O` | Guide / Operators and State & Settings |
| Hold `G` + wheel | Ghost scan |
| `Alt` + compatible traversal | Carry Timeline Selection |
| `Esc` | Cancel active manipulation or close transient UI |
| `?` | Shortcut help |

## Run locally

Use Node.js 20 or newer.

```bash
npm ci
python -m http.server 8000
```

Open `http://localhost:8000`. Run the complete release gate with:

```bash
npm run verify
```

Authority flows from [CLOCKWORK.md](CLOCKWORK.md) and
[LEXICON.md](LEXICON.md) through the executable operator grammar and semantic
owners. [SPEC.md](SPEC.md) defines behavior; [IMPLEMENTATION.md](IMPLEMENTATION.md)
maps it to modules; [INTERFACE.md](INTERFACE.md) defines visible interaction;
[VALIDATION.md](VALIDATION.md) defines the release proofs.
