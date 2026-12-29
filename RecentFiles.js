/*
 * The diagrams opened or saved last, the newest first, in a file of their own.
 * It is read again before every change: two windows are two processes, and one
 * that wrote what it remembered from its start would lose the other's.
 */
"use strict";

const LIMIT = 10;

export class RecentFiles {

    constructor(path) {
        this.path = path;
        this.items = [];
        this.load();
    }

    load() {
        let saved = [];
        try {
            if (File.Exists(this.path)) saved = File.LoadJson(this.path);
        } catch (e) {
            Logger.Warning("recent: " + e.message);
        }
        this.items = (Array.isArray(saved) ? saved : [])
            .filter((item) => typeof item === "string" && item)
            .slice(0, LIMIT);
    }

    /* Failing to write the list never stops the diagram: what is lost is the
     * memory, not the work. */
    save() {
        try {
            File.SaveJson(this.path, this.items);
        } catch (e) {
            Logger.Warning("recent: " + e.message);
        }
    }

    remember(path) {
        this.load();
        this.items = [path].concat(this.items.filter((item) => item !== path))
            .slice(0, LIMIT);
        this.save();
    }

    forget(path) {
        this.load();
        this.items = this.items.filter((item) => item !== path);
        this.save();
    }

    clear() {
        this.items = [];
        this.save();
    }

    /* The name first, since it is what is looked for; the folder tells two
     * with the same name apart. */
    labels() {
        const home = Environment.HomeDirectory;
        return this.items.map((path) => {
            let folder = Path.Parent(path);
            if (folder === home) folder = "~";
            else if (home && folder.indexOf(home + "/") === 0)
                folder = "~" + folder.slice(home.length);
            return Path.Name(path) + " — " + folder;
        });
    }
}
