# 0009 NexClip works with any AI agent: one required skill, and prompts that name the app's instructions

Updates [0005](0005-claude-presence-from-files.md): presence still comes from files, but names no agent.

**No agent is checked.** NexClip is for all users, whatever agent they use. The app needs ffmpeg, a browser and its skill. It talks to an agent through files, so any agent that can read and edit them can take part.

**The prompts name the app's own instructions.** The Connect and fix prompts give the full path of `SKILL.md` or `fix-notes.md` inside NexClip, and say to follow it even over an installed copy. So a prompt works even for an agent that reads no skill folder, and never leads to instructions older than the app. An agent may need the user's permission to read a file outside the Project.

**One skill, two folders, required.** No folder is read by every agent. Install skill copies the same skill into `.claude/skills/nexclip` (Claude Code) and `.agents/skills/nexclip` (Codex's documented folder, which others may share). Each is installed on its own, so one that cannot be written never stops the other. **Both must hold the app's copy before the editor opens.** The owner calls the skill essential: it is how an agent starts from the user's words alone. An old copy does not know about Timeline pieces and could undo the user's cuts. Update names the folders it replaces and asks first. The cost: a folder that cannot be written keeps the editor shut, with its path in the error, and a user with no agent must install it too. It was first built as optional, and changed after the owner used it.

**The connection file is `.nexclip/agent.json`.** `.nexclip/claude.json` still counts, for Projects connected before and for agents following an older copy.

**Tested means run.** An agent is called tested only after it connects from the copied prompt, builds a video and fixes a Note. Checking the skill's text proves nothing about whether an agent understands it.

Considered: detecting known agents and installing into each (every new agent is a code change, and users of others are locked out or second class), an optional skill, and the prompt alone with no install (smallest, but asking an agent for a NexClip video on its own would not work).
