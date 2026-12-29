/*
 * The look of a shape or a line, taken from one and put on others. Only what
 * both kinds have crosses from a shape to a line and back; the rest stays with
 * its own kind. No widget.
 */
"use strict";

const LINE  = ["stroke", "strokeWidth", "dash"];
const TEXT  = ["textColor", "fontSize", "textBold", "textItalic"];
const SHAPE = ["textAlign", "textVAlign"];
const EDGE  = ["route", "arrowStart", "arrowEnd"];

/* A text and a picture have no box, and carry a transparent one: copied to a
 * rectangle it would make it vanish. */
function hasBox(object) {
    return object.kind !== "text" && object.kind !== "image";
}

export function copyStyle(object) {
    const edge = object.from !== undefined;
    const keys = TEXT.concat(edge ? EDGE : SHAPE);
    if (hasBox(object)) {
        keys.push(...LINE);
        if (!edge) keys.push("fill");
    }
    const style = {};
    for (const key of keys)
        if (object[key] !== undefined && object[key] !== "")
            style[key] = object[key];
    return style;
}

export function applyStyle(object, style) {
    const edge = object.from !== undefined;
    let keys = TEXT.concat(edge ? EDGE : SHAPE);
    if (hasBox(object)) keys = keys.concat(LINE, edge ? [] : ["fill"]);
    for (const key of keys)
        if (style[key] !== undefined) object[key] = style[key];
    if (edge) object.dashed = object.dash === "dash" || object.dash === "dot";
}
