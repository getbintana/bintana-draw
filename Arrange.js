/*
 * Lining shapes up: the snap a drag follows, and the align, distribute and
 * order commands. Everything here is arithmetic over a `Diagram` -- no widget,
 * no selection and no undo, which are the window's.
 *
 * A shape is measured by the box a person sees, so a rotated one lines up by
 * its visible edges and not by the rectangle it had before it was turned.
 */
"use strict";

const MIN_SIZE = 20;

export function boundsOf(shapes) {
    if (!shapes.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of shapes) {
        const box = shapeRectBounds(s);
        x0 = Math.min(x0, box.x);
        y0 = Math.min(y0, box.y);
        x1 = Math.max(x1, box.x + box.w);
        y1 = Math.max(y1, box.y + box.h);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/* ------------------------------------------------------------------ guides */

function columns(box) { return [box.x, box.x + box.w / 2, box.x + box.w]; }

function rows(box) { return [box.y, box.y + box.h / 2, box.y + box.h]; }

/*
 * Every other shape offers three vertical lines (its left, its centre and its
 * right) and three horizontal ones; the moving rectangle offers the same
 * three. The closest pair inside the tolerance wins, the move is nudged by
 * that difference, and the line is kept so the canvas can draw it. A hidden
 * shape offers nothing: a guide to something nobody sees reads as a bug.
 */
export function guideTargets(diagram, exclude) {
    const vertical = [], horizontal = [];
    for (const s of diagram.shapes) {
        if (exclude.has(s.id) || !diagram.layerVisible(s)) continue;
        const box = shapeRectBounds(s);
        vertical.push(...columns(box));
        horizontal.push(...rows(box));
    }
    return { vertical: vertical, horizontal: horizontal };
}

function nearestDelta(anchors, targets, tolerance) {
    let best = null;
    for (const a of anchors) {
        for (const t of targets) {
            const delta = t - a;
            if (Math.abs(delta) > tolerance) continue;
            if (best === null || Math.abs(delta) < Math.abs(best))
                best = delta;
        }
    }
    return best;
}

function touched(lines, anchors) {
    const out = [];
    for (const line of lines)
        if (out.indexOf(line) < 0 &&
            anchors.some((a) => Math.abs(line - a) < 0.25)) out.push(line);
    return out;
}

export function guideMove(rect, targets, tolerance, lockX, lockY) {
    const dx = lockX ? 0
        : nearestDelta(columns(rect), targets.vertical, tolerance) || 0;
    const dy = lockY ? 0
        : nearestDelta(rows(rect), targets.horizontal, tolerance) || 0;
    const moved = { x: rect.x + dx, y: rect.y + dy, w: rect.w, h: rect.h };
    return {
        dx: dx, dy: dy,
        guides: {
            vertical: lockY ? [] : touched(targets.vertical, columns(moved)),
            horizontal: lockX ? [] : touched(targets.horizontal, rows(moved)),
        },
    };
}

export function guideResize(rect, dir, targets, tolerance) {
    let x = rect.x, y = rect.y, w = rect.w, h = rect.h;
    const right = x + w, bottom = y + h;
    const vertical = [], horizontal = [];

    if (dir.indexOf("e") >= 0) {
        const d = nearestDelta([right], targets.vertical, tolerance);
        if (d !== null && w + d >= MIN_SIZE) {
            w += d;
            vertical.push(right + d);
        }
    }
    if (dir.indexOf("w") >= 0) {
        const d = nearestDelta([x], targets.vertical, tolerance);
        if (d !== null && w - d >= MIN_SIZE) {
            x += d;
            w = right - x;
            vertical.push(x);
        }
    }
    if (dir.indexOf("s") >= 0) {
        const d = nearestDelta([bottom], targets.horizontal, tolerance);
        if (d !== null && h + d >= MIN_SIZE) {
            h += d;
            horizontal.push(bottom + d);
        }
    }
    if (dir.indexOf("n") >= 0) {
        const d = nearestDelta([y], targets.horizontal, tolerance);
        if (d !== null && h - d >= MIN_SIZE) {
            y += d;
            h = bottom - y;
            horizontal.push(y);
        }
    }

    return { x: x, y: y, w: w, h: h,
             guides: { vertical: vertical, horizontal: horizontal } };
}

/* -------------------------------------------------------------------- move */

/*
 * What a move of these objects takes along, with where each piece started: the
 * shapes, the selected lines with nothing holding them, and the connectors
 * whose shapes are all going -- a bend is a point on the page, and left behind
 * it would pull the connector out of shape.
 */
export function movingPieces(diagram, ids) {
    const named = new Set(ids);
    const held = (id) => !!id && !named.has(id);
    return {
        shapes: diagram.shapes.filter((s) => named.has(s.id))
            .map((s) => ({ id: s.id, x: s.x, y: s.y })),
        edges: diagram.edges.filter((e) =>
            !held(e.from) && !held(e.to) &&
            (named.has(e.id) || (!!e.from && !!e.to)))
            .map((e) => ({
                id: e.id, x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
                waypoints: (e.waypoints || []).map(
                    (p) => ({ x: p.x, y: p.y })),
            })),
    };
}

/* Always from where they started, so forty motions do not add up. */
export function movePieces(diagram, pieces, dx, dy) {
    for (const from of pieces.shapes) {
        const shape = diagram.shapeById(from.id);
        if (!shape) continue;
        shape.x = from.x + dx;
        shape.y = from.y + dy;
    }
    for (const from of pieces.edges) {
        const edge = diagram.edgeById(from.id);
        if (!edge) continue;
        if (!edge.from) { edge.x1 = from.x1 + dx; edge.y1 = from.y1 + dy; }
        if (!edge.to)   { edge.x2 = from.x2 + dx; edge.y2 = from.y2 + dy; }
        edge.waypoints = from.waypoints.map(
            (p) => ({ x: p.x + dx, y: p.y + dy }));
    }
}

/* ---------------------------------------------------------------- commands */

export function alignShapes(shapes, mode) {
    const all = boundsOf(shapes);
    for (const s of shapes) {
        const box = shapeRectBounds(s);
        switch (mode) {
        case "left":   s.x += all.x - box.x; break;
        case "center": s.x += all.x + all.w / 2 - box.x - box.w / 2; break;
        case "right":  s.x += all.x + all.w - box.x - box.w; break;
        case "top":    s.y += all.y - box.y; break;
        case "middle": s.y += all.y + all.h / 2 - box.y - box.h / 2; break;
        case "bottom": s.y += all.y + all.h - box.y - box.h; break;
        }
    }
}

/* Equal steps between centres; the two outer shapes stay where they are. */
export function distributeShapes(shapes, axis) {
    const at = axis === "horizontal" ? "x" : "y";
    const size = axis === "horizontal" ? "w" : "h";
    const centre = (s) => s[at] + s[size] / 2;

    const sorted = shapes.slice().sort((a, b) => centre(a) - centre(b));
    const first = centre(sorted[0]);
    const step = (centre(sorted[sorted.length - 1]) - first) /
                 (sorted.length - 1);
    for (let i = 1; i < sorted.length - 1; i++)
        sorted[i][at] = first + step * i - sorted[i][size] / 2;
}

/* Front and back are the ends of the page's list; one step swaps with the next
 * shape of the same layer, since layers paint one whole after another. */
export function orderShapes(diagram, shapes, mode) {
    const chosen = diagram.shapes.filter((s) => shapes.indexOf(s) >= 0);

    if (mode === "front" || mode === "back") {
        const rest = diagram.shapes.filter((s) => shapes.indexOf(s) < 0);
        diagram.shapes = mode === "front" ? rest.concat(chosen)
                                          : chosen.concat(rest);
        return;
    }

    const delta = mode === "forward" ? 1 : -1;
    if (delta > 0) chosen.reverse();
    const list = diagram.shapes;
    for (const shape of chosen) {
        const at = list.indexOf(shape);
        let to = at + delta;
        while (to >= 0 && to < list.length && list[to].layer !== shape.layer)
            to += delta;
        if (to < 0 || to >= list.length) continue;
        /* Two selected neighbours already at the end stay in their order. */
        if (chosen.indexOf(list[to]) >= 0) continue;
        list[at] = list[to];
        list[to] = shape;
    }
}
