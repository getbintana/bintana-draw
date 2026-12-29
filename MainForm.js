/*
 * Bintana Draw -- a diagram editor, in one window.
 *
 * The document is `Diagram` (shapes and connectors, no widgets); the frame is
 * `Render`; this file is the hand between them: the tool, the selection, the
 * file, and the undo history. What a drag does is `Gestures`, and lining
 * shapes up is `Arrange`.
 *
 * **The canvas is a world with a transform.** `panX`/`panY` are screen pixels
 * and `zoom` is the scale between the two, so every pointer event becomes a
 * world point once (`toWorld`) and every shape keeps coordinates that mean
 * something after the window is resized or the view is panned. An export sets
 * `exporting` and draws the same document fitted to white paper.
 *
 * **A gesture is one undo step.** The snapshot is taken on the press and the
 * step is added on the release, so dragging a shape through forty motions is
 * one thing to take back, which is the only useful kind. Everything that
 * changes the document goes through `pushUndo`.
 */
"use strict";

const GRID_STEP    = 10;
const ZOOM_MIN     = 0.2;
const ZOOM_MAX     = 4;
const HANDLE_HIT   = 8;
const EDGE_HIT     = 8;
const WHEEL_ZOOM   = 1.1;
const PASTE_OFFSET = 20;
const EDIT_MIN_H   = 44;
const REVEAL_PAD   = 40;
const THEMES       = ["", "light", "dark"];
const EXPORT_PAD   = 28;
/* The room the templates of a blank page take. */
const START_W      = 670;
const START_H      = 214;

/* Milliseconds between two clicks that are one double click. */
const DOUBLE_CLICK = 400;

const IMAGE_MAX_W  = 260;
const IMAGE_MAX_H  = 200;

const RESIZE_CURSORS = {
    n: "ResizeVertical",    s: "ResizeVertical",
    e: "ResizeHorizontal",  w: "ResizeHorizontal",
    nw: "ResizeTopLeft",    se: "ResizeTopLeft",
    ne: "ResizeTopRight",   sw: "ResizeTopRight",
};

const DEFAULT_FILL_COLOR   = "#dae8fc";
const DEFAULT_STROKE_COLOR = "#6c8ebf";

function clamp(value, low, high) {
    return Math.max(low, Math.min(high, value));
}

/* A ColorButton wants rgb()/rgba(); a shape may carry a hex colour from the
 * file, and the two are the same colour to the painter. */
function colorButtonValue(color) {
    if (typeof color === "string" && color.length === 7 && color[0] === "#") {
        const r = Number.parseInt(color.slice(1, 3), 16);
        const g = Number.parseInt(color.slice(3, 5), 16);
        const b = Number.parseInt(color.slice(5, 7), 16);
        if (!Number.isNaN(Number(r)) && !Number.isNaN(Number(g)) && !Number.isNaN(Number(b)))
            return "rgb(" + r + "," + g + "," + b + ")";
    }
    return color;
}

function isImagePath(path) {
    const extension = Path.Extension(path).toLowerCase();
    return ["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff",
            "svg"].indexOf(extension) >= 0;
}

export class MainForm extends Form {

    book   = null;
    library = null;
    doc    = null;
    path   = "";
    importedFrom = "";
    activePage = 0;
    activeLayer = "";
    sel    = [];
    tool   = "select";
    /* The tool stays in hand after drawing, until Escape or another. */
    toolHeld = false;
    lastToolClick = { tool: "", at: 0 };
    /* The shape whose connecting arrows are out. */
    hover  = "";
    hoverSide = "";
    hoverDoc  = null;
    /* An accent typed on the canvas, waiting for its letter. */
    accent = "";
    zoom   = 1;
    panX   = 40;
    panY   = 40;
    grid   = true;
    drag   = null;
    editing = null;
    guides = null;

    undo   = null;
    palette = null;
    strip  = null;
    layers = null;
    clipboard = null;
    /* The look copied from a shape or a line, for the next ones. */
    style     = null;
    recent    = null;
    recovery  = null;
    recoveryTimer = null;
    lateOffer = null;
    /* Something changed since the copy was last written. */
    copyDue   = false;
    copyFailed = false;
    pasteCount = 0;

    defaultFill   = DEFAULT_FILL_COLOR;
    defaultStroke = DEFAULT_STROKE_COLOR;
    defaultStrokeWidth = 2;
    defaultDash        = "solid";
    defaultFontSize    = 12;
    defaultTextBold    = false;
    defaultTextItalic  = false;
    defaultTextAlign   = "center";
    defaultTextVAlign  = "middle";
    defaultTextColor   = "#1f2937";
    defaultRoute       = "orthogonal";

    statusText = "";
    /* The status bar is saying something about the last command, and the count
     * of what is selected waits until the next click. */
    notice     = false;
    typing     = false;
    ctrlDown   = false;
    spaceDown  = false;
    syncingColors = false;
    syncingGrid   = false;
    syncingTools  = false;
    syncingLayers = false;
    syncingFormat = false;
    syncingLibrary = false;
    exporting     = false;
    forceClose    = false;
    pendingFit    = false;
    startLeft     = false;
    canvasFitted  = false;
    lastMouse     = { x: 0, y: 0 };

    /* ------------------------------------------------------------- the form */

    Form_Open() {
        this.book = new Document();
        this.activePage = 0;
        this.doc  = this.book.pages[0];
        this.activeLayer = this.defaultActiveLayer(this.doc);
        this.sel  = [];
        this.tool = "select";
        this.zoom = 1;
        this.panX = 40;
        this.panY = 40;
        this.grid = true;

        this.undo = new UndoStack();
        this.undo.Limit = 120;
        this.recent = new RecentFiles(
            Path.Join(Application.ConfigDirectory, "recent.json"));
        this.showRecent();
        this.recovery = new Recovery(
            Path.Join(Application.DataDirectory, "recovery"));
        this.recoveryTimer = Timer.Every(RECOVERY_BEAT,
                                         () => this.keepCopy(Date.now()));
        this.undo.OnChange = () => {
            this.copyDue = true;
            if (!this.undo.Modified) this.dropCopy();
            this.refreshActions();
            this.refreshTitle();
        };

        this.MnuTheme.Items = [Locale.Text("Same as the Desktop"),
                               Locale.Text("Light"), Locale.Text("Dark")];
        /* Nothing chosen is nothing said: `--theme` may have said something. */
        const theme = Settings.Get("theme", "");
        this.MnuTheme.Value = 0;
        if (theme && THEMES.indexOf(theme) > 0) this.setTheme(theme);

        BtnToolSelect.Active = true;
        this.syncingColors = true;
        BtnFill.Value = colorButtonValue(this.defaultFill);
        BtnLine.Value = colorButtonValue(this.defaultStroke);
        this.syncingColors = false;

        this.syncingFormat = true;
        CmbDash.Add(Locale.Text("Solid"), "solid");
        CmbDash.Add(Locale.Text("Dashed"), "dash");
        CmbDash.Add(Locale.Text("Dotted"), "dot");
        CmbVAlign.Add(Locale.Text("Top"), "top");
        CmbVAlign.Add(Locale.Text("Middle"), "middle");
        CmbVAlign.Add(Locale.Text("Bottom"), "bottom");
        CmbRoute.Add(Locale.Text("Orthogonal"), "orthogonal");
        CmbRoute.Add(Locale.Text("Straight"), "straight");
        CmbRoute.Add(Locale.Text("Curved"), "curved");

        CmbArrows.Add(Locale.Text("None"), "none");
        CmbArrows.Add(Locale.Text("At the end"), "end");
        CmbArrows.Add(Locale.Text("At the start"), "start");
        CmbArrows.Add(Locale.Text("At both ends"), "both");

        this.palette = new ShapePalette(ShapeList, {
            pick: (kind) => this.toolButtonClicked(kind),
            drag: () => this.leaveStart(),
        });

        SpnStrokeWidth.Value = this.defaultStrokeWidth;
        CmbDash.Index = 0;
        SpnFont.Value = this.defaultFontSize;
        BtnBold.Active = false;
        BtnItalic.Active = false;
        BtnAlignLeft.Active = false;
        BtnAlignCenter.Active = true;
        BtnAlignRight.Active = false;
        CmbVAlign.Index = 1;
        SpnRotation.Value = 0;
        CmbRoute.Index = 0;
        BtnTextColor.Value = colorButtonValue(this.defaultTextColor);
        this.syncingFormat = false;

        this.setGrid(true);
        this.start = new StartCards(StartList, (item) => this.useTemplate(item));

        const typing = (on) => this.setTyping(on);
        this.strip = new PageStrip(PageTabs, {
            choose: (index) => this.switchPage(index),
            rename: (index, name) => this.renamePage(index, name),
            move:   (from, to) => this.movePage(from, to),
            typing: typing,
        });
        this.layers = new LayerList(LstLayers, {
            rename: (id, name) => this.renameLayer(id, name),
            toggle: (id, key) => this.toggleLayer(id, key),
            typing: typing,
        });

        this.ActPaste.Enabled = false;
        this.library = new ShapeLibrary();
        try {
            if (File.Exists(this.libraryPath()))
                this.library = ShapeLibrary.fromJSON(
                    File.LoadJson(this.libraryPath()));
        } catch (e) {
            Logger.Warning("library: " + e.message);
            this.library = new ShapeLibrary();
        }

        this.statusText = this.toolHint("select");
        this.refreshAll();
        this.refreshLibrary();

        /* A file manager passes the diagram as an argument. */
        const args = Application.Arguments;
        if (args && args.length && File.Exists(args[0]))
            this.openDocument(args[0]);

        Timer.After(0, () => {
            this.fitCanvas();
            Canvas.SetFocus();
            this.fitPending();
            this.offerCopy();
        });
        /* A window that has just died still looks alive, and opening the
         * program again at once is what a person does. */
        this.lateOffer = Timer.After(RECOVERY_STALE + RECOVERY_BEAT,
                                     () => this.offerCopy());
    }

    /*
     * A DrawingArea is the one control with no natural size, so the canvas is
     * given the stage's the first time it has one. Only then: `Fill` follows
     * the stage from there, and a size said again would be counted on top of
     * what it has already stretched.
     */
    fitCanvas() {
        if (!Stage || !Canvas) return;
        const box = Stage.Bounds();
        if (box.Width <= 2 || box.Height <= 2) return;
        if (!this.canvasFitted) {
            this.canvasFitted = true;
            Canvas.Move(0, 0);
            Canvas.Resize(box.Width, box.Height);
        }
        this.showStart();
    }

    /* ------------------------------------------------ the templates to start */

    /* Nothing was done here yet, and nothing was undone either. */
    isUntouched() {
        return !this.path && !this.importedFrom &&
            this.book.pages.length === 1 &&
            !this.doc.shapes.length && !this.doc.edges.length &&
            !this.undo.CanUndo && !this.undo.CanRedo;
    }

    showStart() {
        if (!this.start) return;
        const box = Stage.Bounds();
        const show = !this.startLeft && this.tool === "select" &&
            this.isUntouched() &&
            box.Width >= START_W + 20 && box.Height >= START_H + 20;
        if (StartPanel.Visible !== show) StartPanel.Visible = show;
    }

    /* The person is drawing: out of the way until the next new diagram. */
    leaveStart() {
        this.startLeft = true;
        this.showStart();
    }

    /* As an opened file and not as a change: leaving it as it came loses
     * nothing, so there is nothing to ask about. */
    useTemplate(template) {
        if (!this.isUntouched()) return;
        this.book = Document.fromPages([template.build()], [], 0);
        this.activePage = 0;
        this.doc = this.book.pages[0];
        this.activeLayer = this.defaultActiveLayer(this.doc);
        this.sel = [];
        this.pendingFit = true;
        this.fitPending();
        this.refreshAll();
        Canvas.SetFocus();
        this.setStatus(Locale.Text("Double-click a shape to change its text."));
    }

    viewport() {
        const box = Stage ? Stage.Bounds() : { Width: 0, Height: 0 };
        return {
            w: box.Width > 2 ? box.Width : 900,
            h: box.Height > 2 ? box.Height : 600,
        };
    }

    /* GTK's first real allocation: the moment a fit asked for before the window
     * was up can finally measure the stage. */
    Canvas_Allocated() {
        this.fitCanvas();
        this.fitPending();
    }

    /* A file opened before the window was up asks to fit once the stage has a
     * real width. The fallback in `viewport` is for a question asked too early,
     * never for the fit itself. */
    fitPending() {
        if (!this.pendingFit) return;
        if (Stage.Bounds().Width <= 2) return;
        this.pendingFit = false;
        this.zoomFit();
    }

    Form_Close() {
        /* What is in the open editor is part of the document: asked before it
         * lands, a new diagram with one label typed would close untouched. */
        if (this.editing && !this.forceClose) this.commitEdit();
        if (this.forceClose || !this.undo.Modified) {
            this.recoveryTimer.Stop();
            this.lateOffer.Stop();
            this.dropCopy();
            this.recovery.release();
            return false;
        }
        this.guard(() => {
            this.forceClose = true;
            this.Close();
        });
        return true;
    }

    Form_Resize() {
        if (this.editing) this.commitEdit();
        this.fitCanvas();
        if (Canvas) Canvas.Redraw();
    }

    Stage_Allocated() {
        this.fitCanvas();
        this.fitPending();
    }

    /* -------------------------------------------------------------- drawing */

    Canvas_Draw(p, width, height) {
        if (!this.doc) return;
        if (this.exporting) {
            drawExport(p, this.doc, width, height);
            return;
        }

        drawCanvas(p, this.doc, {
            dark: p.Dark,
            panX: this.panX,
            panY: this.panY,
            zoom: this.zoom,
            grid: this.grid,
            selected: this.sel,
            guides: this.guides,
            ...this.quickPreview(),
            ...gesturePreview(this),
        }, width, height);
    }

    /* ---------------------------------------------------------------- tools */

    chooseTool(tool, held) {
        if (this.editing) this.commitEdit();
        this.tool = tool;
        this.toolHeld = held === true;
        this.hover = "";
        /* Assigning Active raises Click on a ToggleButton, which is wired back
         * to this same choice; the guard is what stops that being a loop. */
        this.syncingTools = true;
        const tools = { select: BtnToolSelect, connect: BtnToolConnect,
                        line: BtnToolLine, arrow: BtnToolArrow };
        for (const name in tools)
            showTool(tools[name], name === tool, this.toolHeld);
        this.palette.show(tool, this.toolHeld);
        this.syncingTools = false;
        this.showStart();
        this.clearNotice();
        this.updateCursor();
        this.updateStatus();
        Canvas.Redraw();
    }

    toolButtonClicked(tool) {
        if (this.syncingTools) return;
        /* A button never raises DblClick, so the two clicks are counted: a
         * double one keeps the tool, a second one later puts it down. */
        const now = Date.now(), last = this.lastToolClick;
        const twice = last.tool === tool && now - last.at < DOUBLE_CLICK;
        this.lastToolClick = { tool: twice ? "" : tool, at: now };
        if (twice && tool !== "select") this.chooseTool(tool, true);
        else this.chooseTool(this.tool === tool ? "select" : tool);
        Canvas.SetFocus();
    }

    /* Something was drawn. */
    toolDone() {
        if (!this.toolHeld) this.chooseTool("select");
    }

    BtnToolSelect_Click()     { this.toolButtonClicked("select"); }
    BtnToolConnect_Click()    { this.toolButtonClicked("connect"); }
    BtnToolLine_Click()       { this.toolButtonClicked("line"); }
    BtnToolArrow_Click()      { this.toolButtonClicked("arrow"); }

    ActImage_Execute() {
        Dialog.OpenFile(Locale.Text("Insert image"), {
            Folder: this.workFolder(),
            Filters: [[Locale.Text("Images"),
                       "*.png *.jpg *.jpeg *.webp *.bmp *.tif *.tiff *.svg"],
                      [Locale.Text("All files"), "*"]],
        }, (path) => this.insertImage(path));
    }

    filterShapes() {
        this.syncingTools = true;
        this.palette.filter(TxtShapeFilter.Text.trim());
        this.syncingTools = false;
    }

    TxtShapeFilter_Change() { this.filterShapes(); }

    /* Enter takes the first one found. */
    TxtShapeFilter_Activate() {
        if (!this.palette.kinds.length) return;
        this.chooseTool(this.palette.kinds[0]);
        Canvas.SetFocus();
    }

    TxtShapeFilter_KeyPress(key) {
        if (key !== "Escape") return false;
        TxtShapeFilter.Text = "";
        Canvas.SetFocus();
        return true;
    }

    /* A shape dragged out of the palette lands where it is let go. */
    Canvas_DragOver(data) { return draggedShape(data) !== ""; }

    Canvas_Drop(data, x, y) {
        const kind = draggedShape(data);
        if (!kind || !this.canEditActiveLayer()) return;
        this.chooseTool("select");
        const at = this.toWorld(x, y), size = defaultShapeSize(kind);
        this.createShape(kind, this.snap(at.x - size.w / 2),
                         this.snap(at.y - size.h / 2), size.w, size.h);
        Canvas.SetFocus();
        if (kind === "text") this.beginEdit(this.doc.find(this.sel[0]));
    }

    createShape(kind, x, y, w, h) {
        const before = this.snapshot();
        const options = this.shapeOptions(kind);
        options.layer = this.activeLayer;
        const shape = this.doc.addShape(kind, x, y, w, h, options);
        this.select([shape.id]);
        this.pushUndo(Locale.Text("Create shape"), before);
        this.refreshAll();
        return shape;
    }

    toolHint(tool) {
        if (this.toolHeld)
            return Locale.Text("The tool stays in hand. Escape puts it down.");
        switch (tool) {
        case "select":     return Locale.Text("Select and drag. Type to write in what is selected.");
        case "connect":    return Locale.Text("Drag from one shape to another to connect them.");
        case "line":       return Locale.Text("Drag to draw a line.");
        case "arrow":      return Locale.Text("Drag to draw an arrow.");
        case "text":       return Locale.Text("Click where the text should go.");
        case "note":       return Locale.Text("Drag a note, or click for the default size.");
        default:           return Locale.Text("Drag a shape, or click for the default size.");
        }
    }

    /* ------------------------------------------------------------ the world */

    toWorld(x, y) {
        return { x: (x - this.panX) / this.zoom, y: (y - this.panY) / this.zoom };
    }

    snap(value) {
        return Math.round(value / GRID_STEP) * GRID_STEP;
    }

    selectedShapes() {
        return this.doc.shapes.filter((s) => this.sel.indexOf(s.id) >= 0);
    }

    selectedEdges() {
        return this.doc.edges.filter((e) => this.sel.indexOf(e.id) >= 0);
    }

    /* ---------------------------------------------------------------- layers */

    defaultActiveLayer(doc) {
        for (const layer of doc.layers)
            if (layer.visible && !layer.locked) return layer.id;
        return doc.layers.length ? doc.layers[0].id : "";
    }

    ensureActiveLayer() {
        if (!this.doc) return;
        if (!this.doc.layerById(this.activeLayer)) {
            this.activeLayer = this.defaultActiveLayer(this.doc);
        }
    }

    activeLayerObject() {
        return this.doc ? this.doc.layerById(this.activeLayer) : null;
    }

    canEditActiveLayer() {
        const layer = this.activeLayerObject();
        if (!layer) {
            this.setStatus(Locale.Text("There is no active layer."));
            return false;
        }
        if (!layer.visible) {
            this.setStatus(Locale.Text("The active layer is hidden."));
            return false;
        }
        if (layer.locked) {
            this.setStatus(Locale.Text("The active layer is locked."));
            return false;
        }
        return true;
    }

    pruneSelection() {
        if (!this.doc) return;
        this.sel = this.expandGroups(
            this.sel.filter((id) => this.doc.canSelect(id)));
    }

    refreshLayerControls() {
        this.ensureActiveLayer();
        const layer = this.activeLayerObject();
        const index = layer ? this.doc.layers.indexOf(layer) : -1;
        BtnLayerRemove.Enabled = this.doc.layers.length > 1 && !!layer;
        BtnLayerUp.Enabled = index >= 0 && index < this.doc.layers.length - 1;
        BtnLayerDown.Enabled = index > 0;
        BtnLayerAssign.Enabled = !!layer && layer.visible && !layer.locked &&
                                      this.sel.length > 0;
    }

    refreshLayers() {
        this.ensureActiveLayer();
        this.syncingLayers = true;
        this.layers.refresh(this.doc, this.activeLayer);
        this.syncingLayers = false;
        this.refreshLayerControls();
    }

    /* ------------------------------------------------------------ selection */

    expandGroups(ids) {
        const out = [];
        const seen = new Set();
        for (const id of ids) {
            const object = this.doc.find(id);
            if (!object) continue;
            const members = object.from === undefined && object.group
                ? this.doc.groupMembers(object.group)
                : [object];
            for (const member of members) {
                if (!this.doc.canSelect(member) || seen.has(member.id)) continue;
                seen.add(member.id);
                out.push(member.id);
            }
        }
        return out;
    }

    select(ids) {
        this.sel = this.expandGroups(ids);
        this.selectionChanged();
    }

    selectionChanged() {
        this.clearNotice();
        this.syncColors();
        this.syncFormatControls();
        this.updateStatus();
        this.refreshActions();
        this.refreshLayerControls();
        if (Canvas) Canvas.Redraw();
    }

    toggleSelection(id) {
        const ids = this.expandGroups([id]);
        if (!ids.length) return;
        if (ids.every((member) => this.sel.indexOf(member) >= 0)) {
            this.sel = this.sel.filter((member) => ids.indexOf(member) < 0);
        } else {
            for (const member of ids)
                if (this.sel.indexOf(member) < 0) this.sel.push(member);
        }
        this.selectionChanged();
    }

    /* Handles are drawn at one size whatever the zoom, so they are hit on the
     * screen and not on the page. */
    onHandle(point, x, y) {
        return Math.abs(x - this.panX - point.x * this.zoom) <= HANDLE_HIT &&
               Math.abs(y - this.panY - point.y * this.zoom) <= HANDLE_HIT;
    }

    handleAt(x, y) {
        const shapes = this.selectedShapes();
        if (shapes.length !== 1 || this.sel.length !== 1) return "";
        if (shapes[0].rotation) return "";
        for (const h of shapeHandles(shapes[0]))
            if (this.onHandle(h, x, y)) return h.dir;
        return "";
    }

    edgeHandleAt(x, y) {
        for (const edge of this.selectedEdges()) {
            const handles = edgeHandlePoints(this.doc, edge);
            for (const point of handles.ends)
                if (this.onHandle(point, x, y))
                    return { kind: "endpoint", id: edge.id, end: point.end };
            for (let i = 0; i < handles.waypoints.length; i++)
                if (this.onHandle(handles.waypoints[i], x, y))
                    return { kind: "waypoint", id: edge.id, index: i };
            for (const point of handles.midpoints)
                if (this.onHandle(point, x, y))
                    return { kind: "addBend", id: edge.id, point: point,
                             index: point.index };
        }
        return null;
    }

    shapeOptions(kind) {
        let options;
        if (kind === "note")
            options = { fill: "#fff2cc", stroke: "#d6b656", text: "" };
        else if (kind === "text")
            options = { fill: "rgba(0,0,0,0)", stroke: "rgba(0,0,0,0)" };
        else if (kind === "image")
            options = { fill: "rgba(0,0,0,0)", stroke: "rgba(0,0,0,0)",
                        text: "" };
        else
            options = { fill: this.defaultFill, stroke: this.defaultStroke };

        options.strokeWidth = this.defaultStrokeWidth;
        options.dash = this.defaultDash;
        options.fontSize = this.defaultFontSize;
        options.textColor = this.defaultTextColor;
        options.textBold = this.defaultTextBold;
        options.textItalic = this.defaultTextItalic;
        options.textAlign = kind === "note" ? "left" : this.defaultTextAlign;
        options.textVAlign = kind === "note" ? "top" : this.defaultTextVAlign;
        return options;
    }

    /* The style of the next line, whichever tool draws it. */
    edgeOptions() {
        return {
            layer: this.activeLayer,
            stroke: this.defaultStroke,
            strokeWidth: this.defaultStrokeWidth,
            dash: this.defaultDash,
            route: this.defaultRoute,
            textColor: this.defaultTextColor,
            fontSize: this.defaultFontSize,
            textBold: this.defaultTextBold,
            textItalic: this.defaultTextItalic,
        };
    }

    insertImage(path) {
        if (!this.canEditActiveLayer()) return;
        let bytes, bitmap;
        try {
            bytes = File.LoadBytes(path);
            bitmap = Bitmap.FromBytes(bytes);
        } catch (e) {
            Message.Error(Locale.Text("Cannot read {0}: {1}"),
                          path, e.message);
            return;
        }

        const scale = Math.min(1, IMAGE_MAX_W / Math.max(1, bitmap.Width),
                               IMAGE_MAX_H / Math.max(1, bitmap.Height));
        const w = Math.max(40, Math.round(bitmap.Width * scale));
        const h = Math.max(40, Math.round(bitmap.Height * scale));
        const box = this.viewport();
        const at = this.toWorld(box.w / 2, box.h / 2);
        const before = this.snapshot();
        const shape = this.doc.addShape(
            "image", this.snap(at.x - w / 2), this.snap(at.y - h / 2), w, h, {
                image: bytes.ToBase64(),
                fill: "rgba(0,0,0,0)", stroke: "rgba(0,0,0,0)",
                text: "", layer: this.activeLayer,
            });
        this.select([shape.id]);
        this.pushUndo(Locale.Text("Insert image"), before);
        this.refreshAll();
        this.setStatus(Locale.Text("Inserted {0}.", Path.Name(path)));
    }

    /* ------------------------------------------------------------- pointers */

    Canvas_MouseDown(x, y, button, ctrl, shift) {
        /* One drag at a time: a second button does not start another over it. */
        if (this.drag) return;
        if (this.editing) this.commitEdit();
        this.leaveStart();
        Canvas.SetFocus();
        this.lastMouse = { x: x, y: y };
        this.ctrlDown = ctrl === true;
        this.guides = null;
        this.clearNotice();
        this.updateStatus();

        const world = this.toWorld(x, y);
        if (button === 2 || (button === 1 && this.spaceDown)) {
            this.drag = { kind: "pan", sx: x, sy: y,
                          panX: this.panX, panY: this.panY };
        } else if (button === 3) {
            this.selectUnder(world);
            Canvas.PopupMenu(x, y);
        } else if (button === 1) {
            if (this.tool !== "select") this.pressTool(world);
            else if (!this.pressHandle(x, y, world) &&
                     !this.pressArrow(x, y, world))
                this.pressObject(world, shift);
        }

        if (this.drag) this.drag.button = button;
        this.updateCursor();
    }

    /* The context menu acts on what was under the pointer; on a shape that is
     * already selected that is the whole selection, or Group and Align could
     * never be reached from it. */
    selectUnder(world) {
        const object = this.doc.shapeAt(world.x, world.y) ||
            this.doc.edgeAt(world.x, world.y, EDGE_HIT / this.zoom);
        if (object && this.sel.indexOf(object.id) < 0) this.select([object.id]);
    }

    pressTool(world) {
        if (!this.canEditActiveLayer()) return;
        if (this.tool === "connect") {
            const from = this.doc.shapeAt(world.x, world.y);
            if (from)
                this.drag = { kind: "connect", from: from.id,
                              at: world, target: null };
            else
                this.setStatus(Locale.Text("Start the connector on a shape."));
            return;
        }
        const line = this.tool === "line" || this.tool === "arrow";
        this.drag = { kind: line ? "freeLine" : "create", tool: this.tool,
                      start: world, at: world };
    }

    pressHandle(x, y, world) {
        const dir = this.handleAt(x, y);
        if (dir) {
            const shape = this.selectedShapes()[0];
            this.drag = {
                kind: "resize", dir: dir, id: shape.id, start: world,
                orig: { x: shape.x, y: shape.y, w: shape.w, h: shape.h },
                before: this.snapshot(),
            };
            return true;
        }

        const handle = this.edgeHandleAt(x, y);
        if (!handle) return false;
        const edge = this.doc.edgeById(handle.id);
        const before = this.snapshot();
        if (handle.kind === "endpoint") {
            this.drag = {
                kind: "endpoint", id: edge.id, end: handle.end,
                anchor: edgeEndpoint(this.doc, edge, handle.end),
                wasAttached: !!(handle.end === "start" ? edge.from : edge.to),
                targetId: "", port: null, moved: false, before: before,
            };
        } else if (handle.kind === "addBend") {
            this.drag = { kind: "addBend", id: edge.id, point: handle.point,
                          index: handle.index, inserted: false,
                          before: before };
        } else {
            this.drag = { kind: "bend", id: edge.id, index: handle.index,
                          before: before };
        }
        return true;
    }

    /* ------------------------------------------------------ quick connection */

    /* The shape with its arrows out. Ids start again on every page, so the one
     * remembered counts only on the page it was pointed at. */
    hovered() {
        if (!this.hover || this.hoverDoc !== this.doc) return null;
        const shape = this.doc.shapeById(this.hover);
        return shape && this.doc.canSelect(shape) ? shape : null;
    }

    /* The arrow a press at this point of the screen would take. */
    arrowAt(x, y) {
        if (this.tool !== "select") return null;
        const shape = this.hovered();
        return shape ? quickArrowAt(shape, this.zoom, this.toWorld(x, y)) : null;
    }

    updateHover() {
        const was = this.hovered();
        const id = this.tool === "select" && !this.editing
            ? quickShapeAt(this.doc, was, this.zoom,
                           this.toWorld(this.lastMouse.x, this.lastMouse.y))
            : "";
        const arrow = was && id === was.id
            ? this.arrowAt(this.lastMouse.x, this.lastMouse.y) : null;
        const side = arrow ? arrow.side : "";
        if (id === (was ? was.id : "") && side === this.hoverSide) return;
        this.hover = id;
        this.hoverDoc = this.doc;
        this.hoverSide = side;
        Canvas.Redraw();
    }

    /* The arrows, and over one of them the shape a click would make. */
    quickPreview() {
        if (this.drag || this.editing || this.tool !== "select") return {};
        const shape = this.hovered();
        if (!shape) return {};
        const over = this.arrowAt(this.lastMouse.x, this.lastMouse.y);
        return {
            quickArrows: quickArrows(shape, this.zoom),
            quickOver: over ? over.side : "",
            createPreview: over ? nextShape(this.doc, shape, over).rect : null,
        };
    }

    pressArrow(x, y, world) {
        const arrow = this.arrowAt(x, y);
        if (!arrow) return false;
        if (this.canEditActiveLayer())
            this.drag = { kind: "quick", from: this.hover, arrow: arrow,
                          sx: x, sy: y, at: world, target: null, moved: false };
        return true;
    }

    addNextShape(from, arrow) {
        const shape = this.doc.shapeById(from);
        if (!shape || !this.canEditActiveLayer()) return;
        const next = nextShape(this.doc, shape, arrow);
        const options = this.shapeOptions(next.kind);
        if (next.again)
            for (const key of ["fill", "stroke", "strokeWidth", "dash",
                               "fontSize", "textColor", "textBold",
                               "textItalic", "textAlign", "textVAlign"])
                options[key] = shape[key];
        options.layer = this.activeLayer;

        const before = this.snapshot();
        const r = next.rect;
        const made = this.doc.addShape(next.kind, r.x, r.y, r.w, r.h, options);
        this.doc.addEdge(from, made.id, {
            ...this.edgeOptions(), fromSide: arrow.side, fromPort: arrow.port,
            toSide: next.toSide,
        });
        this.pushUndo(Locale.Text("Add connected shape"), before);
        this.select([made.id]);
        this.hover = "";
        this.reveal(made);
        this.refreshAll();
    }

    /* The least pan that brings a shape into view. */
    reveal(shape) {
        const box = shapeRectBounds(shape), view = this.viewport();
        const shift = (start, size, room) => {
            if (start + size > room - REVEAL_PAD)
                start -= start + size - (room - REVEAL_PAD);
            return Math.max(start, REVEAL_PAD);
        };
        const x = this.panX + box.x * this.zoom, y = this.panY + box.y * this.zoom;
        this.panX += shift(x, box.w * this.zoom, view.w) - x;
        this.panY += shift(y, box.h * this.zoom, view.h) - y;
    }

    pressObject(world, shift) {
        const object = this.doc.shapeAt(world.x, world.y) ||
            this.doc.edgeAt(world.x, world.y, EDGE_HIT / this.zoom);
        if (!object) {
            const base = shift ? this.sel.slice() : [];
            if (!shift) this.select([]);
            this.drag = { kind: "band", start: world, at: world, base: base };
            return;
        }

        if (shift) this.toggleSelection(object.id);
        else if (this.sel.indexOf(object.id) < 0) this.select([object.id]);
        if (this.sel.indexOf(object.id) < 0) return;

        /* A connector held by its shapes goes where they go: a press only
         * selects it. Everything else drags the selection. */
        if (object.from || object.to) {
            if (!shift) this.select([object.id]);
            return;
        }
        this.drag = {
            kind: "move", start: world, before: this.snapshot(),
            box: boundsOf(this.selectedShapes()),
            pieces: movingPieces(this.doc, this.sel),
        };
    }

    Canvas_MouseMove(x, y, button, ctrl, shift) {
        this.lastMouse = { x: x, y: y };
        this.ctrlDown = ctrl === true;
        if (!this.drag) {
            this.updateHover();
            this.updateCursor();
            return;
        }
        moveGesture(this, { x: x, y: y, world: this.toWorld(x, y),
                            shift: shift });
        if (this.drag.kind === "move" || this.drag.kind === "resize")
            this.syncGeometry();
        Canvas.Redraw();
    }

    Canvas_MouseUp(x, y, button, ctrl, shift) {
        if (!this.drag || button !== this.drag.button) return;
        endGesture(this, { x: x, y: y, world: this.toWorld(x, y),
                           shift: shift });
        this.updateCursor();
        Canvas.Redraw();
    }

    /* Escape, or something else taking the pointer: the page goes back to what
     * it was on the press. */
    cancelDrag() {
        const d = this.drag;
        this.drag = null;
        this.guides = null;
        this.updateCursor();
        if (d && d.before) this.applySnapshot(d.before);
        else Canvas.Redraw();
    }

    /* The release of a key held here is heard by whoever has the focus next. */
    Canvas_LostFocus() {
        this.ctrlDown = false;
        this.spaceDown = false;
    }

    Canvas_MouseCancel() { this.cancelDrag(); }

    /* What a press here would do, said before it is made. */
    cursorAt(x, y) {
        if (this.drag && this.drag.kind === "pan") return "Grabbing";
        if (this.spaceDown) return "Grab";
        if (this.tool !== "select") return "Crosshair";
        const dir = this.drag && this.drag.kind === "resize"
            ? this.drag.dir : this.handleAt(x, y);
        if (dir) return RESIZE_CURSORS[dir];
        if (this.edgeHandleAt(x, y) || this.arrowAt(x, y)) return "Hand";
        const world = this.toWorld(x, y);
        if (this.doc.shapeAt(world.x, world.y)) return "Move";
        if (this.doc.edgeAt(world.x, world.y, EDGE_HIT / this.zoom))
            return "Hand";
        return "Arrow";
    }

    updateCursor() {
        const cursor = this.cursorAt(this.lastMouse.x, this.lastMouse.y);
        if (Canvas.Cursor !== cursor) Canvas.Cursor = cursor;
    }

    Canvas_MouseLeave() {
        /* A drag has the pointer grabbed; leaving the widget is not the end of
         * it. */
        if (this.drag || !this.hover) return;
        this.hover = "";
        Canvas.Redraw();
    }

    Canvas_DblClick(x, y) {
        if (this.drag && this.drag.kind === "quick") return;
        const handle = this.edgeHandleAt(x, y);
        if (handle && handle.kind === "waypoint") {
            const edge = this.doc.edgeById(handle.id);
            if (edge && edge.waypoints) {
                const before = this.snapshot();
                edge.waypoints.splice(handle.index, 1);
                this.pushUndo(Locale.Text("Remove bend"), before);
                this.refreshAll();
            }
            return;
        }
        if (handle && handle.kind === "endpoint") {
            const edge = this.doc.edgeById(handle.id);
            if (edge) {
                const before = this.snapshot();
                if (handle.end === "start")
                    edge.arrowStart = edge.arrowStart !== true;
                else
                    edge.arrowEnd = edge.arrowEnd === false;
                this.pushUndo(Locale.Text("Arrowhead"), before);
                this.refreshAll();
            }
            return;
        }

        const world = this.toWorld(x, y);
        const shape = this.doc.shapeAt(world.x, world.y);
        if (shape) {
            this.select([shape.id]);
            this.beginEdit(shape);
            return;
        }
        const edge = this.doc.edgeAt(world.x, world.y, EDGE_HIT / this.zoom);
        if (edge) {
            this.select([edge.id]);
            this.beginEdit(edge);
        }
    }

    /* The wheel does not say which keys are down; the last motion and the key
     * events do. */
    Canvas_MouseWheel(dx, dy) {
        if (this.ctrlDown) {
            this.zoomTo(this.zoom * Math.pow(WHEEL_ZOOM, -(dy || 0)),
                        this.lastMouse.x, this.lastMouse.y);
            return true;
        }
        this.panX -= (dx || 0) * 30;
        this.panY -= (dy || 0) * 30;
        Canvas.Redraw();
        return true;
    }

    openDropped(paths) {
        if (!paths || !paths.length) return;
        const file = paths[0];
        if (!File.Exists(file)) return;
        if (isImagePath(file)) {
            this.insertImage(file);
            return;
        }
        this.guard(() => this.openDocument(file));
    }

    Canvas_FileDrop(paths) { this.openDropped(paths); }

    Form_FileDrop(paths) { this.openDropped(paths); }

    /* ---------------------------------------------------------------- text */

    beginEdit(object) {
        if (!object) return;
        if (this.editing) this.commitEdit();

        const isEdge = object.from !== undefined;
        let x, y, w, h;

        if (isEdge) {
            const at = edgeMidpoint(edgeRoute(this.doc, object)) ||
                       { x: 0, y: 0 };
            w = 200;
            h = EDIT_MIN_H;
            x = at.x;
            y = at.y;
        } else {
            const box = shapeRectBounds(object);
            w = Math.max(140, box.w * this.zoom);
            h = Math.max(EDIT_MIN_H, box.h * this.zoom);
            x = box.x + box.w / 2;
            y = box.y + box.h / 2;
        }
        this.editing = { kind: isEdge ? "edge" : "shape", id: object.id };

        const size = clamp(Math.round((object.fontSize || 12) * this.zoom), 10, 38);
        TxtEdit.Font = "Sans " + size;
        TxtEdit.Alignment = isEdge ? "Center"
            : object.textAlign === "left" || object.kind === "note" ? "Left"
            : object.textAlign === "right" ? "Right" : "Center";
        TxtEdit.Text = object.text || "";
        TxtEdit.Move(Math.round(this.panX + x * this.zoom - w / 2),
                     Math.round(this.panY + y * this.zoom - h / 2));
        TxtEdit.Resize(Math.round(w), Math.round(h));
        TxtEdit.Visible = true;
        TxtEdit.Raise();
        TxtEdit.SetFocus();
        TxtEdit.Select(1, 1, TxtEdit.Text.length);
        this.setStatus(Locale.Text("Enter keeps the text, Shift+Enter starts a line, Escape cancels."));
    }

    /* A key pressed on the canvas with one thing selected is the start of its
     * text, in place of what it said. */
    startTyping(key) {
        const mark = deadMark(key);
        const letter = mark ? "" : typedCharacter(key);
        if (!mark && !letter) return false;
        this.beginEdit(this.doc.find(this.sel[0]));
        if (letter) this.typeOver(letter);
        this.accent = mark;
        return true;
    }

    typeOver(letter) {
        TxtEdit.Text = letter;
        TxtEdit.Select(1, letter.length + 1, 0);
    }

    commitEdit() {
        const editing = this.editing;
        if (!editing) return;
        this.accent = "";

        const value = TxtEdit.Text;
        this.editing = null;
        this.clearNotice();
        TxtEdit.Visible = false;
        Canvas.SetFocus();

        const object = editing.kind === "shape"
            ? this.doc.shapeById(editing.id)
            : this.doc.edgeById(editing.id);
        if (!object) { Canvas.Redraw(); return; }

        /* A text shape with no text is an invisible rectangle: the text tool
         * would leave one behind every time somebody changed their mind. */
        if (editing.kind === "shape" && object.kind === "text" &&
            value.trim() === "") {
            const before = this.snapshot();
            this.doc.remove([object.id]);
            this.sel = [];
            this.pushUndo(Locale.Text("Delete"), before);
            this.refreshAll();
            return;
        }

        if (object.text === value) { this.refreshAll(); return; }

        const before = this.snapshot();
        object.text = value;
        this.pushUndo(Locale.Text("Edit text"), before);
        this.refreshAll();
    }

    cancelEdit() {
        if (!this.editing) return;
        this.accent = "";
        this.editing = null;
        this.clearNotice();
        this.updateStatus();
        TxtEdit.Visible = false;
        Canvas.SetFocus();
        Canvas.Redraw();
    }

    /* Before the editor takes them: Enter is a new line to it, and here only
     * Shift+Enter is. */
    TxtEdit_KeyPreview(key, ctrl, shift) {
        /* The dead key went to the canvas, so the editor would write the
         * letter without its accent. Shift on the way to it is not it. */
        if (this.accent) {
            const letter = typedCharacter(key);
            if (letter) {
                this.typeOver(accented(letter, this.accent));
                this.accent = "";
                return true;
            }
            if (key.indexOf("Shift") !== 0) this.accent = "";
        }
        if (key === "Escape") {
            this.cancelEdit();
            return true;
        }
        if ((key === "Return" || key === "KP_Enter") && !shift) {
            this.commitEdit();
            return true;
        }
        return false;
    }

    TxtEdit_LostFocus() {
        this.setTyping(false);
        this.commitEdit();
    }

    /* A menu's accelerator is taken before the focused control sees the key,
     * so with a shape selected, Delete in a name field took the shape. A
     * command that is not enabled lets its key through, and the fields have
     * their own copy, paste and undo. */
    setTyping(value) {
        this.typing = value;
        this.refreshActions();
    }

    TxtEdit_GotFocus()          { this.setTyping(true); }
    TxtLibraryFilter_GotFocus() { this.setTyping(true); }
    TxtShapeFilter_GotFocus()   { this.setTyping(true); }
    SpnStrokeWidth_GotFocus()   { this.setTyping(true); }
    SpnFont_GotFocus()          { this.setTyping(true); }
    SpnRotation_GotFocus()      { this.setTyping(true); }
    SpnX_GotFocus()             { this.setTyping(true); }
    SpnY_GotFocus()             { this.setTyping(true); }
    SpnW_GotFocus()             { this.setTyping(true); }
    SpnH_GotFocus()             { this.setTyping(true); }

    TxtLibraryFilter_LostFocus() { this.setTyping(false); }
    TxtShapeFilter_LostFocus()   { this.setTyping(false); }
    SpnStrokeWidth_LostFocus()   { this.setTyping(false); }
    SpnFont_LostFocus()          { this.setTyping(false); }
    SpnRotation_LostFocus()      { this.setTyping(false); }
    SpnX_LostFocus()             { this.setTyping(false); }
    SpnY_LostFocus()             { this.setTyping(false); }
    SpnW_LostFocus()             { this.setTyping(false); }
    SpnH_LostFocus()             { this.setTyping(false); }

    /* ------------------------------------------------------------ clipboard */

    deleteSelection() {
        if (!this.sel.length) return;
        const before = this.snapshot();
        this.doc.remove(this.sel);
        this.sel = [];
        this.pushUndo(Locale.Text("Delete"), before);
        this.refreshAll();
    }

    nudge(dx, dy) {
        const pieces = movingPieces(this.doc, this.sel);
        if (!pieces.shapes.length && !pieces.edges.length) return;
        const before = this.snapshot();
        movePieces(this.doc, pieces, dx, dy);
        this.pushUndo(Locale.Text("Move"), before);
        this.refreshAll();
    }

    selectionData() { return this.doc.extract(this.sel); }

    copySelection() {
        const data = this.selectionData();
        if (!data.shapes.length && !data.edges.length) return false;
        this.clipboard = JSON.stringify(data);
        this.pasteCount = 0;
        this.refreshActions();
        this.setStatus(Locale.Text("Copied."));
        return true;
    }

    pasteData(data, dx, dy) {
        if (!data || (!data.shapes.length && !data.edges.length)) return;
        if (!this.canEditActiveLayer()) return;
        const before = this.snapshot();
        const ids = this.doc.insert(data, dx, dy, this.activeLayer);
        this.select(ids);
        this.pushUndo(Locale.Text("Paste"), before);
        this.refreshAll();
    }

    /* Each paste of the same copy lands a step further, or the second would
     * hide the first. */
    pasteSelection() {
        if (!this.clipboard) return;
        const offset = PASTE_OFFSET * (++this.pasteCount);
        this.pasteData(JSON.parse(this.clipboard), offset, offset);
    }

    duplicateSelection() {
        const data = this.selectionData();
        if (!data.shapes.length && !data.edges.length) return;
        this.pasteData(data, PASTE_OFFSET, PASTE_OFFSET);
    }

    /* --------------------------------------------------------------- history */

    snapshot() {
        return JSON.stringify(this.book.toJSON());
    }

    applySnapshot(json) {
        this.cancelEdit();
        this.guides = null;
        const book = Document.fromJSON(JSON.parse(json));
        /* The active layer is not in the snapshot: on the same page it stays
         * where the person put it, if it is still there. */
        if (book.active !== this.activePage) this.activeLayer = "";
        this.book = book;
        this.activePage = book.active;
        this.doc = book.pages[this.activePage];
        this.sel = this.sel.filter((id) => this.doc.canSelect(id));
        this.refreshAll();
    }

    pushUndo(text, before) {
        const after = this.snapshot();
        if (before === after) return;
        this.undo.Add(text,
            () => this.applySnapshot(after),
            () => this.applySnapshot(before));
        this.refreshActions();
        this.refreshTitle();
    }

    /* ---------------------------------------------------------------- files */

    /* Where the dialogs open: beside the diagram, or beside what it was
     * imported from. Never the application's own folder, which is no place
     * for a person's files. */
    workFolder() {
        const source = this.path || this.importedFrom;
        return source ? Path.Parent(source) : Environment.HomeDirectory;
    }

    baseName() {
        const source = this.path || this.importedFrom;
        return source ? Path.Stem(source) : "diagram";
    }

    guard(action) {
        if (this.editing) this.commitEdit();
        if (!this.undo.Modified) { action(); return; }
        ConfirmForm.ask(
            Locale.Text("Unsaved changes"),
            Locale.Text("Save the diagram before continuing?"),
            Locale.Text("Save"),
            () => this.saveDocument(action),
            Locale.Text("Discard"),
            action);
    }

    resetDocument() {
        this.book = new Document();
        this.activePage = 0;
        this.doc = this.book.pages[0];
        this.path = "";
        this.importedFrom = "";
        this.activeLayer = this.defaultActiveLayer(this.doc);
        this.sel = [];
        this.guides = null;
        this.startLeft = false;
        this.undo.Clear();
        this.zoom = 1;
        this.panX = 40;
        this.panY = 40;
        this.clearNotice();
        this.refreshAll();
    }

    /* ------------------------------------------------------------- recovery */

    /* Every few seconds while there is something unsaved. A disk that refuses
     * is said once: a person who believes there is a copy saves less. */
    keepCopy(now) {
        try {
            if (this.undo.Modified && this.copyDue && !this.drag) {
                this.recovery.keep(this.book.toJSON(), this.path,
                                   this.importedFrom, now);
                this.copyDue = false;
                this.copyFailed = false;
            } else {
                this.recovery.beat(now);
            }
        } catch (e) {
            Logger.Warning("recovery: " + e.message);
            if (!this.copyFailed)
                this.setStatus(Locale.Text("No recovery copy can be written: {0}",
                                           e.message));
            this.copyFailed = true;
        }
    }

    dropCopy() {
        try {
            this.recovery.clear();
        } catch (e) {
            Logger.Warning("recovery: " + e.message);
        }
    }

    offerCopy() {
        /* Not over a label being typed or a shape on its way. */
        if (this.editing || this.drag) {
            this.lateOffer = Timer.After(RECOVERY_BEAT, () => this.offerCopy());
            return;
        }
        if (this.recovery.claimed) return;
        try {
            const now = Date.now();
            const copy = this.recovery.abandoned(now)[0];
            if (!copy) return;
            this.recovery.claim(copy.id, now);
            this.askAboutCopy(copy);
        } catch (e) {
            Logger.Warning("recovery: " + e.message);
        }
    }

    askAboutCopy(copy) {
        const from = copy.path || copy.importedFrom;
        ConfirmForm.ask(
            Locale.Text("Recover the diagram?"),
            Locale.Text("{0} was not saved when the program ended. There is a copy from {1}. Cancel leaves it for the next time.",
                        from ? Path.Name(from) : Locale.Text("Untitled"),
                        Locale.Date(new Date(copy.saved), "DateTime")),
            Locale.Text("Recover"),
            () => this.guard(() => this.recoverCopy(copy)),
            Locale.Text("Discard"),
            () => {
                this.recovery.remove(copy.id);
                this.offerCopy();
            });
    }

    /* The file as it was saved comes first and the copy is a change to it, so
     * the title says it is unsaved and one undo shows what the file has. */
    recoverCopy(copy) {
        const there = copy.path && File.Exists(copy.path);
        if (!there || !this.openDocument(copy.path)) {
            this.resetDocument();
            this.path = copy.path;
            this.importedFrom = copy.importedFrom;
        }
        const before = this.snapshot();
        this.applySnapshot(JSON.stringify(copy.book));
        this.pushUndo(Locale.Text("Recover"), before);
        this.pendingFit = true;
        this.fitPending();

        /* This window's own copy is on the disk before the old one goes. */
        this.keepCopy(Date.now());
        if (!this.copyFailed) this.recovery.remove(copy.id);
        this.setStatus(Locale.Text("Recovered. Save it to keep it."));
    }

    openDocument(path) {
        let book;
        let pages = 0;
        const isDrawio = Path.IsExtension(path, "drawio") ||
                         Path.IsExtension(path, "xml");

        try {
            if (isDrawio) {
                const imported = DrawioImport.parse(File.Load(path));
                book = Document.fromPages(imported.diagrams, imported.names, 0);
                pages = imported.pages;
            } else {
                book = Document.fromJSON(File.LoadJson(path));
            }
        } catch (e) {
            Message.Error(Locale.Text("Cannot open {0}: {1}"), path, e.message);
            return null;
        }

        this.book = book;
        this.activePage = book.active;
        this.doc = book.pages[this.activePage];
        this.activeLayer = this.defaultActiveLayer(this.doc);
        this.path = isDrawio ? "" : path;
        this.importedFrom = isDrawio ? path : "";
        this.sel = [];
        this.guides = null;
        this.undo.Clear();
        this.pendingFit = true;
        this.fitPending();

        if (isDrawio) {
            if (pages > 1)
                this.setStatus(Locale.Text("Imported {0} pages from {1}",
                                           pages, Path.Name(path)));
            else
                this.setStatus(Locale.Text("Imported {0}", Path.Name(path)));
        } else {
            this.setStatus(Locale.Text("Opened {0}", Path.Name(path)));
        }
        this.rememberFile(path);
        this.refreshAll();
        return this.doc;
    }

    writeDocument(path) {
        if (this.editing) this.commitEdit();
        try {
            File.SaveJson(path, this.book.toJSON());
        } catch (e) {
            Message.Error(Locale.Text("Cannot save {0}: {1}"), path, e.message);
            return false;
        }
        this.path = path;
        this.importedFrom = "";
        this.undo.MarkClean();
        this.refreshActions();
        this.refreshTitle();
        this.setStatus(Locale.Text("Saved {0}", Path.Name(path)));
        this.rememberFile(path);
        return true;
    }

    /* The dialog asks before it replaces the file somebody picked, and not
     * about the one the missing extension turns it into. */
    withExtension(chosen, extension, write) {
        if (Path.IsExtension(chosen, extension)) { write(chosen); return; }
        const path = chosen + "." + extension;
        if (!File.Exists(path)) { write(path); return; }
        ConfirmForm.ask(Locale.Text("Replace the file?"),
                        Locale.Text("{0} already exists.", Path.Name(path)),
                        Locale.Text("Replace"), () => write(path));
    }

    saveDocument(after) {
        if (this.editing) this.commitEdit();
        if (!this.path) { this.saveAs(after); return; }
        if (this.writeDocument(this.path) && after) after();
    }

    saveAs(after) {
        Dialog.SaveFile(Locale.Text("Save diagram"), {
            Folder: this.workFolder(),
            Name: this.baseName() + ".draw",
            Filters: [[Locale.Text("Bintana Draw diagram"), "*.draw"],
                      [Locale.Text("All files"), "*"]],
        }, (chosen) => {
            /* The document format is .draw, and only .draw: a Save As that
             * named the imported .drawio would overwrite it with JSON. */
            this.withExtension(chosen, "draw", (path) => {
                if (this.writeDocument(path) && after) after();
            });
        });
    }

    exportDiagram(kind) {
        if (this.editing) this.commitEdit();
        if (!this.doc.bounds()) {
            Message.Warning(Locale.Text("There is nothing visible to export."));
            return;
        }

        const title = kind === "png" ? Locale.Text("Export PNG")
                    : kind === "svg" ? Locale.Text("Export SVG")
                    : Locale.Text("Export PDF");
        const filter = kind === "png" ? Locale.Text("PNG image")
                     : kind === "svg" ? Locale.Text("SVG drawing")
                     : Locale.Text("PDF document");

        Dialog.SaveFile(title, {
            Folder: this.workFolder(),
            Name: this.baseName() + "." + kind,
            Filters: [[filter, "*." + kind]],
        }, (chosen) => this.withExtension(chosen, kind, (path) => {
            this.exporting = true;
            let written = false;
            try {
                if (kind === "png") {
                    const size = this.exportSize(this.doc);
                    Canvas.Save(path, size.w, size.h);
                } else if (kind === "svg") {
                    File.Save(path, diagramToSvg(this.doc, EXPORT_PAD));
                } else {
                    Canvas.SavePdf(path, 842, 595);
                }
                written = true;
            } catch (e) {
                Message.Error(Locale.Text("Cannot export {0}: {1}"), path, e.message);
            } finally {
                this.exporting = false;
                Canvas.Redraw();
            }
            if (written)
                this.setStatus(Locale.Text("Exported {0}", Path.Name(path)));
        }));
    }

    /* What is selected, or the whole page with nothing selected. */
    imageDiagram() {
        if (!this.sel.length) return this.doc;
        const part = new Diagram();
        part.insert(this.selectionData(), 0, 0, part.layers[0].id);
        return part;
    }

    ActCopyImage_Execute() {
        if (this.editing) this.commitEdit();
        const diagram = this.imageDiagram();
        if (!diagram.bounds()) {
            this.setStatus(Locale.Text("There is nothing to copy as an image."));
            return;
        }
        const size = this.exportSize(diagram);
        try {
            Clipboard.CopyImage(Drawing.ToPng(size.w, size.h,
                (p, w, h) => drawExport(p, diagram, w, h)));
        } catch (e) {
            Message.Error(Locale.Text("Cannot copy the image: {0}"), e.message);
            return;
        }
        this.setStatus(this.sel.length
            ? Locale.Text("The selection is on the clipboard as an image.")
            : Locale.Text("The page is on the clipboard as an image."));
    }

    exportSize(diagram) {
        const b = diagram.bounds();
        const pad = 80;
        return {
            w: clamp(Math.ceil((b.w + pad) * 2), 320, 4096),
            h: clamp(Math.ceil((b.h + pad) * 2), 240, 4096),
        };
    }

    /* ----------------------------------------------------------------- view */

    zoomTo(value, cx, cy) {
        const before = this.toWorld(cx, cy);
        this.zoom = clamp(value, ZOOM_MIN, ZOOM_MAX);
        this.panX = cx - before.x * this.zoom;
        this.panY = cy - before.y * this.zoom;
        this.updateZoomLabel();
        Canvas.Redraw();
    }

    zoomBy(factor) {
        const box = this.viewport();
        this.zoomTo(this.zoom * factor, box.w / 2, box.h / 2);
    }

    zoomFit() {
        const box = this.viewport();
        const width = box.w;
        const height = box.h;
        const content = this.doc.bounds();

        if (!content) {
            this.zoom = 1;
            this.panX = 40;
            this.panY = 40;
        } else {
            const pad = 70;
            const z = Math.min((width - pad * 2) / Math.max(1, content.w),
                               (height - pad * 2) / Math.max(1, content.h));
            this.zoom = clamp(z, ZOOM_MIN, 2);
            this.panX = (width - content.w * this.zoom) / 2 - content.x * this.zoom;
            this.panY = (height - content.h * this.zoom) / 2 - content.y * this.zoom;
        }
        this.updateZoomLabel();
        Canvas.Redraw();
    }

    updateZoomLabel() {
        if (LblZoom)
            LblZoom.Text = Math.round(this.zoom * 100) + "%";
    }

    /* -------------------------------------------------------------- the rest */

    refreshAll() {
        this.ensureActiveLayer();
        this.pruneSelection();
        this.refreshLayers();
        this.refreshPages();
        this.refreshTitle();
        this.refreshActions();
        this.syncColors();
        this.syncFormatControls();
        this.updateStatus();
        this.updateZoomLabel();
        if (Canvas) Canvas.Redraw();
    }

    refreshTitle() {
        if (!this.undo) return;
        const name = this.path ? Path.Name(this.path)
                   : this.importedFrom
                       ? Locale.Text("Imported {0}", Path.Name(this.importedFrom))
                       : Locale.Text("Untitled");
        const mark = this.undo.Modified ? "• " : "";
        const page = this.book && this.book.pages.length > 1
            ? " · " + this.book.pageName(this.activePage) : "";
        this.Text = mark + name + page + " — " + Locale.Text("Bintana Draw");
    }

    refreshActions() {
        if (!this.undo) return;
        this.showStart();
        const selected = this.sel.length > 0;
        const page = !this.typing;
        const shapeCount = this.selectedShapes().length;
        const canAlign = shapeCount >= 2;
        const canDistribute = shapeCount >= 3;

        this.ActUndo.Enabled      = page && this.undo.CanUndo;
        this.ActRedo.Enabled      = page && this.undo.CanRedo;
        this.ActCut.Enabled       = page && selected;
        this.ActCopy.Enabled      = page && selected;
        this.ActDelete.Enabled    = page && selected;
        this.ActDuplicate.Enabled = selected;
        this.ActPaste.Enabled     = page && !!this.clipboard;
        this.ActCopyStyle.Enabled  = page && selected;
        this.ActPasteStyle.Enabled = page && selected && !!this.style;
        this.ActSelectAll.Enabled = page;

        this.ActAlignLeft.Enabled   = canAlign;
        this.ActAlignCenter.Enabled = canAlign;
        this.ActAlignRight.Enabled  = canAlign;
        this.ActAlignTop.Enabled    = canAlign;
        this.ActAlignMiddle.Enabled = canAlign;
        this.ActAlignBottom.Enabled = canAlign;
        this.ActDistributeHorizontal.Enabled = canDistribute;
        this.ActDistributeVertical.Enabled   = canDistribute;

        const edgeCount = this.selectedEdges().length;
        this.ActArrowNone.Enabled  = edgeCount > 0;
        this.ActArrowEnd.Enabled   = edgeCount > 0;
        this.ActArrowStart.Enabled = edgeCount > 0;
        this.ActArrowBoth.Enabled  = edgeCount > 0;
        this.ActGroup.Enabled         = shapeCount >= 2;
        this.ActUngroup.Enabled       = this.selectedShapes()
                                            .some((s) => s.group);
        this.ActBringFront.Enabled    = shapeCount > 0;
        this.ActSendBack.Enabled      = shapeCount > 0;
        this.ActBringForward.Enabled  = shapeCount > 0;
        this.ActSendBackward.Enabled  = shapeCount > 0;

        if (BtnLibraryAdd) this.refreshLibraryButtons();
    }

    syncColors() {
        if (!this.doc) return;
        const shapes = this.selectedShapes();
        const edges = this.selectedEdges();
        const fill = shapes.length ? shapes[0].fill : this.defaultFill;
        const line = shapes.length ? shapes[0].stroke
                   : (edges.length ? edges[0].stroke : this.defaultStroke);

        this.syncingColors = true;
        BtnFill.Value = colorButtonValue(fill);
        BtnLine.Value = colorButtonValue(line);
        this.syncingColors = false;
    }

    syncFormatControls() {
        if (!SpnStrokeWidth) return;

        const shapes = this.selectedShapes();
        const edges = this.selectedEdges();
        const object = shapes.length ? shapes[0] : (edges.length ? edges[0] : null);
        const edge = !!object && object.from !== undefined;

        const width = object
            ? (object.strokeWidth || (edge ? 2 : 1.5))
            : this.defaultStrokeWidth;
        const dash = object
            ? (object.dash || (object.dashed ? "dash" : "solid"))
            : this.defaultDash;
        const size = object
            ? (object.fontSize || (edge ? 11 : 12))
            : this.defaultFontSize;
        const bold = object ? object.textBold === true : this.defaultTextBold;
        const italic = object ? object.textItalic === true : this.defaultTextItalic;
        const align = edge ? this.defaultTextAlign
            : (object && object.textAlign ? object.textAlign : this.defaultTextAlign);
        const vAlign = edge ? this.defaultTextVAlign
            : (object && object.textVAlign
                ? object.textVAlign : this.defaultTextVAlign);
        const color = object
            ? (object.textColor || (edge ? (object.stroke || this.defaultTextColor)
                                         : this.defaultTextColor))
            : this.defaultTextColor;

        this.syncingFormat = true;
        SpnStrokeWidth.Value = Math.max(1, Math.round(width));
        CmbDash.Index = dash === "dot" ? 2 : (dash === "dash" ? 1 : 0);
        SpnFont.Value = Math.max(6, Math.round(size));
        BtnBold.Active = bold;
        BtnItalic.Active = italic;
        BtnAlignLeft.Active = align === "left";
        BtnAlignCenter.Active = align === "center" || align === "";
        BtnAlignRight.Active = align === "right";
        CmbVAlign.Index = vAlign === "top" ? 0 : (vAlign === "bottom" ? 2 : 1);
        SpnRotation.Value = object && object.from === undefined
            ? Math.round(object.rotation || 0) : 0;
        const route = edge ? (object.route || "orthogonal") : this.defaultRoute;
        CmbRoute.Index = route === "curved" ? 2
            : (route === "straight" ? 1 : 0);
        BtnTextColor.Value = colorButtonValue(color);
        if (edges.length)
            CmbArrows.Key = edges[0].arrowStart === true
                ? (edges[0].arrowEnd !== false ? "both" : "start")
                : (edges[0].arrowEnd !== false ? "end" : "none");
        this.syncingFormat = false;

        this.syncGeometry();
        this.showProperties(shapes, edges);
    }

    /* Also asked for on every motion of a drag, so the numbers follow it. */
    syncGeometry() {
        const shapes = this.selectedShapes();
        if (shapes.length !== 1) return;
        this.syncingFormat = true;
        SpnX.Value = Math.round(shapes[0].x);
        SpnY.Value = Math.round(shapes[0].y);
        SpnW.Value = Math.round(shapes[0].w);
        SpnH.Value = Math.round(shapes[0].h);
        this.syncingFormat = false;
    }

    /* The panel shows what the selection has. With nothing selected it is the
     * style the next shape and the next connector get. */
    showProperties(shapes, edges) {
        const none = !shapes.length && !edges.length;
        const forShapes = none || shapes.length > 0;

        SecGeometry.Visible = shapes.length > 0;
        GridGeometry.Visible = shapes.length === 1;
        GridFill.Visible = forShapes;
        RowAlign.Visible = forShapes;
        GridVAlign.Visible = forShapes;
        SecEdge.Visible = none || edges.length > 0;
        GridArrows.Visible = edges.length > 0;
        SecView.Visible = none;

        const n = shapes.length + edges.length;
        LblProps.Text = none ? Locale.Text("New shapes")
            : n > 1 ? Locale.Plural("{0} item selected",
                                    "{0} items selected", n, n)
            : edges.length ? Locale.Text("Connector")
            : shapeName(shapes[0].kind);
    }

    setGeometry(key, value) {
        if (this.syncingFormat) return;
        const shapes = this.selectedShapes();
        if (shapes.length !== 1) return;
        const before = this.snapshot();
        if (key === "x" || key === "y") {
            const at = shapes[0][key];
            movePieces(this.doc, movingPieces(this.doc, this.sel),
                       key === "x" ? value - at : 0,
                       key === "y" ? value - at : 0);
        } else {
            shapes[0][key] = value;
        }
        this.pushUndo(key === "x" || key === "y" ? Locale.Text("Move")
                                                 : Locale.Text("Resize"), before);
        this.refreshAll();
    }

    SpnX_Change() { this.setGeometry("x", SpnX.Value); }
    SpnY_Change() { this.setGeometry("y", SpnY.Value); }
    SpnW_Change() { this.setGeometry("w", SpnW.Value); }
    SpnH_Change() { this.setGeometry("h", SpnH.Value); }

    CmbArrows_Select() {
        if (this.syncingFormat) return;
        const key = CmbArrows.Key;
        this.setArrows(key === "start" || key === "both",
                       key === "end" || key === "both");
    }

    applyFormat(text, apply) {
        const before = this.snapshot();
        for (const s of this.selectedShapes()) apply(s);
        for (const e of this.selectedEdges()) apply(e);
        this.pushUndo(text, before);
        this.refreshAll();
    }

    SpnStrokeWidth_Change() {
        if (this.syncingFormat) return;
        const value = Math.max(1, Math.round(SpnStrokeWidth.Value));
        this.defaultStrokeWidth = value;
        this.applyFormat(Locale.Text("Line width"), (o) => { o.strokeWidth = value; });
    }

    CmbDash_Select() {
        if (this.syncingFormat) return;
        const value = CmbDash.Index === 2 ? "dot"
                    : (CmbDash.Index === 1 ? "dash" : "solid");
        this.defaultDash = value;
        this.applyFormat(Locale.Text("Line style"), (o) => {
            o.dash = value;
            if (o.from !== undefined) o.dashed = value !== "solid";
        });
    }

    SpnFont_Change() {
        if (this.syncingFormat) return;
        const value = Math.max(6, Math.round(SpnFont.Value));
        this.defaultFontSize = value;
        this.applyFormat(Locale.Text("Font size"), (o) => { o.fontSize = value; });
    }

    BtnBold_Click() {
        if (this.syncingFormat) return;
        const value = BtnBold.Active;
        this.defaultTextBold = value;
        this.applyFormat(Locale.Text("Bold"), (o) => { o.textBold = value; });
    }

    BtnItalic_Click() {
        if (this.syncingFormat) return;
        const value = BtnItalic.Active;
        this.defaultTextItalic = value;
        this.applyFormat(Locale.Text("Italic"), (o) => { o.textItalic = value; });
    }

    setTextAlign(value, button) {
        if (this.syncingFormat) return;
        this.syncingFormat = true;
        for (const b of [BtnAlignLeft, BtnAlignCenter,
                         BtnAlignRight]) b.Active = (b === button);
        this.syncingFormat = false;
        this.defaultTextAlign = value;
        this.applyFormat(Locale.Text("Align text"), (o) => {
            if (o.from === undefined) o.textAlign = value;
        });
    }

    BtnAlignLeft_Click()   { this.setTextAlign("left", BtnAlignLeft); }
    BtnAlignCenter_Click() { this.setTextAlign("center", BtnAlignCenter); }
    BtnAlignRight_Click()  { this.setTextAlign("right", BtnAlignRight); }

    CmbVAlign_Select() {
        if (this.syncingFormat) return;
        const value = CmbVAlign.Index === 0 ? "top"
                    : (CmbVAlign.Index === 2 ? "bottom" : "middle");
        this.defaultTextVAlign = value;
        this.applyFormat(Locale.Text("Vertical align"), (o) => {
            if (o.from === undefined) o.textVAlign = value;
        });
    }

    CmbRoute_Select() {
        if (this.syncingFormat) return;
        const value = CmbRoute.Index === 2 ? "curved"
                    : (CmbRoute.Index === 1 ? "straight" : "orthogonal");
        this.defaultRoute = value;
        this.applyFormat(Locale.Text("Connector route"), (o) => {
            if (o.from !== undefined) o.route = value;
        });
    }

    SpnRotation_Change() {
        if (this.syncingFormat) return;
        const value = Math.round(SpnRotation.Value);
        if (!this.selectedShapes().length) {
            /* An angle belongs to one shape; the next one starts upright. */
            this.syncFormatControls();
            return;
        }
        this.applyFormat(Locale.Text("Rotate"), (o) => {
            if (o.from === undefined) o.rotation = value;
        });
    }

    BtnTextColor_Change() {
        if (this.syncingFormat) return;
        const value = BtnTextColor.Value;
        this.defaultTextColor = value;
        this.applyFormat(Locale.Text("Text color"), (o) => { o.textColor = value; });
    }

    updateStatus() {
        if (!this.doc || !LblStatus) return;

        if (this.sel.length && !this.notice) {
            const n = this.sel.length;
            LblStatus.Text = Locale.Plural(
                "{0} item selected", "{0} items selected", n, n);
        } else {
            LblStatus.Text = this.statusText || this.toolHint(this.tool);
        }

        const shapes = this.doc.shapes.length;
        LblCount.Text = Locale.Plural(
            "{0} shape", "{0} shapes", shapes, shapes);
    }

    setStatus(text) {
        this.statusText = text;
        this.notice = true;
        this.updateStatus();
    }

    clearNotice() {
        this.statusText = "";
        this.notice = false;
    }

    /* ------------------------------------------------------------- pages */

    refreshPages() {
        const count = this.book.pages.length;
        this.strip.refresh(this.book.names, this.activePage);
        this.ActPageRemove.Enabled = count > 1;
        this.ActPagePrev.Enabled = this.activePage > 0;
        this.ActPageNext.Enabled = this.activePage < count - 1;
        this.ActPageLeft.Enabled = this.activePage > 0;
        this.ActPageRight.Enabled = this.activePage < count - 1;
    }

    switchPage(index) {
        if (index < 0 || index >= this.book.pages.length) return;
        if (index === this.activePage) return;
        if (this.editing) this.commitEdit();

        this.activePage = index;
        this.book.active = index;
        this.doc = this.book.pages[index];
        this.activeLayer = this.defaultActiveLayer(this.doc);
        this.sel = [];
        this.guides = null;
        this.refreshAll();
        this.zoomFit();
    }

    ActPageAdd_Execute() {
        if (this.editing) this.commitEdit();
        const before = this.snapshot();
        const page = this.book.addPage();
        this.activePage = this.book.pages.length - 1;
        this.book.active = this.activePage;
        this.doc = page;
        this.activeLayer = this.defaultActiveLayer(this.doc);
        this.sel = [];
        this.guides = null;
        this.pushUndo(Locale.Text("Add page"), before);
        this.refreshAll();
        this.zoomFit();
        this.strip.edit(this.activePage);
    }

    ActPageRename_Execute() { this.strip.edit(this.activePage); }

    ActPageRemove_Execute() {
        if (this.book.pages.length < 2) return;
        if (this.editing) this.commitEdit();
        const before = this.snapshot();
        this.book.removePage(this.activePage);
        this.activePage = this.book.active;
        this.doc = this.book.pages[this.activePage];
        this.activeLayer = this.defaultActiveLayer(this.doc);
        this.sel = [];
        this.guides = null;
        this.pushUndo(Locale.Text("Delete page"), before);
        this.refreshAll();
        this.zoomFit();
    }

    ActPagePrev_Execute() { this.switchPage(this.activePage - 1); }
    ActPageNext_Execute() { this.switchPage(this.activePage + 1); }

    ActPageLeft_Execute()  { this.moveActivePage(-1); }
    ActPageRight_Execute() { this.moveActivePage(1); }

    moveActivePage(delta) {
        if (this.editing) this.commitEdit();
        const before = this.snapshot();
        if (!this.book.movePage(this.activePage, delta)) return;
        this.activePage = this.book.active;
        this.doc = this.book.pages[this.activePage];
        this.pushUndo(Locale.Text("Move page"), before);
        this.refreshAll();
    }

    /* A tab dragged along the strip; the page dragged is the one showing when
     * it lands. */
    movePage(from, to) {
        this.switchPage(from);
        if (to !== from) this.moveActivePage(to - from);
    }

    renamePage(index, name) {
        const before = this.snapshot();
        this.book.setPageName(index, name);
        this.pushUndo(Locale.Text("Rename page"), before);
        this.refreshAll();
    }

    /* -------------------------------------------------------------- library */

    libraryPath() {
        return Path.Join(Application.ConfigDirectory, "library.btlib");
    }

    saveLibrary() {
        try {
            File.SaveJson(this.libraryPath(), this.library.toJSON());
            return true;
        } catch (e) {
            Message.Error(Locale.Text("Cannot save the library: {0}"), e.message);
            return false;
        }
    }

    librarySelection() {
        if (!TrvLibrary) return -1;
        const key = TrvLibrary.Key;
        if (!key || key.indexOf("item:") !== 0) return -1;
        const index = Number.parseInt(key.slice(5), 10);
        return index >= 0 && index < this.library.items.length ? index : -1;
    }

    libraryGroup(item) {
        return item.group || Locale.Text("Unfiled");
    }

    refreshLibrary(select) {
        if (!TrvLibrary) return;
        const previous = typeof select === "number" ? select
                                                     : this.librarySelection();
        const query = TxtLibraryFilter
            ? (TxtLibraryFilter.Text || "").trim().toLowerCase() : "";
        const groups = new Map();
        let first = -1;

        this.syncingLibrary = true;
        TrvLibrary.Clear();
        for (let i = 0; i < this.library.items.length; i++) {
            const item = this.library.items[i];
            const group = this.libraryGroup(item);
            if (query &&
                (item.name + " " + group).toLowerCase().indexOf(query) < 0)
                continue;
            const groupKey = "group:" + group;
            if (!groups.has(group)) {
                TrvLibrary.Add(groupKey, group);
                groups.set(group, groupKey);
            }
            TrvLibrary.Add("item:" + i, item.name, groupKey);
            if (first < 0) first = i;
        }
        TrvLibrary.ExpandAll();

        const target = previous >= 0 &&
                       TrvLibrary.Exists("item:" + previous)
            ? previous : first;
        if (target >= 0) TrvLibrary.Key = "item:" + target;
        this.syncingLibrary = false;
        this.refreshLibraryButtons();
        this.refreshLibraryPreview();
    }

    TxtLibraryFilter_Change() {
        if (!this.syncingLibrary) this.refreshLibrary();
    }

    /* A preview is a page nobody saved: the stamp inserted at the centre of a
     * scratch diagram puts every piece back where the item keeps it. */
    libraryPreviewDiagram() {
        if (!this.library || !TrvLibrary) return null;
        const index = this.librarySelection();
        if (index < 0 || index >= this.library.items.length) return null;
        const item = this.library.items[index];
        const preview = new Diagram();
        this.library.insert(preview, index, item.w / 2, item.h / 2,
                            preview.layers[0].id);
        return preview;
    }

    refreshLibraryPreview() {
        if (LibraryPreview) LibraryPreview.Redraw();
    }

    LibraryPreview_Draw(p, width, height) {
        const preview = this.libraryPreviewDiagram();
        if (!preview) {
            const text = Locale.Text("No item selected");
            p.Color = p.Dark ? "#9aa4ae" : "#6e7781";
            p.Font = "Sans 11";
            p.Text(text, (width - p.TextWidth(text)) / 2,
                   (height - p.TextHeight(text)) / 2);
            return;
        }
        drawPreview(p, preview, width, height);
    }

    refreshLibraryButtons() {
        if (!BtnLibraryAdd) return;
        const hasItem = this.librarySelection() >= 0;
        BtnLibraryAdd.Enabled = this.sel.length > 0;
        BtnLibraryInsert.Enabled = hasItem;
        BtnLibraryDelete.Enabled = hasItem;
        BtnLibraryExport.Enabled = this.library.items.length > 0;
    }

    TrvLibrary_Select() {
        if (this.syncingLibrary) return;
        this.refreshLibraryButtons();
        this.refreshLibraryPreview();
    }

    TrvLibrary_Activate() { this.insertLibraryItem(); }

    BtnLibraryAdd_Click() {
        const item = this.library.addSelection(this.selectionData());
        if (!item) {
            this.setStatus(Locale.Text("Select something first."));
            return;
        }
        if (!this.saveLibrary()) return;
        if (TxtLibraryFilter) TxtLibraryFilter.Text = "";
        this.refreshLibrary(this.library.items.length - 1);
        this.setStatus(Locale.Text("Added {0} to the library.", item.name));
    }

    insertLibraryItem() {
        const index = this.librarySelection();
        if (index < 0 || index >= this.library.items.length) return;
        if (!this.canEditActiveLayer()) return;

        const box = this.viewport();
        const at = this.toWorld(box.w / 2, box.h / 2);
        const before = this.snapshot();
        const ids = this.library.insert(this.doc, index, at.x, at.y,
                                        this.activeLayer);
        if (!ids.length) return;

        this.select(ids);
        this.pushUndo(Locale.Text("Insert from library"), before);
        this.refreshAll();
        this.setStatus(Locale.Text("Inserted {0}.",
            this.library.items[index].name));
    }

    BtnLibraryInsert_Click() { this.insertLibraryItem(); }

    BtnLibraryDelete_Click() {
        const index = this.librarySelection();
        if (index < 0 || index >= this.library.items.length) return;
        this.library.items.splice(index, 1);
        this.saveLibrary();
        this.refreshLibrary(Math.min(index, this.library.items.length - 1));
    }

    BtnLibraryDownload_Click() {
        StencilsForm.show((items, entry) => {
            this.library.addItems(items, entry.name);
            if (!this.saveLibrary()) return;
            if (TxtLibraryFilter) TxtLibraryFilter.Text = "";
            this.refreshLibrary(this.library.items.length - items.length);
            this.setStatus(Locale.Text("Downloaded {0} shapes from {1}.",
                                       items.length, entry.name));
        });
    }

    BtnLibraryImport_Click() {
        Dialog.OpenFile(Locale.Text("Import library"), {
            Folder: this.workFolder(),
            Filters: [[Locale.Text("Bintana Draw library"), "*.btlib"],
                      [Locale.Text("Bintana Draw diagram"), "*.draw"],
                      [Locale.Text("draw.io library"), "*.xml"],
                      [Locale.Text("draw.io library"), "*.mxlibrary"],
                      [Locale.Text("All files"), "*"]],
        }, (path) => this.importLibrary(path));
    }

    importLibrary(path) {
        let items;
        try {
            items = importLibrary(path);
        } catch (e) {
            Message.Error(Locale.Text("Cannot import {0}: {1}"),
                          path, e.message);
            return;
        }
        if (!items.length) {
            this.setStatus(Locale.Text("The library is empty."));
            return;
        }
        this.library.addItems(items, Path.Name(path));
        if (!this.saveLibrary()) return;
        if (TxtLibraryFilter) TxtLibraryFilter.Text = "";
        this.refreshLibrary(this.library.items.length - items.length);
        this.setStatus(Locale.Text("Imported {0} items.", items.length));
    }

    BtnLibraryExport_Click() {
        if (!this.library.items.length) return;
        Dialog.SaveFile(Locale.Text("Export library"), {
            Folder: this.workFolder(), Name: "library.btlib",
            Filters: [[Locale.Text("Bintana Draw library"), "*.btlib"]],
        }, (chosen) => this.withExtension(chosen, "btlib", (path) => {
            try {
                File.SaveJson(path, this.library.toJSON());
                this.setStatus(Locale.Text("Exported {0}", Path.Name(path)));
            } catch (e) {
                Message.Error(Locale.Text("Cannot save {0}: {1}"),
                              path, e.message);
            }
        }));
    }

    /* ------------------------------------------------------------ layer verbs */

    LstLayers_Select() {
        if (this.syncingLayers) return;
        const id = this.layers.idAt(LstLayers.Index);
        if (!id) return;
        this.activeLayer = id;
        this.refreshLayerControls();
        this.refreshActions();
        Canvas.Redraw();
    }

    LstLayers_Activate() { this.layers.edit(this.layers.idAt(LstLayers.Index)); }

    BtnLayerAdd_Click() {
        const before = this.snapshot();
        const layer = this.doc.addLayer();
        this.activeLayer = layer.id;
        this.pushUndo(Locale.Text("Add layer"), before);
        this.refreshAll();
        this.layers.edit(layer.id);
    }

    BtnLayerRemove_Click() {
        if (this.doc.layers.length < 2) return;
        const before = this.snapshot();
        this.doc.removeLayer(this.activeLayer);
        this.activeLayer = this.defaultActiveLayer(this.doc);
        this.pushUndo(Locale.Text("Delete layer"), before);
        this.refreshAll();
    }

    BtnLayerUp_Click()   { this.moveActiveLayer(1); }
    BtnLayerDown_Click() { this.moveActiveLayer(-1); }

    moveActiveLayer(delta) {
        const before = this.snapshot();
        if (!this.doc.moveLayer(this.activeLayer, delta)) return;
        this.pushUndo(Locale.Text("Move layer"), before);
        this.refreshAll();
    }

    toggleLayer(id, key) {
        const layer = this.doc.layerById(id);
        if (!layer) return;
        const before = this.snapshot();
        layer[key] = !layer[key];
        this.pushUndo(key === "visible" ? Locale.Text("Layer visibility")
                                        : Locale.Text("Layer lock"), before);
        this.refreshAll();
    }

    renameLayer(id, name) {
        const layer = this.doc.layerById(id);
        if (!layer) return;
        const before = this.snapshot();
        layer.name = name;
        this.pushUndo(Locale.Text("Rename layer"), before);
        this.refreshAll();
    }

    BtnLayerAssign_Click() {
        const layer = this.activeLayerObject();
        if (!layer || !layer.visible || layer.locked) return;

        const shapes = this.selectedShapes();
        const edges = this.selectedEdges();
        if (!shapes.length && !edges.length) return;

        const before = this.snapshot();
        const selected = new Set();
        for (const s of shapes) { selected.add(s.id); s.layer = layer.id; }
        for (const e of edges) e.layer = layer.id;
        for (const e of this.doc.edges) {
            if (!selected.has(e.from) || !selected.has(e.to)) continue;
            if (!this.doc.canSelect(e)) continue;
            e.layer = layer.id;
        }

        this.pushUndo(Locale.Text("Move to layer"), before);
        this.refreshAll();
    }

    /* --------------------------------------------------------------- actions */

    ActNew_Execute() { this.guard(() => this.resetDocument()); }

    ActOpen_Execute() {
        this.guard(() => {
            Dialog.OpenFile(Locale.Text("Open diagram"), {
                Folder: this.workFolder(),
                Filters: [[Locale.Text("Bintana Draw diagram"), "*.draw"],
                          [Locale.Text("draw.io diagram"), "*.drawio"],
                          [Locale.Text("XML file"), "*.xml"],
                          [Locale.Text("All files"), "*"]],
            }, (path) => this.openDocument(path));
        });
    }

    rememberFile(path) {
        this.recent.remember(Path.Absolute(path));
        this.showRecent();
    }

    showRecent() {
        const empty = !this.recent.items.length;
        this.MnuRecent.Items = empty ? [Locale.Text("(none yet)")]
                                     : this.recent.labels();
        this.MnuRecent.Enabled = !empty;
        this.MnuRecentClear.Enabled = !empty;
    }

    /* A file that is not there any more leaves the list when somebody asks for
     * it, and not before: its disk may only be unplugged. */
    MnuRecent_Click(index) {
        const path = this.recent.items[index];
        if (!path) return;
        if (!File.Exists(path)) {
            this.recent.forget(path);
            this.showRecent();
            this.setStatus(Locale.Text("{0} is not there any more.", path));
            return;
        }
        this.guard(() => this.openDocument(path));
    }

    MnuRecentClear_Click() {
        this.recent.clear();
        this.showRecent();
    }

    ActSave_Execute() { this.saveDocument(); }

    ActSaveAs_Execute() { this.saveAs(); }

    ActExportPng_Execute() { this.exportDiagram("png"); }

    ActExportSvg_Execute() { this.exportDiagram("svg"); }

    ActExportPdf_Execute() { this.exportDiagram("pdf"); }

    ActQuit_Execute() { this.Close(); }

    /* While the little editor is open, these keys belong to the text field:
     * Ctrl+A selects its text, Delete deletes a character. The window's
     * accelerators must not take them to the diagram. */
    editingOwnsKeys() {
        return this.editing !== null;
    }

    ActUndo_Execute() {
        if (this.editingOwnsKeys()) return;
        this.undo.Undo();
    }

    ActRedo_Execute() {
        if (this.editingOwnsKeys()) return;
        this.undo.Redo();
    }

    ActCut_Execute() {
        if (this.editingOwnsKeys()) return;
        this.copySelection();
        this.deleteSelection();
    }

    ActCopy_Execute() {
        if (this.editingOwnsKeys()) return;
        this.copySelection();
    }

    ActCopyStyle_Execute() {
        const object = this.sel.length ? this.doc.find(this.sel[0]) : null;
        if (!object) return;
        this.style = copyStyle(object);
        this.setStatus(Locale.Text("Style copied. Select others and paste it with Ctrl+Shift+V."));
        this.refreshActions();
    }

    ActPasteStyle_Execute() {
        if (!this.style) return;
        this.applyFormat(Locale.Text("Paste style"),
                         (object) => applyStyle(object, this.style));
    }

    ActPaste_Execute() {
        if (this.editingOwnsKeys()) return;
        this.pasteSelection();
    }

    ActDuplicate_Execute() {
        if (this.editingOwnsKeys()) return;
        this.duplicateSelection();
    }

    ActDelete_Execute() {
        if (this.editingOwnsKeys()) return;
        this.deleteSelection();
    }

    ActSelectAll_Execute() {
        if (this.editingOwnsKeys()) return;
        const ids = [];
        for (const s of this.doc.shapes)
            if (this.doc.canSelect(s)) ids.push(s.id);
        for (const e of this.doc.edges)
            if (this.doc.canSelect(e)) ids.push(e.id);
        this.select(ids);
    }

    alignSelection(mode) {
        const shapes = this.selectedShapes();
        if (shapes.length < 2) return;
        const before = this.snapshot();
        alignShapes(shapes, mode);
        this.pushUndo(Locale.Text("Align"), before);
        this.refreshAll();
    }

    distributeSelection(axis) {
        const shapes = this.selectedShapes();
        if (shapes.length < 3) return;
        const before = this.snapshot();
        distributeShapes(shapes, axis);
        this.pushUndo(Locale.Text("Distribute"), before);
        this.refreshAll();
    }

    ActGroup_Execute() {
        const shapes = this.selectedShapes();
        if (shapes.length < 2) return;
        const before = this.snapshot();
        const group = this.doc.newGroup();
        for (const shape of shapes) shape.group = group;
        this.pushUndo(Locale.Text("Group"), before);
        this.refreshAll();
    }

    ActUngroup_Execute() {
        const shapes = this.selectedShapes();
        if (!shapes.some((s) => s.group)) return;
        const before = this.snapshot();
        for (const shape of shapes) shape.group = "";
        this.pushUndo(Locale.Text("Ungroup"), before);
        this.refreshAll();
    }

    zOrder(mode) {
        const shapes = this.selectedShapes();
        if (!shapes.length) return;
        const before = this.snapshot();
        orderShapes(this.doc, shapes, mode);

        let step = Locale.Text("Bring to front");
        if (mode === "back") step = Locale.Text("Send to back");
        else if (mode === "forward") step = Locale.Text("Bring forward");
        else if (mode === "backward") step = Locale.Text("Send backward");

        this.pushUndo(step, before);
        this.refreshAll();
    }

    setArrows(start, end) {
        const edges = this.selectedEdges();
        if (!edges.length) return;
        const before = this.snapshot();
        for (const edge of edges) {
            edge.arrowStart = start;
            edge.arrowEnd = end;
        }
        this.pushUndo(Locale.Text("Arrowheads"), before);
        this.refreshAll();
    }

    ActArrowNone_Execute()  { this.setArrows(false, false); }
    ActArrowEnd_Execute()   { this.setArrows(false, true); }
    ActArrowStart_Execute() { this.setArrows(true, false); }
    ActArrowBoth_Execute()  { this.setArrows(true, true); }

    ActBringFront_Execute()   { this.zOrder("front"); }
    ActSendBack_Execute()     { this.zOrder("back"); }
    ActBringForward_Execute() { this.zOrder("forward"); }
    ActSendBackward_Execute() { this.zOrder("backward"); }

    ActAlignLeft_Execute()   { this.alignSelection("left"); }
    ActAlignCenter_Execute() { this.alignSelection("center"); }
    ActAlignRight_Execute()  { this.alignSelection("right"); }
    ActAlignTop_Execute()    { this.alignSelection("top"); }
    ActAlignMiddle_Execute() { this.alignSelection("middle"); }
    ActAlignBottom_Execute() { this.alignSelection("bottom"); }

    ActDistributeHorizontal_Execute() { this.distributeSelection("horizontal"); }
    ActDistributeVertical_Execute()   { this.distributeSelection("vertical"); }

    ActZoomIn_Execute() { this.zoomBy(1.2); }

    ActZoomOut_Execute() { this.zoomBy(1 / 1.2); }

    ActZoomReset_Execute() {
        const box = this.viewport();
        this.zoomTo(1, box.w / 2, box.h / 2);
    }

    ActZoomFit_Execute() { this.zoomFit(); }

    /* The menu and the panel show the same setting. */
    setGrid(value) {
        this.grid = value;
        this.syncingGrid = true;
        this.MnuGrid.Value = value;
        ChkGrid.Active = value;
        this.syncingGrid = false;
        Canvas.Redraw();
    }

    /* ------------------------------------------------------ light and dark */

    /* Chosen here for this program alone; "" is what the desktop says. */
    setTheme(theme) {
        Application.Theme = theme;
        this.MnuTheme.Value = THEMES.indexOf(theme);
    }

    MnuTheme_Click(index) {
        this.setTheme(THEMES[index]);
        Settings.Set("theme", THEMES[index]);
    }

    Form_ThemeChange() {
        Canvas.Redraw();
        LibraryPreview.Redraw();
        for (const picture of this.start.pictures) picture.Redraw();
    }

    MnuGrid_Click() {
        if (!this.syncingGrid) this.setGrid(this.MnuGrid.Value);
    }

    ChkGrid_Click() {
        if (!this.syncingGrid) this.setGrid(ChkGrid.Active);
    }

    MnuShortcuts_Click() {
        Message.Info(Locale.Text("Ctrl+N  New\nCtrl+O  Open\nCtrl+S  Save\nCtrl+Shift+S  Save As\nCtrl+Z  Undo\nCtrl+Shift+Z  Redo\nCtrl+X  Cut\nCtrl+C  Copy\nCtrl+V  Paste\nCtrl+D  Duplicate\nCtrl+Shift+C / Ctrl+Shift+V  Copy and paste the style\nCtrl+Shift+I  Copy as an image\nCtrl+A  Select All\nDelete  Delete\nArrows  Move the selection\nShift+Arrows  Move one unit\nCtrl++ / Ctrl+−  Zoom\nCtrl+0  Actual size\nMiddle drag, Space+drag  Pan\nWheel  Scroll\nCtrl+Wheel  Zoom\nCtrl+PageUp / Ctrl+PageDown  Change page\nAny letter  Write in what is selected\nDouble-click, F2, Enter  Edit text\nDouble-click a tool  Keep it in hand\nEscape  Back to selecting"));
    }

    MnuAbout_Click() {
        Message.Info(Locale.Text("Bintana Draw {0}"), Application.Version);
    }

    /* ---------------------------------------------------------------- colours */

    BtnFill_Change() {
        if (this.syncingColors || !this.doc) return;
        const value = BtnFill.Value;
        this.defaultFill = value;
        const shapes = this.selectedShapes();
        if (!shapes.length) return;

        const before = this.snapshot();
        for (const s of shapes) {
            if (s.kind !== "text") s.fill = value;
        }
        this.pushUndo(Locale.Text("Fill color"), before);
        this.refreshAll();
    }

    BtnLine_Change() {
        if (this.syncingColors || !this.doc) return;
        const value = BtnLine.Value;
        this.defaultStroke = value;
        const shapes = this.selectedShapes();
        const edges = this.selectedEdges();
        if (!shapes.length && !edges.length) return;

        const before = this.snapshot();
        for (const s of shapes) s.stroke = value;
        for (const e of edges) e.stroke = value;
        this.pushUndo(Locale.Text("Line color"), before);
        this.refreshAll();
    }

    /* -------------------------------------------------------------- keyboard */

    Form_KeyPress(key, ctrl, shift, alt) {
        if (this.editing) return false;

        if (key === "Control_L" || key === "Control_R") {
            this.ctrlDown = true;
            return false;
        }

        if (key === "Escape") {
            if (this.drag) this.cancelDrag();
            else if (this.tool !== "select") this.chooseTool("select");
            else this.select([]);
            return true;
        }

        const plus = key === "plus" || key === "equal" || key === "KP_Add";
        const minus = key === "minus" || key === "KP_Subtract";
        const zero = key === "0" || key === "KP_0";
        if (ctrl && !plus && !minus && !zero) return false;
        if (alt) return false;
        if (!ctrl && key !== "space" && Canvas.Focused && !this.drag &&
            this.sel.length === 1 && this.startTyping(key)) return true;

        if (key === "Left")  { this.nudge(shift ? -1 : -10, 0); return true; }
        if (key === "Right") { this.nudge(shift ? 1 : 10, 0); return true; }
        if (key === "Up")    { this.nudge(0, shift ? -1 : -10); return true; }
        if (key === "Down")  { this.nudge(0, shift ? 1 : 10); return true; }

        if (plus) { this.zoomBy(1.2); return true; }
        if (minus) { this.zoomBy(1 / 1.2); return true; }
        if (zero) { this.ActZoomReset_Execute(); return true; }
        if (key === "space" && Canvas.Focused) {
            this.spaceDown = true;
            this.updateCursor();
            return true;
        }
        const enter = (key === "Return" || key === "KP_Enter") && Canvas.Focused;
        if (key === "F2" || enter) {
            if (this.sel.length !== 1) return false;
            this.beginEdit(this.doc.find(this.sel[0]));
            return true;
        }
        if (key === "BackSpace") { this.deleteSelection(); return true; }

        return false;
    }

    Form_KeyRelease(key) {
        if (key === "Control_L" || key === "Control_R") this.ctrlDown = false;
        if (key === "space" && this.spaceDown) {
            this.spaceDown = false;
            this.updateCursor();
        }
    }
}
