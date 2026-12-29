/*
 * What a press turns into while the button is down: one entry per kind of
 * drag, with what it does on each motion and what it leaves on the release.
 *
 * `MainForm` decides which gesture a press starts and puts it in `form.drag`;
 * from there to the release it is this file's. `at` is the pointer: `x`/`y` on
 * the screen, `world` on the page, and `shift`. A gesture that changes the
 * document as it goes carries `before`, the snapshot from the press, which is
 * both its one undo step and what Escape goes back to.
 */
"use strict";

const MIN_SIZE    = 20;
const CLICK_SIZE  = 12;
const GUIDE_REACH = 6;
const CLICK_SLOP  = 4;

export function rectBetween(a, b) {
    return {
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        w: Math.abs(b.x - a.x),
        h: Math.abs(b.y - a.y),
    };
}

function intersects(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x &&
           a.y < b.y + b.h && a.y + a.h > b.y;
}

function holdsRoute(box, points) {
    for (let i = 0; i < points.length; i += 2)
        if (points[i] < box.x || points[i] > box.x + box.w ||
            points[i + 1] < box.y || points[i + 1] > box.y + box.h)
            return false;
    return points.length > 0;
}

/* The grid step of a drag, kept to one axis with Shift. */
function dragDelta(form, d, at) {
    const delta = { x: form.snap(at.world.x - d.start.x),
                    y: form.snap(at.world.y - d.start.y),
                    lockX: false, lockY: false };
    if (at.shift) {
        if (Math.abs(delta.x) >= Math.abs(delta.y)) {
            delta.y = 0;
            delta.lockY = true;
        } else {
            delta.x = 0;
            delta.lockX = true;
        }
    }
    return delta;
}

function finishStep(form, d, text) {
    form.pushUndo(text, d.before);
    form.refreshAll();
}

function snapped(form, world) {
    return { x: form.snap(world.x), y: form.snap(world.y) };
}

/* ------------------------------------------------------------------ shapes */

function moveSelection(form, d, at) {
    const delta = dragDelta(form, d, at);

    /* The grid gives the coarse position; a neighbour's edge or centre gets
     * the last few units, which is what makes boxes line up. */
    if (d.box) {
        const rect = { x: d.box.x + delta.x, y: d.box.y + delta.y,
                       w: d.box.w, h: d.box.h };
        const moving = new Set(d.pieces.shapes.map((item) => item.id));
        const snap = guideMove(rect, guideTargets(form.doc, moving),
            GUIDE_REACH / form.zoom, delta.lockX, delta.lockY);
        form.guides = snap.guides;
        delta.x += snap.dx;
        delta.y += snap.dy;
    }
    movePieces(form.doc, d.pieces, delta.x, delta.y);
}

function resizeShape(form, d, at) {
    const shape = form.doc.shapeById(d.id);
    if (!shape) return;
    const o = d.orig;
    const dx = at.world.x - d.start.x;
    const dy = at.world.y - d.start.y;
    const right = o.x + o.w, bottom = o.y + o.h;
    let x = o.x, y = o.y, w = o.w, h = o.h;

    if (d.dir.indexOf("e") >= 0) w = Math.max(MIN_SIZE, form.snap(right + dx) - x);
    if (d.dir.indexOf("s") >= 0) h = Math.max(MIN_SIZE, form.snap(bottom + dy) - y);
    if (d.dir.indexOf("w") >= 0) {
        x = Math.min(form.snap(o.x + dx), right - MIN_SIZE);
        w = right - x;
    }
    if (d.dir.indexOf("n") >= 0) {
        y = Math.min(form.snap(o.y + dy), bottom - MIN_SIZE);
        h = bottom - y;
    }

    const aligned = guideResize({ x: x, y: y, w: w, h: h }, d.dir,
        guideTargets(form.doc, new Set([shape.id])), GUIDE_REACH / form.zoom);
    shape.x = aligned.x;
    shape.y = aligned.y;
    shape.w = aligned.w;
    shape.h = aligned.h;
    form.guides = aligned.guides;
}

function finishCreate(form, d, at) {
    if (!form.canEditActiveLayer()) return;
    const r = rectBetween(d.start, at.world);
    let x, y, w, h;

    if (r.w < CLICK_SIZE || r.h < CLICK_SIZE) {
        const size = defaultShapeSize(d.tool);
        x = form.snap(d.start.x - size.w / 2);
        y = form.snap(d.start.y - size.h / 2);
        w = size.w;
        h = size.h;
    } else {
        x = form.snap(r.x);
        y = form.snap(r.y);
        w = Math.max(MIN_SIZE, form.snap(r.w));
        h = Math.max(MIN_SIZE, form.snap(r.h));
    }

    const before = form.snapshot();
    const options = form.shapeOptions(d.tool);
    options.layer = form.activeLayer;
    const shape = form.doc.addShape(d.tool, x, y, w, h, options);
    form.select([shape.id]);
    form.pushUndo(Locale.Text("Create shape"), before);
    form.toolDone();

    if (d.tool === "text") form.beginEdit(shape);
    form.refreshAll();
}

/* ------------------------------------------------------------------- lines */

/* An edge from a shape to itself has no route and is dropped on reading, so
 * the end already on a shape rules that shape out for the other. */
function attachTarget(form, edge, end, world) {
    const target = form.doc.shapeAt(world.x, world.y);
    if (!target) return null;
    return target.id === (end === "start" ? edge.to : edge.from)
        ? null : target;
}

function moveEndpoint(form, d, at) {
    const edge = form.doc.edgeById(d.id);
    if (!edge) return;
    if (!d.moved &&
        Math.hypot(at.world.x - d.anchor.x, at.world.y - d.anchor.y) < 2)
        return;
    d.moved = true;

    const point = snapped(form, at.world);
    if (d.end === "start") {
        edge.from = "";
        edge.fromSide = "";
        edge.fromPort = null;
        edge.x1 = point.x;
        edge.y1 = point.y;
    } else {
        edge.to = "";
        edge.toSide = "";
        edge.toPort = null;
        edge.x2 = point.x;
        edge.y2 = point.y;
    }

    const target = attachTarget(form, edge, d.end, at.world);
    d.targetId = target ? target.id : "";
    d.port = target ? nearestPort(target, at.world) : null;
}

function finishEndpoint(form, d, at) {
    if (!d.moved) return;
    const edge = form.doc.edgeById(d.id);
    if (!edge) return;

    const target = attachTarget(form, edge, d.end, at.world);
    if (target) {
        const near = nearestPort(target, at.world);
        const port = { x: near.port.x, y: near.port.y };
        if (d.end === "start") {
            edge.from = target.id;
            edge.fromSide = near.side;
            edge.fromPort = port;
            edge.x1 = undefined;
            edge.y1 = undefined;
        } else {
            edge.to = target.id;
            edge.toSide = near.side;
            edge.toPort = port;
            edge.x2 = undefined;
            edge.y2 = undefined;
        }
    }

    let step = Locale.Text("Move endpoint");
    if (target) step = Locale.Text("Connect endpoint");
    else if (d.wasAttached) step = Locale.Text("Detach endpoint");
    finishStep(form, d, step);
}

function moveNewBend(form, d, at) {
    const edge = form.doc.edgeById(d.id);
    if (!edge) return;
    if (!d.inserted) {
        /* A double-click at the middle still has to reach the label. */
        if (Math.hypot(at.world.x - d.point.x,
                       at.world.y - d.point.y) < 3) return;
        if (!edge.waypoints) edge.waypoints = [];
        edge.waypoints.splice(d.index, 0, { x: d.point.x, y: d.point.y });
        d.inserted = true;
    }
    edge.waypoints[d.index] = snapped(form, at.world);
}

function moveBend(form, d, at) {
    const edge = form.doc.edgeById(d.id);
    if (edge && edge.waypoints && edge.waypoints[d.index])
        edge.waypoints[d.index] = snapped(form, at.world);
}

function finishFreeLine(form, d, at) {
    if (!form.canEditActiveLayer()) return;
    if (Math.hypot(at.world.x - d.start.x, at.world.y - d.start.y) < 6) return;

    const before = form.snapshot();
    const edge = form.doc.addLine(d.start.x, d.start.y,
                                  at.world.x, at.world.y,
        { ...form.edgeOptions(), arrowEnd: d.tool === "arrow" });
    form.select([edge.id]);
    form.pushUndo(d.tool === "arrow" ? Locale.Text("Draw arrow")
                                     : Locale.Text("Draw line"), before);
    form.toolDone();
    form.refreshAll();
}

function moveConnect(form, d, at) {
    d.at = at.world;
    const target = form.doc.shapeAt(at.world.x, at.world.y);
    d.target = target && target.id !== d.from ? target.id : null;
}

function finishConnect(form, d) {
    if (!form.canEditActiveLayer()) return;
    if (!d.target) {
        form.setStatus(Locale.Text("Drop the connector on another shape."));
        return;
    }

    const before = form.snapshot();
    const options = form.edgeOptions();
    if (d.arrow) {
        options.fromSide = d.arrow.side;
        options.fromPort = d.arrow.port;
        options.toSide = sideToward(form.doc.shapeById(d.target), d.arrow.point);
    }
    const edge = form.doc.addEdge(d.from, d.target, options);
    if (!edge) return;
    form.select([edge.id]);
    form.pushUndo(Locale.Text("Connect shapes"), before);
    form.toolDone();
    form.setStatus(Locale.Text("Connector added."));
    form.refreshAll();
}

/* From one of the arrows around a shape: a drag is a connector, and a press
 * that went nowhere is the next shape. */
function moveQuick(form, d, at) {
    if (!d.moved && Math.hypot(at.x - d.sx, at.y - d.sy) < CLICK_SLOP) return;
    d.moved = true;
    moveConnect(form, d, at);
}

function finishQuick(form, d) {
    if (d.moved) finishConnect(form, d);
    else form.addNextShape(d.from, d.arrow);
}

/* --------------------------------------------------------------- selection */

/* A shape is taken by touching it; a line only whole, or a small band drawn
 * across a long connector would pick up something half a page away. */
function finishBand(form, d, at) {
    const band = rectBetween(d.start, at.world);
    const ids = d.base.slice();
    const take = (id) => { if (ids.indexOf(id) < 0) ids.push(id); };
    for (const s of form.doc.shapes)
        if (intersects(band, shapeRectBounds(s))) take(s.id);
    for (const e of form.doc.edges)
        if (holdsRoute(band, edgeRoute(form.doc, e))) take(e.id);
    form.select(ids);
}

/* ------------------------------------------------------------------- table */

function follow(form, d, at) { d.at = at.world; }

const GESTURES = {
    pan: {
        move(form, d, at) {
            form.panX = d.panX + (at.x - d.sx);
            form.panY = d.panY + (at.y - d.sy);
        },
        end() { },
    },
    move: {
        move: moveSelection,
        end(form, d) { finishStep(form, d, Locale.Text("Move")); },
    },
    resize: {
        move: resizeShape,
        end(form, d) { finishStep(form, d, Locale.Text("Resize")); },
    },
    bend: {
        move: moveBend,
        end(form, d) { finishStep(form, d, Locale.Text("Move bend")); },
    },
    addBend: {
        move: moveNewBend,
        end(form, d) { finishStep(form, d, Locale.Text("Add bend")); },
    },
    endpoint: { move: moveEndpoint, end: finishEndpoint },
    create:   { move: follow,       end: finishCreate },
    freeLine: { move: follow,       end: finishFreeLine },
    connect:  { move: moveConnect,  end: finishConnect },
    quick:    { move: moveQuick,    end: finishQuick },
    band:     { move: follow,       end: finishBand },
};

export function moveGesture(form, at) {
    GESTURES[form.drag.kind].move(form, form.drag, at);
}

/* The drag is put away first: what a release does ends in a refresh, and a
 * refresh paints. */
export function endGesture(form, at) {
    const d = form.drag;
    form.drag = null;
    form.guides = null;
    GESTURES[d.kind].end(form, d, at);
}

/* What the canvas draws for a drag that has not changed the page yet, under
 * the names `drawCanvas` reads. */
export function gesturePreview(form) {
    const d = form.drag;
    if (!d) return {};

    if (d.kind === "create") {
        const r = rectBetween(d.start, d.at);
        return r.w >= 2 || r.h >= 2 ? { createPreview: r } : {};
    }
    if (d.kind === "band") return { band: rectBetween(d.start, d.at) };
    if (d.kind === "freeLine")
        return { linePreview: { x1: d.start.x, y1: d.start.y,
                                x2: d.at.x, y2: d.at.y,
                                arrow: d.tool === "arrow" } };
    if (d.kind === "connect" || (d.kind === "quick" && d.moved)) {
        const from = form.doc.shapeById(d.from);
        if (!from) return {};
        const c = d.arrow ? d.arrow.point : shapeCenter(from);
        const target = d.target ? form.doc.shapeById(d.target) : null;
        return {
            connectPreview: { x1: c.x, y1: c.y, x2: d.at.x, y2: d.at.y,
                              zoom: form.zoom },
            connectionTarget: target ? { shape: target, chosen: null } : null,
        };
    }
    if (d.kind === "endpoint" && d.targetId) {
        const shape = form.doc.shapeById(d.targetId);
        return shape ? { connectionTarget: {
            shape: shape, chosen: d.port ? d.port.point : null } } : {};
    }
    return {};
}
