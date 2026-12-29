# Working on bintana-draw

A Bintana application, so the rules of that tree apply: forms are JSON, one
class per form, handlers are `<Control>_<Event>`, and there is no build step.
The runtime is a separate checkout; `bintana` on the `PATH` is the one this
project presumes.

Inside a form's instance methods the names its `.form` declares are in scope,
so the code writes `Canvas.Redraw()`, not `this.Canvas.Redraw()`; everything
else -- model fields, methods, a control made in code -- keeps `this.`. A
static factory such as `ConfirmForm.ask` has no form yet and keeps
`dialog.BtnSave`. The runtime must be one with the form scope
(`JS_SetFormScopeHandler`).

```
bintana .
bintana . examples/flow.draw
bintana check --strict .
BINTANA=/path/to/build/bintana tests/run.sh
```

`tests/run.sh` runs both checks and then the self-check under `xvfb-run`.

## The files that matter

- `Diagram.js` — the book, its pages, each page's layers, and the geometry.
  `Document` holds the pages and the active index; `Diagram` is one page. It
  imports no widget and is exercised with no display.
- `Library.js` — the shape library: normalized stamps, insertion, and the
  `.btlib` / `.draw` / `.drawio` / `.mxlibrary` importers.
- `Stencil.js` — a draw.io stencil set (`<shapes>`) read as vector library
  items: paths, rects, ellipses, paint colours and arcs as cubic Béziers.
- `StencilCatalog.js` — the curated, license-checked URLs the downloader may
  fetch. AWS, Azure and GCP are absent on purpose.
- `StencilsForm.*` — the downloader's modal form: a `TreeView` grouped by
  category, a filter over names and shape words, and its `HttpClient` part.
- `DrawioImport.js` — a draw.io file mapped onto a `Diagram`, compressed pages
  included: `Zlib.Decompress(..., { Raw: true })` over the Base64, then the
  percent escapes draw.io puts around the XML.
- `Render.js` — the only painter code. The screen and the export are the same
  routine with different transforms.
- `Gestures.js` — what a press becomes while the button is down: a table with
  one `{ move, end }` per kind of drag, and the preview each one paints.
  `MainForm.press*` chooses the gesture; a new one is an entry here.
- `Arrange.js` — guides, align, distribute, order, and `movingPieces`, which
  says what a move takes along. Arithmetic over a `Diagram`, no widget.
- `ShapeCatalog.js` — default sizes, and the palette's categories, names and
  other words to find a shape by.
- `Templates.js` — the diagrams a blank page offers, drawn by a function each.
- `StartCards.js` — their cards. `MainForm.showStart` decides when they show.
- `ShapePalette.js` — the shape buttons, made from that catalogue, their filter
  and the drag to the canvas.
- `QuickConnect.js` — the arrows around the pointed shape: where they are, which
  is under a point, where the next shape goes. The drag is `quick` in
  `Gestures.js`.
- `Typing.js` — from the key name `KeyPress` gives to the character it writes.
- `Recovery.js` — the copy of unsaved work and the mark that says its window is
  alive. `MainForm` decides when to keep, drop and offer it.
- `RecentFiles.js` — the recent list, read again before each write because
  another window may have changed it.
- `Style.js` — copying a look. A property a shape or a line gains goes in one of
  its lists.
- `SvgPainter.js` — the painter calls `Render.js` makes, written as SVG. A new
  call there needs its method here.
- `SidePanels.js` — `PageStrip` and `LayerList`: rows made in code, with a name
  that turns into a field. They report to an `owner`; the document and the undo
  step stay in `MainForm`.
- `MainForm.js` — the tool, the selection, the file and the undo history. No
  drawing beyond the overlay text editor.
- `MainForm.form` — menus, actions, toolbar, palette, canvas, properties
  panel, page strip and status bar.

## Traps this project has already met

- **A `DrawingArea` has no natural size.** HAlign Fill leaves it at its declared
  100×100. `fitCanvas()` gives it the stage's allocation **once**; `Fill` adds
  every later change on its own, and resizing it again counts the change twice
  (a narrowed window had a canvas narrower than its stage).
- **What floats over the stage is a layer of `StageStack`**, an `Overlay`, and
  not a child of `Stage`: there its size would be a floor for the window.
- **The templates show only on an untouched page**, `isUntouched()`, and never
  as a dialog. Taking one is like opening a file: no undo step, nothing to
  save. Its words are `Locale.Text` literals in `Templates.js`.
- **Assigning `ToggleButton.Active` raises `Click`.** `chooseTool` sets a
  `syncingTools` guard or the palette recurses until the stack ends.
- **Assigning `ColorButton.Value` raises `Change`.** `syncingColors` is the
  same guard.
- **A handler whose control name is misspelled is silently dead.** The
  self-check asserts every handler in `wiring()` from the form side.
- **A form another class opens needs its `.form` beside the project too.** The
  self-check has symlinks for the main forms; a new form without one is a class
  with no controls (`LstStencils` was undefined until `StencilsForm.form` was
  linked into `tests/selfcheck`).
- **A `ListBox` in a `Scroller` needs a vertical arrangement and `VExpand`.**
  Without `Arrangement: "Vertical"`, `VExpand: true` and `VAlign: "Fill"` the
  list is only two rows tall and the rest is blank. `LibraryScroll` and the
  stencil list both set them.
- **One gesture is one undo step.** Snapshot on the press, `pushUndo` on the
  release; never per `MouseMove`.
- **Alignment guides are a second snap, after the grid.** `guideMove` and
  `guideResize` nudge a grid-snapped rectangle onto a neighbour's edge or
  centre; the alignment wins, so a snapped shape may sit off the 10-unit grid.
  The guide lines live in `this.guides` and are cleared on release, cancel and
  Escape.
- **A menu accelerator is taken before the focused control sees the key.** With
  a shape selected, Delete in the page name deleted the shape. A handler that
  returns early is too late: the key is already swallowed. A *disabled* action
  lets it through, so every text field and spin box calls `setTyping` from its
  `GotFocus` and `LostFocus`, and a new field must too. `editingOwnsKeys()`
  stays as the guard for a command reached some other way.
- **The inline editor is a `TextEditor`, not a `TextBox`.** A `TextBox` has no
  newline and lost the breaks of an imported label. Enter is caught in
  `KeyPreview`; `KeyPress` arrives after the editor has taken it.
- **The wheel does not say which keys are down.** `ctrlDown` comes from the last
  motion and from `Form_KeyPress`/`Form_KeyRelease`.
- **`setStatus` is a notice that wins over the selection count** until the next
  selection, tool or press clears it. Call it after `select` and `chooseTool`.
- **Tool icons are filled paths.** GTK recolours a symbolic icon's fill and not
  its stroke, so `icons/bd-*-symbolic.svg` draw their outlines as shapes.
- **Translations are extracted from literals.** A message goes through
  `Locale.Text` as a single string; the extractor cannot see a concatenation.
- **The self-check references the real sources with `../../`**, not copies:
  `bintana check` scans the whole tree and duplicate exports are a warning.
- **A library item is normalized and carries its own ids and group.**
  `ShapeLibrary` subtracts the top-left corner, keeps shape ids for its own
  edges, and `insert` remaps those ids and every group id into the target
  page. `group` is what the Library panel's `TrvLibrary` tree groups by: "My
  shapes" for Add selection, the file or set name for imports. The filter
  reads `name` and `group`. The library is UI state under
  `Application.ConfigDirectory`, not part of the document and not undoable.
  The preview is a scratch `Diagram` built the same way, so it renders with
  `drawExport` instead of a second painter.
- **The right panel is a Notebook.** `PropsPage`, `LayersPage` and `LibraryPage` are
  sibling pages; controls keep their names, but a new right-side panel must be
  added as a page rather than as another sibling of `RightTabs`.
- **An imported `.drawio` is not the save path.** `this.path` stays empty and
  `importedFrom` keeps the source for the title and the Save As name; otherwise
  Ctrl+S would write JSON over the original XML.
- **A layer is part of the page, the active layer is not.** `Diagram.layers`
  carries name, visibility and lock, and every shape and edge names one. The
  active layer lives on the form; `ensureActiveLayer` puts it back after an undo
  or an open. A hidden layer is out of the bounds and out of hit testing; a
  locked one is drawn but `canSelect` refuses it, and an edge whose endpoint
  hides hides with it.
- **Text alignment is stored in lower case and the painter wants Title case.**
  `s.textAlign` is `"left"`, `"center"` or `"right"`; `Painter.Text` wants
  `"Left"`, `"Center"` or `"Right"`, and a wrong one is a `RangeError` from the
  native call, not a silent fallback.
- **A group is a selection rule, not a container.** `shape.group` is an id;
  `select` and `toggleSelection` expand it through `expandGroups`, so every
  gesture sees the whole group. Moving and copying work because the selection
  holds every member; resizing does not, because more than one shape is
  selected and handles only appear for one. A paste must remap group ids, or
  the copy joins the original group.
- **An image is pixels in the document, not a path.** An `image` shape keeps
  its base64 in `image`, so the `.draw` travels alone; `Render` decodes it once
  per base64 text and `drawShape` fits it inside the box without distorting it.
  The file dialog and a dropped image both call `insertImage`. A draw.io style
  is split at semicolons, so `styleMap` joins the two halves of an inline
  `data:image/...;base64,...` before reading the key.
- **A stencil is a vector, not a picture.** `Stencil.js` reads a draw.io
  `<shape>` into `vector: { w, h, parts }`: path text in the stencil's own
  box, with the fill/stroke decision and colours saved per part. `Render`
  parses that path once per text, scales it into the shape's box and offsets it
  by `s.x`/`s.y` — forgetting that offset draws every stencil at the origin.
  Arcs are converted to cubic Béziers at import because the painter has no
  elliptical arc.
- **A port is on the outline, not the bounding box.** `shapeOutlinePoints`
  gives every native kind a polygon (hexagon, ellipse, diamond, gate cap);
  `perimeterPoint` projects to its nearest segment, and both `shapePortPoint`
  and `nearestPort` use it. `edgeRoute` takes an explicit port before
  `sideAnchor`, or an orthogonal connector would still start at the box.
- **A shape kind is one case in `shapePath`.** There are no per-shape classes:
  add the name to `SHAPE_KINDS` in `Diagram.js`, a case in `Render.js`
  (`shapePath`, plus any inner lines in `drawShape`, or a branch in
  `drawShape` for a picture or a vector), a default size in
  `ShapeCatalog.js` with a line in its `shapeCatalog`, and an icon
  `icons/bd-<kind>-symbolic.svg`. The palette builds its buttons from that; the
  self-check asks that every kind be there with its icon.
- **The palette's filter rebuilds its buttons**, since a `Grid` keeps the hole of
  a hidden child. Never call it from a shape button's own click.
- **An edge route is one of three things.** With no waypoints and
  `route === "orthogonal"` it is the automatic right-angled path; otherwise the
  control points are the anchors plus the waypoints, `straight` joins them and
  `curved` samples a Catmull-Rom through them. The hollow midpoint handle adds a
  bend only when dragged (`addBend` waits for 3 px), so a double-click at the
  middle still reaches the label editor.
- **Every edge end is a handle and an edge may be half-attached.** `from` and
  `to` can be empty independently; the free side lives in `x1/y1` or `x2/y2`.
  Dragging an attached end first detaches it, then follows the pointer, and
  dropping it on a shape reattaches it with `fromSide`/`toSide` picked by
  `sideFacing`. Dropping on empty space leaves a half edge. Deleting a shape
  must keep free lines and only cut the edges whose attached end went:
  `Diagram.remove` checks each non-empty end.
- **A connected end may name a port, not only a side.** `fromPort`/`toPort` are
  normalized `{x,y}` points in the shape's box; `shapePorts` returns the eight
  the preview offers, `nearestPort` picks one, and `shapePortPoint` rotates it
  with the shape. `fromSide`/`toSide` still decide the outward stub; a corner
  port derives its side from the other end. draw.io's `exitX/exitY` and
  `entryX/entryY` become ports on import.
- **Double-clicking an endpoint flips that end's arrowhead.** Connected ends
  are handles too, so this works on a connector as well as on a free line; the
  Edit/context `Arrowheads` actions are the explicit version for a selection.
- **A free line is an edge with no shapes.** `from` and `to` are empty and the
  geometry is `x1/y1/x2/y2`; `edgeRoute` returns those two points, `layerVisible`
  does not look for endpoints, and `bounds` includes them. Copy/paste has to
  branch on the empty ends or it drops the line.
- **A rotated shape is drawn, hit-tested and bounded through its centre.** The
  model keeps `x/y/w/h` unrotated; `shapeRectBounds` is the axis-aligned box the
  canvas and the export use, `pointInShape` inverse-rotates the pointer, and
  `sideAnchor` rotates the connector anchor. Resize handles are hidden while a
  shape is rotated (`handleAt` refuses), so the geometry stays honest.
- **The properties panel is one set of controls, shown by section.**
  `showProperties` hides what the selection has not; a new property is a row in
  the section it belongs to, filled in by `syncFormatControls`. The numbers of
  place and size are refilled by `syncGeometry` on every motion of a drag.
- **A dead key pressed on the canvas never reaches the editor.** `startTyping`
  keeps its mark in `accent`, and `TxtEdit_KeyPreview` joins it to the next
  letter; without that "á" opens a label that says "a".
- **Ids start again on every page.** Anything remembered by id between events
  must remember the page too, as `hovered()` does with `hoverDoc`.
- **A gesture that draws ends in `toolDone()`, not `chooseTool("select")`**, or a
  tool kept in hand is put down.
- **A recovery copy is another window's until its mark goes stale.** Two windows
  are two processes that cannot see each other, so each writes the time every
  `RECOVERY_BEAT`. A program reopened at once finds the mark still fresh, which
  is why `Form_Open` asks a second time later.
- **A recovered copy is an undo step over the saved file**, so `Modified` is true
  with nothing else to track. The old copy is deleted after the new one is on
  the disk, never before.
- **The last layer is on top**, for the painter, the pointer and the list alike.
  The painter walked them the other way once, and a click took the shape
  underneath.
- **The dark ground is on the screen only.** `look` in `Render.js` is set by
  each entry point, and `drawExport` always sets paper. What a shape does not
  fill goes through `onGround` or `shapeInk`, which lighten a dark colour to one
  that also reads on white; the document keeps the colour chosen.
- **Colours in `app.css` come from the theme** (`currentColor`,
  `@theme_base_color`). The inline editor is the exception: always paper.
- **Running the window by hand writes to the real configuration.** Changing
  `HOME` is not enough where `XDG_CONFIG_HOME` is set: point that,
  `XDG_DATA_HOME` and `XDG_CACHE_HOME` elsewhere too.
- **The SVG does not clip a label to its shape** as the canvas does: clipped
  text is hard to edit, and that file is for editing.
- **A `Button` never raises `DblClick`.** It keeps the press for its own click,
  so `PageStrip` counts two clicks. `Click()` from a test does not show this.
- **Ctrl+PageUp is an action, not a `Form_KeyPress`.** A focused `Scroller`
  takes the key first; an accelerator comes before it.
- **A refresh must not rebuild the page tabs or the layer rows** while their
  number is the same: it would destroy the button whose click is running.
- **The properties panel writes defaults as well as the selection**, except the
  rotation, which belongs to one shape. A change with
  nothing selected is the style the next shape gets; a change with something
  selected is one undo step and also becomes the default. `syncingFormat`
  guards the round trip of every control.
- **A snapshot is the whole book.** `snapshot()` serializes `Document`, not the
  active page: an undo of a page add, delete or rename has to put back every
  page. `applySnapshot` restores `book.active` and makes `this.doc` the page it
  names; a test that assigns `fm.doc` directly would be editing a page the undo
  history does not know.

## Style

Follow the sibling projects: four spaces, `"use strict";`, comments that say why
rather than what, and `Locale.Text` around every word a person reads. `po/es.po`
is the Spanish catalogue; the app's default language is the desktop's.
