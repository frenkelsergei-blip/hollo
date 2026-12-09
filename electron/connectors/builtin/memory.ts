import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { findMemory, memoryPatch, searchMemories, searchText } from '../../engine/memoryTools';

/**
 * What Hollo remembers, from chat: save, find, change, forget. Part of Hollo (core). Changes go
 * through main.ts's hooks, so project pages in the vault and the Markdown copy stay in step.
 */
let hooks: { mirror: <T>(change: () => T) => T; changed: () => void } = { mirror: (c) => c(), changed: () => undefined };
export function setMemoryHooks(h: typeof hooks): void {
  hooks = h;
}

const he = (s: string) => /[֐-׿]/.test(s);

export const memoryConnector: HolloConnector = {
  id: 'memory',
  name: 'Memory',
  category: 'productivity',
  tier: 'core',
  description: 'What Hollo remembers about you: save, find, change and forget from chat.',
  configSchema: [],
  actions: [
    { name: 'save', permission: 'write', description: 'Save something to remember', paramsSchema: { title: 'string', content: 'string', tags: 'string[]?' } },
    { name: 'search', permission: 'read', description: 'Find what Hollo remembers about something', paramsSchema: { query: 'string' } },
    { name: 'update', permission: 'write', description: 'Change a memory: memory = its id or words of it; content replaces the text, append adds to it, title renames, pinned true/false', paramsSchema: { memory: 'string', content: 'string?', append: 'string?', title: 'string?', pinned: 'boolean?' } },
    { name: 'forget', permission: 'destructive', description: 'Forget a memory: memory = its id or words of it', paramsSchema: { memory: 'string' } },
  ],
  promptInstructions: () => [
    '- connector="memory", action="save", params={"title":"...","content":"...","tags":["personal"]} — Save to memory.',
    '- connector="memory", action="search", params={"query":"Dani birthday"} — Find what you remember ("what do you know about my work?", "מה אתה זוכר על…"). Search before changing or forgetting.',
    '- connector="memory", action="update", params={"memory":"<id from search, or words>","content":"the corrected text"} — Fix or add to a memory when the user corrects you ("it\'s the 12th, not the 21st", "זה כבר לא נכון") instead of saving a second, conflicting one. "append" adds a line; "pinned" keeps it always in mind.',
    '- connector="memory", action="forget", params={"memory":"<id or words>"} — Forget something when asked ("forget my old address", "תשכח את…"). It asks the user first.',
  ],
  async healthCheck() {
    return { status: 'online', detail: `${getStore().getState().memories.length} memories` };
  },
  async execute(action, params) {
    const memories = () => getStore().getState().memories;
    switch (action) {
      case 'save': {
        const title = String(params.title || 'Saved note').trim().slice(0, 120);
        const content = String(params.content || '').trim().slice(0, 4000);
        if (!content) return { ok: false, summary: 'What should I remember?' };
        const tags = Array.isArray(params.tags) ? params.tags.map((t) => String(t).slice(0, 40)).slice(0, 8) : ['assistant'];
        const id = `mem-${Date.now()}`;
        hooks.mirror(() => getStore().updateState((d) => {
          d.memories.unshift({ id, title, content, tags, pinned: true, createdAt: Date.now(), source: 'conversation' });
        }));
        hooks.changed();
        return { ok: true, summary: he(title + content) ? `שמרתי בזיכרון: ${title}` : `Saved "${title}" to memory`, data: { id } };
      }
      case 'search': {
        const query = String(params.query ?? params.memory ?? '').trim().slice(0, 200);
        if (!query) return { ok: false, summary: 'What should I look for in memory?' };
        const hits = searchMemories(memories(), query);
        return { ok: true, summary: hits.length ? `${hits.length} memor${hits.length === 1 ? 'y' : 'ies'} match` : 'Nothing in memory about that', data: searchText(hits, he(query)) };
      }
      case 'update': {
        const found = findMemory(memories(), String(params.memory ?? params.id ?? ''));
        if ('error' in found) return { ok: false, summary: found.error, data: found.candidates.length ? found.candidates : undefined };
        const patch = memoryPatch(params);
        if ('error' in patch) return { ok: false, summary: patch.error };
        const append = String(params.append ?? '').trim().slice(0, 1000);
        const id = found.memory.id;
        hooks.mirror(() => getStore().updateState((d) => {
          const m = d.memories.find((x) => x.id === id);
          if (!m) return;
          Object.assign(m, patch, { updatedAt: Date.now() });
          if (append) m.content = `${m.content.trim()}\n${append}`.slice(0, 4000);
        }));
        hooks.changed();
        const title = patch.title || found.memory.title;
        return { ok: true, summary: he(title + String(patch.content || append)) ? `עדכנתי בזיכרון: ${title}` : `Updated "${title}" in memory`, data: { id } };
      }
      case 'forget': {
        const found = findMemory(memories(), String(params.memory ?? params.id ?? ''));
        if ('error' in found) return { ok: false, summary: found.error, data: found.candidates.length ? found.candidates : undefined };
        const { id, title } = found.memory;
        hooks.mirror(() => getStore().updateState((d) => {
          d.memories = d.memories.filter((x) => x.id !== id);
        }));
        hooks.changed();
        return { ok: true, summary: he(title) ? `שכחתי: ${title}` : `Forgot "${title}"` };
      }
      default:
        return { ok: false, summary: `Unknown memory action: ${action}` };
    }
  },
};
