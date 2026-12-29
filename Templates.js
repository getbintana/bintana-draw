/*
 * The diagrams a blank page offers to start from. Each is a function that
 * draws a page, not a file: the words go through the catalogue, and what the
 * card shows is the same diagram the canvas opens.
 *
 * It imports no widget. A new one is an entry in `templateCatalog`.
 */
"use strict";

const BLUE   = { fill: "#dae8fc", stroke: "#6c8ebf" };
const GREEN  = { fill: "#d5e8d4", stroke: "#82b366" };
const YELLOW = { fill: "#fff2cc", stroke: "#d6b656" };
const RED    = { fill: "#f8cecc", stroke: "#b85450" };
const VIOLET = { fill: "#e1d5e7", stroke: "#9673a6" };
const HEADER = { fill: "#e9ecef", stroke: "#adb5bd", textBold: true };
const LANE   = { fill: "rgba(0,0,0,0)", stroke: "#adb5bd" };

/* By their centre, which is what lines up when the sizes differ. */
function put(page, kind, x, y, w, h, text, look) {
    return page.addShape(kind, x - w / 2, y - h / 2, w, h,
                         { ...look, text: text }).id;
}

function join(page, from, fromSide, to, toSide, options) {
    return page.addEdge(from, to,
        { ...options, fromSide: fromSide, toSide: toSide });
}

function flowchart() {
    const page = new Diagram();
    const start = put(page, "terminator", 200, 40, 140, 50,
                      Locale.Text("Start"), GREEN);
    const read = put(page, "data", 200, 140, 180, 60,
                     Locale.Text("Read the data"), BLUE);
    const valid = put(page, "diamond", 200, 260, 170, 100,
                      Locale.Text("Is it valid?"), YELLOW);
    const work = put(page, "rect", 200, 390, 160, 60,
                     Locale.Text("Process it"), BLUE);
    const end = put(page, "terminator", 200, 490, 140, 50,
                    Locale.Text("End"), GREEN);
    const fix = put(page, "rect", 430, 260, 160, 60,
                    Locale.Text("Correct it"), RED);
    join(page, start, "bottom", read, "top");
    join(page, read, "bottom", valid, "top");
    join(page, valid, "bottom", work, "top", { text: Locale.Text("Yes") });
    join(page, work, "bottom", end, "top");
    join(page, valid, "right", fix, "left", { text: Locale.Text("No") });
    /* On the slanted side itself, not on the box around it. */
    join(page, fix, "top", read, "right", { toPort: { x: 1, y: 0.5 } });
    return page;
}

/* Who does what: a lane for each, and the work crossing them. */
function process() {
    const page = new Diagram();
    const names = [Locale.Text("Customer"), Locale.Text("Sales"),
                   Locale.Text("Warehouse")];
    names.forEach((name, i) => {
        page.addShape("rect", 0, i * 130, 110, 130, { ...HEADER, text: name });
        page.addShape("rect", 110, i * 130, 720, 130, LANE);
    });
    const order = put(page, "terminator", 200, 65, 130, 50,
                      Locale.Text("Place the order"), GREEN);
    const check = put(page, "diamond", 370, 195, 150, 90,
                      Locale.Text("In stock?"), YELLOW);
    const tell = put(page, "rect", 560, 65, 140, 56,
                     Locale.Text("Hear about the delay"), RED);
    const pack = put(page, "rect", 560, 325, 140, 56,
                     Locale.Text("Pack and ship"), BLUE);
    const receive = put(page, "terminator", 740, 65, 130, 50,
                        Locale.Text("Receive it"), GREEN);
    join(page, order, "right", check, "top");
    join(page, check, "right", tell, "bottom", { text: Locale.Text("No") });
    join(page, check, "bottom", pack, "left", { text: Locale.Text("Yes") });
    join(page, pack, "right", receive, "bottom");
    return page;
}

function organization() {
    const page = new Diagram();
    const head = put(page, "round", 420, 40, 180, 60,
                     Locale.Text("Management"), { ...VIOLET, textBold: true });
    const areas = [
        [Locale.Text("Administration"), Locale.Text("Accounting"),
         Locale.Text("People")],
        [Locale.Text("Operations"), Locale.Text("Production"),
         Locale.Text("Logistics")],
        [Locale.Text("Commercial"), Locale.Text("Sales"),
         Locale.Text("Support")],
    ];
    areas.forEach((area, i) => {
        const x = 140 + i * 280;
        const top = put(page, "round", x, 160, 160, 56, area[0], BLUE);
        join(page, head, "bottom", top, "top", { arrowEnd: false });
        for (const side of [0, 1]) {
            const team = put(page, "round", x - 67 + side * 134, 270, 124, 50,
                             area[side + 1], GREEN);
            join(page, top, "bottom", team, "top", { arrowEnd: false });
        }
    });
    return page;
}

function mindMap() {
    const page = new Diagram();
    const middle = put(page, "ellipse", 380, 180, 180, 90,
                       Locale.Text("Main idea"),
                       { ...YELLOW, textBold: true, fontSize: 14 });
    const topics = [[-1, 60, BLUE], [-1, 180, GREEN], [-1, 300, VIOLET],
                    [1, 60, RED], [1, 180, BLUE], [1, 300, GREEN]];
    topics.forEach(([side, y, look], i) => {
        const topic = put(page, "round", 380 + side * 290, y, 150, 54,
                          Locale.Text("Topic {0}", i + 1), look);
        const left = side < 0;
        join(page, middle, left ? "left" : "right",
             topic, left ? "right" : "left",
             { route: "straight", arrowEnd: false, stroke: look.stroke });
    });
    return page;
}

export function templateCatalog() {
    return [
        { id: "flowchart", name: Locale.Text("Flow diagram"), build: flowchart },
        { id: "process", name: Locale.Text("Process by area"), build: process },
        { id: "organization", name: Locale.Text("Organization chart"),
          build: organization },
        { id: "mindmap", name: Locale.Text("Mind map"), build: mindMap },
    ];
}
