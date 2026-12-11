import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { featureMode, hiddenScreens } from '../electron/engine/capabilities';
import { isEveningNow, setBriefPlayer, todaysBrief } from './utils/brief';
import { useHolloStore } from './hooks/useHolloStore';
import { detectLang, primeVoiceAudio, useVoice } from './hooks/useVoice';
import { stripWakePhrase, useWakeWord } from './hooks/useWakeWord';
import { holdStreamedSpeech } from '../electron/engine/speechStream';
import { parseChatTrackingIntent } from '../electron/engine/chatTrackingIntent';
import { parseYouTubeTrackingIntent } from '../electron/engine/youtubeTrackingIntent';
import { parseXTrackingIntent } from '../electron/engine/xTrackingIntent';
import { parseModelModeCommand } from '../electron/engine/modelMode';
import { englishPracticeIntent, useConversationCall } from './hooks/useConversationCall';
import { mainButtonAction, turnStateOf } from '../electron/engine/turnTaking';
import { NavView, OrbStatus, HolloAppState, ProviderId, ReasoningEffort, SignatureKind, VoiceSettings, ChatImagePayload, ChatFilePayload, type ProjectJobRequest } from './types/hollo';
import { OnboardingView } from './components/views/OnboardingView';
import { InboxView } from './components/views/InboxView';
import { ProjectsView } from './components/views/ProjectsView';
import { MeetingRecordingBar, MeetingsView } from './components/views/MeetingsView';
import { startRecording, stopRecording } from './hooks/meetingRecorder';
import { pendingInbox } from './components/PrivateInboxCard';
import { mailNeedsCount } from './components/MailNeeds';
import { BUILTIN_PLUGINS, pluginActive, pluginHiddenViews, pluginIcon } from '../electron/engine/plugins';
import { catalogEntry } from '../electron/engine/pluginCatalog';
import { pluginIconDrawing } from './components/settings/pluginIcons';
import { isPluginIcon } from '../electron/engine/pluginIcons';
import { PluginScreenFrame } from './components/views/PluginScreenFrame';
import type { PluginStatus } from '../electron/engine/plugins';
import { extensionPlugins, extensionScreen, extensionScreens } from './extensions';

// Worked out on first use, not on import: extensions from the computer's folder are added just before the
// app first draws (src/extensionHost.ts)
let allPluginsCache: ReturnType<typeof extensionPlugins> | null = null;
const allPlugins = () => (allPluginsCache ??= [...BUILTIN_PLUGINS, ...extensionPlugins()]);
// Every screen a plugin adds (built-in plugins' `nav`, then extension screens), for Apps
let pluginScreensCache: PluginScreen[] | null = null;
const allPluginScreens = (): PluginScreen[] => (pluginScreensCache ??= (() => {
  const ext = extensionScreens();
  const out: PluginScreen[] = [];
  for (const p of allPlugins()) for (const n of p.nav || []) {
    const x = ext.find((e) => e.view === n.view);
    // An extension (its own code, from a file or folder) is yours; the rest came with Hollo
    if (!out.some((o) => o.view === n.view)) out.push({ view: n.view as NavView, label: n.label, icon: x?.icon || PLUGIN_ICONS[n.view] || Puzzle, description: p.description, defaultTab: x?.tab, origin: p.source === 'personal' ? 'file' : 'hollo' });
  }
  for (const x of ext) if (!out.some((o) => o.view === x.view)) out.push({ view: x.view, label: x.label, icon: x.icon, defaultTab: x.tab, origin: 'file' });
  return out;
})());
import { DiscoverCarousel, DiscoverList, DiscoverView } from './components/discover/Discover';
import { useDiscover, type DiscoverItem } from './components/discover/useDiscover';
import { WidgetView } from './components/WidgetView';
import { DashboardView } from './components/HomeDashboard';
import { ConnectionsHub } from './components/views/ConnectionsHub';
import { SettingsView, type SettingsTab } from './components/views/SettingsView';
import { HelpView } from './components/views/HelpView';
import { AutomationsView } from './components/views/AutomationsView';
import { HelpersView } from './components/views/HelpersView';
import { UsageView } from './components/views/UsageView';
import { CalendarView } from './components/views/CalendarView';
import { ComputerView } from './components/views/ComputerView';
import { BrainHub } from './components/views/BrainHub';
import { KnowledgeView } from './components/views/KnowledgeView';
import { VoiceCallDialog } from './components/VoiceCallDialog';
import { EnglishTracker } from './components/views/EnglishTracker';
import { AssistantNameContext, assistantNameOf } from './utils/assistantName';
import { I18nProvider, translateText, type UiLang } from './i18n';
import { CompanionChat } from './components/companion/CompanionChat';
import { ChatsScreen } from './components/companion/ChatsScreen';
import { barItems } from './components/companion/tabBar';
import { CompanionPanel, panelTabs, pinnedScreens, PIN_LIMIT, PLUGIN_ICONS, type AppOrigin, type PanelSize, type PluginScreen } from './components/companion/CompanionPanel';
import { AppsView, RunsOnItsOwnTabs } from './components/views/PluginsView';
import { Puzzle } from 'lucide-react';
import { paletteOf, paletteStyle } from './components/companion/palettes';
import { useWeatherScene, WeatherSky } from './components/companion/weather/WeatherFx';
import { skyVars } from './components/companion/weather/scene';
import { inSleepHours } from '../electron/engine/dailyRhythm';

const DEFAULT_VOICE: VoiceSettings = {
  ttsEnabled: true,
  autoSpeakReplies: true,
  sttContinuous: false,
  voiceName: '',
  rate: 1.04,
  pitch: 1.0,
  ttsProvider: 'auto',
  voiceHe: 'he-IL-AvriNeural',
  voiceEn: 'en-GB-RyanNeural',
  elevenVoiceId: 'onwK4e9ZLuTAKqWW03F9',
  elevenModelId: 'eleven_v3',
  signatureWithEleven: true,
  sttLang: 'auto',
  vadEngine: 'silero',
  bargeIn: false,
};

type SendOptions = {
  projectJob?: ProjectJobRequest;
  overrideModelId?: string;
  overrideProvider?: ProviderId;
  overrideModelName?: string;
  reasoningEffort?: ReasoningEffort;
  forceDelegate?: boolean;
  fromHome?: boolean;
  /** Input came from the mic / widget: reply in spoken style and acknowledge while thinking. */
  voiceMode?: boolean;
  conversationId?: string;
  oneShot?: boolean;
  callAudio?: () => boolean;
  /** Pictures attached to this message */
  images?: ChatImagePayload[];
  /** Files attached to this message (PDF, Excel, Word, CSV, text) */
  files?: ChatFilePayload[];
};

function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** First talk of the morning (from wake time until 13:00) and today's brief not heard yet. */
function morningBriefDue(state: HolloAppState | null): boolean {
  if (!state) return false;
  const m = /^(\d{1,2}):(\d{2})$/.exec(state.profile?.wakeTime || '');
  const wake = m ? Number(m[1]) * 60 + Number(m[2]) : 6 * 60;
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  const b = state.dailyBrief;
  return cur >= wake && cur < 13 * 60 && !(b && b.date === localDay() && b.spokenAt);
}

function timeOfDayGreeting(): SignatureKind {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'greeting_morning';
  if (h >= 12 && h < 17) return 'greeting_afternoon';
  if (h >= 17 && h < 23) return 'greeting_evening';
  return 'greeting_night';
}

/**
 * Spoken replies start as soon as the first sentence is written (owner, 7 Dec 2026; typed questions and
 * quick actions with automatic voice replies too, 9 Dec), instead of after
 * the whole answer. What made streaming sound wrong before is handled: an answer that the router will
 * redo ("I can't check live data…") is held back (holdStreamedSpeech), and when tools run, the
 * sentence being heard finishes and the new answer is read from its start (restartSpeechStream).
 */

export const App: React.FC = () => {
  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const isWidgetMode = searchParams.get('mode') === 'widget';

  useEffect(() => {
    document.body.classList.remove('mode-main', 'mode-widget');
    document.body.classList.add(isWidgetMode ? 'mode-widget' : 'mode-main');
  }, [isWidgetMode]);

  const { state, telemetry, providerHealth, connectors, loading, refreshHealth, refreshConnectors } =
    useHolloStore();
  const sleepTime = state?.profile.sleepTime;
  const wakeTime = state?.profile.wakeTime;
  const [withinSleepHours, setWithinSleepHours] = useState(false);
  useEffect(() => {
    const update = () => setWithinSleepHours(inSleepHours(sleepTime, wakeTime));
    update();
    if (!sleepTime || !wakeTime) return;
    const timer = window.setInterval(update, 15_000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [sleepTime, wakeTime]);

  const [activeView, setActiveView] = useState<NavView>('home');
  const feedConfig = state?.connectorConfigs.feeds;
  const discoverKey = JSON.stringify([
    state?.profile.interests, state?.plugins, state?.profile.teams, state?.profile.newsEdition, state?.connectorEnabled.feeds,
    feedConfig?.youtubeChannels, feedConfig?.useSignedInYouTube, feedConfig?.useSignedInX, feedConfig?.xFeedUrl,
    feedConfig?.rssFeeds, feedConfig?.preferredPodcastShows, feedConfig?.applePodcastsSyncedAt,
  ]);
  const discovery = useDiscover(Boolean(state?.setupCompletedAt) && !isWidgetMode, discoverKey, state?.profile.discover);
  const [featuredIndex, setFeaturedIndex] = useState(0);
  const [readingUrl, setReadingUrl] = useState<string>();
  const lastView = React.useRef(activeView);

  useEffect(() => {
    if (lastView.current === activeView) return;
    lastView.current = activeView;
    if (activeView === 'home' || activeView === 'dashboard') setFeaturedIndex((index) => index + 1);
  }, [activeView]);

  const [openThreadOnEntry, setOpenThreadOnEntry] = useState(false);
  const [screenNonce, setScreenNonce] = useState(0);
  const navigate = useCallback((view: NavView) => {
    setOpenThreadOnEntry(false);
    setActiveView(view);
  }, []);
  // Screens of apps that aren't added, are off, or wait for their source. An added Inbox stays even
  // before WhatsApp or Telegram is on, so you can set them up from it
  const inboxAdded = Boolean(state?.pluginsAdded?.includes('needs-you')) && state?.plugins?.['needs-you'] !== false;
  const pluginHidden = state ? pluginHiddenViews(state, allPlugins()).filter((v) => v !== 'needs' || !inboxAdded) : [];
  const pluginHiddenKey = pluginHidden.join(',');
  useEffect(() => {
    // 'chatfiles' was the old Chat files screen: it is Inbox → Files now, so it hides with Inbox
    if (pluginHidden.includes(activeView) || (activeView === 'chatfiles' && pluginHidden.includes('needs'))) setActiveView('home');
  }, [activeView, pluginHiddenKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Meetings: "record this meeting" in chat starts the recorder here (the main window), with its red dot
  useEffect(() => {
    if (isWidgetMode || !window.hollo?.onMeetingsCommand) return;
    return window.hollo.onMeetingsCommand((cmd) => {
      if (cmd.action === 'stop') return void stopRecording();
      void window.hollo?.meetingsSettings()
        .then((s) => startRecording({ title: cmd.title, systemAudio: s?.systemAudio !== false }))
        .catch((error) => setVoiceNotice(`Couldn’t start recording: ${error instanceof Error ? error.message : String(error)}`));
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Plugins you added that have a screen of their own (read from the Mac, again when switches change)
  const [userScreens, setUserScreens] = useState<PluginStatus[]>([]);
  useEffect(() => {
    void window.hollo?.listPlugins?.().then((l) => setUserScreens((l?.plugins || []).filter((p) => p.source === 'user' && p.screenView))).catch(() => undefined);
  }, [state?.plugins, state?.pluginsRemoved, state?.pluginsAdded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (activeView.startsWith('plugin:') && !userScreens.some((p) => p.active && p.screenView === activeView) && userScreens.length) setActiveView('home');
  }, [activeView, userScreens]);
  const hiddenNavigation = useMemo(
    () => [...(hiddenScreens(state?.capabilities, state?.appearance.hiddenNavigation || []) as NavView[]), ...(pluginHidden as NavView[])],
    [state?.appearance.hiddenNavigation, state?.capabilities, pluginHiddenKey] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // The conversation is always on screen and everything else opens in a panel beside it,
  // so "show the thread" has nothing to do.
  const showThread = useCallback(() => undefined, []);
  // Phone layout (Hollo opened from the phone, or a very narrow window)
  // 'auto' = show setup only on first run; 'force' = opened again from the menu; 'done' = finished this session
  const [setupMode, setSetupMode] = useState<'auto' | 'force' | 'done'>('auto');
  // How wide the panel is on the computer: half (beside the chat), wide, or full (the chat folds into a slim rail).
  // Half and wide are remembered; full is for a moment, so the next panel opens beside the chat again.
  const [panelSize, setPanelSizeState] = useState<PanelSize>(() => (typeof localStorage !== 'undefined' && localStorage.getItem('hollo.panelSize') === 'wide' ? 'wide' : 'half'));
  const [panelTransitioning, setPanelTransitioning] = useState(false);
  const [panelDragging, setPanelDragging] = useState(false);
  const panelTransRef = React.useRef<number | null>(null);
  const setPanelSize = useCallback((size: PanelSize) => {
    setPanelSizeState((prev) => {
      if (prev !== size) {
        setPanelTransitioning(true);
        if (panelTransRef.current) window.clearTimeout(panelTransRef.current);
        panelTransRef.current = window.setTimeout(() => setPanelTransitioning(false), 380);
      }
      return size;
    });
    try { localStorage.setItem('hollo.panelSize', size === 'full' ? 'half' : size); } catch { /* private mode */ }
  }, []);
  // The weather around the companion (Settings → Appearance → Weather): rain, snow and storms bring their own sky
  const weatherScene = useWeatherScene(state);
  const [isPhone, setIsPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)');
    const on = () => setIsPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const [isThinking, setIsThinking] = useState(false);
  const [isDelegating, setIsDelegating] = useState(false);
  const startingHomeCall = React.useRef(false);
  /** A short note under the orb (e.g. "voice replies were muted — turned back on") */
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsub = window.hollo?.onNavigate((view) => {
      // A plugin screen asked for again (e.g. a Space just changed): load its page afresh
      if (String(view).startsWith('plugin:')) setScreenNonce((n) => n + 1);
      navigate(view as NavView);
    });
    // In-app moves asked for by a component (the phone has no Mac window to open)
    const onGo = (e: Event) => navigate(String((e as CustomEvent).detail || 'home') as NavView);
    window.addEventListener('orion:navigate', onGo);
    return () => { unsub?.(); window.removeEventListener('orion:navigate', onGo); };
  }, [navigate]);

  // Settings → Features → Voice off: no spoken replies (you can still press play on a message)
  const voiceOff = featureMode(state?.capabilities, 'voice') === 'off';
  const baseVoice = state?.voice || DEFAULT_VOICE;
  const voiceSettings = useMemo(() => (voiceOff ? { ...baseVoice, autoSpeakReplies: false, wakeWord: false } : baseVoice), [baseVoice, voiceOff]);

  const sendPromptRef = React.useRef<((text: string, opts?: SendOptions) => Promise<void>) | null>(null);
  /** The current exchange started by voice: when Hollo finishes saying the answer, it's your turn again */
  const voiceTurnRef = React.useRef(false);
  // Hollo greets you like a person: by time of day the first time you talk (and again when the part
  // of the day changes), "Yes, <name>?" when you come back after a while, just the tone mid-conversation
  const lastGreetRef = React.useRef<{ kind: SignatureKind; at: number } | null>(null);
  const lastTalkAtRef = React.useRef(0);
  const stateRef = React.useRef(state);
  stateRef.current = state;
  /** The language you last spoke to Hollo in (greetings answer in it) */
  const lastUserLang = useCallback(() => {
    const st = stateRef.current;
    const conv = st?.conversations.find((c) => c.id === st.activeConversationId) || st?.conversations[0];
    const lastUser = [...(conv?.messages || [])].reverse().find((m) => m.role === 'user');
    return lastUser ? detectLang(lastUser.content) : 'en';
  }, []);

  const assistantName = assistantNameOf(state);
  // First state from the computer: wait until fonts + 2 paint frames settle (so the 3D companion
  // and theme are already painted with zero default flash), then fade the boot splash out.
  const stateReady = Boolean(state);
  const [booted, setBooted] = useState(false);
  const appearanceMode = state?.appearance?.mode;
  const appearanceCanvas = state?.appearance?.canvas;
  useEffect(() => {
    if (!stateReady) return;
    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    let bootTimer = 0;
    const fontsReady =
      typeof document !== 'undefined' && document.fonts?.ready
        ? Promise.race([document.fonts.ready, new Promise<void>((r) => setTimeout(r, 500))])
        : Promise.resolve();
    void fontsReady.then(() => {
      if (cancelled) return;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          if (cancelled) return;
          try {
            const mode = document.documentElement.dataset.mode;
            if (mode === 'dark' || mode === 'light') localStorage.setItem('orion.bootMode', mode);
            if (appearanceMode) localStorage.setItem('orion.bootPref', appearanceMode);
            localStorage.setItem('orion.bootName', assistantName);
            const pal = paletteOf(appearanceCanvas);
            localStorage.setItem('orion.bootCanvas', JSON.stringify({ day: pal.stops, night: pal.night }));
          } catch {
            /* storage is a nicety */
          }
          window.__orionBootDone?.();
          bootTimer = window.setTimeout(() => { if (!cancelled) setBooted(true); }, 650);
        });
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.clearTimeout(bootTimer);
    };
  }, [stateReady, appearanceMode, appearanceCanvas, assistantName]);
  const voice = useVoice(
    voiceSettings,
    (transcript) => {
      void sendPromptRef.current?.(transcript, { voiceMode: true, fromHome: !isWidgetMode && activeView === 'home' }).catch((error) => {
        setVoiceNotice(error instanceof Error ? error.message : 'Could not send this voice message.');
      });
    },
    assistantName
  );

  const persona = state?.persona;

  // Live streamed reply (shown in the UI while the model is still writing)
  const [streaming, setStreaming] = useState<{ conversationId: string; streamId: string; text: string } | null>(null);
  const [pendingConversationId, setPendingConversationId] = useState<string>();
  const [homeSendError, setHomeSendError] = useState<{ id: string; message: string }>();
  const activeRequestRef = React.useRef<{
    voiceMode: boolean;
    willSpeak: boolean;
    /** What you asked (to recognize an answer that will be redone) */
    prompt: string;
    conversationId?: string;
    streamId?: string;
    callAudio?: () => boolean;
    phase: 'answer' | 'final' | null;
    /** The streamed text so far (as last received) */
    lastText: string;
    speaking: boolean;
    /** You tapped to interrupt: don't start talking again for this request */
    muted: boolean;
    clearAck: () => void;
    startedAt: number;
    cancel?: () => void;
  } | null>(null);

  useEffect(() => {
    const unsub = window.hollo?.onStream?.((ev) => {
      setStreaming((current) => {
        if (ev.done || !ev.text) return current?.streamId === ev.streamId ? null : current;
        return { conversationId: ev.conversationId, streamId: ev.streamId, text: ev.text };
      });
      const req = activeRequestRef.current;
      if (!req || !req.willSpeak || (req.callAudio && !req.callAudio()) || ev.done
        || (req.conversationId && req.conversationId !== ev.conversationId) || (req.streamId && req.streamId !== ev.streamId)
        || ev.streamId.startsWith('practice-')) return;
      req.streamId = ev.streamId;
      if (ev.text) req.clearAck();
      const prevText = req.lastText;
      const phaseChanged = req.phase !== null && req.phase !== ev.phase;
      // Same reply growing — or just hiding a half-written [[action tag — vs. text that replaced it
      // (a retry after a web search, a fallback model): those arrive as an empty reset, then new text
      const replaced = !phaseChanged && prevText !== '' && !ev.text.startsWith(prevText) && !(ev.text && prevText.startsWith(ev.text));
      req.phase = ev.phase;
      req.lastText = ev.text;
      if (req.speaking && !voice.hasSpeechStream()) {
        // Hollo was interrupted (orb tap) — stay quiet for the rest of this answer
        req.speaking = false;
        req.muted = true;
      }
      if (req.muted) return;
      if (req.speaking && (phaseChanged || replaced)) {
        // The answer after tools ran: let "Let me check…" finish, then speak the new text from its
        // start. A discarded draft is silenced. (Before, the new text was read from the old text's
        // offset, so the real answer was cut or never spoken while the orb looked like talking.)
        req.speaking = voice.restartSpeechStream(prevText, phaseChanged);
      }
      if (!ev.text) return;
      // Looks like an answer that will be thrown away and redone: say nothing of it yet
      if (ev.phase === 'answer' && holdStreamedSpeech(ev.text, req.prompt)) return;
      // Typed questions and quick actions are spoken while written too, up to their shorter length
      if (!req.speaking) req.speaking = voice.beginSpeechStream(Boolean(req.callAudio), req.voiceMode ? 900 : 420);
      if (req.speaking) voice.pushSpeechStream(ev.text);
    });
    return () => unsub?.();
  }, [voice]);

  const sendRegularPrompt = useCallback(
    async (text: string, opts?: SendOptions) => {
      if (!window.hollo || (!text.trim() && !opts?.images?.length && !opts?.files?.length)) return;
      if (activeRequestRef.current || startingHomeCall.current) throw new Error('Wait for the current turn to finish.');
      voice.stopSpeaking();
      voiceTurnRef.current = false;
      voice.clearSttError();
      setHomeSendError(undefined);
      if (opts?.forceDelegate) {
        setIsDelegating(true);
      } else {
        setIsThinking(true);
      }
      const willSpeak = Boolean(opts?.callAudio) || (voiceSettings.ttsEnabled && voiceSettings.autoSpeakReplies);
      // If the answer takes a moment, acknowledge out loud ("One moment.") like a real assistant
      let ackTimer: number | null = null;
      if (willSpeak && opts?.voiceMode && !opts.callAudio && persona?.thinkingAcks !== false) {
        ackTimer = window.setTimeout(() => {
          void voice.playSignature('ack', detectLang(text));
        }, 900);
      }
      const clearAck = () => {
        if (ackTimer) window.clearTimeout(ackTimer);
        ackTimer = null;
      };
      const request = {
        voiceMode: Boolean(opts?.voiceMode),
        willSpeak,
        prompt: text,
        conversationId: opts?.conversationId ?? (opts?.fromHome ? undefined : stateRef.current?.activeConversationId),
        callAudio: opts?.callAudio,
        streamId: `reply-${crypto.randomUUID?.() ?? Date.now()}`,
        phase: null,
        lastText: '',
        speaking: false,
        muted: false,
        clearAck,
        startedAt: Date.now(),
        cancel: undefined as undefined | (() => void),
      };
      activeRequestRef.current = request;
      // A spoken question never waits forever: no word of an answer in 90 s → stop and say so.
      // (It was 30 s: a question that needs a web search often takes longer, so it was cancelled and
      // had to be asked again and again.)
      const watchdog = opts?.voiceMode ? window.setTimeout(() => {
        if (activeRequestRef.current !== request || request.lastText) return;
        console.warn('[Hollo voice] no answer after 30 s, cancelled');
        cancelReplyRef.current();
        setVoiceNotice('No answer came in 90 seconds, so I stopped. Tap to try again.');
        window.setTimeout(() => setVoiceNotice(null), 8000);
      }, 90_000) : null;
      try {
        if (opts?.fromHome) {
          const fresh = await window.hollo.createConversation();
          request.conversationId = fresh.id;
          showThread();
        }
        setPendingConversationId(request.conversationId);
        // A cancelled answer (tap to cancel) lets go at once instead of waiting for the model
        const cancelled = new Promise<null>((resolve) => { request.cancel = () => resolve(null); });
        const reply = await Promise.race([cancelled, window.hollo.sendMessage({
          prompt: text.trim(),
          projectJob: opts?.projectJob,
          conversationId: request.conversationId,
          overrideModelId: opts?.overrideModelId,
          overrideProvider: opts?.overrideProvider,
          overrideModelName: opts?.overrideModelName,
          reasoningEffort: opts?.reasoningEffort,
          forceDelegate: opts?.forceDelegate,
          voiceMode: opts?.voiceMode,
          requestId: request.streamId,
          liveCall: Boolean(opts?.callAudio),
          images: opts?.images?.length ? opts.images : undefined,
          files: opts?.files?.length ? opts.files : undefined,
        })]);
        clearAck();
        // No model could answer at all (none set up, a key missing, the local server off): offer the fix
        if (request.conversationId && reply?.routing && reply.routing.selectedModel === null && !/in time|בזמן/.test(reply.content || '')) {
          setHomeSendError({ id: request.conversationId, message: 'No AI model could answer this.' });
        }
        // Reopen the mic afterwards only when Hollo asked you something — never "just in case",
        // which kept recording whatever was being said in the room
        voiceTurnRef.current = Boolean(opts?.voiceMode && !opts.oneShot && !opts.callAudio && reply?.content && /[?？]\s*["')\]]*\s*$/.test(reply.content.trim()));
        if (request.speaking && !voice.hasSpeechStream()) request.muted = true; // interrupted by a tap
        if (reply?.content && willSpeak && !request.muted && (!opts?.callAudio || opts.callAudio())) {
          if (request.speaking) {
            // Already speaking the streamed reply: queue whatever is left
            voice.finishSpeechStream(reply.content);
          } else {
            // Typed questions can get long written answers: speak the gist, leave details on screen
            void voice.speak(reply.content, { maxChars: opts?.voiceMode ? 900 : 420, force: Boolean(opts?.callAudio) });
          }
        }
      } catch (err) {
        // Say what went wrong in the chat, not only with a sound
        if (request.conversationId) {
          const raw = err instanceof Error ? err.message : 'Could not finish the request.';
          setHomeSendError({ id: request.conversationId, message: raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') });
        }
        clearAck();
        if (request.speaking) voice.stopSpeaking();
        request.speaking = false;
        if (willSpeak && !opts?.callAudio) void voice.playSignature('error', detectLang(text));
        throw err;
      } finally {
        if (watchdog) window.clearTimeout(watchdog);
        // Never leave a half-spoken stream open (no final text came): finish it so the orb stops
        if (request.speaking && !request.muted && (!opts?.callAudio || opts.callAudio())) voice.pushSpeechStream(request.lastText, true);
        setStreaming((current) => current?.streamId === request.streamId ? null : current);
        // An interrupted request was already released: a newer one may be running now
        if (activeRequestRef.current === request || activeRequestRef.current === null) {
          activeRequestRef.current = null;
          setPendingConversationId(undefined);
          setIsThinking(false);
          setIsDelegating(false);
        }
        lastTalkAtRef.current = Date.now();
      }
    },
    [voice, voiceSettings.ttsEnabled, voiceSettings.autoSpeakReplies, persona?.thinkingAcks, showThread]
  );

  // Cancel the answer being written (and its voice): the "Thinking → tap to cancel" action
  const cancelReplyRef = React.useRef<() => void>(() => undefined);
  cancelReplyRef.current = () => {
    const req = activeRequestRef.current;
    if (!req) return;
    req.muted = true;
    req.clearAck();
    if (req.streamId) void window.hollo?.cancelMessage?.(req.streamId);
    req.cancel?.();
    activeRequestRef.current = null;
    voice.stopSpeaking();
    setIsThinking(false);
    setIsDelegating(false);
    setPendingConversationId(undefined);
  };

  const practiceDraft = state?.englishTracker?.sessions.find(
    (session) => session.conversationId === state.activeConversationId && !session.endedAt
  );
  const conversationCall = useConversationCall({
    voice,
    bargeIn: Boolean(state?.voice.bargeIn),
    conversationId: state?.activeConversationId,
    draft: practiceDraft,
    assistant: assistantName,
    inConversations: activeView === 'conversations',
    navigate: showThread,
    generalBusy: () => Boolean(activeRequestRef.current),
    cancelGeneral: () => {
      const req = activeRequestRef.current;
      if (!req) return;
      req.muted = true;
      req.clearAck();
      if (req.streamId) void window.hollo?.cancelMessage?.(req.streamId);
      activeRequestRef.current = null;
      setIsThinking(false);
    },
    sendGeneral: (text, conversationId, callAudio) => sendRegularPrompt(text, { conversationId, voiceMode: true, callAudio }),
  });

  // "Hey Hollo" (Settings → Voice; off by default): the main window listens while nothing else is going on
  // Not during setup: its own "say Hey <name>" test step listens then
  const inSetup = setupMode === 'force' || (setupMode === 'auto' && Boolean(state) && !(state as { setupCompletedAt?: number }).setupCompletedAt);
  const wakeEnabled = Boolean(voiceSettings.wakeWord) && !isWidgetMode && !inSetup;
  const wakePhraseList = (state?.voice.wakePhrase?.trim() || `Hey ${assistantName}`).split(/[,;\n]/).map((p) => p.trim()).filter(Boolean);
  const wake = useWakeWord({
    enabled: wakeEnabled,
    busy: voice.isListening || voice.isSpeaking || voice.isTranscribing || isThinking || isDelegating || Boolean(conversationCall.call),
    configKey: `${state?.voice.wakePhrase || ''}|${state?.voice.wakeSensitivity || ''}|${assistantName}`,
    onWake: (takePreroll) => {
      if (voice.isListeningNow() || voice.isSpeakingNow() || thinkingRef.current) return;
      lastTalkAtRef.current = Date.now();
      void voice.startListening({
        auto: true,
        preroll: takePreroll,
        onTranscript: (text) => {
          const request = stripWakePhrase(text, wakePhraseList);
          if (!request) {
            // Only the name: listen for the request itself
            void voice.startListening({ auto: true });
            return;
          }
          void sendPromptRef.current?.(request, { voiceMode: true, fromHome: !isWidgetMode && activeView === 'home' }).catch((error) => {
            setVoiceNotice(error instanceof Error ? error.message : 'Could not send this voice message.');
          });
        },
      });
    },
  });
  useEffect(() => {
    if (wake.state === 'error' && wake.error) setVoiceNotice(`Wake word paused: ${wake.error}`);
  }, [wake.state, wake.error]);

  const continuing = (opts?: SendOptions): SendOptions | undefined => {
    if (!opts?.fromHome) return opts;
    const id = stateRef.current?.activeConversationId;
    return id && id !== 'conv-briefings' ? { ...opts, fromHome: false, conversationId: opts.conversationId ?? id } : opts;
  };

  const handleSendPrompt = async (text: string, givenOpts?: SendOptions) => {
    // One continuous conversation. Talking, typing or "ask about this" carries on
    // the open chat instead of starting a new one each time (only + starts a fresh one).
    const opts = continuing(givenOpts);
    // A picture goes straight to a model that can see (no practice / tracking commands)
    if (opts?.images?.length || opts?.files?.length) return sendRegularPrompt(text, opts);
    const englishManifest = BUILTIN_PLUGINS.find((p) => p.id === 'english-practice');
    const englishEnabled = !englishManifest || !state || pluginActive(state, englishManifest);
    const intent = englishEnabled ? englishPracticeIntent(text, assistantName) : null;
    if (!isWidgetMode && intent?.action === 'start') {
      const fresh = opts?.fromHome ? await window.hollo?.createConversation() : undefined;
      await conversationCall.startPractice(intent.topic, fresh?.id ?? opts?.conversationId);
      return;
    }
    if (!isWidgetMode && intent?.action === 'open') {
      conversationCall.openTracker();
      return;
    }
    if (!isWidgetMode && (intent?.action === 'finish' || intent?.action === 'update')) {
      if (practiceDraft) await conversationCall.finishPractice(practiceDraft.id);
      else if (intent.action === 'update') conversationCall.openTracker();
      else return sendRegularPrompt(text, opts);
      return;
    }
    if (!isWidgetMode && !opts?.fromHome && activeView === 'conversations' && practiceDraft &&
      (!opts?.conversationId || opts.conversationId === practiceDraft.conversationId) && !opts?.forceDelegate &&
      !parseChatTrackingIntent(text, assistantName) && !parseXTrackingIntent(text, assistantName) && !parseYouTubeTrackingIntent(text, assistantName) && !parseModelModeCommand(text, assistantName)) {
      await conversationCall.sendPractice(practiceDraft.id, text, Boolean(opts?.voiceMode));
      return;
    }
    if (conversationCall.call) conversationCall.endCall();
    await sendRegularPrompt(text, opts);
  };

  const openConversation = async (id: string) => {
    try {
      await window.hollo?.selectConversation(id);
      showThread();
    } catch (error) {
      setVoiceNotice(error instanceof Error ? error.message : 'Could not open this conversation.');
    }
  };

  // "Ask Hollo about this"  from anywhere (e.g. a node in the Brain): go home and ask
  useEffect(() => {
    const onAsk = (e: Event) => {
      const prompt = String((e as CustomEvent).detail || '').trim();
      if (!prompt) return;
      void handleSendPrompt(prompt, { fromHome: true }).catch((error) => {
        setVoiceNotice(error instanceof Error ? error.message : 'Could not start a new conversation.');
      });
    };
    window.addEventListener('orion:ask', onAsk);
    return () => window.removeEventListener('orion:ask', onAsk);
  }, [handleSendPrompt]);

  // One tap, one meaning — decided from live state, never a stale render:
  //   Hollo speaking → stop it and listen (your turn) · listening → done, send it ·
  //   still working on an answer → leave it be · idle → start listening (a tone says "talk now")
  const thinkingRef = React.useRef(false);
  thinkingRef.current = isThinking || isDelegating;
  const tapSeqRef = React.useRef(0);
  const handleOrbTap = useCallback(() => {
    primeVoiceAudio(); // must happen inside the tap on iPhone, before anything async
    voiceTurnRef.current = false;
    // In a call the button is Stop: it ends the call, whether or not you said anything
    if (conversationCall.call) {
      conversationCall.endCall();
      voice.stopListening();
      voice.stopSpeaking();
      return;
    }
    const tap = ++tapSeqRef.current;
    // One state, one obvious action (shared with the main window): Speaking → stop talking ·
    // Listening → send now · Thinking → cancel the answer · Idle → listen
    const turn = turnStateOf({
      listening: voice.isListeningNow(),
      speaking: voice.isSpeakingNow(),
      thinking: thinkingRef.current,
      transcribing: voice.isTranscribingNow(),
    });
    const action = mainButtonAction(turn);
    if (action === 'stop') {
      // Stopping Hollo means "be quiet", not "listen to me": the mic stays closed
      voice.stopSpeaking();
      cancelReplyRef.current();
      return;
    }
    if (action === 'send') {
      voice.toggleListening();
      return;
    }
    if (action === 'cancel') {
      voice.stopListening();
      cancelReplyRef.current();
      return;
    }
    const now = Date.now();
    const greeting = timeOfDayGreeting();
    const last = lastGreetRef.current;
    let phrase: SignatureKind | null = null;
    if (!last || last.kind !== greeting || now - last.at > 4 * 3600_000) phrase = greeting;
    else if (now - lastTalkAtRef.current > 2 * 60_000) phrase = 'wake';
    lastTalkAtRef.current = now;
    // Tapping the orb to talk means you want a spoken conversation: a forgotten mute (sidebar
    // "Voice On", the speaker button, or the phone) would otherwise make Hollo silently mute
    if (stateRef.current && !stateRef.current.voice.ttsEnabled) {
      void window.hollo?.updateVoice({ ttsEnabled: true });
      setVoiceNotice(`Voice replies were muted, so ${assistantNameOf(stateRef.current)} turned them back on. Tap the speaker button to mute again.`);
      window.setTimeout(() => setVoiceNotice(null), 8000);
      void voice.startListening();
      return;
    }
    // First talk of the morning: Hollo opens with your brief, then listens
    if (morningBriefDue(stateRef.current) && window.hollo?.morningBrief) {
      void (async () => {
        let text = stateRef.current?.dailyBrief?.date === localDay() ? stateRef.current.dailyBrief.text : '';
        if (!text) {
          // Still being written: say good morning while it finishes
          void voice.playSignature(greeting, lastUserLang(), { fetchTimeoutMs: 2000 });
          const res = await window.hollo!.morningBrief!().catch(() => null);
          text = res?.brief?.text || '';
          while (voice.isSpeakingNow()) await new Promise((r) => window.setTimeout(r, 200));
        }
        if (tap !== tapSeqRef.current || voice.isListeningNow() || thinkingRef.current) return;
        if (!text) {
          void voice.startListening();
          return;
        }
        lastGreetRef.current = { kind: greeting, at: Date.now() };
        void window.hollo?.markBriefSpoken?.();
        await voice.speak(text, { maxChars: 1500 });
        // Wait for the brief to finish (a tap meanwhile takes over), then listen for the answer
        const started = Date.now();
        await new Promise((r) => window.setTimeout(r, 600));
        while (voice.isSpeakingNow() && Date.now() - started < 120_000) await new Promise((r) => window.setTimeout(r, 250));
        if (tap !== tapSeqRef.current || voice.isListeningNow() || thinkingRef.current) return;
        void voice.startListening();
      })();
      return;
    }
    if (!phrase) {
      void voice.startListening();
      return;
    }
    const kind = phrase;
    void (async () => {
      // Say hello first, then open the mic (so it doesn't hear Hollo). If the phrase isn't ready
      // within 2s, skip it — talking matters more than the greeting.
      const heard = await voice.playSignature(kind, lastUserLang(), { fetchTimeoutMs: 2000 });
      if (heard && kind !== 'wake') lastGreetRef.current = { kind, at: Date.now() };
      // A second tap during the greeting already decided what happens (opened the mic, or failed)
      if (tap !== tapSeqRef.current || voice.isListeningNow() || thinkingRef.current) return;
      void voice.startListening();
    })();
  }, [voice, lastUserLang, conversationCall]);

  // "Listen again after an answer" (orb and widget): after a spoken answer to a voice request the
  // mic opens once for your reply. Nobody talks within ~5s → it closes quietly. The voice call
  // dialog (useConversationCall) is the hands-free mode and doesn't use this setting.
  const continuous = Boolean(state?.voice.sttContinuous);
  const wasSpeakingRef = React.useRef(false);
  useEffect(() => {
    const was = wasSpeakingRef.current;
    wasSpeakingRef.current = voice.isSpeaking;
    if (!was || voice.isSpeaking || !continuous || !voiceTurnRef.current) return;
    // Streamed answers can pause between sentences — only reopen once it has really finished
    const t = window.setTimeout(() => {
      if (!voiceTurnRef.current || activeRequestRef.current || voice.isListeningNow() || voice.isSpeakingNow()) return;
      voiceTurnRef.current = false;
      void voice.startListening({ auto: true });
    }, 700);
    return () => window.clearTimeout(t);
  }, [voice.isSpeaking, voice.isListening, voice.startListening, continuous]);

  // Every "brief" button plays the one daily brief (see utils/brief.ts)
  useEffect(() => {
    if (isWidgetMode) return;
    setBriefPlayer(async () => {
      // In the evening the same buttons play the evening summary
      if (isEveningNow(stateRef.current)) {
        let evening = todaysBrief(stateRef.current?.eveningSummary)?.text || '';
        if (!evening) {
          const res = await window.hollo?.eveningSummary?.().catch(() => null);
          evening = res?.summary?.text || '';
        }
        if (evening) {
          void window.hollo?.markEveningSpoken?.();
          await voice.speak(evening, { maxChars: 1500, force: true });
          return true;
        }
      }
      let text = todaysBrief(stateRef.current?.dailyBrief)?.text || '';
      if (!text) {
        const res = await window.hollo?.morningBrief?.().catch(() => null);
        text = res?.brief?.text || '';
      }
      if (!text) return false;
      void window.hollo?.markBriefSpoken?.();
      // A tap on a brief button asks for it out loud, even with automatic voice replies off
      await voice.speak(text, { maxChars: 1500, force: true });
      return true;
    });
    return () => setBriefPlayer(null);
  }, [voice.speak]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scheduled automations (e.g. the morning brief) are read aloud by the main window only
  useEffect(() => {
    if (isWidgetMode) return;
    const unsub = window.hollo?.onAutomationResult?.((ev) => {
      // Only out loud when you're at the Mac — otherwise the brief waits for your first "good morning"
      const present = ev.idleSeconds === undefined || ev.idleSeconds < 120;
      if (voiceSettings.ttsEnabled && voiceSettings.autoSpeakReplies && present && !conversationCall.call) {
        void voice.speak(ev.output, { maxChars: 1500 });
        if (ev.isBrief) void window.hollo?.markBriefSpoken?.();
        if (ev.isEvening) void window.hollo?.markEveningSpoken?.();
      }
    });
    // Background checks (a new task for you, an event about to start) show under the orb too
    const unsubNotice = window.hollo?.onNotice?.((n) => {
      setVoiceNotice(`${n.title}${n.body ? ` — ${n.body.split('\n')[0]}` : ''}`);
      window.setTimeout(() => setVoiceNotice(null), 12000);
      // A helper's report or a reminder: Hollo says it out loud too, when you're here to hear it
      if ((n.kind === 'helper' || n.kind === 'reminder' || n.kind === 'timer') && voiceSettings.ttsEnabled && voiceSettings.autoSpeakReplies && !document.hidden && !conversationCall.call) {
        void voice.speak(n.body, { maxChars: 400 });
      }
    });
    return () => {
      unsub?.();
      unsubNotice?.();
    };
  }, [isWidgetMode, voice, voiceSettings.ttsEnabled, voiceSettings.autoSpeakReplies, conversationCall.call]);

  // Greet once per launch, in the language of the last conversation
  const greetedRef = React.useRef(false);
  useEffect(() => {
    if (greetedRef.current || !state || isWidgetMode) return;
    greetedRef.current = true;
    if (!state.persona?.greetOnLaunch || !state.voice.ttsEnabled) return;
    // No cleanup: `state` updates constantly and must not cancel the one-time greeting.
    // On the iPhone sound stays blocked until you touch the screen — then your first tap greets you.
    window.setTimeout(async () => {
      if (activeRequestRef.current || voice.isListeningNow() || voice.isSpeakingNow() || document.hidden) return;
      const kind = timeOfDayGreeting();
      const lang = lastUserLang();
      // Not ready, or greeted in the last 30 minutes: stay quiet rather than repeat a stock line
      if (await voice.playSignature(kind, lang, { fetchTimeoutMs: 1800 })) {
        lastGreetRef.current = { kind, at: Date.now() };
      }
    }, 600);
  }, [state, isWidgetMode, voice, lastUserLang]);

  useEffect(() => {
    sendPromptRef.current = handleSendPrompt;
  }, [handleSendPrompt]);

  const handleToggleTts = useCallback(async () => {
    if (!state) return;
    const next = !state.voice.ttsEnabled;
    if (!next) voice.stopSpeaking();
    await window.hollo?.updateVoice({ ttsEnabled: next });
  }, [state, voice]);

  if (loading) {
    // Boot splash (#orion-boot) covers the screen while initial state loads; avoid flashing raw text underneath.
    return null;
  }

  if (!state) {
    // Still waiting for the Mac: the boot splash (index.html) stays up. Without a bridge at all, explain.
    if (window.hollo) return null;
    window.__orionBootDone?.();
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-6 text-center">
        <div className="text-lg font-semibold">Hollo Desktop Runtime Required</div>
        <p className="text-xs max-w-md" style={{ color: 'var(--text-secondary)' }}>
          Launch Hollo via <code className="font-mono">npm run dev</code> or <code className="font-mono">npm start</code> so the Electron main process, macOS menu bar widget, MCP bridge, and local model router are active.
        </p>
      </div>
    );
  }

  // The same list Needs you shows (sources that are on, picks still fresh), so the badge matches the page
  // Without the Inbox app there is nothing to count
  const needsCount = hiddenNavigation.includes('needs') ? 0 : pendingInbox(state).length + mailNeedsCount(state);
  // Each plugin screen wears its plugin's icon (the one you picked in Settings → Plugins, else its own)
  const pluginScreens = [
    ...allPluginScreens().map((x) => {
      const m = allPlugins().find((p) => p.nav?.some((n) => n.view === x.view));
      return m ? { ...x, icon: pluginIconDrawing(pluginIcon(state, m)) } : x;
    }),
    // Screens of plugins you added, while they are on
    ...userScreens.filter((p) => p.active && p.screenView).map((p) => ({
      view: p.screenView as NavView, label: p.screens?.[0] || p.name, description: p.description,
      icon: pluginIconDrawing(isPluginIcon(state.pluginIcons?.[p.id]) ? state.pluginIcons?.[p.id] : p.icon),
      // From the Gallery, added from a file someone shared, or built by you in Hollo
      origin: (catalogEntry(p.id) || state.pluginsFromGallery?.[p.id] ? 'gallery' : state.pluginsFromFile?.includes(p.id) ? 'file' : 'mine') as AppOrigin,
    })),
  ];
  const visibleScreens = pluginScreens.filter((x) => !hiddenNavigation.includes(x.view));
  // Same pins on the phone as on the computer: the phone's bar just has room for fewer (see barItems)
  const pinned = pinnedScreens(pluginScreens, state.appearance.pinnedTabs, hiddenNavigation, PIN_LIMIT);
  const runningMissions = state.missions.filter((m) => m.status === 'running').length;
  // What the orb shows, most urgent first: your turn, Hollo talking, Hollo working, resting
  const orbStatus: OrbStatus = voice.isListening
    ? 'listening'
    : voice.isSpeaking
    ? 'speaking'
    : isDelegating || runningMissions > 0
    ? 'delegating'
    : isThinking || Boolean(voice.interimTranscript)
    ? 'thinking'
    : withinSleepHours && !voice.isTranscribing && !conversationCall.call
    ? 'sleeping'
    : 'idle';

  const activeConv =
    state.conversations.find((c) => c.id === state.activeConversationId) || state.conversations[0];
  const lastActiveChat = activeConv?.id !== 'conv-briefings' && activeConv?.messages.some((message) => message.role === 'user')
    ? activeConv : undefined;
  const recentConversation = lastActiveChat ?? state.conversations.reduce<{ thread: typeof activeConv; at: number } | undefined>((latest, thread) => {
    const lastUser = [...thread.messages].reverse().find((message) => message.role === 'user');
    return lastUser && (!latest || lastUser.timestamp > latest.at) ? { thread, at: lastUser.timestamp } : latest;
  }, undefined)?.thread;

  const uiLang: UiLang = state.appearance?.uiLanguage === 'he' ? 'he' : 'en';

  // First run (or after an update that added setup): the onboarding flow, once.
  if (!isWidgetMode && (setupMode === 'force' || (setupMode === 'auto' && !(state as { setupCompletedAt?: number }).setupCompletedAt))) {
    return (
      <I18nProvider lang={uiLang}>
        <OnboardingView state={state} onDone={() => setSetupMode('done')} />
      </I18nProvider>
    );
  }

  if (isWidgetMode) {
    return (
      <I18nProvider lang={uiLang}>
        <AssistantNameContext.Provider value={assistantName}>
          <WidgetView
            state={state}
            orbStatus={orbStatus}
            audioLevel={voice.audioLevel}
            isListening={voice.isListening}
            isSpeaking={voice.isSpeaking}
            interimTranscript={voice.interimTranscript}
            spokenLine={voice.spokenLine}
            sttError={voiceNotice || voice.sttError}
            onToggleListen={handleOrbTap}
            onToggleTts={handleToggleTts}
            onStopSpeaking={voice.stopSpeaking}
            onSendPrompt={(t) => handleSendPrompt(t, { voiceMode: true })}
            streamingText={streaming?.text}
          />
        </AssistantNameContext.Provider>
      </I18nProvider>
    );
  }

  const picks = discovery.items.slice(0, 16);
  const pickIndex = picks.length ? ((featuredIndex % picks.length) + picks.length) % picks.length : 0;
  const openDiscover = (item?: DiscoverItem) => {
    setReadingUrl(item?.url);
    navigate('discover');
  };
  const discoveryCard = <DiscoverCarousel items={picks} index={pickIndex}
    loading={discovery.loading} failed={discovery.failed} onStep={(step) => setFeaturedIndex((index) => index + step)}
    onOpen={openDiscover} />;
  const discoveryList = <DiscoverList items={picks} loading={discovery.loading} failed={discovery.failed} onOpen={openDiscover} />;

  const ExtensionScreen = extensionScreen(activeView)?.Component;
  const userScreenId = activeView.startsWith('plugin:') ? activeView.slice(7) : '';
  const screens = (
    <>
          {activeView === 'dashboard' && (
            <DashboardView
              state={state}
              discovery={discoveryCard}
              discoveryList={discoveryList}
              connectors={connectors}
              onSendPrompt={(text, options) => handleSendPrompt(text, { ...options, fromHome: true })}
              onNavigate={navigate}
              onOpenConversation={openConversation}
              onOpenProfile={() => setActiveView('profile')}
            />
          )}
          {activeView === 'discover' && (
            <DiscoverView items={discovery.items} loading={discovery.loading} failed={discovery.failed} feedNote={discovery.feedNote}
              selected={readingUrl} onSelect={setReadingUrl} onRefresh={() => void discovery.refresh(true)}
              updatedAt={discovery.updatedAt} suggestion={discovery.suggestion}
              preferences={state.profile.discover} onPreference={async (action) => {
                if (!window.hollo) throw new Error('Hollo is disconnected');
                return window.hollo.updateDiscover(action);
              }}
              onManageInterests={() => navigate('profile')}
              onAsk={(item) => void handleSendPrompt(`Give me the key points and why this matters: ${item.title} — ${item.url}. Use the source if accessible and say if you cannot verify its contents.`, { fromHome: true }).catch((error) => setVoiceNotice(String(error)))} />
          )}
          {activeView === 'connections' && (
            <ConnectionsHub state={state} connectors={connectors} onRefreshConnectors={refreshConnectors} onNavigate={navigate} />
          )}
          {ExtensionScreen && <ExtensionScreen state={state} connectors={connectors} onRefreshConnectors={refreshConnectors} onNavigate={navigate} />}
          {userScreenId && <PluginScreenFrame key={`${userScreenId}-${screenNonce}`} id={userScreenId} night={state.appearance.mode === 'dark' || (state.appearance.mode !== 'light' && typeof document !== 'undefined' && document.documentElement.dataset.mode === 'dark')} />}
          {(activeView === 'needs' || activeView === 'chatfiles') && <InboxView state={state} onNavigate={navigate} initialTab={activeView === 'chatfiles' ? 'files' : undefined} onOpenChat={() => navigate('conversations')} />}
          {activeView === 'projects' && <ProjectsView state={state} onApproveInChat={async (task, projectJob) => {
            await sendRegularPrompt(task, continuing({ fromHome: true, projectJob }));
            navigate('home');
          }} />}
          {activeView === 'meetings' && <MeetingsView state={state} />}
          {(activeView === 'automations' || activeView === 'watches' || activeView === 'helpers') && <RunsOnItsOwnTabs view={activeView} onNavigate={navigate} hidden={hiddenNavigation} helpers={state.helpers} />}
          {activeView === 'automations' && <AutomationsView state={state} />}
          {(activeView === 'watches' || activeView === 'helpers') && <HelpersView state={state} />}
          {(activeView === 'plugins' || activeView === 'spaces') && (
            <AppsView state={state} phone={Boolean((window as unknown as { __ORION_REMOTE__?: boolean }).__ORION_REMOTE__)} screens={visibleScreens} pinned={pinned.map((x) => x.view)} needsCount={needsCount} onOpen={navigate}
              onPin={(next) => void window.hollo?.updateAppearance({ pinnedTabs: next })} />
          )}
          {activeView === 'calendar' && <CalendarView state={state} phone={isPhone} />}
          {activeView === 'usage' && <UsageView />}
          {activeView === 'computer' && <ComputerView />}
          {activeView === 'help' && (
            <HelpView state={state} connectors={connectors} phone={isPhone} onNavigate={navigate}
              onTry={(text) => void handleSendPrompt(text, { fromHome: true }).catch((error) => setVoiceNotice(String(error)))} />
          )}
          {(activeView === 'brain' || activeView === 'knowledge') && (
            <BrainHub
              state={state}
              initialTab={activeView === 'knowledge' ? 'notes' : undefined}
              onOpenBrainSettings={() => setActiveView('brain_settings')}
              onOpenProfile={() => setActiveView('profile')}
            />
          )}
          {(activeView === 'system' || activeView === 'router' || activeView === 'profile' || activeView === 'brain_settings' || activeView === 'messages_settings' || activeView.startsWith('settings:')) && (
            <SettingsView
              state={state}
              telemetry={telemetry}
              providerHealth={providerHealth}
              onTestVoice={(t) => void voice.speak(t)}
              onRefreshHealth={() => refreshHealth(true)}
              initialTab={activeView === 'router' ? 'routing' : activeView === 'profile' ? 'general' : activeView === 'brain_settings' ? 'brain' : activeView === 'messages_settings' ? 'private' : activeView.startsWith('settings:') ? (activeView.slice(9) as SettingsTab) : undefined}
              onNavigate={navigate}
            />
          )}
    </>
  );

  const panelView = activeView === 'home' ? null : activeView;
    // An explicit choice wins; 'auto'/'system' follow what applyAppearanceToDocument resolved
    const nightMode = state.appearance.mode === 'dark' ? true : state.appearance.mode === 'light' ? false
      : typeof document !== 'undefined' && document.documentElement.dataset.mode === 'dark';
    const chatConv = activeConv && activeConv.id !== 'conv-briefings' ? activeConv : undefined;
    return (
      <I18nProvider lang={uiLang}>
      <AssistantNameContext.Provider value={assistantName}>
        <div className={`cmp-app${isPhone ? ' cmp-app--phone' : ''}`} data-booting={!booted ? 'true' : undefined} data-panel={panelView ? 'open' : undefined}
          data-size={panelView && !isPhone && panelSize !== 'half' ? panelSize : undefined}
          data-resizing={panelView && !isPhone && (panelTransitioning || panelDragging) ? 'true' : undefined}
          data-night={nightMode ? 'true' : undefined}
          data-wx={weatherScene.sky || undefined}
          style={{ ...paletteStyle(state.appearance.canvas, nightMode), ...(weatherScene.sky ? skyVars(weatherScene.sky, nightMode) : {}) } as React.CSSProperties}>
          <WeatherSky sky={weatherScene.sky} night={nightMode} />
          <CompanionChat
            weather={weatherScene}
            state={state}
            sheetNames={panelTabs(hiddenNavigation, pinned).slice(0, 3).map((t) => translateText(t.label, uiLang)).join(' · ')}
            name={assistantName}
            conversation={chatConv}
            streamingText={streaming && (!chatConv || streaming.conversationId === chatConv.id) ? streaming.text : undefined}
            busy={isThinking || isDelegating || Boolean(chatConv && pendingConversationId === chatConv.id)}
            delegating={isDelegating}
            orbStatus={orbStatus}
            audioLevel={voice.audioLevel}
            isListening={voice.isListening}
            voiceActive={voice.isListening || voice.isSpeaking || voice.isTranscribing || Boolean(conversationCall.call)}
            interimTranscript={voice.interimTranscript}
            sttError={voice.sttError}
            notice={voiceNotice}
            sendError={homeSendError?.id === chatConv?.id ? homeSendError?.message : undefined}
            night={nightMode}
            panelOpen={Boolean(panelView)}
            folded={Boolean(panelView) && !isPhone && panelSize === 'full'}
            onUnfold={() => setPanelSize('half')}
            onSend={(text, images, files) => handleSendPrompt(text, { ...(chatConv ? { conversationId: chatConv.id } : { fromHome: true }), images, files })}
            onCancel={() => cancelReplyRef.current()}
            onToggleListen={handleOrbTap}
            onNewChat={() => void window.hollo?.createConversation()}
            onToggleNight={() => void window.hollo?.updateAppearance({ mode: nightMode ? 'light' : 'dark' })}
            onEverything={() => navigate('dashboard')}
            onSuggestionSettings={() => navigate('settings:suggestions')}
            onOpenModels={() => navigate('settings:models')}
          />
          {panelView && (
            <CompanionPanel view={panelView} phone={isPhone} hostPlatform={state.hostPlatform} hidden={hiddenNavigation} needsCount={needsCount} pinned={pinned}
              barItems={barItems(state.appearance.tabBar, isPhone)}
              size={panelSize} onSize={setPanelSize} onDraggingChange={setPanelDragging}
              onNavigate={navigate} onClose={() => { if (panelSize === 'full') setPanelSize('half'); navigate('home'); }}>
              {panelView === 'conversations'
                ? <ChatsScreen state={state} phone={isPhone}
                    onNewChat={() => { void window.hollo?.createConversation(); if (isPhone) navigate('home'); }}
                    onContinue={(threadId) => {
                      void window.hollo?.chatsContinue?.(threadId).then(() => showThread()).catch((error: unknown) => setVoiceNotice(error instanceof Error ? error.message : 'Could not open this chat.'));
                      if (isPhone) navigate('home');
                    }}
                    onJump={(convId, id) => {
                      const go = () => window.dispatchEvent(new CustomEvent('orion:jump', { detail: id }));
                      if (convId !== chatConv?.id) void openConversation(convId).then(() => window.setTimeout(go, 60)); else go();
                      if (isPhone) navigate('home');
                    }} />
                : screens}
            </CompanionPanel>
          )}
          {!isWidgetMode && <MeetingRecordingBar onOpen={() => navigate('meetings')} />}
          {conversationCall.call && !conversationCall.trackerOpen && (
            <VoiceCallDialog assistant={assistantName} call={conversationCall}
              level={voice.audioLevel} interim={voice.interimTranscript}
              micError={voice.sttError} modelMode={state.modelRoutingMode} />
          )}
          {conversationCall.trackerOpen && (
            <EnglishTracker tracker={state.englishTracker ?? { sessions: [], notes: '' }} saving={conversationCall.reviewing}
              error={conversationCall.error} onRetry={conversationCall.finishPractice} onClose={conversationCall.closeTracker} />
          )}
        </div>
      </AssistantNameContext.Provider>
      </I18nProvider>
  );
};

export default App;
