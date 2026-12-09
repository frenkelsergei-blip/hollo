import { BUILTIN_PLUGINS, pluginSuggests } from '../../electron/engine/plugins';
import { allKinds, suggestionGroups, type SuggestionGroup, type SuggestionKind } from '../../electron/engine/suggestions';
import { extensionPlugins } from '../extensions';
import type { HolloAppState } from '../types/hollo';

/** The groups and kinds in Settings → Suggestions right now: Hollo's own, each plugin that may suggest, each helper. */
export function groupsFor(state: HolloAppState): SuggestionGroup[] {
  const seen = new Set<string>();
  const plugins = [...BUILTIN_PLUGINS, ...extensionPlugins()].filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return pluginSuggests(state, m);
  });
  return suggestionGroups(plugins, state.helpers || []);
}

export function kindOf(groups: SuggestionGroup[], kind: string): SuggestionKind | undefined {
  return allKinds(groups).find((k) => k.id === kind);
}

/** "Deals", "Games of your teams"; the kind's id when it isn't listed (a plugin that went away) */
export function kindLabel(groups: SuggestionGroup[], kind: string): string {
  return kindOf(groups, kind)?.label ?? kind.split(':').pop() ?? kind;
}
