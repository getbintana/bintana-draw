/*
 * What a blank page offers: a card for each template, over the canvas. It is
 * not a dialog, since most of the time a person comes to draw: the first press
 * on the canvas takes it away and nothing has to be answered.
 *
 * `pick(template)`. When it shows is decided in `MainForm.showStart`.
 */
"use strict";

const PICTURE_W = 150;
const PICTURE_H = 104;

export class StartCards {

    constructor(panel, pick) {
        this.buttons = {};
        this.pictures = [];
        for (const template of templateCatalog())
            this.addCard(panel, template, pick);
    }

    addCard(panel, template, pick) {
        const card = new Panel();
        panel.Add(card);
        card.Arrangement = "Vertical";
        card.Spacing = 4;

        const diagram = template.build();
        const picture = new DrawingArea();
        card.Add(picture);
        picture.Width = PICTURE_W;
        picture.Height = PICTURE_H;
        picture.Style = "draw-preview";
        picture.Cursor = "Hand";
        picture.On("Draw", (p, w, h) => drawPreview(p, diagram, w, h));
        this.pictures.push(picture);
        picture.On("MouseUp", (x, y, button) => {
            if (button === 1) pick(template);
        });

        /* The picture is for the pointer; this is for the keyboard too. */
        const button = new Button();
        card.Add(button);
        button.Text = template.name;
        button.Style = "flat";
        button.On("Click", () => pick(template));
        this.buttons[template.id] = button;
    }
}
