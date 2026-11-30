# Design: NexClip works with any AI agent

Date: 2026-11-30. Status: approved by the owner.

Lines marked **(my call)** were not discussed. Check those first.

**Changed after the owner used it (2026-11-30): the skill is required, not optional.** The editor opens only when both folders hold the app's current copy. Where this document says a missing skill is optional or never blocks, this replaces it. A folder that cannot be written now keeps the Setup window open, naming it. Everything else stands.

## Why

NexClip is for all users, and they use different AI coding agents. Today it assumes Claude Code: someone with only Codex cannot get past the Setup window. This comes before the installer.

## Goals

1. Any agent that can read and edit local files can build and fix a Project, starting from a prompt NexClip copies.
2. The editor opens without any particular agent installed.
3. Connecting is the same for every agent: copy one prompt and paste it. Nothing to install first.
4. **Install skill** and **Update skill** stay, with one skill written for any agent.
5. The app, the instructions and the docs say "agent", not "Claude".
6. Existing Projects and Claude users keep working.

**Not in this design:** detecting agents, the app's installer and updates, a live link to an agent (no server, no MCP), showing which agent is connected, agents with no access to local files, and instructions for agents that work on NexClip's own source code.

**It has failed if:** someone is stopped from opening the editor over which agent they have, an agent following a copied prompt reads out-of-date instructions, a Project connected with Claude stops showing as connected, or the docs call an agent tested when no real run was done.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| A. Support a list: detect Claude Code or Codex, install for the one found | Guided, but other agents wait for us | Rejected |
| B. Prompt only: no agent check, no install | Smallest and open to all, but asking for "a NexClip video" on its own, without the prompt, may not work | Considered, then dropped: the owner keeps the buttons |
| **D. B's prompt and no agent check, plus one general Install / Update skill button** | Open to all, and agents that read an installed copy can start without the prompt. The app must pick folders to install into | **Picked by the owner** |
| C. B, plus agent detection and an install button for each of Claude Code and Codex | Guided, but the app checks particular agents | Picked first, then dropped |

## Setup window and Settings

```text
  ffmpeg 4.4+ (with ffprobe)
  Chrome or Edge
  NexClip skill (optional)          [Install skill]
```

- The app no longer looks for any agent. Only ffmpeg and a browser are required.
- There is one skill row and one button, not one per agent. **One click installs or updates the same skill in both folders below. (my call)** There is no single folder every agent reads, as far as I know.

| Folder in the user's home | Read by |
|---|---|
| `.claude/skills/nexclip` | Claude Code |
| `.agents/skills/nexclip` | Codex, according to its documentation; other agents may use it too |

- An agent that reads neither folder uses **Connect Agent via Prompt**, which needs no install.
- The button reads **Install skill** while a folder has no copy and no existing copy is out of date, and **Update skill** when any existing copy differs from the app's. With both current, there is no button.
- Update asks first, naming the folders it will replace.
- **The button is in the Setup window and, new, in Settings > Setup**, since the Setup window no longer opens for a missing skill. **(my call)**
- **A missing skill never brings up the Setup window. An out-of-date copy still does, until updated, as today.** An old copy does not know about cuts and could undo them. **(my call)**
- The Copy Prompt that installs a missing tool stays, names no agent, and can be pasted into any agent. **(my call)**

## Prompts

Both prompts (connect and fix Notes) name the instruction file inside NexClip's own folder, by full path: `skills/nexclip/SKILL.md`, and `fix-notes.md` beside it. They tell the agent to follow that file, even if it has an installed NexClip skill. So a prompt always gives instructions that match the running app, with or without an installed copy. The other files they use (`starter-2d.html`, `mark-done.mjs`, `nc-video-stand-in.js`) are found beside it.

The Session file check stays as it is (ADR 0005).

## Connection and status

- The instructions have the agent write `.nexclip/agent.json`: `{ "version": 1, "connected": "<time>" }`.
- NexClip shows connected when `agent.json` **or** the older `claude.json` exists.
- The header pill reads **Agent** with the same three states. The button reads **Connect Agent via Prompt**.

## Wording and docs

- Every message, label, tooltip and empty state in the app that says "Claude" says "agent".
- **The skill must be clear to any agent (the owner's requirement).** It assumes no tool, command or habit that only one agent has: it says what to do and what the result must be, names a tool only as an example, and gives paths in full or from the skill's own folder. Each step keeps its "Done when" line.
- `skills/nexclip/`: written to any agent. It states what the agent needs: reading and editing local files; for its own checks, also running commands, Node 18+ for `mark-done.mjs`, and looking at screenshots. Where it cannot do a check, it must tell the user, not skip it silently.
- `README.md`, `GLOSSARY.md` (Claude status becomes Agent status), the `package.json` description and the product line in `CLAUDE.md` are updated. **(my call: `CLAUDE.md` is your project instructions file; only that description of the product changes, not its rules.)**
- A new ADR, 0009, records this and updates ADR 0005. Older ADRs and plans stay as written. **(my call)**

## Constraints

- `CLAUDE.md` and `CODING_STANDARDS.md` apply: smallest change that does the job, a failing test first.
- The prompt keeps a folder path from adding lines of its own, for the instructions path too.
- Testing follows the owner's lighter plan: affected tests per task, a full run at the end, and GitHub's checks on the pull request.

## Risks

- An agent may ask permission, or refuse, to read the instructions or Session file because they are outside the Project folder. The prompt cannot change that. Only a real run shows how each agent behaves.
- An installed copy goes out of date when the app changes. NexClip notices at its next launch, not while it is running.
- The `.agents/skills` folder comes from a summary of Codex's documentation (https://learn.chatgpt.com/docs/build-skills), not confirmed word for word. NexClip has only been used with Claude Code.

## How we know it works

Automated:
- With no agent on PATH and nothing installed, the editor opens.
- A missing ffmpeg or browser still brings up the Setup window.
- One click installs the skill into both folders; Update replaces only after asking, and a failed copy leaves the old one.
- An out-of-date copy in either folder brings up the Setup window; a missing one does not.
- Settings > Setup shows the same button and state as the Setup window.
- Both prompts name instruction files that exist.
- Either connection file shows connected; removing the last one disconnects.

By hand, for each agent we call tested: from a copied prompt, connect, build a short video, and fix one Note. First with no NexClip skill installed, so only the prompt guides it. Then, for an agent that reads one of the two folders, ask for a change using the installed skill alone. For any agent other than Claude Code, the owner runs this, or makes the agent available on this computer. Until an agent passes, the docs say it "may work".

## Left to the builder

Code structure and names (including whether to rename internal `claude` files and element ids), exact wording within the rules above, and the Setup window's styling within the current look.
