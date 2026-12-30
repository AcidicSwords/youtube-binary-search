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

[Open Video Cartography](https://acidicswords.github.io/youtube-binary-search/).

Paste a YouTube URL or video ID and choose **Load**. URL start times are honored.
YouTube may show a poster at first. Even before Play, a movement requests
a still picture at the new Address.

On a wide screen, a video with no Pins or Sections opens with **Operators**
beside the pictures. A saved map opens with **Guide**. Press `O` for Operators
or `I` for Guide. Your choice holds as you work.

Plain `Space` plays or pauses a `1×` Panorama. `Shift+Space` invokes either:

- **Fixed Shift Playback:** Center-only at the configured rate.
- **Textured Playback:** Effective Weight selects Center rate; Panorama remains
  when the player supports the symmetric Tail/Center/Lead rate triplet.

The confirmed Center rate is authoritative. If its rate ladder cannot support
a symmetric pair, Center continues alone without ending playback.

### Make a first cut

Pick a change you can recognize. Say two parts touch at the start and
separate once. Press `E` to look halfway across the map. If they still
touch, try `Shift+E` to look ahead. If they have separated, try `Shift+Q`
to look back. Each local move keeps the passage from the picture you just
saw to the new one. Press `S` to compare the two ends.

When one end shows contact and the other shows clearance, press `Shift+T`.
The Section now records what you know, including the interval that remains
uncertain. `F` fills the Timeline with it. `F` again restores the old Range.
In Guide, name the Section for the question it answers.

## Panorama

```text
Tail | Center | Lead
```

Outside playback, the three panes preview the relation relevant to the active
operation: Step and Go destinations, Refine/Reopen candidates, Section
Start–midpoint–End, Pin neighborhoods, or direct-manipulation candidates.
Navigation starts silent. For a short listen after each move, turn on
**Automatic Context** in State & Settings. Tail and Lead then show the
clipped Context Window around Current, even after Center returns to rest.
Use Play in the middle of Center or `Space` to start all three phases together.

During Panorama Playback the sides cycle between Inner and Outer Offsets.
New users begin with these settings.

```text
Inner 0.25 s · Outer 2.5 s
Tail 0.75× | Center 1× | Lead 1.25×
```

At these rates the gap opens by 0.25 s per second. The panes take nine seconds
to stretch from Inner to Outer, then nine to return when Range allows.
**Freeze Panorama** keeps the gaps as all three pictures advance.
**Stretch Panorama** continues in the same direction. Compare the seconds
under each side with the width of its part of the Window. Even a fixed
gap can stretch on the map as it enters a weighted passage.

Follow the brackets on the Timeline. They show the **Panorama Window**
between the two pictures you can Step to. Freeze closes the outline. Press
**Retain** on the time pair beside **Stretch Panorama** to keep the passage
as a Section while all three pictures continue. To give it a title, choose
**Panorama Window** in the Guide’s **Retain Section** form. Both actions
take the two Addresses at the moment you press. If either side is unavailable,
the Window waits for both pictures.

When you move while paused, a dotted clock marks a requested picture that
the player has yet to confirm. You can keep navigating with the keys. Wait
for the picture itself before deciding where to put a fine boundary.

## Timeline and Guide

Section Weightings allocate Timeline Space while source order and duration stay
authoritative. Overlaps compose multiplicatively. The Weight Gradient shows
compression or expansion; the Source-Time Grid shows the exact projected
spacing. Drawing, hit testing, dragging, Step, Refine, Reach, spatial readouts,
and Textured Playback all consume the same Effective Projection.

Point at the ruler or focus Current to see why an interval has its width.
For example, `1.25 × 4 = 5×` means each second there receives five Timeline
units. The strip under the pictures names the contributing Sections, even
when a Group is hidden.

`X` **Relax Weights** for the acquired Timeline Section, or for the complete map
when no Section is acquired. Press it again on that scope to **Restore Weights**.
This comparison is transient and never edits retained Section Weightings.

A Pin owns one Address and one identity. A Section connects two Pin identities and
owns one Group and Section Weighting. Shared endpoint identity moves connected
Sections together. **Unlink** gives one Section its own Pin at the same Address.
To join it again, choose **Link** in the Pin editor and confirm the target.
You can also drag the endpoint to a Pin and pause until the link turns green.
One Group may be shown on the Timeline. Independently, any
number may **Use Weights**. New Guides begin at `Group 1`.
**Show on Timeline** governs presentation; **Use Weights** governs projection
participation.

Hover or focus a Pin to trace its visible Sections. If several Pins share
the same Address, `Shift+A` and `Shift+D` take you there from either side.
Choose a Pin in the cluster or Guide to edit it.

To inspect a boundary without leaving your place, open a Section in Guide
and choose **Start** or **End**. Its Pin lists the Sections that meet there.
Choose a Section in that list to open its editor, even in a hidden Group.
Only activating the main row takes you there.

### Start from Chapters

Open **Guide → Chapters**, paste the timestamped video description and choose
**Offer**. Hover or tab to a Chapter to see its extent on the Timeline.
Choose it to work inside that Active Span. Shift-click a second Chapter
or use **Extend Span** to include the passage between them. Press `F` to
focus the result.

**Show on timeline** draws the whole list. Use **Retain Section** to keep
one Chapter with its title, or `Shift+T` to keep the Active Span you made.
The offer itself clears when you load a video.

### Keep a Guide

The browser saves a separate Guide for each video. Open **Guide → Files →
Export Guide** to take the Pins, Sections, Groups and Weightings with you.
Load the same video before using **Import Guide**. Confirming replaces the
map in one undoable edit. **Files** keeps the previous saved Guide.

If two tabs edit the same map, look in **Files** for a **Conflict** copy.
Reopen the video to see the saved Guide, then choose the copy to restore it.
If saving fails, export any unsaved work before closing the page.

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
- `F` focuses the Active Span, using the acquired Section when its ends match.
  With no Active Span, it can focus the acquired Section. Press again to unfocus.

Hover or Tab to an operator to see its effect without moving the pictures.
Hold Shift to compare the two choices on the same map. The **Shift layer**
button changes the next eligible matrix button. Keyboard shortcuts always
use the physical modifier.

Tap `D` then `A` quickly. The Active Span shows the passage you just crossed
even when you return to the starting Address. During a held Step or Nudge,
`Esc` stops at the latest accepted position. One Undo reverses that gesture.

Direct dragging and Guide controls resolve through the same operations as keys
and buttons. Nudge is exact Source-Time adjustment. Alt **Carry** translates the
acquired retained object through the same displacement as compatible traversal.
Guide **Extend Span** is a separate one-shot composition action.

### Try the same arrival two ways

Start at 0:00 on a 1:40 video at uniform Weight. Imagine a change somewhere
between the beginning and the middle. `E` tests 0:50. If the change has
already happened, try 0:25 next. What you keep depends on the question.

| From 0:00 | Current | Active Span | `S` goes to |
| --- | --- | --- | --- |
| `E` then `Q` | 0:25 | 0:00–0:25 | 0:00 |
| `E` then `Shift+Q` | 0:25 | 0:25–0:50 | 0:50 |

Use `Z` after the second Refine to try the other reading. `S` twice returns
to the same end with its local scale. `F` fills the Timeline with the Active
Span. `Shift+T` keeps it as a Section.

Weight changes where the cut falls. Give just the first 20 seconds a
Weight of `2×` and start again. Both routes now reach 0:15. The end you
kept is either 0:00 or 0:40. Try another `Q` on each route. Both reach
0:07.5, but the second route still needs 0:40 in the Neighborhood.
The next forward midpoint depends on how much you kept.

Replace that Section with one covering the first 25 seconds at `4×`. In Full Video they occupy
100 of 175 Timeline units. From 0:00 with the Neighborhood reopened, `E`
lands at 0:21.875, halfway across that map. At the 25-second boundary, equal
intervals immediately before and after Current occupy four times as much
space on the left as on the right. Press `X` to compare them at equal width.
The pictures keep their order and the stored Weight stays intact.

Try the inverse. Point at the center of the track. On this weighted map
the ruler reads 0:21.88. Keep your hand still and Relax Weights. The
same point now reads 0:50. A click takes you there. A Shift-click lets
you listen around that point while keeping Current.

## Ripple and Ghost

`Shift+click` bare Timeline ground to hear a **Ripple** at that Address.
Ripple uses the ordinary Context transport even with Automatic Context off.
**Context Duration** starts at five seconds. Each side clips independently
at Range. The Cursor follows the observation while Current stays put.
Only a completed Ripple makes End and then Start available to Ghost.

Hold `G` and press `←` or scroll down to go back through encounters.
Press `→` or scroll up to go forward. Try that immediately after a Ripple
to visit its End, then its Start. Release `G` to accept the Candidate.

```text
past LIFO ← Current → future LIFO
```

Scanning leaves Current and history intact. Historical settlement records
one ordinary movement and becomes the newest past occurrence. Future settlement uses ordinary Go and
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
| Hold `G` + `←` / `→` or wheel | Ghost scan backward / forward |
| `Alt` + compatible traversal | Carry Timeline Selection |
| `Esc` | Stop a hold, cancel a drag or preview, stop observation, or close a panel |
| `?` | Shortcut help |

## Run locally

Use Node.js 20 or newer.

```bash
npm ci
./node_modules/.bin/playwright-core install chromium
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
