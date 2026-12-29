/*
 * What the palette offers: the size a click gives each kind, and the names in
 * the "More shapes" list. A new kind is a line here, a case in `Render.js` and
 * a name in `SHAPE_KINDS`.
 */
"use strict";

const DEFAULT_SIZE = { w: 150, h: 80 };

const SIZES = {
    ellipse:    { w: 140, h: 90 },
    diamond:    { w: 150, h: 100 },
    terminator: { w: 150, h: 60 },
    cylinder:   { w: 130, h: 100 },
    note:       { w: 150, h: 90 },
    text:       { w: 180, h: 44 },
    triangle:   { w: 140, h: 110 },
    document:   { w: 150, h: 90 },
    predefined: { w: 160, h: 80 },
    delay:      { w: 140, h: 70 },
    onpage:     { w: 80,  h: 80 },
    offpage:    { w: 140, h: 90 },
    looplimit:  { w: 150, h: 90 },
    and:        { w: 120, h: 80 },
    or:         { w: 120, h: 80 },
    xor:        { w: 130, h: 80 },
    nand:       { w: 130, h: 80 },
    nor:        { w: 130, h: 80 },
    image:      { w: 180, h: 140 },
};

export function defaultShapeSize(kind) {
    return SIZES[kind] || DEFAULT_SIZE;
}

/* A function and not a constant: the words are looked up when the window
 * opens, in the language it opens in. */
export function moreShapes() {
    return [
        { kind: "triangle",    name: Locale.Text("Triangle") },
        { kind: "hexagon",     name: Locale.Text("Hexagon") },
        { kind: "document",    name: Locale.Text("Document") },
        { kind: "manualinput", name: Locale.Text("Manual input") },
        { kind: "predefined",  name: Locale.Text("Predefined process") },
        { kind: "storage",     name: Locale.Text("Internal storage") },
        { kind: "delay",       name: Locale.Text("Delay") },
        { kind: "onpage",      name: Locale.Text("On-page reference") },
        { kind: "offpage",     name: Locale.Text("Off-page reference") },
        { kind: "looplimit",   name: Locale.Text("Loop limit") },
        { kind: "manualop",    name: Locale.Text("Manual operation") },
        { kind: "and",         name: Locale.Text("AND gate") },
        { kind: "or",          name: Locale.Text("OR gate") },
        { kind: "xor",         name: Locale.Text("XOR gate") },
        { kind: "nand",        name: Locale.Text("NAND gate") },
        { kind: "nor",         name: Locale.Text("NOR gate") },
    ];
}

/* What the properties panel calls a shape. */
export function shapeName(kind) {
    switch (kind) {
    case "rect":       return Locale.Text("Rectangle");
    case "round":      return Locale.Text("Rounded rectangle");
    case "ellipse":    return Locale.Text("Ellipse");
    case "diamond":    return Locale.Text("Decision");
    case "terminator": return Locale.Text("Terminator");
    case "data":       return Locale.Text("Data");
    case "cylinder":   return Locale.Text("Database");
    case "note":       return Locale.Text("Note");
    case "text":       return Locale.Text("Text");
    case "image":      return Locale.Text("Image");
    }
    const more = moreShapes().find((item) => item.kind === kind);
    return more ? more.name : Locale.Text("Shape");
}
