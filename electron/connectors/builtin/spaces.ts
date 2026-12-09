import { HolloConnector } from '../types';
import { getStore } from '../../store';
import { quickComplete } from '../../engine/modelRouter';
import fs from 'fs';
import { extractManifest, prepareSpaceEdit, SPACE_EDIT_SYSTEM, SPACE_SYSTEM, spaceEditUser, pluginWizardUser } from '../../engine/pluginWizard';
import { pluginStatuses } from '../../engine/plugins';
import { freePluginId, installUserPlugin, loadUserPlugins } from '../localPlugins';
import { parseUserPlugin } from '../../engine/userPluginManifest';

/**
 * Spaces from chat: "build me a tracker for my half marathon" makes a plugin with records of its
 * own and a ready-made screen (engine/spaceScreen.ts), installs it turned on and opens it. A Space
 * is an ordinary plugin (Plugins → Yours), so there is one idea, not two: it just has "data" and a
 * template screen, and calls nothing on the internet, so it needs no review before it is made.
 */
export const spacesConnector: HolloConnector = {
  id: 'spaces',
  name: 'Make an app',
  category: 'productivity',
  tier: 'core',
  description: 'Make an app from chat: a tracker, log or list of your own (runs, expenses, books, a shopping list) with its own screen. Its records stay on this computer.',
  configSchema: [],
  actions: [
    { name: 'create_space', permission: 'write', description: 'Make a new app (a tracker, log or list the user keeps) with its own screen. It shows in Apps → My apps.', paramsSchema: { request: 'string (what the user wants to keep track of, in their words)' } },
    { name: 'update_space', permission: 'write', description: 'Change one of the apps the user built: add a field, a goal, a chart, rename it. Its records stay.', paramsSchema: { space: 'string (its name)', request: 'string (the change, in the user’s words)' } },
    { name: 'list_spaces', permission: 'read', description: 'List the apps the user built (with records of their own)' },
  ],
  promptInstructions: () => {
    const mine = loadUserPlugins().plugins.filter((p) => p.data);
    return [
      '- connector="spaces", action="create_space", params={"request":"the user\'s words"} — When the user asks you to build, make or start a tracker, log, journal or list of their own ("build me a tracker for my runs", "תבנה לי מעקב הוצאות"). Not for reminders or for watching things on the web.',
      mine.length ? `Apps the user built, with records of their own: ${mine.map((p) => `"${p.name}" (connector data-${p.id})`).join(', ')}. To add to or read one, use its own connector, not create_space.` : '',
      mine.length ? '- connector="spaces", action="update_space", params={"space":"its name","request":"the change"} — When the user wants to change an app they built: add or rename a field, set or change a goal, add a chart or a list ("add heart rate to my runs", "make the weekly goal 30 km"). Not for adding entries.' : '',
    ].filter(Boolean);
  },
  async healthCheck() {
    const n = loadUserPlugins().plugins.filter((p) => p.data).length;
    return { status: 'online', detail: n ? `${n} apps you built` : 'No apps built yet' };
  },
  async execute(action, params) {
    if (action === 'list_spaces') {
      const st = getStore().getState();
      const mine = loadUserPlugins().plugins.filter((p) => p.data);
      const status = pluginStatuses(st, mine);
      return {
        ok: true,
        summary: mine.length ? mine.map((p) => p.name).join(', ') : 'No Spaces yet',
        data: mine.map((p, i) => ({ id: p.id, name: p.name, on: Boolean(status[i]?.active), collections: p.data!.collections.map((c) => ({ name: c.name, label: c.label, fields: c.fields.map((f) => f.name) })) })),
      };
    }
    if (action === 'update_space') {
      const mine = loadUserPlugins().plugins.filter((p) => p.data);
      const want = String(params.space ?? params.name ?? '').trim().toLowerCase();
      const target = mine.find((p) => p.id === want || p.name.toLowerCase() === want)
        || (want ? mine.find((p) => p.name.toLowerCase().includes(want) || want.includes(p.name.toLowerCase())) : undefined)
        || (mine.length === 1 ? mine[0] : undefined);
      if (!target) return { ok: false, summary: mine.length ? `Which Space? You have ${mine.map((p) => `“${p.name}”`).join(', ')}.` : 'You have no Spaces yet. Ask me to make one.' };
      const change = String(params.request ?? params.change ?? '').trim();
      if (change.length < 3) return { ok: false, summary: `What should change in “${target.name}”?` };
      let old: Record<string, unknown>;
      try {
        old = JSON.parse(fs.readFileSync(target.file, 'utf-8'));
      } catch {
        return { ok: false, summary: `Couldn’t read “${target.name}”.` };
      }
      const answer = await quickComplete(getStore().getState(), SPACE_EDIT_SYSTEM, spaceEditUser(old, change), 120_000, 'local', (t) => {
        const m = extractManifest(t);
        const ready = m ? prepareSpaceEdit(old, m) : null;
        return Boolean(ready && 'manifest' in ready && !('error' in parseUserPlugin(ready.manifest, '')));
      }, { localTries: 2, internalContext: true });
      const next = answer ? extractManifest(answer) : null;
      if (!next) return { ok: false, summary: 'No AI model answered with the change. Check that a model is running, then try again.' };
      const ready = prepareSpaceEdit(old, next);
      if ('error' in ready) return { ok: false, summary: ready.error };
      const parsed = parseUserPlugin(ready.manifest, '');
      if ('error' in parsed || !parsed.plugin.data) return { ok: false, summary: `The change came out wrong (${'error' in parsed ? parsed.error : 'no records'}), so I left the Space as it was.` };
      const r = installUserPlugin(ready.manifest, { replace: true, enable: true, open: true });
      if (!r.ok) return { ok: false, summary: r.error };
      const hebrew = /[֐-׿]/.test(change);
      const what = parsed.plugin.data.collections.map((c) => `${c.label} (${c.fields.map((f) => f.label).join(', ')})`).join('; ');
      return {
        ok: true,
        summary: hebrew ? `עדכנתי את ״${parsed.plugin.name}״. הרשומות שלך נשארו. עכשיו הוא שומר: ${what}.` : `Updated “${parsed.plugin.name}”. Your records are kept. It now keeps: ${what}.`,
        data: { id: r.id, view: `plugin:${r.id}` },
      };
    }
    if (action !== 'create_space') return { ok: false, summary: `Unknown action ${action}` };
    const request = String(params.request ?? params.description ?? '').trim();
    if (request.length < 4) return { ok: false, summary: 'What should the Space keep track of?' };
    const answer = await quickComplete(getStore().getState(), SPACE_SYSTEM, pluginWizardUser(request), 120_000, 'local', (t) => {
      const m = extractManifest(t);
      return Boolean(m && !('error' in parseUserPlugin({ ...m, id: 'check-space' }, '')));
    }, { localTries: 2, internalContext: true });
    const manifest = answer ? extractManifest(answer) : null;
    if (!manifest) return { ok: false, summary: 'No AI model answered with a Space. Check that a model is running, then try again.' };
    // A Space keeps records and calls nothing: anything else the model added is dropped
    delete manifest.http;
    delete manifest.discoverTopics;
    manifest.apiVersion = 1;
    manifest.id = freePluginId(String(manifest.id || manifest.name || 'space'));
    const parsed = parseUserPlugin(manifest, '');
    if ('error' in parsed) return { ok: false, summary: `The Space came out wrong (${parsed.error}). Try describing it again.` };
    if (!parsed.plugin.data) return { ok: false, summary: 'The Space came out without records. Try describing what to keep track of.' };
    const r = installUserPlugin(manifest, { enable: true, open: true });
    if (!r.ok) return { ok: false, summary: r.error };
    const p = parsed.plugin;
    const hebrew = /[֐-׿]/.test(request);
    const what = p.data!.collections.map((c) => `${c.label} (${c.fields.map((f) => f.label).join(', ')})`).join('; ');
    return {
      ok: true,
      summary: hebrew
        ? `יצרתי Space חדש: ״${p.name}״, ופתחתי אותו. הוא שומר: ${what}. אפשר פשוט לספר לי ואני ארשום.`
        : `Made a new Space, “${p.name}”, and opened it. It keeps: ${what}. Just tell me and I’ll add entries.`,
      data: { id: r.id, view: `plugin:${r.id}` },
    };
  },
};
