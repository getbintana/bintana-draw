/*
 * The two lists a person edits in place: the page tabs under the canvas and
 * the layers on the right. Each class draws what it is given into a container
 * of the window and says what was asked for; the document, the undo step and
 * which one is active stay in `MainForm`.
 *
 * **Both keep their rows.** A refresh with as many entries as last time writes
 * into the widgets that are there: a rebuild would destroy the button whose
 * click asked for it, and put the scroll back at the top after every drag.
 */
"use strict";

/* A caption that turns into a field. Enter and leaving keep what was typed,
 * Escape does not, and the caller hears only about a name that changed. */
class EditableName {

    constructor(caption, field, owner, renamed) {
        this.caption = caption;
        this.field = field;
        this.owner = owner;
        this.renamed = renamed;
        this.name = "";
        this.open = false;
        field.Visible = false;
        field.On("GotFocus", () => owner.typing(true));
        field.On("LostFocus", () => {
            owner.typing(false);
            this.finish(true);
        });
        field.On("Activate", () => this.finish(true));
        field.On("KeyPress", (key) => {
            if (key !== "Escape") return false;
            this.finish(false);
            return true;
        });
    }

    edit() {
        this.open = true;
        this.field.Text = this.name;
        this.caption.Visible = false;
        this.field.Visible = true;
        this.field.SetFocus();
        this.field.SelectAll();
    }

    /* Closed first: hiding a field that has the focus raises LostFocus. */
    finish(keep) {
        if (!this.open) return;
        this.open = false;
        const name = this.field.Text.trim();
        this.field.Visible = false;
        this.caption.Visible = true;
        if (keep && name && name !== this.name) this.renamed(name);
    }
}

/* Milliseconds between two clicks that are one double click. */
const DOUBLE_CLICK = 400;

/* `owner`: choose(index), rename(index, name), move(from, to), typing(on). */
export class PageStrip {

    constructor(row, owner) {
        this.row = row;
        this.owner = owner;
        this.tabs = [];
        row.AcceptDrop = true;
        row.On("DragOver", (data) => data.indexOf("page:") === 0);
        row.On("Drop", (data, x) => {
            const from = Number.parseInt(data.slice(5), 10);
            if (from >= 0 && from < this.tabs.length)
                owner.move(from, this.dropIndex(from, x));
        });
    }

    /* Where a tab let go at `x` lands: after every other one whose middle is
     * to the left of it. */
    dropIndex(from, x) {
        let to = 0;
        for (let i = 0; i < this.tabs.length; i++) {
            if (i === from) continue;
            const box = this.tabs[i].button.Bounds(this.row);
            if (box.X + box.Width / 2 < x) to++;
        }
        return to;
    }

    addTab(index) {
        const button = new Button();
        this.row.Add(button);
        button.DragData = "page:" + index;
        const field = new TextBox();
        this.row.Add(field);
        field.Width = 130;
        field.AccessibleName = Locale.Text("Page name");

        const name = new EditableName(button, field, this.owner,
            (value) => this.owner.rename(index, value));
        /* A button keeps the press for its own click and never raises
         * DblClick, so the second click in a row is counted here. */
        let last = 0;
        button.On("Click", () => {
            const now = Date.now();
            const twice = now - last < DOUBLE_CLICK;
            last = twice ? 0 : now;
            this.owner.choose(index);
            if (twice) name.edit();
        });
        /* The menu is the strip's and speaks of the page showing, so the tab
         * under a right click has to be that one. */
        button.On("MouseDown", (x, y, which) => {
            if (which === 3) this.owner.choose(index);
        });
        this.tabs.push({ button: button, name: name });
    }

    refresh(names, active) {
        if (this.tabs.length !== names.length) {
            this.row.Clear();
            this.tabs = [];
            for (let i = 0; i < names.length; i++) this.addTab(i);
        }
        for (let i = 0; i < names.length; i++) {
            const tab = this.tabs[i];
            tab.name.name = names[i];
            tab.button.Text = names[i];
            tab.button.Style = i === active ? "page-tab page-tab-active"
                                            : "page-tab";
        }
    }

    edit(index) {
        if (this.tabs[index]) this.tabs[index].name.edit();
    }
}

/* The list reads top first and the page paints bottom first, so a row's layer
 * is counted from the other end.
 * `owner`: rename(id, name), toggle(id, "visible" | "locked"), typing(on). */
export class LayerList {

    constructor(list, owner) {
        this.list = list;
        this.owner = owner;
        this.rows = [];
    }

    addRow() {
        const row = {};
        const panel = new Panel();
        panel.Arrangement = "Horizontal";
        panel.Spacing = 2;
        this.list.Add(panel);

        const toggle = (key) => {
            const button = new Button();
            panel.Add(button);
            button.Style = "flat";
            button.On("Click", () => this.owner.toggle(row.id, key));
            return button;
        };
        row.visible = toggle("visible");
        row.locked = toggle("locked");

        const caption = new Label();
        panel.Add(caption);
        caption.HExpand = true;
        caption.Alignment = "Left";
        caption.Ellipsize = true;
        const field = new TextBox();
        panel.Add(field);
        field.HExpand = true;
        field.AccessibleName = Locale.Text("Layer name");

        row.caption = caption;
        row.name = new EditableName(caption, field, this.owner,
            (value) => this.owner.rename(row.id, value));
        this.rows.push(row);
    }

    refresh(doc, active) {
        const layers = doc.layers.slice().reverse();
        if (this.rows.length !== layers.length) {
            this.list.Clear();
            this.rows = [];
            for (let i = 0; i < layers.length; i++) this.addRow();
        }
        for (let i = 0; i < layers.length; i++) {
            const layer = layers[i], row = this.rows[i];
            row.id = layer.id;
            row.name.name = layer.name;
            row.caption.Text = layer.name + " (" +
                               doc.layerShapeCount(layer.id) + ")";
            row.visible.Icon = layer.visible ? "view-reveal-symbolic"
                                             : "view-conceal-symbolic";
            row.visible.Tooltip = layer.visible ? Locale.Text("Hide the layer")
                                                : Locale.Text("Show the layer");
            row.locked.Icon = layer.locked ? "changes-prevent-symbolic"
                                           : "changes-allow-symbolic";
            row.locked.Tooltip = layer.locked ? Locale.Text("Unlock the layer")
                                              : Locale.Text("Lock the layer");
        }
        const index = layers.findIndex((layer) => layer.id === active);
        if (this.list.Index !== index) this.list.Index = index;
    }

    idAt(index) {
        return this.rows[index] ? this.rows[index].id : "";
    }

    edit(id) {
        const row = this.rows.find((item) => item.id === id);
        if (row) row.name.edit();
    }
}
