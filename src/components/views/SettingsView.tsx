import { requestInboxTab } from '../../utils/inboxTab';
import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Brain, BrainCircuit, Lock, Mic, Monitor, PanelLeft, RefreshCw, Route, ShieldCheck, SlidersHorizontal, Smile, Puzzle, Smartphone, Sun, Users } from 'lucide-react';
import { NavView, HolloAppState, ProviderHealth, ProviderId, SystemTelemetry } from '../../types/hollo';
import { ModelRouterView } from './ModelRouterView';
import { VoicePersonaSettings } from '../VoicePersonaSettings';
import { ModelsSettings } from './ModelsSettings';
import { DeviceSettings } from '../settings/DeviceSettings';
import { BrainSettings } from '../settings/BrainSettings';
import { ProfileSettings as ProfilePage } from '../settings/ProfileSettings';
import { AppearanceSettings } from '../settings/AppearanceSettings';
import { CharacterSettings } from '../settings/CharacterSettings';
import { PersonalitySettings } from '../settings/PersonalitySettings';
import { PhoneSettings } from '../settings/PhoneSettings';
import { PrivateSettings } from '../settings/PrivateSettings';
import { PluginSettings } from '../settings/PluginSettings';
import { UpdateSettings } from '../settings/UpdateSettings';
import { Page, PageHeader } from '../ui';
import { FeaturesSettings, PermissionsSettings } from '../settings/CapabilitySettings';
import { SuggestionSettings } from '../settings/SuggestionSettings';
import { Panel, Row, Rows, Segmented, Toggle } from '../settings/SettingsKit';
import { BAR_MAX, BAR_MIN, barItems, type BarCounts } from '../companion/tabBar';
import { extensionScreens } from '../../extensions';
import { assistantNameOf } from '../../utils/assistantName';

export type SettingsTab = 'general' | 'brain' | 'voice' | 'personality' | 'models' | 'routing' | 'appearance' | 'character' | 'navigation' | 'suggestions' | 'permissions' | 'device' | 'phone' | 'private' | 'plugins' | 'updates';

interface SettingsViewProps {
  state: HolloAppState;
  telemetry: SystemTelemetry | null;
  providerHealth: Record<ProviderId, ProviderHealth> | null;
  onTestVoice: (text: string) => void;
  onRefreshHealth: () => void;
  initialTab?: SettingsTab;
  onNavigate?: (view: NavView) => void;
}

type IconType = React.FC<{ className?: string; strokeWidth?: number }>;

/** The settings menu, in the concept's order: you, how Hollo sounds and behaves, models, looks, devices. */
/** Fills the assistant's chosen name into tab copy ("{assistant}"). */
const withName = (text: string, name: string) => text.split('{assistant}').join(name);

const TABS: Array<{ id: SettingsTab; label: string; icon: IconType; title: string; description: string }> = [
  { id: 'general', label: 'Profile', icon: Users, title: 'Profile', description: 'Your name, city, teams and interests — what {assistant} knows about you.' },
  { id: 'brain', label: 'Brain & learning', icon: BrainCircuit, title: 'Brain & learning', description: 'How {assistant} learns about you, where its brain is kept, and when it tends it.' },
  { id: 'voice', label: 'Voice', icon: Mic, title: 'Voice', description: 'How {assistant} sounds: the voices it speaks with, speed, and how it listens.' },
  { id: 'personality', label: 'Personality', icon: SlidersHorizontal, title: 'Personality', description: 'How {assistant} talks to you: style, humor, reply length and what it calls you.' },
  { id: 'models', label: 'AI models', icon: Brain, title: 'AI models', description: 'Local models (LM Studio, Ollama) and cloud providers — keys and command-line tools.' },
  { id: 'routing', label: 'Routing', icon: Route, title: 'Routing', description: 'Which model handles which kind of request, with privacy rules and fallbacks.' },
  { id: 'character', label: 'Character', icon: Smile, title: 'Character', description: 'Pick {assistant}’s character, dress it, or make your own.' },
  { id: 'appearance', label: 'Appearance', icon: Sun, title: 'Appearance', description: 'Light and dark, colours, and the finer details of type and layout.' },
  { id: 'navigation', label: 'Features', icon: PanelLeft, title: 'Features', description: 'What {assistant} has: show it, hide it, or switch it off. And the tabs on top.' },
  { id: 'suggestions', label: 'Suggestions', icon: Sparkles, title: 'Suggestions', description: 'What {assistant} brings up on its own in the chat, how often, and what it has learned you don’t want.' },
  { id: 'permissions', label: 'Permissions', icon: ShieldCheck, title: 'Permissions', description: 'What {assistant} may do: on its own, only after asking you, or never.' },
  { id: 'plugins', label: 'Apps', icon: Puzzle, title: 'Apps', description: 'The apps you have: turn them on or off, pick their icons, or remove them. Get more in Apps → Gallery.' },
  { id: 'private', label: 'Messages privacy', icon: Lock, title: 'Messages privacy', description: 'WhatsApp and Telegram, read on this computer by local models only: who is waiting for your reply, what matters in your groups, and picks from your channels.' },
  { id: 'phone', label: 'Phone pairing', icon: Smartphone, title: 'Phone pairing', description: 'Use Hollo from your phone — at home or anywhere — as a private app served by this computer.' },
  { id: 'device', label: 'This computer', icon: Monitor, title: 'This computer', description: 'Live status of your computer, local AI, permissions and Hollo’s data.' },
  { id: 'updates', label: 'About & updates', icon: RefreshCw, title: 'About & updates', description: 'New versions of Hollo, and going back to the one before.' },
];

/**
 * Seven groups instead of sixteen tabs: the menu lists the groups, and a group with more than one
 * section shows them as a strip on top. Every section keeps its id, so links like settings:models
 * still open the right place. Plugins are managed in More → Apps.
 */
const GROUPS: Array<{ id: string; label: string; icon: IconType; tabs: SettingsTab[] }> = [
  { id: 'you', label: 'You', icon: Users, tabs: ['general', 'personality', 'character', 'appearance'] },
  { id: 'brain', label: 'Brain', icon: BrainCircuit, tabs: ['brain', 'suggestions'] },
  { id: 'voice', label: 'Voice', icon: Mic, tabs: ['voice'] },
  { id: 'models', label: 'AI models', icon: Brain, tabs: ['models', 'routing'] },
  { id: 'privacy', label: 'Privacy', icon: ShieldCheck, tabs: ['permissions', 'private', 'navigation'] },
  { id: 'devices', label: 'Devices', icon: Monitor, tabs: ['phone', 'device'] },
  // Like most apps: the version and updates have their own place at the bottom
  { id: 'about', label: 'About & updates', icon: RefreshCw, tabs: ['updates'] },
];

/** Sections that change what Hollo may touch on the computer: changed there, not from a paired phone. */
const MAC_ONLY_TABS: SettingsTab[] = ['models', 'routing', 'private', 'device', 'updates'];
const ON_PHONE = typeof window !== 'undefined' && Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__);
const MENU = ON_PHONE ? TABS.filter((t) => !MAC_ONLY_TABS.includes(t.id)) : TABS;
const MENU_GROUPS = GROUPS.map((g) => ({ ...g, tabs: g.tabs.filter((id) => MENU.some((m) => m.id === id)) })).filter((g) => g.tabs.length);
// A section in no group (Apps, opened from an app's ··· menu) shows alone, with no strip on top
const groupOf = (t: SettingsTab) => MENU_GROUPS.find((g) => g.tabs.includes(t)) || { ...MENU_GROUPS[0], tabs: [t] };
const firstTab = (t?: SettingsTab): SettingsTab => (t && MENU.some((m) => m.id === t) ? t : 'general');

export const SettingsView: React.FC<SettingsViewProps> = ({
  state,
  telemetry,
  providerHealth,
  onTestVoice,
  onRefreshHealth,
  initialTab,
  onNavigate,
}) => {
  const assistant = assistantNameOf(state);
  const [tab, setTab] = useState<SettingsTab>(firstTab(initialTab));
  // The version, always visible under the menu (it was only on Devices → Updates)
  const [version, setVersion] = useState('');
  useEffect(() => {
    void window.hollo?.updates?.status().then((s) => setVersion(s?.current || '')).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (initialTab) setTab(firstTab(initialTab));
  }, [initialTab]);
  // On the phone the menu is a horizontal strip: keep the chosen tab in view.
  const menuRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const menu = menuRef.current;
    const item = menu?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!menu || !item || menu.scrollWidth <= menu.clientWidth) return;
    const left = item.offsetLeft - menu.offsetLeft;
    if (left < menu.scrollLeft || left + item.offsetWidth > menu.scrollLeft + menu.clientWidth) {
      menu.scrollTo({ left: Math.max(0, left - 24), behavior: 'smooth' });
    }
  }, [tab]);

  return (
    <Page wide className="st-view">
      <PageHeader title="Settings" subtitle={`Make ${assistant} feel at home on your computer.`} />

      <div className="st-layout">
        <nav ref={menuRef} className="st-menu" aria-label="Settings categories">
          {MENU_GROUPS.map((g) => {
            const Icon = g.icon;
            const active = g.tabs.includes(tab);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setTab(g.tabs[0])}
                aria-current={active ? 'page' : undefined}
                title={g.tabs.map((id) => TABS.find((t) => t.id === id)?.label).join(' · ')}
                className="st-menu__item"
              >
                <Icon strokeWidth={1.6} />
                <span>{g.label}</span>
              </button>
            );
          })}
          {version && (
            <button type="button" className="st-menu__version" title="Updates" onClick={() => setTab(MENU.some((m) => m.id === 'updates') ? 'updates' : tab)}>
              Hollo {version}
            </button>
          )}
        </nav>
        {ON_PHONE && <p className="st-phone-note">AI models, Messages privacy, This computer and Updates: change these on your computer.</p>}

        <div className="st-content" key={tab}>
          {groupOf(tab).tabs.length > 1 && (
            <div className="st-subnav" role="tablist" aria-label={groupOf(tab).label}>
              {groupOf(tab).tabs.map((id) => {
                const t = TABS.find((x) => x.id === id)!;
                return (
                  <button key={id} type="button" role="tab" aria-selected={id === tab} className="st-subnav__item" title={withName(t.description, assistant)} onClick={() => setTab(id)}>
                    {t.label}
                  </button>
                );
              })}
            </div>
          )}
          {tab === 'routing' && <ModelRouterView state={state} providerHealth={providerHealth} onRefreshHealth={onRefreshHealth} embedded />}
          {tab === 'general' && (
            <ProfilePage
              state={state}
              onOpenMemory={() => onNavigate?.('knowledge')}
              onOpenBrain={() => onNavigate?.('brain')}
            />
          )}
          {tab === 'brain' && <BrainSettings state={state} onOpenBrain={() => onNavigate?.('brain')} />}
          {tab === 'voice' && <VoicePersonaSettings state={state} onTestVoice={onTestVoice} part="voice" />}
          {tab === 'personality' && <PersonalitySettings state={state} onTestVoice={onTestVoice} />}
          {tab === 'device' && <DeviceSettings state={state} />}
          {tab === 'phone' && <PhoneSettings state={state} />}
          {tab === 'private' && <PrivateSettings state={state} onOpenChat={onNavigate ? () => onNavigate('conversations') : undefined} onOpenFollowing={onNavigate ? () => { requestInboxTab('following'); onNavigate('needs'); } : undefined} />}
          {tab === 'models' && <ModelsSettings state={state} providerHealth={providerHealth} onRefreshHealth={onRefreshHealth} />}
          {tab === 'navigation' && <NavigationSettings state={state} />}
          {tab === 'suggestions' && <SuggestionSettings state={state} onOpenPlugins={() => setTab('plugins')} />}
          {tab === 'permissions' && <PermissionsSettings state={state} onOpenActions={onNavigate ? () => onNavigate('usage') : undefined} />}
          {tab === 'appearance' && <AppearanceSettings state={state} onOpenCharacter={() => setTab('character')} />}
          {tab === 'character' && <CharacterSettings state={state} />}
          {tab === 'updates' && <UpdateSettings />}
          {tab === 'plugins' && <PluginSettings state={state} onNavigate={onNavigate} only="installed" phone={Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__)} />}
        </div>
      </div>
    </Page>
  );
};

function NavigationSettings({ state }: { state: HolloAppState }) {
  const [hidden, setHidden] = useState(state.appearance.hiddenNavigation || []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  async function toggle(id: NavView) {
    const next = hidden.includes(id) ? hidden.filter((view) => view !== id) : [...hidden, id];
    setSaving(true);
    setError(false);
    try {
      const appearance = await window.hollo?.updateAppearance({ hiddenNavigation: next });
      if (!appearance) throw new Error('Navigation settings did not save');
      setHidden(appearance.hiddenNavigation || []);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  const [bar, setBar] = useState<BarCounts>(state.appearance.tabBar || {});
  async function setCount(device: 'phone' | 'desktop', n: number) {
    const next = { ...bar, [device]: n };
    setBar(next);
    setError(false);
    try {
      const appearance = await window.hollo?.updateAppearance({ tabBar: next });
      if (!appearance) throw new Error('Tab bar setting did not save');
      setBar(appearance.tabBar || {});
    } catch {
      setError(true);
    }
  }
  const counts = (max: number) => Array.from({ length: max - BAR_MIN + 1 }, (_, i) => String(BAR_MIN + i));

  const plugins = extensionScreens().map((x) => ({ id: x.view, label: x.label }));
  const list = (items: Array<{ id: NavView; label: string }>) => (
    <Rows>
      {items.map(({ id, label }) => (
        <Row key={id} title={label}>
          <Toggle checked={!hidden.includes(id)} disabled={saving} label={`Show ${label}`} onChange={() => void toggle(id)} />
        </Row>
      ))}
    </Rows>
  );
  return (
    <FeaturesSettings state={state}>
      <Panel title="Tabs on top" description="How many items the tab bar shows, More included. What doesn't get a place is at the top of More.">
        <Rows>
          <Row title="On your phone" hint={`Up to ${BAR_MAX.phone}, which is what fits nicely`}>
            <Segmented label="Tabs on your phone" value={String(barItems(bar, true))} options={counts(BAR_MAX.phone).map((n) => ({ id: n, label: n }))} onChange={(v) => void setCount('phone', Number(v))} />
          </Row>
          <Row title="On the computer" hint={`Up to ${BAR_MAX.desktop}`}>
            <Segmented label="Tabs on the computer" value={String(barItems(bar, false))} options={counts(BAR_MAX.desktop).map((n) => ({ id: n, label: n }))} onChange={(v) => void setCount('desktop', Number(v))} />
          </Row>
        </Rows>
      </Panel>
      {plugins.length > 0 && <Panel title="Plugin screens">{list(plugins)}</Panel>}
      {error && <p role="alert" className="s2-desc">Could not save your choice. Try again.</p>}
    </FeaturesSettings>
  );
}
