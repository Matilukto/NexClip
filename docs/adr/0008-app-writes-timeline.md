# 0008 The app writes project.json's `scenes` and `audio`, and never over someone else's change to them

Updates [0004](0004-app-writes-project-audio.md): the app now writes two keys, and a write is no longer always merged in.

**Why `scenes` too.** Cutting, deleting, trimming and moving pieces on the Timeline changes which part of each Scene plays and in what order. That is `scenes`. Scene pages and sound files are never changed; a piece only says which part to play. A whole Scene is still written as its file name, so a Project nobody has cut looks as it did.

**The base check.** The page sends main the Timeline the edit started from (`base`) and the one it wants (`next`), never the file. Main reads project.json as it is on disk and compares its `scenes` and `audio` with `base`, both run through `parseProject`, so key order and short forms do not count. If they differ, someone else (Claude, a text editor) changed them: main refuses the edit, writes nothing, and the page reads the file again and says so. An edit is a whole new list, so merging it into a changed one would undo the other change without anyone seeing.

A change to any other key keeps the edit: main writes over the file as it is now and tells the page to read it again.

As before (0004): main refuses a project.json that is broken now, runs the merged file through `parseProject`, checks every Scene and Audio file stays inside the Project after following links, and writes with a temp file and rename. Writes run one after another, so quick edits land in order, each one's `base` being the `next` before it. If one is refused, those built on it are refused too.

**The gap that remains.** A write by someone else that lands between main's read and its rename is overwritten, as in 0003 and 0004. It is a few milliseconds, and closing it needs a lock that Claude and every editor would have to honour.

Considered: merging the two lists piece by piece (no way to tell a deleted piece from one the other side added), and always letting the last write win (it silently loses Claude's work).
