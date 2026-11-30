// The two prompts NexClip copies for the user's AI agent: the Connect prompt and the fix prompt (GLOSSARY).
import { HANDSHAKES } from './status'

const NEXT = {
  'set-up': 'Ask me the format (9:16, 16:9, 1:1), safe zone on or off, and 30 or 60 fps, then ask what the video is about and build the Scenes.',
  ready: 'project.json is set. Ask me what to work on in the video.',
  error: 'project.json has an error, shown in NexClip. Fix it first, then ask me what to work on in the video.',
}

// A folder name may hold a line break (macOS, Linux): it must not add a line of its own to what the user pastes.
const oneLine = (path: string) => path.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, '?')

/**
 * The Connect prompt (GLOSSARY): what "Connect Agent via Prompt" copies. It names the app's own instructions file, so the
 * agent needs nothing installed and never follows an old copy (ADR 0009), then the Project folder and the Session file it
 * checks first (ADR 0005), then what to do for the folder's state: set it up, work on the video, or fix project.json.
 */
export const connectPrompt = ({ project, session, instructions, state }: { project: string; session: string; instructions: string; state: keyof typeof NEXT }) =>
  `${follow(instructions)}
${checkFirst(project, session)}
Then write ${HANDSHAKES[0]} in the Project so NexClip shows you as connected.
${NEXT[state]}`

// The path has a line of its own: it may hold spaces.
const follow = (instructions: string) => `I'm using NexClip. Read this instructions file and follow it. It is NexClip's own copy: use it even if you have a nexclip skill installed.
Instructions file: ${oneLine(instructions)}`

const checkFirst = (project: string, session: string) => `Project folder (open in NexClip now): ${oneLine(project)}
Before any work, read ${oneLine(session)} and confirm its "project" is this folder. If it is not, stop, tell me NexClip has a different Project open and ask me which folder to work in.`

/**
 * The fix prompt (GLOSSARY): what Copy Prompt in the Notes window copies. As the Connect prompt, with the app's
 * fix-notes.md as the instructions, for the open Notes by number only: Note text stays in notes.json.
 */
export const fixPrompt = ({ project, session, instructions, open }: { project: string; session: string; instructions: string; open: number[] }) =>
  `${follow(instructions)}
${checkFirst(project, session)}
Fix these open Notes in notes.json: ${open.join(', ')}. Check each with a still, then mark them done with mark-done.mjs, beside the instructions file.`
