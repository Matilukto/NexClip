# Design: NexClip works with any AI agent

Date: 2026-11-30. Status: waiting for approval.

Lines marked **(my call)** were not discussed. Check those first.

## Why

NexClip is for all users, and they use different AI coding agents. Today it assumes Claude Code: someone with only Codex cannot get past the Setup window. This comes before the installer.

## Goals

1. Any agent that can read and edit local files can build and fix a Project, starting from a prompt NexClip copies.
2. The editor opens without any particular agent installed.
3. Claude Code and Codex users can install NexClip's instructions with one click.
4. The app, the instructions and the docs say "agent", not "Claude".
5. Existing Projects and Claude users keep working.

**Not in this design:** the installer and updates, a live link to an agent (no server, no MCP), showing which agent is connected, agents with no access to local files, and instructions for agents that work on NexClip's own source code.

**It has failed if:** someone without Claude Code is stopped from opening the editor, an agent following a copied prompt reads out-of-date instructions, a Project connected with Claude stops showing as connected, or the docs call an agent tested when no real run was done.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| A. Support a list: detect Claude Code or Codex, install for the one found | Guided, but other agents wait for us | Rejected |
| B. Prompt only: no agent check, no install | Smallest and open to all, but asking for "a NexClip video" on its own may not work | Rejected |
| **C. A prompt that works for any agent, plus optional install for Claude Code and Codex** | Open to all and convenient for two. More to build and test | **Picked by the owner** |

## Setup window and Settings

```text
Required
  ffmpeg 4.4+ (with ffprobe)
  Chrome or Edge

Your AI agent (optional)
  Claude Code     found        [Install skill]
  Codex           not found
  Other agent     use "Connect Agent via Prompt"
```

- Only ffmpeg and a browser are required. No agent and no installed skill is needed to open the editor.
- The Setup window appears when something required is missing. Settings > Setup always lists everything, agents included.
- An agent counts as found when its command (`claude` or `codex`) is on PATH. **(my call)**
- Install and Update show for an agent that is found, or whose folder already holds a copy. Update still asks before replacing the folder, naming that folder.
- Each agent's copy is checked and updated on its own:

| Agent | Folder in the user's home |
|---|---|
| Claude Code | `.claude/skills/nexclip` |
| Codex | `.agents/skills/nexclip` |

- **An installed copy that is out of date still brings up the Setup window until updated, as today.** An old copy does not know about cuts and could undo them. A missing copy never does. **(my call)**
- Claude Code keeps its install command when not found. Codex shows none: its Windows command is not confirmed. **(my call)**
- The Copy Prompt that installs missing tools no longer needs Claude Code to be found, and does not name an agent. **(my call)**

## Prompts

Both prompts (connect and fix Notes) name the instruction file inside NexClip's own folder, by full path: `skills/nexclip/SKILL.md`, and `fix-notes.md` beside it. They tell the agent to follow that file, even if it has an installed NexClip skill. So a prompt always gives instructions that match the running app, with or without an install. The other files they use (`starter-2d.html`, `mark-done.mjs`, `nc-video-stand-in.js`) are found beside it.

The Session file check stays as it is (ADR 0005).

## Connection and status

- The instructions have the agent write `.nexclip/agent.json`: `{ "version": 1, "connected": "<time>" }`.
- NexClip shows connected when `agent.json` **or** the older `claude.json` exists.
- The header pill reads **Agent** with the same three states. The button reads **Connect Agent via Prompt**.

## Wording and docs

- Every message, label, tooltip and empty state in the app that says "Claude" says "agent", except where it means Claude Code itself (its setup row).
- `skills/nexclip/`: written to any agent. It states what the agent needs: reading and editing local files; for its own checks, also running commands, Node 18+ for `mark-done.mjs`, and looking at screenshots. Where it cannot do a check, it must tell the user, not skip it silently.
- `README.md`, `GLOSSARY.md` (Claude status becomes Agent status), the `package.json` description and the product line in `CLAUDE.md` are updated. **(my call: `CLAUDE.md` is your project instructions file; only that description of the product changes, not its rules.)**
- A new ADR, 0009, records this and updates ADR 0005. Older ADRs and plans stay as written. **(my call)**

## Constraints

- `CLAUDE.md` and `CODING_STANDARDS.md` apply: smallest change that does the job, a failing test first.
- The page still sends no folder path to install into: it names one of the two known agents, and main picks the folder.
- The prompt keeps a folder path from adding lines of its own, for the instructions path too.
- Testing follows the owner's lighter plan: affected tests per task, a full run at the end, and GitHub's checks on the pull request.

## Risks

- An agent may ask permission, or refuse, to read the instructions or Session file because they are outside the Project folder. The prompt cannot change that. Only a real run shows how each agent behaves.
- The Codex folder comes from a summary of its documentation (https://learn.chatgpt.com/docs/build-skills), not confirmed word for word. NexClip has not been run with Codex.

## How we know it works

Automated:
- With no `claude` and no `codex` on PATH and nothing installed, the editor opens.
- Install and Update work for each agent's folder, and one never touches the other's.
- An out-of-date copy for either agent brings up the Setup window.
- Both prompts name instruction files that exist.
- Either connection file shows connected; removing the last one disconnects.

By hand, for each agent we call tested: from a copied prompt, connect, build a short video, and fix one Note. First without an installed skill, then, for Claude Code and Codex, ask for a change using the installed skill alone. The owner runs this for Codex, or makes it available on this computer. Until an agent passes, the docs say it "may work".

## Left to the builder

Code structure and names (including whether to rename internal `claude` files and element ids), exact wording within the rules above, and the Setup window's styling within the current look.
