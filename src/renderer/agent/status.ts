// main (settings.ts) imports this file for the default: keep it free of DOM and Electron imports.

/** The default idle time (GLOSSARY): no activity for this long and the Agent status turns idle. Settings changes it. */
export const IDLE_MS = 15 * 60_000

/**
 * The agent's handshake in the Project (ADR 0005, 0009): the Connect prompt asks for the first; the second is what
 * Projects connected before it hold. Either one means connected.
 */
export const HANDSHAKES = ['.nexclip/agent.json', '.nexclip/claude.json'] as const

/**
 * The Agent status (GLOSSARY, ADR 0005): none until a handshake exists, then active until idleMs have passed since
 * the last activity (ms, -Infinity for none yet: a Project reopened with a handshake starts idle).
 */
export const agentStatus = (connected: boolean, lastActivity: number, now: number, idleMs: number) =>
  !connected ? 'none' : now - lastActivity < idleMs ? 'active' : 'idle'
