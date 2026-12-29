/*
 * The shapes on the left, by category, with a filter over them. The buttons
 * come from `shapeCatalog()`: a new shape is a line there and an icon named
 * `bd-<kind>-symbolic`.
 *
 * `owner`: pick(kind), and drag() when a shape leaves for the canvas. What is chosen and what is held stay in `MainForm`,
 * which says so through `show`.
 */
"use strict";

const COLUMNS = 4;

export class ShapePalette {

    constructor(panel, owner) {
        this.panel = panel;
        this.owner = owner;
        this.buttons = {};
        /* In the order they are read, for Enter in the filter. */
        this.kinds = [];
        this.tool = "";
        this.held = false;
        this.filter("");
    }

    /* Built again and not hidden: a grid keeps the hole of a hidden child. */
    filter(needle) {
        this.panel.Clear();
        this.buttons = {};
        this.kinds = [];
        for (const group of shapeCatalog()) {
            const found = group.shapes.filter((item) => !needle ||
                Locale.Contains([item.name, item.words || "", group.name]
                                    .join(" "), needle));
            if (found.length) this.addGroup(group.name, found);
        }
        if (!this.kinds.length) {
            const none = new Label();
            this.panel.Add(none);
            none.Text = Locale.Text("No shape matches.");
            none.Wrap = true;
            none.Alignment = "Left";
        }
        this.show(this.tool, this.held);
    }

    addGroup(name, shapes) {
        const title = new Label();
        this.panel.Add(title);
        title.Text = name;
        title.Style = "section-title";
        title.Alignment = "Left";
        /* Room for the accents: without it their ink falls outside the label
         * and stays on the screen when the label goes. */
        title.Height = 24;

        const grid = new Grid();
        this.panel.Add(grid);
        grid.Columns = COLUMNS;
        grid.RowSpacing = 4;
        grid.ColumnSpacing = 4;
        grid.HAlign = "Start";
        for (const item of shapes) {
            const button = new ToggleButton();
            grid.Add(button);
            button.Width = 38;
            button.Height = 36;
            button.Icon = "bd-" + item.kind + "-symbolic";
            button.Tooltip = item.name;
            button.AccessibleName = item.name;
            button.DragData = "shape:" + item.kind;
            button.On("Click", () => this.owner.pick(item.kind));
            button.On("DragBegin", () => this.owner.drag());
            this.buttons[item.kind] = button;
            this.kinds.push(item.kind);
        }
    }

    /* Assigning Active raises Click, so the owner guards this call. */
    show(tool, held) {
        this.tool = tool;
        this.held = held;
        for (const kind in this.buttons)
            showTool(this.buttons[kind], kind === tool, held);
    }
}

export function showTool(button, active, held) {
    if (button.Active !== active) button.Active = active;
    button.Style = active && held ? "tool-held" : "";
}

/* The kind a drag from the palette carries, or "" for anything else. */
export function draggedShape(data) {
    return data.indexOf("shape:") === 0 ? data.slice(6) : "";
}
