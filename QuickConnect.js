/*
 * The four arrows around the shape under the pointer: a drag from one connects
 * it to another shape, a click makes the next shape already connected. Where
 * the arrows are, which one is under a point and where the next shape goes --
 * arithmetic over a `Diagram`, no widget.
 */
"use strict";

/* On the screen, whatever the zoom. */
const ARROW_GAP   = 24;
const ARROW_HIT   = 11;
const ARROW_REACH = 38;
const SMALLEST    = 24;

const NEXT_GAP    = 60;
const SIBLING_GAP = 30;
const CLEARANCE   = 10;

/* What follows one of these in a flow is a step, not another of the same. */
const STEP_AFTER = ["diamond", "terminator", "note", "text", "image", "vector",
                    "onpage", "offpage"];

const OPPOSITE = { left: "right", right: "left", top: "bottom", bottom: "top" };

const SIDES = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];

/* `side` is where the arrow points on the page, which for a turned shape is
 * not the side of the shape it stands on. */
export function quickArrows(shape, zoom) {
    if (Math.max(shape.w, shape.h) * zoom < SMALLEST) return [];
    const c = shapeCenter(shape);
    const angle = (shape.rotation || 0) * Math.PI / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);

    return SIDES.map((v) => {
        const dx = v.x * cos - v.y * sin, dy = v.x * sin + v.y * cos;
        const half = Math.abs(v.x) * shape.w / 2 + Math.abs(v.y) * shape.h / 2;
        const out = half + ARROW_GAP / zoom;
        const near = nearestPort(shape, { x: c.x + dx * half, y: c.y + dy * half });
        return {
            x: c.x + dx * out, y: c.y + dy * out, dx: dx, dy: dy,
            side: Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" : "left")
                                               : (dy > 0 ? "bottom" : "top"),
            port: near.port, point: near.point,
        };
    });
}

export function quickArrowAt(shape, zoom, world) {
    return quickArrows(shape, zoom).find((arrow) =>
        Math.hypot(world.x - arrow.x, world.y - arrow.y) * zoom <= ARROW_HIT) ||
        null;
}

/* The arrows stand outside the shape, so it keeps them while the pointer
 * crosses the gap; another shape under the pointer takes them over. */
export function quickShapeAt(diagram, shape, zoom, world) {
    const over = diagram.shapeAt(world.x, world.y);
    if (over) return over.id;
    if (!shape) return "";
    const box = shapeRectBounds(shape), reach = ARROW_REACH / zoom;
    return world.x >= box.x - reach && world.x <= box.x + box.w + reach &&
           world.y >= box.y - reach && world.y <= box.y + box.h + reach
        ? shape.id : "";
}

/* The side of a shape a connector coming from `point` goes in by. */
export function sideToward(shape, point) {
    const c = shapeCenter(shape);
    const dx = (point.x - c.x) / shape.w, dy = (point.y - c.y) / shape.h;
    return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" : "left")
                                        : (dy > 0 ? "bottom" : "top");
}

/* The first free place straight ahead, or beside it: clicking twice on the
 * same arrow opens a branch. It lines up with the shape and not with the grid,
 * or the connector between them would have a kink. */
export function nextShape(diagram, shape, arrow) {
    const again = STEP_AFTER.indexOf(shape.kind) < 0;
    const size = again ? { w: shape.w, h: shape.h } : defaultShapeSize("rect");
    const box = shapeRectBounds(shape), c = shapeCenter(shape);
    const across = arrow.side === "left" || arrow.side === "right";
    const step = (across ? size.h : size.w) + SIBLING_GAP;

    const place = (n) => {
        const r = { x: c.x - size.w / 2, y: c.y - size.h / 2,
                    w: size.w, h: size.h };
        if (across) r.y += n * step;
        else r.x += n * step;
        if (arrow.side === "right") r.x = box.x + box.w + NEXT_GAP;
        if (arrow.side === "left") r.x = box.x - NEXT_GAP - size.w;
        if (arrow.side === "bottom") r.y = box.y + box.h + NEXT_GAP;
        if (arrow.side === "top") r.y = box.y - NEXT_GAP - size.h;
        return r;
    };
    const taken = (r) => diagram.shapes.some((s) => {
        if (!diagram.layerVisible(s)) return false;
        const b = shapeRectBounds(s);
        return r.x - CLEARANCE < b.x + b.w && r.x + r.w + CLEARANCE > b.x &&
               r.y - CLEARANCE < b.y + b.h && r.y + r.h + CLEARANCE > b.y;
    });

    let rect = place(0);
    for (let n = 1; n <= 20 && taken(rect); n++) {
        rect = place(n);
        if (taken(rect)) rect = place(-n);
    }
    return { kind: again ? shape.kind : "rect", again: again, rect: rect,
             toSide: OPPOSITE[arrow.side] };
}
