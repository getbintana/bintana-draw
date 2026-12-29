/*
 * What the palette offers: the size a click gives each kind, its name and its
 * category. A new kind is a line here, an icon, a case in `Render.js` and a
 * name in `SHAPE_KINDS`.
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

/* What the palette shows, in its order. `words` are other names a person may
 * look for. A function and not a constant: the names are looked up when the
 * window opens, in the language it opens in. */
export function shapeCatalog() {
    return [
        { name: Locale.Text("Basic"), shapes: [
            { kind: "rect",        name: Locale.Text("Rectangle"),
              words: Locale.Text("process step box square") },
            { kind: "round",       name: Locale.Text("Rounded rectangle"),
              words: Locale.Text("process step box") },
            { kind: "ellipse",     name: Locale.Text("Ellipse"),
              words: Locale.Text("circle oval") },
            { kind: "triangle",    name: Locale.Text("Triangle") },
            { kind: "hexagon",     name: Locale.Text("Hexagon"),
              words: Locale.Text("preparation") },
            { kind: "text",        name: Locale.Text("Text"),
              words: Locale.Text("label title") },
            { kind: "note",        name: Locale.Text("Note"),
              words: Locale.Text("comment annotation") },
        ] },
        { name: Locale.Text("Flowchart"), shapes: [
            { kind: "terminator",  name: Locale.Text("Terminator"),
              words: Locale.Text("start end") },
            { kind: "diamond",     name: Locale.Text("Decision"),
              words: Locale.Text("condition question if diamond") },
            { kind: "data",        name: Locale.Text("Data"),
              words: Locale.Text("input output parallelogram") },
            { kind: "document",    name: Locale.Text("Document"),
              words: Locale.Text("paper report") },
            { kind: "predefined",  name: Locale.Text("Predefined process"),
              words: Locale.Text("subroutine function") },
            { kind: "cylinder",    name: Locale.Text("Database"),
              words: Locale.Text("cylinder disk") },
            { kind: "storage",     name: Locale.Text("Internal storage"),
              words: Locale.Text("memory") },
            { kind: "manualinput", name: Locale.Text("Manual input"),
              words: Locale.Text("keyboard") },
            { kind: "manualop",    name: Locale.Text("Manual operation"),
              words: Locale.Text("trapezoid") },
            { kind: "delay",       name: Locale.Text("Delay"),
              words: Locale.Text("wait") },
            { kind: "looplimit",   name: Locale.Text("Loop limit"),
              words: Locale.Text("repeat cycle") },
            { kind: "onpage",      name: Locale.Text("On-page reference"),
              words: Locale.Text("connector circle") },
            { kind: "offpage",     name: Locale.Text("Off-page reference"),
              words: Locale.Text("connector") },
        ] },
        { name: Locale.Text("Logic"), shapes: [
            { kind: "and",         name: Locale.Text("AND gate") },
            { kind: "or",          name: Locale.Text("OR gate") },
            { kind: "xor",         name: Locale.Text("XOR gate") },
            { kind: "nand",        name: Locale.Text("NAND gate") },
            { kind: "nor",         name: Locale.Text("NOR gate") },
        ] },
    ];
}

/* What the properties panel calls a shape. */
export function shapeName(kind) {
    if (kind === "image") return Locale.Text("Image");
    for (const group of shapeCatalog()) {
        const item = group.shapes.find((shape) => shape.kind === kind);
        if (item) return item.name;
    }
    return Locale.Text("Shape");
}
