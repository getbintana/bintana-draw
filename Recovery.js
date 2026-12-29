/*
 * The copy kept of a diagram with unsaved changes, for the day the program
 * ends without closing. Files only, no widget: `MainForm` says when.
 *
 * Each window has two files in the folder: `<id>.draw-copy`, the diagram, and
 * `<id>.alive`, the time it was last seen. **A copy whose window stopped
 * writing the time is abandoned**, and only that one is offered: two windows
 * are two processes, and the copy of the other is not this one's to take. The
 * runtime has no process to ask about, and inside a Flatpak each window would
 * not see the other's anyway.
 */
"use strict";

export const RECOVERY_BEAT  = 5000;
/* A few beats, so a computer that was busy is not a window that died. */
export const RECOVERY_STALE = 20000;

const COPY = "draw-copy", ALIVE = "alive";

export class Recovery {

    constructor(folder) {
        this.folder = folder;
        this.id = Random.Uuid();
        this.kept = false;
        /* A copy from somebody else that this window is asking about. */
        this.claimed = "";
    }

    file(id, extension) {
        return Path.Join(this.folder, id + "." + extension);
    }

    /* The time goes first: a copy with no time beside it is up for grabs. */
    beat(now) {
        if (!this.kept && !this.claimed) return;
        if (this.kept) File.Save(this.file(this.id, ALIVE), String(now));
        if (this.claimed) File.Save(this.file(this.claimed, ALIVE), String(now));
    }

    keep(book, path, importedFrom, now) {
        Directory.Make(this.folder);
        this.kept = true;
        this.beat(now);
        File.SaveJson(this.file(this.id, COPY), {
            format: "bintana-draw-copy/1", saved: now,
            path: path, importedFrom: importedFrom, book: book,
        });
    }

    /* Saved, or thrown away on purpose. */
    clear() {
        if (!this.kept) return;
        this.kept = false;
        this.remove(this.id);
    }

    remove(id) {
        if (this.claimed === id) this.claimed = "";
        for (const extension of [COPY, ALIVE]) {
            const path = this.file(id, extension);
            if (File.Exists(path)) File.Delete(path);
        }
    }

    /* While the question is on screen no other window asks it too. */
    claim(id, now) {
        this.claimed = id;
        this.beat(now);
    }

    /* Left for later: free for the next window that opens. */
    release() {
        const alive = this.claimed ? this.file(this.claimed, ALIVE) : "";
        this.claimed = "";
        if (alive && File.Exists(alive)) File.Delete(alive);
    }

    isAlive(id, now) {
        const path = this.file(id, ALIVE);
        if (!File.Exists(path)) return false;
        const seen = Number.parseInt(File.Load(path), 10);
        /* A clock set back would leave a time in the future for ever. */
        return Math.abs(now - seen) < RECOVERY_STALE;
    }

    /* The copies nobody is looking after, the newest first. One that cannot be
     * read is left where it is: it may be all there is of somebody's work. */
    abandoned(now) {
        if (!File.IsDir(this.folder)) return [];
        const found = [];
        for (const path of Directory.Files(this.folder, "*." + COPY)) {
            const id = Path.Stem(path);
            if (id === this.id || this.isAlive(id, now)) continue;
            try {
                const data = File.LoadJson(path);
                if (data.format !== "bintana-draw-copy/1") continue;
                found.push({ id: id, saved: data.saved, path: data.path || "",
                             importedFrom: data.importedFrom || "",
                             book: Document.fromJSON(data.book).toJSON() });
            } catch (e) {
                Logger.Warning("recovery: " + path + ": " + e.message);
            }
        }
        return found.sort((a, b) => b.saved - a.saved);
    }
}
