/*
 * The character a key writes. `KeyPress` names keys as GDK does -- "a",
 * "question", "ntilde", "dead_acute" -- and starting a label from the canvas
 * needs the letter, because the editor was not there to receive it.
 */
"use strict";

const NAMED = {
    exclam: "!", quotedbl: "\"", numbersign: "#", dollar: "$", percent: "%",
    ampersand: "&", apostrophe: "'", parenleft: "(", parenright: ")",
    asterisk: "*", plus: "+", comma: ",", minus: "-", period: ".", slash: "/",
    colon: ":", semicolon: ";", less: "<", equal: "=", greater: ">",
    question: "?", at: "@", bracketleft: "[", backslash: "\\",
    bracketright: "]", underscore: "_", braceleft: "{", bar: "|",
    braceright: "}", exclamdown: "¡", questiondown: "¿", degree: "°",
    EuroSign: "€", ssharp: "ß", ae: "æ", AE: "Æ", oslash: "ø", Oslash: "Ø",
    KP_Add: "+", KP_Subtract: "-", KP_Multiply: "*", KP_Divide: "/",
    KP_Decimal: ".",
};

const MARKS = {
    acute: "\u0301", grave: "\u0300", circumflex: "\u0302",
    diaeresis: "\u0308", tilde: "\u0303", cedilla: "\u0327", ring: "\u030a",
};

/* "" for a key that writes nothing. */
export function typedCharacter(key) {
    if (key.length === 1) return key;
    if (NAMED[key]) return NAMED[key];
    if (key.length === 4 && key.indexOf("KP_") === 0 &&
        key[3] >= "0" && key[3] <= "9") return key[3];
    const mark = MARKS[key.slice(1)];
    return mark ? (key[0] + mark).normalize("NFC") : "";
}

/* The accent a dead key leaves waiting for its letter, or "". */
export function deadMark(key) {
    return key.indexOf("dead_") === 0 ? MARKS[key.slice(5)] || "" : "";
}

/* A letter with no such accent keeps its own shape. */
export function accented(letter, mark) {
    const whole = (letter + mark).normalize("NFC");
    return whole.length === 1 ? whole : letter;
}
