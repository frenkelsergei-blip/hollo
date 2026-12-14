/**
 * Asking a local model for actions the way it was trained to: as a declared function.
 *
 * Hollo's own way is a [[ORION_ACTION:{…}]] tag the model writes into its reply. Small local models
 * often skip it and write "I've set the reminder" with nothing behind it: in a Dec 2026 test of 29
 * everyday requests, Qwen 3.5 9B picked the right tool 10 times with tags and 22 times with this.
 * One function covers the whole list (declaring every action would fill a small context), and its
 * calls come back as the same tags, so nothing after the model changes.
 *
 * Pure, for the tests.
 */

interface Msg {
  role: string;
  content: string;
}

/** Only a prompt that lists the tools (buildAgentToolInstructions) gets the function */
const TOOL_LIST = 'Available connectors & actions:';

const RULE = 'IMPORTANT: nothing happens unless you call hollo_action. If the request needs an action or live data from the list, call it now. Never write that you did, set, checked or will do something without calling it. Do not ask for details you can look up or that the action does not need.';

const HOLLO_ACTION = {
  type: 'function',
  function: {
    name: 'hollo_action',
    description: 'Run one Hollo action from the list in the instructions: look something up, or do something for the user.',
    parameters: {
      type: 'object',
      properties: {
        tool: { type: 'string', description: 'a tool from the list, written connector.action, e.g. reminders.remind_at' },
        params: { type: 'object', description: 'the params shown for that tool in the list' },
      },
      required: ['tool', 'params'],
    },
  },
} as const;

/** The tag wording, written for the function instead: every tool is named connector.action */
function forFunction(text: string): string {
  return text
    .replace('emit ONE OR MORE tags using this EXACT JSON schema (connector name MUST NOT include a dot):', 'call the hollo_action function, for example:')
    .replace(/\[\[ORION_ACTION:\{"connector":"([^"]+)",\s*"action":"([^"]+)",\s*"params":(\{.*?\})\}\]\]/g, 'hollo_action {"tool":"$1.$2","params":$3}')
    .replace(/connector="([^"]+)",\s*action="([^"]+)"(?:,\s*params=)?([^\n]*)/g, (_all, connector: string, action: string, rest: string) =>
      `${connector}.${action} ${rest.trim().replace(/\| "([a-z_]+)"/g, `| ${connector}.$1`)}`)
    .replace('Only emit [[ORION_ACTION:...]]', 'Only call hollo_action')
    .replace(/emit the \[\[ORION_ACTION:\.\.\.\]\] tags for it/g, 'call hollo_action for it')
    .replace(/\[\[ORION_ACTION:\.\.\.\]\]/g, 'a hollo_action call')
    .replace(/do NOT emit an action tag/g, 'do NOT call it')
    .replace(/emit the tag/g, 'call it');
}

/** The same request with the function declared, or null when it offers no tools. */
export function declareActions<T extends Msg>(messages: T[]): { messages: T[]; tools: unknown[] } | null {
  const at = messages.findIndex((m) => m.role === 'system' && m.content.includes(TOOL_LIST));
  if (at < 0) return null;
  return {
    messages: messages.map((m, i) => (i === at ? { ...m, content: `${forFunction(m.content)}\n\n${RULE}` } : m.content.includes('ORION_ACTION') ? { ...m, content: forFunction(m.content) } : m)),
    tools: [HOLLO_ACTION],
  };
}

export interface ToolCall {
  function?: { name?: string; arguments?: string };
}

/**
 * The calls as [[ORION_ACTION:…]] tags. Models slip here too: the function named after the connector
 * ("reminders" with an action inside) or the tool ("weather.get_weather"), the params as a string, or
 * next to "tool" instead of inside "params", sometimes glued to it (Gemma 4: {"params={city":"\"Haifa\""}). A call that names no tool is dropped.
 */
export function toolCallsToTags(calls: ToolCall[] | undefined): string {
  return (calls || []).map((c) => {
    const args = asObject(c.function?.arguments);
    if (!args) return '';
    const { tool: outer, connector, action, params, ...rest } = args;
    // Gemma 4 sometimes puts "tool" inside "params"
    const { tool: inner, ...given } = asObject(params) || unglued(rest);
    const tool = outer || (connector || action ? undefined : inner);
    const name = String(c.function?.name || '').replace(/^functions[._]/, '');
    const named = name === 'hollo_action' ? '' : name;
    const owner = String(connector || (named.includes('.') ? '' : named));
    const written = String(tool || (owner && action ? (owner.includes('.') ? owner : `${owner}.${String(action)}`) : named));
    // Only the name: Gemma 4 may leave its own quote marks around it ('"mac_system.move_event<|"|>}')
    const full = /[A-Za-z][\w:.-]*/.exec(written)?.[0] || '';
    // mcp:<server id>.<tool>: the id may hold dots too
    const dot = full.startsWith('mcp:') ? full.lastIndexOf('.') : full.indexOf('.');
    if (dot < 1 || dot === full.length - 1) return '';
    return `[[ORION_ACTION:${JSON.stringify({ connector: full.slice(0, dot), action: full.slice(dot + 1), params: given })}]]`;
  }).filter(Boolean).join('\n');
}

function unglued(params: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(params).map(([k, v]) =>
    /^params\W+\w/.test(k) ? [k.replace(/^params\W+/, ''), typeof v === 'string' ? v.replace(/\}$/, '').replace(/^"(.*)"$/s, '$1') : v] : [k, v]));
}

function asObject(v: unknown): Record<string, unknown> | null {
  let value = v;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Streamed calls arrive in pieces: the name first, then the arguments bit by bit */
export function collectToolCalls(into: ToolCall[], pieces: Array<ToolCall & { index?: number }> | undefined): void {
  for (const p of pieces || []) {
    const call = (into[p.index ?? 0] ??= { function: { name: '', arguments: '' } });
    call.function!.name += p.function?.name || '';
    call.function!.arguments += p.function?.arguments || '';
  }
}
