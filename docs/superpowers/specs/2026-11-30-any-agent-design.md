# Design: NexClip works with any AI agent

Date: 2026-11-30. Status: waiting for approval.

Lines marked **(my call)** were not discussed. Check those first.

## Why

NexClip is for all users, and they use different AI coding agents. Today it assumes Claude Code: someone with only Codex cannot get past the Setup window. This comes before the installer.

## Goals

1. Any agent that can read and edit local files can build and fix a Project, starting from a prompt NexClip copies.
2. The editor opens without any particular agent installed.
3. Connecting is the same for every agent: copy one prompt and paste it. Nothing to install first.
4. The app, the instructions and the docs say "agent", not "Claude".
5. Existing Projects and Claude users keep working.

**Not in this design:** detecting agents or installing instructions into one, the app's installer and updates, a live link to an agent (no server, no MCP), showing which agent is connected, agents with no access to local files, and instructions for agents that work on NexClip's own source code.

**It has failed if:** someone is stopped from opening the editor over which agent they have, an agent following a copied prompt reads out-of-date instructions, a Project connected with Claude stops showing as connected, or the docs call an agent tested when no real run was done.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| A. Support a list: detect Claude Code or Codex, install for the one found | Guided, but other agents wait for us | Rejected |
| **B. Prompt only: no agent check, no install** | Smallest and open to all, but asking for "a NexClip video" on its own, without the prompt, may not work | **Picked by the owner**: more convenient, tied to no agent |
| C. B, plus optional install for Claude Code and Codex | Convenient for two, but the app still knows and checks particular agents. More to build and test | Picked first, then dropped |

## Setup window and Settings

```text
  ffmpeg 4.4+ (with ffprobe)
  Chrome or Edge
```

- Only these two are checked. The Setup window appears when one is missing. Settings > Setup lists the same two.
- The app no longer looks for any agent, and no longer installs, updates or checks an instruction folder. Install skill and Update skill go.
- The Copy Prompt that installs a missing tool stays, names no agent, and can be pasted into any agent. **(my call)**
- NexClip never changes or removes a copy installed earlier (such as `.claude/skills/nexclip` in the user's home). The README says to delete it, since it will fall out of date and an old one does not know about cuts. A copied prompt is not affected: it names the app's own instructions. **(my call)**

## Prompts

Both prompts (connect and fix Notes) name the instruction file inside NexClip's own folder, by full path: `skills/nexclip/SKILL.md`, and `fix-notes.md` beside it. They tell the agent to follow that file, even if it has an installed NexClip skill. So a prompt always gives instructions that match the running app, and updating the app updates them. The other files they use (`starter-2d.html`, `mark-done.mjs`, `nc-video-stand-in.js`) are found beside it.

The Session file check stays as it is (ADR 0005).

## Connection and status

- The instructions have the agent write `.nexclip/agent.json`: `{ "version": 1, "connected": "<time>" }`.
- NexClip shows connected when `agent.json` **or** the older `claude.json` exists.
- The header pill reads **Agent** with the same three states. The button reads **Connect Agent via Prompt**.

## Wording and docs

- Every message, label, tooltip and empty state in the app that says "Claude" says "agent".
- `skills/nexclip/`: written to any agent. It states what the agent needs: reading and editing local files; for its own checks, also running commands, Node 18+ for `mark-done.mjs`, and looking at screenshots. Where it cannot do a check, it must tell the user, not skip it silently.
- `README.md`, `GLOSSARY.md` (Claude status becomes Agent status), the `package.json` description and the product line in `CLAUDE.md` are updated. **(my call: `CLAUDE.md` is your project instructions file; only that description of the product changes, not its rules.)**
- A new ADR, 0009, records this and updates ADR 0005. Older ADRs and plans stay as written. **(my call)**

## Constraints

- `CLAUDE.md` and `CODING_STANDARDS.md` apply: smallest change that does the job, a failing test first.
- The prompt keeps a folder path from adding lines of its own, for the instructions path too.
- Testing follows the owner's lighter plan: affected tests per task, a full run at the end, and GitHub's checks on the pull request.

## Risks

- An agent may ask permission, or refuse, to read the instructions or Session file because they are outside the Project folder. The prompt cannot change that. Only a real run shows how each agent behaves.
- An agent can use an old installed copy if asked without the prompt. See the Setup section.
- NexClip has only been used with Claude Code.

## How we know it works

Automated:
- With no agent on PATH and nothing installed, the editor opens.
- A missing ffmpeg or browser still brings up the Setup window.
- An old or changed instruction folder in the home folder changes nothing, and is left as it was.
- Both prompts name instruction files that exist.
- Either connection file shows connected; removing the last one disconnects.

By hand, for each agent we call tested: from a copied prompt, connect, build a short video, and fix one Note. With no NexClip skill installed, so only the prompt guides it. For any agent other than Claude Code, the owner runs this, or makes the agent available on this computer. Until an agent passes, the docs say it "may work".

## Left to the builder

Code structure and names (including whether to rename internal `claude` files and element ids), exact wording within the rules above, and the Setup window's styling within the current look.
