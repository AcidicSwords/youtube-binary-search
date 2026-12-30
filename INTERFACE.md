# Video Cartography — Interface Grammar

The interface presents one source video as a Viewer, a Temporal Topography, and
one optional command rail. Every route resolves to canonical Session state;
surface-local selection and previews never become a second model.

## Workspace

Before a source loads, the reader offers the URL field, Load and four
starting shortcuts. The Timeline appears once the source has a duration.

The persistent reading surface is vertically ordered as follows.

1. source loading and Guide/Operators rail controls;
2. the Tail–Center–Lead Panorama;
3. the Timeline;
4. the optional command rail.

Above 900 CSS pixels the Viewer and Timeline stay beside the rail. It shows
either the full-height Guide or Operators followed by State & Settings. The rail can
collapse completely, releasing its width to the panoramic surface. `I` opens or
closes Guide; `O` opens or closes Operators and State & Settings. Switching the rail
changes presentation only. Opening a rail places keyboard focus on its
heading. Space still observes. Tab enters the controls in that rail.

On load, the wide rail opens Operators for a source with no Pins or Sections.
A source with saved Pins or Sections opens Guide. Saving the first Pin leaves the
matrix in place. An explicit choice of Guide, Operators or a collapsed rail
takes precedence on later loads.

On compact layouts Guide becomes a modal sheet with a scrim and focus trap. The
reader behind it is inert until Guide closes. Narrowing the window hides
the default side rail without covering the reader. An explicit choice to open
or close Guide survives resizing, as does an edit in progress. Operators
remain in the reading flow.
On compact screens with enough height or room for three pictures side by
side, the map and controls scroll together below the video.
The central Play target stays on the picture. A swipe starting on a repeating
control scrolls without acting. A touch acts once on release or begins repeating
after a stationary hold. Mouse and keyboard presses act immediately.
`O` brings the matrix into view. On phones with a scrolling tools area it
keeps a frozen Panorama Window within reach above the keys. The bottom row
may need a short scroll. `?` reveals Keyboard in State & Settings.

## Panorama

With room for three players, Center is slightly larger than either side pane.
The side panes are equally sized, equally separated and vertically centered.
Their edges show the change of offset while the controls stay still. At
540 CSS pixels or less in the Viewer, Center comes first with Tail and Lead
paired below. In the compact touch layout the Panorama control joins the bar
above Center. Panorama starts on unless a saved choice says otherwise.

Each pane's top bar contains identity, Address and one local visibility action.
Center also reports Panorama state. The central Play button starts all
participating phases together and clears the picture once Playback begins.
The readout beneath Center describes the Frame at rest and offers
`Freeze Panorama` or `Stretch Panorama` during the cycle. Remembered tuning
lives in State & Settings.

Center is audible. Tail and Lead are muted projections of the same video.
The native control bar remains available during idle, Context and Playback.

### Panorama Frame

When ordinary playback is not running, the panes form a stable directional
slideshow around Current:

- Step is the default: Tail and Lead show the exact weighted backward and
  forward Step destinations.
- Refine shows the next weighted backward and forward midpoints.
- Reopen shows the midpoints made available by the reopened Current Neighborhood.
- Automatic Context fixes Tail and Lead at the Context Window edges even
  between observations. A Ripple temporarily frames the pointed Address,
  including when Automatic Context is off.
- a retained Section shows Start, weighted midpoint, and End while Current owns
  that midpoint.
- direct Pin manipulation centers the Pin between its weighted Step targets.
- direct Section manipulation shows Start, the midpoint in Timeline Space,
  and End on the map held at pickup.
- a Range drag shows Start, Current within those bounds, and End.

Direct manipulation has first preview ownership, Context second, and the last
applicable operator third. Hover and keyboard focus preview operators on the
Timeline without seeking any player. A brief highlight on the arriving
side’s header shows the direction of travel. The pictures stay visible
through a reversal. Reduced motion omits the highlight.

A dotted underline on a Frame clock means the picture is still unconfirmed.
The clock gives the requested Address. The previous picture stays visible.
An unconfirmed side cannot start a Step. The matrix, shortcuts and a Step
already under your hand continue at their usual pace. A player can report
its new time before the image appears, so check the picture itself when
placing a fine boundary.

Tail and Lead act as Step controls only when their displayed Frame explicitly
offers a Step-to-Address activation or a live playback relation. Context,
Refine, Reopen, and direct-edit Frames remain informative; their side images do
not disguise another operator. Pointer release on an actionable side gives
`Space` back to observation. Deliberately tabbing to that side gives it
`Space` and `Enter` for Step. Hover or keyboard focus on an actionable
picture previews that Step on the Timeline. During playback the destination
follows its edge of the Panorama Window. Losing the picture removes that
prediction. Shift changes the matrix and leaves the pictured destination
intact. While a Step is held, the movement takes the place of the prediction.
After keyboard activation, a control that keeps focus previews its next use.

### Panorama Cycle

During ordinary Panorama playback, Tail and Lead cycle between one Inner and
one Outer source-time offset around Center. The conservative shipped setting is:

```text
Inner 0.25 s · Outer 2.5 s
Tail 0.75× · Center 1× · Lead 1.25×
```

This is a high-coherence default, not a universal optimum. Wider offsets and
stronger provided rate pairs remain selectable, and existing saved values remain
unchanged.

`Freeze Panorama` preserves the attained relation and phase while Center continues.
`Stretch Panorama` continues from it. A side without enough Range room for the
Inner Offset parks at the boundary. Its picture can still offer a Step.
If neither visible side has room to cycle, Center reports **Parked** and
disables Freeze and Stretch. Either side can cycle alone.

Open brackets on the Timeline mark the two live Step destinations. Read
their Addresses beneath Center, and each gap in seconds beneath its
picture. Freeze closes the outline. The two Addresses become a **Retain**
button beside **Stretch Panorama**. Press it for an untitled Section, or
use the Guide form to name it. Either way the Window continues to follow the
moving pictures and the saved Section stays at the captured Addresses.
The button leaves any draft in the Guide untouched. If either edge is lost, the
outline disappears and that choice stays disabled until both return. An
already selected source never falls back to a different passage.

Plain Space owns Panorama playback at fixed `1×`. Shift+Space invokes either
Fixed Shift Playback or Textured Playback. Fixed is Center-only even when its
configured wish is `1×`. Textured Playback reads Effective Weight and keeps
Panorama when the offered rates provide a complete symmetric
Tail–Center–Lead triplet. At an unsupported rate, Center continues alone without
ending the Playback transaction; Panorama returns when compatibility returns.

## Temporal Topography

The Timeline is one weighted map with this visual order:

```text
free and shared Pins
main Range / Current Neighborhood / Active-Span track
source ruler
bounded Section relationship tree
```

Equal Source-Time intervals are not necessarily equal Timeline distances. The
exact Source-Time Grid reveals that difference: closer lines indicate
compression and wider lines indicate expansion. Violet and teal show
compression and expansion from the local product. A neutral overlap stays
clear. Color fades within the edges of the affected interval.

Point to the ruler or focus Current to read Effective Weight in the space
reserved for Duration. The status strip names the participating Sections and
Groups, including hidden Groups. Leave the map to return to Duration.
On compact screens a slim strip below the pictures repeats Current, Cursor
and Active Span while the track is out of sight in the scrolling tools.

Duration reports the source length. Timeline allocation reports how
much map distance that length receives relative to neutral. Omit the
factor at neutral. Use compact scientific notation for very large or
small ratios so changing scale keeps the track under the pointer.

A Section keeps its identifying hue for the life of the loaded source.
Successive identities are separated by the golden angle at a common
OKLCH lightness to limit the difference in contrast between blue and
yellow wires. Removing a neighbour, reordering, changing Weighting or using
Undo leaves the other hues stable. The Guide tint follows the stored
Section Weighting. The map follows Effective Weight at each Address.

Each layer also has a cue independent of colour.

- Range is the admissible ground.
- Current Neighborhood is a band between its local bounds.
- Active Span is the surviving directional relation.
- Current is the semantic Address and carries its own label.
- Cursor follows physical observation, including Ripple.
- Ripple adds no Address, Context Window or prospect marker.
- Panorama Window joins the two observed Addresses. Its edges open during
  the Cycle and close into a striped band on Freeze. If either visible
  side loses its destination on Freeze, the pair reads **Window unavailable**
  until both return. A failed Retain leaves the Guide untouched.
- Pins and Section wires show the retained topology.
- Previews of operators and direct manipulation are transient.

One visual channel has one meaning. Object identity uses a marker, an acquired
Timeline operand uses background fill, Active-Span participation uses a
separate inset edge, keyboard focus uses the focus ring, and Link candidate or
armed state uses an outline/glow. These channels compose instead of overwriting
one another.

In forced colours the Source-Time Grid still shows expansion and compression.
System colours redraw Current, Cursor, the directional span, the Play glyph
and the wires. A free Pin has a filled dot, an endpoint has an open ring,
and a cluster keeps its count. A thicker wire distinguishes acquisition
from a Guide row opened for inspection.

Each playback observation places Cursor, the Window and the moving
extents together. They stay put until another observation or a change of
map. During Relax, Restore, Focus and Unfocus, the passive Source-Time Grid
shows how the spacing changes. Each line follows one instant. The ruler
and hit targets already use the destination map. Reduced motion places the
grid there immediately. The legend follows the width
of the map. Relaxing Weights keeps the track at the same height and leaves the
Cursor readout in place. A preview that still has an operand follows the
changed map. At rest the two thin violet marks are the next Refine targets.

The Guide and Timeline share one preview. Hover or keyboard focus on a
Section identifies its title, wire and visible extent. A Pin identifies one
Address, including when chosen from a cluster. Focus clips an overlapping
Section and hides marks entirely outside the view. Leaving a temporary hover
restores the keyboard preview. Locating an object this way never acquires it,
scrolls the other surface or changes history.

### Timeline interaction

- Point to bare ground inside Range to read the Address on the ruler.
  Keep the pointer still and press `X` to see what that pixel now means.
  Reading alone leaves the video, selection and history untouched.
- Plain Go on bare ground clears Timeline Selection and lands at the inverse
  source Address. Hold Alt to Carry the acquired Pin or Section instead.
- `Shift+click` on bare ground acquires Ripple at the addressed position,
  observes one clipped Context Window, and leaves Current unchanged. Shift on a
  retained object remains owned by that object. Only successful completion
  publishes the Window endpoints as future prospects; cancellation, retarget,
  takeover, and source replacement publish nothing.
- A Pin click acquires that Pin and moves Current to its exact Address. Dragging
  past the threshold moves the Pin instead.
- A Section click acquires that Section, makes its complete extent the Active
  Span, and returns Current to its weighted midpoint.
- A Section wire is its own control. An end grip reaches up to a quarter
  of its width and shortens where Weight brings the source midpoint close
  to that end. An end clipped by Focus offers translation only. A short
  wire keeps its exact length inside a wider hit area.
- Shift-wheel and drag use the same grips. Turn over either end to Nudge
  its Pin or over the middle to Nudge the entire Section. A steady pointer
  keeps its target for one wheel series even when the object moves away.
  Hold Shift over the map to see that target and any shared or hidden owners.
  Open a Pin cluster to reach an individual Pin. Punctuation still acts on
  Timeline Selection or, with none, Current.
- Current drag is Step, not Go. It preserves the traversal relation and commits
  only on release.
- Range handles face outwards below the track. The Current grip sits above
  them so all three remain reachable at a shared pixel.
- A drag keeps the point first held. Pressing or releasing Shift changes the
  precision of the next displacement without moving that point. A held
  Pin stays distinct inside a cluster. A held wire keeps its lane. The
  ruler follows the grip even if a boundary stops it short of the pointer.
- Range handles edit Range only when Focus does not own those boundaries.
- Escape resolves one tier per press. It cancels a direct drag or Ghost
  Candidate and stops a repeating Step or Nudge at the last accepted
  position. An active Ripple, ordinary Context or Playback stops before
  the underlying panel closes. Text editing and modal dialogs keep their keys.
- Hold `G` for Ghost Traversal. Press `←` or scroll down to go back.
  Press `→` or scroll up to go forward, including into Ripple futures.
  Release `G` to accept the Candidate. Holding `G` alone lets playback continue.

### Ghost Traversal

Ghost is drawn with what is already there. The Address the reader began at
becomes the fixed Anchor and reuses the departure marker; the moving Address is
explicitly a Ghost Candidate while accepted Current remains at the Anchor. Its
preview relation is an Active Span. Historical recall marks that relation as
recalled, and future positions use that exact same Ghost presentation.

The recalled path itself is never drawn. It exists operationally and becomes
perceptible one arrow press or wheel notch at a time. Drawing every occurrence would confuse
source order with encounter order, and would turn an invisible recognition
operator into a history editor.

Scanning and landing are different events. Historical release records the
ordinary Ghost-Anchor-to-Candidate movement, making that new occurrence the next
gesture’s newest historical pivot. Future release uses ordinary Go, consumes
that exact future only after success, and makes the moved Current available on
the backward side. Escape changes no semantic state and consumes nothing.

With Automatic Context on, one Context Window follows successive Candidates.
Motion and sound can identify the moment. The observation adds nothing to
the Traversal Trace. With Automatic Context off, recall stays silent.

Section wires are greedily lane-packed. The visible relationship band is bounded
to five lanes; deeper overlap scrolls inside it, and no two Sections share a
control. If a change of scale moves the wire with keyboard focus to another
lane, the band scrolls just enough to reveal it. Faint dotted relations
connect the wire's ends and source midpoint
to the same instants above. Overlapping Weights can put this dot far from
the visual middle. Selecting the Section works from its Timeline midpoint.
Dragging the middle translates the whole Section. Dragging an end adjusts
its Pin. The cursor and bright dot show which part a drag will move.

Nearby Pins cluster before their hit regions overlap. Each cluster sits halfway
between its outer Pins. A run of close Pins keeps distinct local controls along
the Timeline, each within a hit diameter of its members. Activating a cluster opens
a vertically ordered, wheel-scrollable menu. Each row follows the same rule as a
single Pin: click Goes to that exact Pin; drag moves that exact Pin. Arrow keys,
Home, End, and Escape operate the menu. Keyboard focus follows the Pin when
`X` changes the scale. If its mark joins a cluster, the menu opens on that
member. If it separates again, the mark itself has focus. Carry can put two
Pins at one Address. The menu still returns to the Pin just chosen.

## Operators

The matrix is a physical square with nine equal cells in exact `QWE / ASD / RTF`
order:

| Key | Operator | Shift meaning |
|---|---|---|
| Q | Refine Backward | Local Refine Backward |
| W | Reopen | — |
| E | Refine Forward | Local Refine Forward |
| A | Step Backward | Previous Pin |
| S | Switch End | — |
| D | Step Forward | Next Pin |
| R | Release | — |
| T | Retain Pin | Retain Section |
| F | Focus / Unfocus | — |

The first row discriminates, the second traverses or changes viewpoint, and the
third resolves the current relation into absence, retained structure, or active
scope. Holding Shift or arming **Shift layer** changes five labels, keycaps
and previews together. The latch applies to the next eligible matrix button.
A plain `D` still Steps when the button reads `⇧D` Next Pin. Physical Shift
consumes neither the matrix latch nor Guide’s Extend Span.

### Reading a prediction

Hover or Tab to a matrix button or Relax Weights. The Timeline shows the
proposed point or extent. The status line gives the same consequence as the
button's accessible name. Errors stay visible. Leaving restores the result
of the last action. Previewing moves no player and creates no history.

During playback the moving clocks keep both decimal places, including on
whole seconds. The digits change in place. A fixed endpoint keeps its
short form so you can follow the moving end while reading the comparison.

- Refine identifies the end it keeps. Hold Shift over the same button to see
  Local Refine start at Current and reach the same midpoint.
- Operators names the acquired Nudge target. A bare Range stop keeps it.
  With Alt held, point at a destination or focus a movement to read where
  Carry would put it, including a limit or a boundary held by Focus.
- Reopen moves the two Refine ticks to their proposed positions. Current and
  the Active Span stay put.
- Switch End names the other endpoint and the scale it would restore.
- Focus shows its proposed Range. Relax Weights shows the acquired Section
  or the complete map. After acquiring a parent Section and opening a child
  from Guide, `F` can frame the child while `X` still acts on the parent.

### Retain

`T` always means `Retain Pin`: Current is the operand. `Shift+T` means `Retain
Section`: a positive Active Span is the operand, and the action is disabled
without one. The shifted action creates a Section; before retention the source
relation is still called the Active Span. Duplicate retention selects and
reports the exact existing Pin or Section.

The Guide forms can name a Pin or Section. A Section can also use two selected
Pins at distinct ends or the frozen Panorama Window. The form shows the
shortcut only when the direct command would use the same source and title.
Submitting a new title with Enter returns the keyboard to the map, or to
the active tab inside the compact Guide. The direct commands leave drafts
and explicit sources in place.

### Release and Focus

Release clears the Active Span and the Timeline Selection. It
preserves Current, Current Neighborhood, Range, Focus, Guide Selection, retained topology,
Weights, playback preferences, and Weight relaxation. Clearing only a
presentation operand creates no history; clearing the semantic Active Span is
Undoable.

Focus makes an acquired Section or Active Span the active Range and drawn
world. Unfocus restores the saved Range. Focus never edits Weight or the
Weight-relaxation scope. While focused, spatial boundary changes that cannot be
expressed honestly are refused; exact Guide edits remain available.

### Relax Weights

The compact `X` action lives below the square but inside Operators, before
history. It is not a tenth matrix cell and does not live in the Timeline header.
Its contextual label is `Relax Weights` or `Restore Weights`, with the exact
Section or complete-map scope shown beside it. The Timeline heading reports
`Relaxed Weights` for as long as relaxation is in force. For example, after
relaxing a Section and pressing Release, that Section stays relaxed. The next
`X` applies to the complete map. Reacquire the same Section to restore it.

An acquired Timeline Section scopes the action to that Section. With no acquired
Section, it scopes the complete map. It changes geometry, Source-Time Grid, Weight Gradient,
Step, Refine, adaptive Reach, hit testing, and explicitly Textured Playback
together, while the stored Weighting display remains unchanged. It creates no
history entry and sends no direct player command.

## Guide

Guide Selection is inspection and exact editing. Timeline acquisition is the
spatial operand for `X`, Nudge, Carry, and direct manipulation. A Guide click and
a Timeline click can establish the same Active Span, but only the latter
acquires the Timeline object. Clicking bare Timeline ground clears that
acquisition without closing the Guide row.

The expanded row shows Guide Selection. The line above Guide names the
Timeline Selection, including its kind, or reads `None` when only the Guide
has a selection. Its full title also gives the next `X` action and scope.
With neither selection it reads `Structure and Chapters`.

For example, retain a parent Section and open a child through Guide. `F`
can focus the child's Active Span while `X` still acts on the parent.
Take the child from its Timeline wire to acquire it too. `R` releases the
Timeline Selection and Active Span while leaving the Guide row open.

A plain Guide click replaces the Active Span with the clicked Pin, Section,
or Chapter extent. Physical Shift or Guide's one-shot `Extend Span` latch grows
the existing Active Span to include it. The Guide and matrix latches are independent;
using one cannot consume the other.

### Files

Open **Files** in the Guide header to export or import this video's Guide.
Export writes a JSON file. Import checks the video and map, then asks for
confirmation. **Previous** entries restore a saved Guide from before an
import. **Conflict** entries restore edits kept separately after two tabs
changed the same map. The date and time distinguish copies. Each replacement
is one Undo step. A warning in Guide stays visible if saving fails.

### Sections

Each Section row shows title, source extent, duration, Weighting, and membership
once. Selecting the row expands exact Start and End Address controls plus Focus,
Weighting and Group. Rename and Delete remain beside the title. Start and End
labels reveal their actual Pins in the Pins tab. Hovering or focusing Unfocus
in either the Guide header or editor shows the Range it will restore.

Groups are a flat Section partition. At most one Group uses **Show on Timeline**,
and showing none is valid. **Use Weights** is independent: any number of Groups
may contribute Weights while hidden. Hiding the shown Group removes its Sections
and endpoint Pins from the Timeline but does not change Use Weights.
The stored attribute remains **Section Weighting** whether or not its Group uses
Weights; the two Group controls never edit it.

Every Group can be renamed. The last Group cannot be removed. Removing another
Group moves its Sections to the real heir named in the confirmation and result;
if that move would collide with an existing Section in the heir, removal is
refused. The default Group has no special deletion immunity.

### Pins

Pins are divided into `On Timeline` and `Hidden`, but every Pin remains
navigable and exactly editable in Guide. A Pin row shows title, Address, Section
reference count when nonzero, Rename, and Delete. Its editor lists every owning
Section by Start or End and extent. It includes the Group when needed to tell
owners apart or identify a hidden Section. Choose a name to open that Section
in the Sections tab. A shared Pin has a separate `Unlink` next to each name.
Following these links in either direction keeps your place, Timeline Selection
and Focus. Keyboard focus follows the revealed row. Activate the row to Go.

Hover or focus a Pin to trace its visible Section wires. If two independent
Pins share one Address, Next Pin and Previous Pin both show the count and
move there. Choose the individual Pin before editing it.

Unlink opens the new independent Pin at the same Address. A selected Section’s
Active Span follows its own ends through the split. To join a single Section
endpoint to another Pin, choose **Link**, inspect the Target Pin and confirm.
Only compatible Pins in Range are offered, including those in hidden Groups.
A single match at the exact same Address is offered first. When more than
one matches, choose explicitly. One Undo reverses both movement and Link.

On the Timeline, drag the independent endpoint near a valid Pin. Amber is a candidate; remaining on
the same target arms a green relation; only release after arming merges identity.
Passing through or releasing early performs ordinary movement.

### Chapters

Chapters are chapter Addresses offered from pasted text, not retained structure.
After a video loads, **Offer chapters** opens for a timestamped description.
A successful offer folds the form away. An invalid replacement leaves the
previous list and its marks in place. **Clear** withdraws them.

The Chapter at Cursor, or Current at rest, has a blue edge. The list keeps its
scroll position as playback crosses a cut. Hover or keyboard focus previews
the visible portion of a Chapter using the same Timeline marks as Sections
and Pins. **Show on timeline** draws the list without adding controls.

A Chapter click establishes its Active Span or goes to its single Address.
Shift or **Extend Span** composes it like any other extent. **Retain** keeps
the title and opens the resulting Section or Pin in Guide. Keyboard focus
follows that row. Only retained objects participate in Weight and traversal.

### Exact Address controls

Guide Address inputs accept canonical timecode or seconds. Enter commits a
valid draft and returns the keys to the map. Escape discards a draft. A
malformed timecode, a typed Address outside Range or an edit that would
collapse or reverse a Section leaves the saved Address intact. The adjacent
minus/plus buttons repeat while held and settle as one Nudge transaction.
Nudge and drag can bring an endpoint already outside Range back toward it
in stages. Spatial drag and exact input share the same Panorama preview
and canonical mutation.

## State & Settings

State & Settings contains remembered configuration, grouped by the question it
answers:

- Active Range and Range tools;
- Current Neighborhood state;
- manual Step distance or adaptive `1/32`, `1/16`, `1/8` of weighted Range;
- source-time Fine Nudge distance;
- Automatic Context and the shared source-time Context Duration;
- fixed or effective-Weight-following Shift playback;
- Panorama Inner/Outer offsets and symmetric Cycle rate.

**Play after navigation** starts off. Context Duration starts at five seconds
and remains adjustable while off. Shift-click bare Timeline ground to hear
a Ripple at that duration. Turning Automatic Context off during a Ripple
leaves the Ripple running. Changing duration retargets the same observation.

Step distance is Timeline Space; at neutral Weight one unit equals one source
second. Nudge and Context are source time. Panorama offsets are physical
observation. Changing one setting does not rewrite another dimension.

## Keyboard and modifier reference

| Input | Consequence |
|---|---|
| Q / E | Refine Backward / Forward |
| Shift+Q / Shift+E | Local Refine Backward / Forward |
| A or Left / D or Right | Step Backward / Forward |
| Shift+A or Shift+Left / Shift+D or Shift+Right | Previous / Next Pin |
| W | Reopen |
| S | Switch End |
| R | Release |
| T / Shift+T | Retain Pin / Retain Section |
| X | Relax / Restore Weights for acquired Section, otherwise complete map |
| F | Focus / Unfocus |
| Space / Shift+Space | Panorama playback / Fixed or Textured Playback |
| Alt + compatible operator | Carry the acquired retained object |
| , / . | Nudge backward / forward |
| Shift+wheel | Nudge the object under pointer, otherwise acquired operand or Current |
| Shift+drag | Precision direct manipulation |
| [ / ] | Previous / next Step preset |
| Z / C | Undo / Redo |
| I / O | Guide / Operators and State & Settings |
| Shift+click bare Timeline | Ripple observation without moving Current |
| Hold G + Left / Right or wheel down / up | Ghost backward / forward |
| ? | Keyboard reference |
| Escape | Cancel active gesture, then stop or close the topmost transient layer |

The matrix follows the physical letter keys. Rolling from one held Step to
the other keeps one gesture until release. After the initial hold, Step
repeats every 100 ms. A tap leaves 240 ms for the next tap to join the same
gesture. While pending, the Active Span shows exactly what stopping would
keep, including the passage left by a reversal. Tab enters the native Center player and skips muted
iframes. Side Step is available on the pane when the Frame offers it.

Space is captured only from reader background. A deliberately focused button,
menu item, slider, form control, compact Guide, or dialog retains its native
keyboard behavior. After Center state changes, iframe focus is released so
reader hotkeys work without another Timeline click.

## Accessibility and target integrity

Every form control has an accessible name and every button declares its type.
Operator keys are visible and exposed through `aria-keyshortcuts`. Contextual
disabled states state the missing operand. `aria-pressed` communicates Shift,
Panorama, Group, and Weight-relaxation state.

Fine and coarse pointers share visual marks but use different hit geometry.
Coarse Pin and Section targets are at least 48 pixels. The visible Pin or Section
wire and its centered hit region are one control, so clicking what is drawn does
not fall through to bare Timeline Go. Responsive panels contain their own
overflow; the application does not grow vertically for dense Guide structure.
