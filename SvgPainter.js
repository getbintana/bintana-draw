/*
 * A `Painter` that writes SVG. It has the calls `Render.js` makes and nothing
 * else, so the drawing is one routine for the screen, the PNG, the PDF and
 * this: a call added there is a method here.
 *
 * Points go through the matrix as they arrive and the file is plain shapes in
 * page units, which is what a vector editor opens best. The text is broken and
 * measured by `Text`, the engine the screen uses, and each line says how long
 * it is, so another machine's font fills the same room.
 */
"use strict";

const CAPS  = { Butt: "butt", Round: "round", Square: "square" };
const JOINS = { Miter: "miter", Round: "round", Bevel: "bevel" };

/* Where the baseline is in a line, from the top: the interface fonts are all
 * within a hair of this. */
const BASELINE = 0.785;

/* Two decimals at most, and never "-0". */
function num(value) {
    return String(Math.round(value * 100) / 100 + 0);
}

function escapeXml(value) {
    let out = "";
    for (const c of String(value)) {
        const code = c.codePointAt(0);
        if (c === "&") out += "&amp;";
        else if (c === "<") out += "&lt;";
        else if (c === ">") out += "&gt;";
        else if (c === "\"") out += "&quot;";
        /* A control character is not XML, and one would lose the file. */
        else if (code >= 32 || c === "\t") out += c;
    }
    return out;
}

/* `rgba()` in an attribute is newer than many programs that read SVG. */
function paint(name, color) {
    const m = new Regex(/^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i)
        .Match(color);
    if (!m) return name + "=\"" + escapeXml(color) + "\"";
    return name + "=\"rgb(" + [1, 2, 3].map((n) => m.Group(n)).join(",") +
           ")\" " + name + "-opacity=\"" + m.Group(4) + "\"";
}

function invisible(color) {
    return new Regex(/^rgba\(.*,\s*0(\.0*)?\s*\)$/i).IsMatch(color);
}

/* "Sans Bold Italic 12", as `Render.js` writes it. An em space is as wide as
 * the letters are big, which gives the size in pixels whatever the desktop's
 * text scale. */
function readFont(font) {
    const points = Number.parseFloat(font.split(" ").pop()) || 12;
    const em = Text.Width("\u2003\u2003\u2003\u2003", font) / 4;
    return {
        size: em > points * 0.8 && em < points * 5 ? em : points * 4 / 3,
        bold: font.indexOf("Bold") >= 0,
        italic: font.indexOf("Italic") >= 0,
    };
}

export class SvgPainter {

    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.out = [];
        this.saved = [];
        this.path = [];
        this.at = null;
        this.start = null;
        this.m = { x: 0, y: 0, scale: 1, turn: 0 };

        this.Color = "#000000";
        this.LineWidth = 1;
        this.LineDash = [];
        this.LineCap = "Butt";
        this.LineJoin = "Miter";
        this.Font = "Sans 12";
    }

    /* ----------------------------------------------------------- the matrix */

    /* The renderer only moves, turns and scales evenly, so four numbers do. */
    point(x, y) {
        const m = this.m, a = m.turn * Math.PI / 180;
        const c = Math.cos(a) * m.scale, s = Math.sin(a) * m.scale;
        return { x: m.x + x * c - y * s, y: m.y + x * s + y * c };
    }

    Translate(x, y) {
        const p = this.point(x, y);
        this.m = { ...this.m, x: p.x, y: p.y };
    }

    Rotate(degrees) { this.m = { ...this.m, turn: this.m.turn + degrees }; }

    Scale(factor) { this.m = { ...this.m, scale: this.m.scale * factor }; }

    Push() {
        this.saved.push({ m: this.m, Color: this.Color,
                          LineWidth: this.LineWidth, LineDash: this.LineDash,
                          LineCap: this.LineCap, LineJoin: this.LineJoin,
                          Font: this.Font });
    }

    Pop() {
        const state = this.saved.pop();
        for (const key in state) this[key] = state[key];
    }

    /* ------------------------------------------------------------- the path */

    add(command, points) {
        const list = [];
        for (let i = 0; i < points.length; i += 2) {
            const p = this.point(points[i], points[i + 1]);
            list.push(num(p.x) + " " + num(p.y));
        }
        this.path.push(command + list.join(" "));
        this.at = { x: points[points.length - 2], y: points[points.length - 1] };
    }

    MoveTo(x, y) {
        this.add("M", [x, y]);
        this.start = this.at;
    }

    LineTo(x, y) {
        if (this.at) this.add("L", [x, y]);
        else this.MoveTo(x, y);
    }

    CurveTo(x1, y1, x2, y2, x, y) {
        if (!this.at) this.MoveTo(x1, y1);
        this.add("C", [x1, y1, x2, y2, x, y]);
    }

    ClosePath() {
        if (!this.at) return;
        this.path.push("Z");
        this.at = this.start;
    }

    Rectangle(x, y, w, h) { this.Polygon([x, y, x + w, y, x + w, y + h, x, y + h]); }

    Polyline(points) {
        this.MoveTo(points[0], points[1]);
        for (let i = 2; i < points.length; i += 2)
            this.LineTo(points[i], points[i + 1]);
    }

    Polygon(points) {
        this.Polyline(points);
        this.ClosePath();
    }

    /* Clockwise in degrees, joined by a line to where the path is. Cut in
     * halves, since an SVG arc back to its start is nothing at all. */
    Arc(x, y, r, from, to) {
        while (to < from) to += 360;
        const on = (angle) => ({ x: x + r * Math.cos(angle * Math.PI / 180),
                                 y: y + r * Math.sin(angle * Math.PI / 180) });
        const first = on(from);
        this.LineTo(first.x, first.y);
        const steps = to - from > 180 ? 2 : 1;
        const radius = num(r * this.m.scale);
        for (let i = 1; i <= steps; i++) {
            const end = on(from + (to - from) * i / steps);
            this.add("A" + radius + " " + radius + " 0 0 1 ", [end.x, end.y]);
        }
    }

    take() {
        const d = this.path.join("");
        this.path = [];
        this.at = null;
        this.start = null;
        return d;
    }

    Fill() {
        const d = this.take();
        if (d && !invisible(this.Color))
            this.out.push("<path d=\"" + d + "\" " + paint("fill", this.Color) + "/>");
    }

    Stroke() {
        const d = this.take();
        if (!d || invisible(this.Color)) return;
        const scale = this.m.scale;
        let line = "<path d=\"" + d + "\" fill=\"none\" " +
            paint("stroke", this.Color) +
            " stroke-width=\"" + num(this.LineWidth * scale) + "\"" +
            " stroke-linecap=\"" + CAPS[this.LineCap] + "\"" +
            " stroke-linejoin=\"" + JOINS[this.LineJoin] + "\"";
        if (this.LineDash.length)
            line += " stroke-dasharray=\"" +
                this.LineDash.map((n) => num(n * scale)).join(" ") + "\"";
        this.out.push(line + "/>");
    }

    /* Only a label is clipped, to its own shape. A clipped text is a nuisance
     * in every editor, and here it can be edited, so it is left whole. */
    Clip() { this.take(); }

    /* ------------------------------------------------------ text and images */

    TextWidth(text, options) { return Text.Width(text, this.Font, options); }

    TextHeight(text, options) { return Text.Height(text, this.Font, options); }

    turned(at) {
        return this.m.turn ? " transform=\"rotate(" + num(this.m.turn) + " " +
                             num(at.x) + " " + num(at.y) + ")\"" : "";
    }

    /* Not for Arabic or Hebrew: Inkscape loses a line written from right to
     * left that says its length, and leaves a stroke across the page. */
    length(words) {
        if (new Regex(/[\u0590-\u08ff\ufb1d-\ufefc]/).IsMatch(words)) return "";
        return " textLength=\"" +
            num(Text.Width(words, this.Font) * this.m.scale) +
            "\" lengthAdjust=\"spacingAndGlyphs\"";
    }

    Text(text, x, y, options) {
        if (invisible(this.Color)) return;
        const lines = Text.Lines(text, this.Font, options);
        const step = Text.Height(text, this.Font, options) / Math.max(1, lines.length);
        const font = readFont(this.Font);
        const width = options && options.Width ? options.Width : 0;
        const align = width && options.Align ? options.Align : "Left";
        const anchor = align === "Center" ? "middle"
                     : (align === "Right" ? "end" : "start");
        const left = align === "Center" ? x + width / 2
                   : (align === "Right" ? x + width : x);

        lines.forEach((line, i) => {
            const words = line.trim();
            if (!words) return;
            const at = this.point(left, y + step * (i + BASELINE));
            this.out.push("<text x=\"" + num(at.x) + "\" y=\"" + num(at.y) + "\"" +
                this.turned(at) + " font-family=\"sans-serif\" font-size=\"" +
                num(font.size * this.m.scale) + "\"" +
                (font.bold ? " font-weight=\"bold\"" : "") +
                (font.italic ? " font-style=\"italic\"" : "") +
                " text-anchor=\"" + anchor + "\"" + this.length(words) + " " +
                paint("fill", this.Color) + ">" + escapeXml(words) + "</text>");
        });
    }

    Image(bitmap, x, y, w, h) {
        const at = this.point(x, y);
        this.out.push("<image x=\"" + num(at.x) + "\" y=\"" + num(at.y) +
            "\" width=\"" + num(w * this.m.scale) + "\" height=\"" +
            num(h * this.m.scale) + "\"" + this.turned(at) +
            " xlink:href=\"data:image/png;base64," +
            bitmap.ToPng().ToBase64() + "\"/>");
    }

    toString() {
        const w = num(this.width), h = num(this.height);
        return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
            "<svg xmlns=\"http://www.w3.org/2000/svg\"" +
            " xmlns:xlink=\"http://www.w3.org/1999/xlink\"" +
            " width=\"" + w + "\" height=\"" + h +
            "\" viewBox=\"0 0 " + w + " " + h + "\">\n" +
            this.out.join("\n") + "\n</svg>\n";
    }
}

/* One unit of the page is one of the file. */
export function diagramToSvg(diagram, pad) {
    const box = diagram.bounds();
    const painter = new SvgPainter(Math.max(1, box.w) + pad * 2,
                                   Math.max(1, box.h) + pad * 2);
    drawExport(painter, diagram, painter.width, painter.height, pad);
    return painter.toString();
}
