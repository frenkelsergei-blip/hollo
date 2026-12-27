// Must run before anything reads the data folder
import { openToPhone } from './engine/phoneExtensions';
import { connectedProviders, flushUsageLog, initUsageLog, usageCsvAll, usageReport } from './engine/usageLog';
import { holloNotification, initNotifications } from './notify';
import './appPaths';
// After going back to an earlier version: its settings are put back before anything reads them
import './updateRestore';
import { checkForUpdates, downloadUpdate, getUpdateStatus, installUpdate, markLaunchHealthy, openBackupsFolder, rollback, setUpdatePrefs, startUpdater } from './appUpdater';
import fs from 'fs';
import { pathToFileURL } from 'url';
import { APP_HOME, isMac, isWindows } from './platform';
import { checkAppFile, GALLERY_REFRESH_MS, GALLERY_URL, parseRegistry, verifyRegistry, type GalleryRegistry } from './engine/gallery';
import { execFile, execFileSync } from 'child_process';
import os from 'os';
import { BUILTIN_PLUGINS, pluginDiscoverTopics, pluginStatuses, pluginSuggests } from './engine/plugins';
import { chatFilesContextBlock, itemsForAsk, parseChatFilesAsk, pending as pendingChatFiles, readConfig, shouldScan, summaryText } from './engine/chatFiles';
import { autoSavedSince, chatFilesConfig, chatFilesFolder, chatFilesState, scanChatFiles, tidyChatFiles } from './private/chatFilesRunner';
import { INBOX_PLUGIN_ID, INBOX_PRIVATE_CONNECTORS, inboxMayRead, inboxRefusalForPrompt, migrateChatFilesPlugin } from './engine/inboxAccess';
import { allPlugins, installUserPlugin, loadUserPlugins, LOCAL_PLUGINS_DIR, onPluginDataChanged, onPluginInstalled, PLUGIN_DATA_DIR, reloadUserPlugins, runPluginRecords } from './connectors/localPlugins';
import { pluginRecordsFile } from './engine/pluginRecordsStore';
import { spaceScreenHtml } from './engine/spaceScreen';
import { PLUGIN_CATALOG, RETIRED_TOPIC_PACKS } from './engine/pluginCatalog';
import { isPluginIcon } from './engine/pluginIcons';
import { pluginStorageFile, pluginStorageOp } from './engine/pluginStorage';
import { deleteLibraryFile, listCharacterLibrary, saveUserCharacter, saveWardrobeItem } from './engine/characters';
import { cleanCharacter, cleanWardrobeItem, designSystem, parseModelJson, type PartsCatalog } from './engine/characterData';
import { isPast } from './engine/relevance';
import { writeTtsSamples } from './voice/ttsSamples';
import { chatOpenUrl } from './engine/replyRules';
import { nativePostUrl } from './engine/inboxFormat';
import path from 'path';
import {
  app,
  BrowserWindow,
  clipboard,
  nativeTheme,
  dialog,
  globalShortcut,
  powerMonitor,
  shell,
  systemPreferences,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  session,
  Tray,
  desktopCapturer,
} from 'electron';
import {
  addActionItems, addMeetingAudio, allowFile, beginMeeting, currentSettings as meetingSettingsNow, deleteMeeting, finishMeeting, getMeeting,
  listMeetings, pendingFiles as meetingPendingFiles, readRecording, renameMeeting, setMeetingsCommandSink, setMeetingsFilesListener,
  setMeetingsListener, skipFile as skipMeetingFile, startMeetingWatchers, stopMeetingWatchers, summarizeMeeting, updateMeetingSettings,
} from './engine/meetings';
import { AUDIO_EXTENSIONS } from './engine/meetingNotes';
import { getStore, onKeysUnlocked } from './store';
import {
  AutomationSettings,
  ChatMessage,
  CustomConnectorDefinition,
  McpServerConfig,
  MemoryItem,
  ModelRoutingMode,
  HomeLayout,
  InboxItem,
  UserProfile,
  AppearanceSettings,
  BrainSettings,
  PrivacySettings,
  HolloAppState,
  HolloTheme,
  PendingAction,
  ProjectJobRequest,
  PersonaSettings,
  SignatureKind,
  SpeechLang,
  TtsProviderId,
  ProviderCredentials,
  ProviderId,
  ReasoningEffort,
  RoutingPolicy,
  RoutingRule,
  ThemeAccentConfig,
  VoiceSettings,
  Watch,
} from './types';
import { tagTopics } from './engine/topics';
import { continueThread, leaveThread, restoreNoise, setThreadDone, startChatThreads, tendChatThreads, toggleThreadItem } from './engine/chatThreadsRunner';
import { threadContextBlock } from './engine/chatThreads';
import { getAllProviderHealth, getRoutingProviderHealth, planRoute, planWebSearch, quickComplete, routeAndExecute } from './engine/modelRouter';
import { extractManifest, PLUGIN_WIZARD_SYSTEM, pluginWizardUser } from './engine/pluginWizard';
import { parseUserPlugin, pluginConnectorId, pluginScreenView } from './engine/userPluginManifest';
import { isLocalProvider, isModelRoutingMode, modelModeReply, parseModelModeCommand } from './engine/modelMode';
import { answerAboutImages, cleanImages, type ChatImageInput } from './engine/vision';
import { cleanFiles, filesContext, readFiles, type ReadFile } from './engine/attachments';
import { scanPromptPrivacy } from './engine/privacyGuard';
import { buildExecEnv, startLmStudioServer } from './engine/providers';
import { CodingTool, matchProject, parseCodingIntent, projectRunOptions, TOOL_LABEL } from './engine/codingAgents';
import { availableTools, defaultTool, listLocalProjects, markInterruptedJobs, onJobFinished, setCodingJobsListener, startJob, stopAllJobs } from './engine/codingJobs';
import { GuideSection, HELP_FEATURES, helpSystem, helpUser, HelpTurn, parseHelpAnswer, pickSections, splitGuide, statusBlock } from './engine/helpCenter';
import { copyServer, ensureWorkshop, readWorkshopResults, workshopTask } from './engine/pluginWorkshop';
import { syncTelegramChat } from './engine/telegramChat';
import { syncWhatsappLine } from './engine/whatsappLine';
import { syncWhatsappSelf } from './engine/whatsappSelf';
import { deepResearch, deepResearchAvailable, wantsDeepResearch } from './engine/deepResearch';
import {
  executeConnectorAction,
  listConnectorSummaries,
} from './connectors/registry';
import { collectSystemTelemetry } from './connectors/builtin/macSystem';
import { mcpBridge } from './connectors/builtin/mcpBridge';
import { classifyTask } from './engine/taskClassifier';
import { assistantNameOf, detectSpeechLang, pickSignaturePhrase, userLabel } from './engine/persona';
import { repairMixedScript } from './engine/speechText';
import { isUntrustedSource } from './engine/permissions';
import { isMorningBriefRule, runAutomationRule, startScheduler, stopScheduler } from './engine/scheduler';
import { continueWithTools, needsToolFollowup } from './engine/toolLoop';
import { briefDue, getTodayBrief, markBriefSpoken, startMorningBrief, stopMorningBrief } from './engine/morning';
import { getEveningSummary, markEveningSpoken, startEveningSummary, stopEveningSummary } from './engine/eveningRunner';
import { isEveningSummaryRequest } from './engine/evening';
import { mailAction, scanMailInbox, startMailInbox, stopMailInbox } from './engine/mailInbox';
import { dndOffText, dndOnText, heldSummary, parseDndIntent, untilText } from './engine/dnd';
import { endDnd, holdItem, isDndOn, startDnd, startDndWatch, stopDndWatch } from './engine/dndRunner';
import { extensionForConnector, extensions, firstSeenOff, installExtensionBundle, localExtensionOfPlugin, packExtensionFolder, localExtensions, localRendererBundles } from './extensions';
import { clearWidgetCache, getWidgetData } from './engine/widgetData';
import { discoverPreferencePatch, discoverTopics } from './engine/discoverTopics';
import { invalidateRecommendations, startRecommendationRefresher, userWritesHebrew } from './engine/recommendations';
import { getMacInfo } from './engine/macInfo';
import { buildBrainGraph, generatePortrait, importKnowledge, readWikiPage, learnFromMessage, NewFact, saveFacts, scanProjects, scheduleMarkdownSync, startBrainGardener, tendBrain, withProjectPagesMirrored, writeMarkdown } from './engine/brain';
import { transcribeSpeech } from './voice/stt';
import { registerEnglishPracticeIpc, registerMeetingsIpc } from './ipc/builtinAppsIpc';
import { installLocalWhisper, localWhisperStatus, restartLocalWhisper, startLocalWhisper, stopLocalWhisper } from './voice/localWhisper';
import { applyPrivacyPatch, applyProfilePatch, setProfileChangeHook, setSkillsBroadcaster, setPrivateChatMode, updateMessagePreferences, answerChatTracking, answerTeamTracking } from './engine/skills';
import { parseChatTrackingIntent } from './engine/chatTrackingIntent';
import { everyText, listText, parseWatchIntent } from './engine/watches';
import { createWatch, startWatches, stopWatches } from './engine/watchRunner';
import { cancelReminder, createReminder, startReminders, stopReminders } from './engine/reminderRunner';
import { calendarRequest, runCapability } from './engine/pluginCapabilities';
import { netFetcher, pluginImage } from './engine/pluginImages';
import { logBetween } from './engine/actionLog';
import { setMemoryHooks } from './connectors/builtin/memory';
import { FILE_TEXT_FOR_MODEL } from './connectors/builtin/files';
import { bigFiles, careReport, carePlatform, installedApps, macAppPathOk } from './engine/computerCare';
import { checkUserFile } from './engine/fileSearch';
import { asksForAction, asksToRemember, claimsActionDone, claimsMemorySaved, claimsReadDone, forceToolNudge, memoryNotSavedText, notDoneText, notReadText, rememberFact, unbackedClaim } from './engine/claims';
import { fileContextBlock, mentionsLocalFile, parseFileReadIntent, pickFoundPath } from './engine/fileIntent';
import { claimsReminderSet, fixDoubleOffset, parseReminderIntent, setText as reminderSetText } from './engine/reminders';
import { addressedHelper, helperBadge, helpersListText, parseCodeTask, parseHelperIntent, privateReportLine } from './engine/helpers';
import { askHelper, createHelper, giveCodeTask, setHelpersChanged, startHelperCodeReports } from './engine/helperRunner';
import { notifyOwner } from './engine/telegramChat';
import { deliver, setDelivery } from './engine/deliver';
import { sourceMetaFor } from './engine/inboxSources';
import { addedEvent, likelySameEvent, localStamp, offerEvent, offerNotes, type OfferAction, parseStamp, remindAtForEvent, suggestRemindAt } from './engine/inboxOffer';
import { followYouTubeChannel, unfollowSource, type FeedItem } from './connectors/builtin/feeds';
import { parseUnfollowIntent, type FollowPlatform } from './engine/unfollowIntent';
import { automationTimeText, parseAutomationCadence } from './engine/automationSchedule';
import { applyAutomationSettings } from './engine/automationSettings';
import { parseYouTubeTrackingIntent } from './engine/youtubeTrackingIntent';
import { parseXProfile, parseXTrackingIntent } from './engine/xTrackingIntent';
import { parseTeamTrackingIntent } from './engine/teamIntent';
import { musicReply, parseMacMusicIntent, parseMusicAnswer } from './engine/musicIntent';
import { chatRepliedSince, isPrivateQuery, privateContextFor, scanPrivateInbox, startPrivateInbox, stopPrivateInbox } from './private/inbox';
import { telegramSendCode, telegramSignIn, telegramSignOut } from './private/telegram';
import { addPackages, isParcelQuestion, parcelContextFor, refreshPackages, removePackage, startPackageTracker, stopPackageTracker } from './engine/packages';
import { enableTailscaleHttps, forgetPairedDevices, getRemoteStatus, remoteBroadcast, startRemoteServer, stopRemoteServer } from './remote/server';
import crypto from 'crypto';
import { connectAzureSpeechViaCli, synthesizeSpeech, synthMacVoice, testTtsProvider, warmUpTts } from './voice/tts';
import { downloadLocalModel, localModelStatus, removeLocalModel, type LocalModelId } from './voice/localModels';
import { warmUpKokoro } from './voice/kokoro';
import { keepsAnyLoaded, releaseLoaded } from './engine/lmStudioResident';
import { feedWakeAudio, resetWakeWord, startWakeWord, stopWakeWord, wakePhrases } from './voice/wakeWord';
import { addEvent, appCalendarList, calendarView, deleteEvent, removeAppCalendar, setAppCalendar, setCalendarBroadcaster, updateCalendarSettings, updateEvent } from './calendarHub';
import { cleanCapabilities, featureMode, migrateHiddenNavigation, type CapabilitySettings } from './engine/capabilities';
import { recordCardLabel } from './engine/cardLabels';
import { addPluginSuggestion, applyCommand, allKinds, cleanKindSpecs, cleanPluginSuggestion, cleanPrefs, cleanStats, judge, parseSuggestionCommand, suggestionGroups } from './engine/suggestions';
import {
  buildAgentToolInstructions,
  describeAction,
  extractAndStripActions,
  actionPermission,
  needsConfirmation,
  prepareActions,
  resetRecipientLookups,
  runParsedActions,
  type ExecutedActionRecord,
  type ParsedOrionAction,
} from './engine/actionExecutor';
/** Plugin screens' own settings (hollo.storage) */

let mainWindow: BrowserWindow | null = null;
let widgetWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

// `npm run dev` passes --dev-url (works in every shell); the environment variable is the older way
const DEV_URL = process.argv.find((a) => a.startsWith('--dev-url='))?.slice('--dev-url='.length) || process.env.ELECTRON_START_URL;

/** Tool output as compact text for the model (long values cut so one tool can't fill the prompt). */
function toolDataForModel(data: unknown, max: number): string {
  let text: string;
  if (typeof data === 'string') text = data;
  else {
    try {
      text = JSON.stringify(data, (_k, v) => (typeof v === 'string' && v.length > 600 ? `${v.slice(0, 600)}…` : v));
    } catch {
      text = String(data);
    }
  }
  return text.length > max ? `${text.slice(0, max)}… (cut)` : text;
}

/** Until when speech must stay on this computer (a reply about private messages is being written or read). */
let privateSpeechUntil = 0;

/** Replies the user interrupted (voice call): no more streaming, and the answer isn't saved. */
const cancelledRequests = new Set<string>();

/** App icons live in <repo>/resources (made from the Hollo mark "Threshold": a doorway holding a star). */
function resourcePath(name: string): string {
  return path.join(app.getAppPath(), 'resources', name);
}

/** Menu-bar icon: a black "Template" image, so macOS tints it for light and dark menu bars (@2x/@3x load automatically). */
function createOrionTrayIcon(): Electron.NativeImage {
  if (!isMac) {
    // Windows/Linux trays are not tinted for the taskbar: the full-colour icon, at tray size
    return nativeImage.createFromPath(resourcePath('icon.png')).resize({ width: 16, height: 16 });
  }
  const img = nativeImage.createFromPath(resourcePath('trayTemplate.png'));
  img.setTemplateImage(true);
  return img;
}

function getWindowUrl(mode: 'main' | 'widget'): string {
  const query = mode === 'widget' ? '?mode=widget' : '';
  if (DEV_URL) {
    return `${DEV_URL}${query}`;
  }
  const indexPath = path.join(__dirname, '..', 'dist', 'index.html');
  // pathToFileURL: a Windows path (C:\\…) is not a valid URL as it is
  return `${pathToFileURL(indexPath).href}${query}`;
}

function broadcast(channel: string, payload: unknown): void {
  for (const win of [mainWindow, widgetWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
  remoteBroadcast(channel, payload);
}

/** What the user should see of a partially streamed reply. */
function visibleStreamText(raw: string): string {
  let t = raw.replace(/\[\[ORION_ACTION:[\s\S]*?\]\]/g, '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const openAction = t.indexOf('[[');
  if (openAction >= 0) t = t.slice(0, openAction);
  const openThink = t.toLowerCase().indexOf('<think>');
  if (openThink >= 0) t = t.slice(0, openThink);
  // gpt-oss tool calls in its own form (<|channel|>…): they become actions once the reply is done
  const openHarmony = t.indexOf('<|');
  if (openHarmony >= 0) t = t.slice(0, openHarmony);
  return repairMixedScript(t.replace(/\n{3,}/g, '\n\n').trimStart());
}

/** The one notice when do not disturb ends: what was held, grouped (nothing held: nothing to say) */
function announceHeld(held: import('./engine/dnd').HeldItem[]): void {
  if (!held.length) return;
  const he = userWritesHebrew();
  const sum = heldSummary(held, he);
  deliver({ kind: 'brief', title: sum.title, from: assistantNameOf(getStore().getState()), body: sum.body, telegram: null, open: 'home', notice: { ruleId: 'dnd', name: sum.title, output: `${sum.title}. ${sum.body.replace(/\n/g, '. ')}`, isBrief: false } });
}

/**
 * The Gallery's list (engine/gallery.ts): fetched at most once an hour, kept in <app home>/gallery so
 * the Gallery still shows offline, and used only when its signature matches. An app the Gallery took
 * out (blocked) is turned off here, once, with a notification that says why.
 */
let galleryCache: { registry: GalleryRegistry; fetchedAt: number } | null = null;
async function loadGallery(force: boolean): Promise<{ registry?: GalleryRegistry; fetchedAt?: number; error?: string }> {
  const dir = path.join(APP_HOME, 'gallery');
  const read = (bytes: Buffer, sig: string): GalleryRegistry | { error: string } => {
    if (!verifyRegistry(bytes, sig)) return { error: 'The Gallery list is not signed by the Gallery, so Hollo did not use it.' };
    try {
      return parseRegistry(JSON.parse(bytes.toString('utf-8')));
    } catch {
      return { error: 'The Gallery list is not readable.' };
    }
  };
  if (!galleryCache) {
    try {
      const bytes = fs.readFileSync(path.join(dir, 'registry.json'));
      const reg = read(bytes, fs.readFileSync(path.join(dir, 'registry.sig'), 'utf-8'));
      if (!('error' in reg)) galleryCache = { registry: reg, fetchedAt: fs.statSync(path.join(dir, 'registry.json')).mtimeMs };
    } catch {
      // nothing kept yet
    }
  }
  if (galleryCache && !force && Date.now() - galleryCache.fetchedAt < GALLERY_REFRESH_MS) return galleryCache;
  try {
    const get = async (name: string) => {
      const r = await fetch(new URL(name, GALLERY_URL).toString(), { signal: AbortSignal.timeout(15000), cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      return Buffer.from(await r.arrayBuffer());
    };
    const [bytes, sig] = await Promise.all([get('registry.json'), get('registry.sig')]);
    const reg = read(bytes, sig.toString('utf-8'));
    if ('error' in reg) return { ...(galleryCache || {}), error: reg.error };
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'registry.json'), bytes);
    fs.writeFileSync(path.join(dir, 'registry.sig'), sig);
    galleryCache = { registry: reg, fetchedAt: Date.now() };
    turnOffBlockedGalleryApps(reg);
    return galleryCache;
  } catch {
    return { ...(galleryCache || {}), error: 'Could not reach the Gallery. Showing what was there last time.' };
  }
}
function turnOffBlockedGalleryApps(reg: GalleryRegistry): void {
  const st = getStore().getState();
  const hit = reg.blocked.filter((b) => st.pluginsFromGallery?.[b.id] && st.plugins?.[b.id] !== false && !(st.galleryBlockedSeen || []).includes(b.id));
  if (!hit.length) return;
  getStore().updateState((d) => {
    for (const b of hit) d.plugins = { ...(d.plugins || {}), [b.id]: false };
    d.galleryBlockedSeen = [...new Set([...(d.galleryBlockedSeen || []), ...hit.map((b) => b.id)])];
  });
  broadcastState();
  for (const b of hit) holloNotification({ title: 'An app was turned off', body: `“${b.id}” was taken out of the Gallery${b.reason ? `: ${b.reason}` : ''}. It is off; you can remove it in Apps.`, onClick: () => openMainWindow('plugins') });
}

function broadcastState(): void {
  broadcast('orion:stateChanged', getStore().getState());
  scheduleTopics();
}

// Name the topics of the newest questions a few seconds after things settle (see engine/topics.ts)
let topicTimer: NodeJS.Timeout | null = null;
function scheduleTopics(): void {
  if (topicTimer) clearTimeout(topicTimer);
  topicTimer = setTimeout(() => {
    topicTimer = null;
    const id = getStore().getState().activeConversationId;
    if (!id) return;
    // only when the talk has paused: never compete with an answer for the local model
    const conv = getStore().getState().conversations.find((c) => c.id === id);
    if (!conv || conv.messages.at(-1)?.role !== 'assistant' || Date.now() - (conv.updatedAt || 0) < 20_000) {
      if (conv) topicTimer = setTimeout(scheduleTopics, 15_000);
      return;
    }
    void tagTopics(() => getStore().getState(), (convId, msgId, topic) => {
      getStore().updateState((d) => {
        const m = d.conversations.find((c) => c.id === convId)?.messages.find((x) => x.id === msgId);
        if (m) m.topic = topic;
      });
      broadcast('orion:stateChanged', getStore().getState());
    }, id)
      .catch((err) => console.warn('[topics]', err instanceof Error ? err.message : err))
      // with the topics named, gather the questions into Chats' stories (and tidy noise)
      .then(() => tendChatThreads(broadcastState));
  }, 4000);
}

function changeModelRoutingMode(mode: ModelRoutingMode, publish = true): ModelRoutingMode {
  const store = getStore();
  if (store.getState().modelRoutingMode !== mode) {
    store.updateState((draft) => { draft.modelRoutingMode = mode; });
    if (publish) broadcastState();
  }
  return mode;
}
setSkillsBroadcaster(() => broadcastState());
setCalendarBroadcaster(() => broadcastState());
// Profile edits (from Settings or chat) show up in the brain's About me page right away
setProfileChangeHook(() => scheduleMarkdownSync());

/** The Studio paper (or its night version) so the window never flashes dark/light before the boot splash */
function bootBackground(): string {
  let mode = 'light';
  try {
    const m = getStore().getState().appearance?.mode;
    const h = new Date().getHours();
    mode =
      m === 'dark' || m === 'light'
        ? m
        : m === 'auto'
          ? h >= 7 && h < 19 ? 'light' : 'dark'
          : m === 'system'
            ? nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
            : 'dark';
  } catch {
    /* store not ready: paper */
  }
  return mode === 'dark' ? '#211e1a' : '#f8f5ee';
}

/**
 * Tool results that are private: your mail, messages, files, notes, contacts and meeting notes. The
 * answer written from them uses local models only, and the conversation stays private after it, so
 * the next turn doesn't carry them to a cloud model in its history.
 */
const PRIVATE_TOOL_ACTIONS = new Set([
  'mac_system.read_mail', 'microsoft365.read_mail', 'google_workspace.search_gmail',
  'mac_system.read_file', 'files.read', 'mac_system.clipboard_read',
  'mac_system.search_notes', 'mac_system.find_contact',
  'meetings.recent_meetings', 'meetings.search_meetings',
  'telegram.get_updates',
]);
const PRIVATE_CONNECTORS = new Set<string>(INBOX_PRIVATE_CONNECTORS);
function isPrivateRead(r: { connectorId: string; action: string; status?: string }): boolean {
  return r.status !== 'error' && (PRIVATE_CONNECTORS.has(r.connectorId) || PRIVATE_TOOL_ACTIONS.has(`${r.connectorId}.${r.action}`));
}

function createMainWindow(): BrowserWindow {
  const work = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(1180, Math.min(1580, work.width - 48));
  const height = Math.max(760, Math.min(980, work.height - 48));
  const win = new BrowserWindow({
    width,
    height,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    // macOS: traffic lights inside the window; Windows/Linux: the native buttons drawn over the top-right corner
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 18, y: 18 } } : { titleBarOverlay: { color: '#00000000', symbolColor: '#9a8f86', height: 32 } }),
    backgroundColor: bootBackground(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.loadURL(getWindowUrl('main'));
  win.once('ready-to-show', () => win.show());
  // A start that gets this far (and stays up a little) is not a failed start after an update
  win.webContents.once('did-finish-load', () => markLaunchHealthy());

  win.on('close', (e) => {
    // Closing the window keeps the app (and the phone link) running in the menu bar / tray; Quit is in its menu
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  return win;
}

function positionWidgetWindow(win: BrowserWindow): void {
  const display = screen.getPrimaryDisplay();
  const { width: workW, x: workX, y: workY } = display.workArea;
  const winW = win.getBounds().width || 396;
  const x = workX + workW - winW - 18;
  const y = workY + 12;
  win.setPosition(x, y, false);
}

function createWidgetWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 396,
    height: 640,
    minWidth: 340,
    minHeight: 480,
    show: false,
    frame: false,
    transparent: true,
    resizable: true,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: true,
    vibrancy: 'hud',
    visualEffectState: 'active',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  positionWidgetWindow(win);
  win.loadURL(getWindowUrl('widget'));

  win.on('closed', () => {
    widgetWindow = null;
  });

  return win;
}

function toggleWidget(): void {
  if (!widgetWindow || widgetWindow.isDestroyed()) {
    widgetWindow = createWidgetWindow();
    widgetWindow.once('ready-to-show', () => {
      positionWidgetWindow(widgetWindow!);
      widgetWindow!.show();
      widgetWindow!.focus();
    });
    return;
  }
  if (widgetWindow.isVisible()) {
    widgetWindow.hide();
  } else {
    positionWidgetWindow(widgetWindow);
    widgetWindow.show();
    widgetWindow.focus();
  }
}

function openMainWindow(navigateTo?: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (navigateTo) {
    mainWindow.webContents.send('orion:navigate', navigateTo);
  }
}

function setupTray(): void {
  const icon = createOrionTrayIcon();
  tray = new Tray(icon);
  tray.setToolTip(`Hollo — Your Personal AI (${isMac ? 'Cmd' : 'Ctrl'}+Shift+Space)`);

  tray.on('click', () => {
    toggleWidget();
  });

  tray.on('right-click', () => {
    const contextMenu = Menu.buildFromTemplate([
      { label: 'Toggle Hollo Floating Widget', accelerator: 'CommandOrControl+Shift+Space', click: () => toggleWidget() },
      { label: 'Open Hollo Dashboard', click: () => openMainWindow('home') },
      { type: 'separator' },
      { label: 'Connections', click: () => openMainWindow('connections') },
      { label: 'Settings', click: () => openMainWindow('system') },
      { type: 'separator' },
      {
        label: 'Quit Hollo',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray?.popUpContextMenu(contextMenu);
  });
}

/** An app that has a card on Today gets it when you add the app */
function addAppCard(d: HolloAppState, id: string): void {
  const type = id === 'needs-you' ? 'inbox' : id === 'sports' ? 'sports' : null;
  if (!type || !d.home?.widgets || d.home.widgets.some((w) => w.type === type)) return;
  const below = Math.max(0, ...d.home.widgets.map((w) => (w.grid ? w.grid.y + w.grid.h : 0)));
  d.home.widgets.push({ id: `w-${type}`, type, size: 'm', grid: { x: 0, y: below, w: 6, h: 6 } });
}

/** Every IPC handler, so the phone (remote server) can call the same code as the window. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ipcHandlers = new Map<string, (event: any, ...args: any[]) => unknown>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function handleIpc(channel: string, fn: (event: any, ...args: any[]) => unknown): void {
  ipcHandlers.set(channel, fn);
  ipcMain.handle(channel, fn);
}

// ---------- Remote (phone) access ----------

function ensureRemoteSecrets(): void {
  if (getStore().hasLockedSecrets()) return;
  const c = getStore().getState().credentials;
  if (c.remotePinSecret && c.remoteSecret) return;
  getStore().updateState((d) => {
    if (!d.credentials.remotePinSecret) d.credentials.remotePinSecret = String(crypto.randomInt(100000, 1000000));
    if (!d.credentials.remoteSecret) d.credentials.remoteSecret = crypto.randomBytes(32).toString('hex');
  });
}

const LAUNCH_AGENT = path.join(app.getPath('home'), 'Library', 'LaunchAgents', 'com.orion.personal-assistant.plist');

/** Start Hollo at login. A packaged app uses the system login item; a dev checkout gets a LaunchAgent. */
function applyOpenAtLogin(on: boolean): void {
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: on });
      return;
    }
    if (!isMac) {
      // Windows keeps a Run entry: for a dev checkout it starts Electron with this folder
      app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: [app.getAppPath()] });
      return;
    }
    if (!on) {
      if (fs.existsSync(LAUNCH_AGENT)) fs.unlinkSync(LAUNCH_AGENT);
      return;
    }
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.orion.personal-assistant</string>
  <key>ProgramArguments</key><array><string>${esc(process.execPath)}</string><string>${esc(app.getAppPath())}</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
`;
    if (!fs.existsSync(LAUNCH_AGENT) || fs.readFileSync(LAUNCH_AGENT, 'utf8') !== plist) {
      fs.mkdirSync(path.dirname(LAUNCH_AGENT), { recursive: true });
      fs.writeFileSync(LAUNCH_AGENT, plist);
    }
  } catch (err) {
    console.error('[Hollo] open at login', err);
  }
}

async function applyRemoteSettings(): Promise<void> {
  const remote = getStore().getState().remote;
  applyOpenAtLogin(Boolean(remote?.openAtLogin));
  if (!remote?.enabled) {
    stopRemoteServer();
    return;
  }
  // Never start the phone server with temporary secrets while saved keys are still waiting on Keychain:
  // doing so rejects already-paired phones and kicks them back to /pair. onKeysUnlocked calls us again.
  if (getStore().hasLockedSecrets()) return;
  ensureRemoteSecrets();
  await startRemoteServer(
    {
      handlers: ipcHandlers,
      distDir: path.join(__dirname, '..', 'dist'),
      preloadPath: path.join(__dirname, 'preload.js'),
      getPinSecret: () => getStore().getState().credentials.remotePinSecret || '',
      getSigningKey: () => getStore().getState().credentials.remoteSecret || '',
      rotatePin: () => undefined,
    },
    remote.port || 4321
  );
}

async function remoteStatusNow() {
  const s = getStore().getState();
  return getRemoteStatus(Boolean(s.remote?.enabled), s.remote?.port || 4321, s.credentials.remotePinSecret || '');
}

/**
 * Where "Add to calendar" puts an event: an extension's calendar, else Google Calendar when it is
 * connected. Null when there is none (the button is hidden then).
 */
function calendarTarget(): { name: string; add: (ev: { title: string; date?: string; time?: string; allDay?: boolean; note?: string; chat?: string }) => Promise<{ ok: boolean; summary: string; who?: string; ownerUnknown?: boolean }> } | null {
  const state = getStore().getState();
  const ext = extensions().find((x) => x.addCalendarEvent && x.connectors?.some((c) => state.connectorEnabled[c.id]));
  if (ext) return { name: ext.plugins?.[0]?.name || ext.connectors?.find((c) => state.connectorEnabled[c.id])?.name || 'your calendar', add: ext.addCalendarEvent! };
  if (state.connectorEnabled.google_workspace) {
    return {
      name: 'Google Calendar',
      add: (ev) => {
        const day = ev.date || new Date().toISOString().slice(0, 10);
        const start = new Date(`${day}T${ev.time || '09:00'}:00`);
        if (Number.isNaN(start.getTime())) return Promise.resolve({ ok: false, summary: 'The event has no usable date' });
        return executeConnectorAction('google_workspace', 'create_event', { title: ev.title, start: start.toISOString() });
      },
    };
  }
  return null;
}

/** "2026-12-23" → "23.12" */
function dayMonth(date: string): string {
  const [, mo, d] = date.split('-');
  return `${Number(d)}.${Number(mo)}`;
}

/** "Added to Family calendar on 23.12 at 17:15, for Noa", in the language of what was added */
function calendarAddedText(a: { where: string; date: string; time?: string; who?: string }, he: boolean): string {
  const day = dayMonth(a.date);
  return he
    ? `נוסף ליומן (${a.where}) ב-${day}${a.time ? ` ב-${a.time}` : ''}${a.who ? `, על שם ${a.who}` : ''}`
    : `Added to ${a.where} on ${day}${a.time ? ` at ${a.time}` : ''}${a.who ? `, for ${a.who}` : ''}`;
}

/**
 * After an event went on a calendar from chat, a reminder for it is offered right there (one tap), at
 * the same time a group card would pick: the evening before, else an hour before or that morning.
 */
function reminderOfferFor(acts: Array<{ connector: string; action: string; params: Record<string, unknown> }>, records: Array<{ status: string } | undefined>): PendingAction | null {
  for (const [i, a] of acts.entries()) {
    if (records[i]?.status !== 'ok') continue;
    const ev = addedEvent(a.connector, a.action, a.params || {});
    if (!ev) continue;
    const at = remindAtForEvent(ev.date, ev.time);
    const start = ev.time ? parseStamp(`${ev.date} ${ev.time}`) : null;
    // An event about to start (or over) needs no reminder offered
    if (at <= Date.now() + 5 * 60_000 || (start !== null && at >= start)) continue;
    const act = { connector: 'reminders', action: 'remind_at', params: { text: ev.title, at: localStamp(at) } };
    return { id: `act-remind-offer-${crypto.randomUUID()}`, ...act, ...describeAction(act), status: 'pending' };
  }
  return null;
}

/**
 * The chat that hears about what a card added: the open one unless it is private, else the latest.
 * A card is not part of a private conversation, so its reminder is an ordinary one (Telegram too).
 */
function chatForNotes() {
  const d = getStore().getState();
  const open = d.conversations.find((c) => c.id === d.activeConversationId && !c.private);
  return open || [...d.conversations].filter((c) => !c.private).sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/**
 * You said yes to what Hollo offered for a group item: a reminder, a calendar event, or both. The event goes
 * in your connected calendar. The reminder is always Hollo's own (Reminders & Routines: a notification here,
 * a card in chat, Telegram when connected); a copy in the computer's to-do app (Apple Reminders on a Mac)
 * is added only when you turned that on. What worked is kept on the item, so trying again adds only the rest.
 */
const offersRunning = new Map<string, Promise<{ ok: boolean; summary: string }>>();
async function offerAction(item: InboxItem, action: OfferAction, opts?: { remindAt?: string }): Promise<{ ok: boolean; summary: string }> {
  // A second tap while the first is still adding (a family calendar can take a second) gets the same
  // answer instead of adding it again
  const running = offersRunning.get(item.id);
  if (running) return running;
  const p = offerActionOnce(item.id, action, opts).finally(() => offersRunning.delete(item.id));
  offersRunning.set(item.id, p);
  return p;
}

async function offerActionOnce(itemId: string, action: OfferAction, opts?: { remindAt?: string }): Promise<{ ok: boolean; summary: string }> {
  // Read fresh: an earlier tap may have added part of it already
  const item = getStore().getState().inbox.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, summary: 'That item is gone' };
  const he = /[\u0590-\u05FF]/.test(item.title);
  const notes = offerNotes(item, sourceMetaFor(item.source).label);
  const said: string[] = [];
  const problems: string[] = [];
  let reminderCard: ChatMessage['reminder'];
  const mark = (what: 'reminder' | 'calendar') => getStore().updateState((d) => {
    const it = d.inbox.items.find((i) => i.id === item.id);
    if (it) it.added = { ...it.added, [what]: true };
  });

  if (action !== 'remind' && !item.added?.calendar) {
    const ev = offerEvent(item);
    if (!ev) return { ok: false, summary: he ? 'אין בהודעה תאריך, אז אין מה להוסיף ליומן' : 'The message gave no day, so there is nothing to put on the calendar' };
    if (isPast(ev.date, ev.time)) return { ok: false, summary: he ? 'זה כבר עבר' : 'That already happened' };
    // Already there from an earlier message about it (a change of time, what to bring): say so, don't add it twice
    const onCal = await calendarView(ev.date, ev.date).then((v) => v.entries.find((e) => e.date === ev.date && likelySameEvent(e.title, ev.title))).catch(() => undefined);
    if (onCal) {
      said.push(he ? `כבר ביומן ב-${dayMonth(ev.date)}: "${onCal.title}"${onCal.who ? ` (${onCal.who})` : ''}. לא הוספתי שוב.` : `Already on the calendar on ${dayMonth(ev.date)}: "${onCal.title}"${onCal.who ? ` (${onCal.who})` : ''}. Not added again.`);
      mark('calendar');
    }
    const addToComputer = () => executeConnectorAction('mac_system', 'add_event', { title: ev.title, start: ev.time ? `${ev.date} ${ev.time.padStart(5, '0')}` : ev.date, allDay: !ev.time, notes });
    // The calendar you connected (a family app, Google) comes first and alone, since it usually syncs to
    // the phone already and a second copy would show twice. The computer's own is for when there is none,
    // or when it didn't answer.
    const own = calendarTarget();
    const first: { ok: boolean; summary: string; who?: string; ownerUnknown?: boolean } = onCal ? { ok: true, summary: '' } : own ? await own.add({ title: ev.title, date: ev.date, time: ev.time, allDay: !ev.time, note: notes, chat: item.chatName }) : await addToComputer();
    const r = onCal || first.ok || !own ? first : await addToComputer();
    if (onCal) { /* said above */ } else if (r.ok) {
      const where = r === first && own ? own.name : (he ? 'היומן של המחשב' : 'the computer\'s calendar');
      said.push(calendarAddedText({ where, date: ev.date, time: ev.time, who: r === first ? first.who : undefined }, he));
      // A group Hollo doesn't know the person of: the event went on you, and this says how to change that
      if (r === first && first.ownerUnknown) said.push(he
        ? `לא ידעתי של מי הקבוצה "${item.chatName}", אז האירוע נרשם עליך. אם היא של מישהו אחר במשפחה, תכתוב לי של מי (למשל "${item.chatName} זה של נועה"), ומעכשיו האירועים ממנה יירשמו עליו.`
        : `I don't know whose group "${item.chatName}" is, so it went on you. If it's someone else's in the family, tell me whose (like "${item.chatName} is Noa's") and the next ones go on them.`);
      mark('calendar');
    } else problems.push(first.summary);
  }

  if (action !== 'calendar' && !item.added?.reminder) {
    const asked = opts?.remindAt === undefined ? suggestRemindAt(item) : parseStamp(opts.remindAt);
    // A reminder already waiting for the same event, from an earlier card about it, is enough
    const ev = offerEvent(item);
    const waiting = ev && asked !== null && (getStore().getState().reminders || []).find((r) => r.status === 'scheduled' && !r.timer
      && Math.abs(new Date(r.at).getTime() - asked) < 36 * 3600_000 && likelySameEvent(r.text, item.title));
    if (waiting) {
      // The newer message may say what to bring: that goes into the reminder you already have
      const bring = item.title.match(/(?:להביא|bring)\s*:\s*(.+)$/i)?.[1]?.trim();
      let text = waiting.text;
      if (bring && !waiting.text.includes(bring)) {
        text = `${waiting.text.split(/\.?\s*(?:להביא|bring)\s*:/i)[0].trim()}. ${he ? 'להביא' : 'Bring'}: ${bring}`;
        getStore().updateState((d) => {
          const r = (d.reminders || []).find((x) => x.id === waiting.id);
          if (r) r.text = text;
        });
      }
      const now = { ...waiting, text };
      said.push(text !== waiting.text
        ? (he ? `כבר קבעת תזכורת לזה, אז לא קבעתי עוד אחת. הוספתי לה מה להביא. ${reminderSetText(now)}` : `You already have a reminder for it, so no second one; I added what to bring. ${reminderSetText(now)}`)
        : (he ? `כבר קבעת תזכורת לזה, אז לא קבעתי עוד אחת. ${reminderSetText(now)}` : `You already have a reminder for it, so no second one. ${reminderSetText(now)}`));
      reminderCard = { id: waiting.id, text, at: waiting.at, eventAt: waiting.eventAt, status: 'set' };
      mark('reminder');
    } else if (asked === null || asked <= Date.now()) problems.push(he ? 'השעה של התזכורת כבר עברה. בחר שעה אחרת.' : 'That reminder time has passed. Pick another one.');
    else {
      const kept = createReminder({ text: item.title, at: localStamp(asked) }, chatForNotes()?.id);
      if ('error' in kept) problems.push(kept.error);
      else {
        reminderCard = { id: kept.id, text: kept.text, at: kept.at, eventAt: kept.eventAt, status: 'set' };
        said.push(reminderSetText(kept));
        mark('reminder');
        // The to-do app copy is extra: when it fails, the reminder in Hollo still stands
        if (getStore().getState().privacy.copyRemindersToTasks) {
          const r = await executeConnectorAction('mac_system', 'create_reminder', { title: item.title, due: localStamp(asked), notes });
          said.push(r.ok ? r.summary : (he ? `לא הצלחתי להוסיף עותק לתזכורות של המחשב (${r.summary})` : `No copy in the computer's to-do app (${r.summary})`));
        }
      }
    }
  }

  const ok = problems.length === 0;
  // What was added is said in the chat too, so it is still there after the card goes away
  const lines = [...said, ...problems];
  const chat = chatForNotes();
  getStore().updateState((d) => {
    const it = d.inbox.items.find((i) => i.id === item.id);
    if (it && ok) it.status = 'done';
    const conv = chat && d.conversations.find((c) => c.id === chat.id);
    if (conv && lines.length) {
      const now = Date.now();
      const head = he ? `מ${item.chatName}: ${item.title}` : `From ${item.chatName}: ${item.title}`;
      conv.messages.push({ id: `msg-offer-${crypto.randomUUID()}`, role: 'assistant', timestamp: now, content: [head, ...lines.map((l) => `• ${l}`)].join('\n'), ...(reminderCard ? { reminder: reminderCard } : {}) });
      conv.updatedAt = now;
    }
  });
  broadcastState();
  return { ok, summary: [...said, ...problems].join(' · ') || (he ? 'כבר נוסף' : 'Already added') };
}

function registerIpcHandlers(): void {
  // Settings → Updates (this computer only, never from a paired phone)
  ipcMain.handle('orion:updates:status', () => getUpdateStatus());
  ipcMain.handle('orion:updates:check', () => checkForUpdates());
  ipcMain.handle('orion:updates:download', () => downloadUpdate());
  ipcMain.handle('orion:updates:install', () => installUpdate());
  ipcMain.handle('orion:updates:rollback', () => rollback());
  ipcMain.handle('orion:updates:setPrefs', (_e, patch: { auto?: boolean; channel?: 'stable' | 'beta' }) => setUpdatePrefs(patch || {}));
  ipcMain.handle('orion:updates:openBackups', () => openBackupsFolder());
  handleIpc('orion:remoteStatus', () => remoteStatusNow());
  handleIpc('orion:updateRemote', async (_e, patch: Partial<HolloAppState['remote']>) => {
    getStore().updateState((d) => {
      d.remote = { ...d.remote, ...patch, port: Math.min(65535, Math.max(1024, Number(patch.port ?? d.remote.port) || 4321)) };
    });
    await applyRemoteSettings();
    broadcastState();
    return remoteStatusNow();
  });
  handleIpc('orion:remoteEnableHttps', async () => {
    const res = await enableTailscaleHttps(getStore().getState().remote?.port || 4321);
    return { ...res, status: await remoteStatusNow() };
  });
  handleIpc('orion:rotateRemotePin', async () => {
    getStore().updateState((d) => {
      d.credentials.remotePinSecret = String(crypto.randomInt(100000, 1000000));
    });
    forgetPairedDevices();
    broadcastState();
    return remoteStatusNow();
  });

  handleIpc('orion:getState', () => getStore().getState());

  // Extensions in the extensions folder on this computer: their screens' code for the windows (and the
  // phone), and what was found there (Settings → Plugins)
  handleIpc('orion:extensionBundles', () => localRendererBundles());
  handleIpc('orion:localExtensions', () => localExtensions().map(({ id, name, version, loaded, problem }) => ({ id, name, version, loaded, problem })));

  handleIpc('orion:setPluginEnabled', (_e, id: string, enabled: boolean) => {
    if (!allPlugins().some((p) => p.id === id)) throw new Error(`Unknown plugin: ${id}`);
    getStore().updateState((d) => {
      d.plugins = { ...(d.plugins || {}), [id]: Boolean(enabled) };
    });
    broadcastState();
    return getStore().getState();
  });

  handleIpc('orion:setPluginSuggests', (_e, id: string, on: boolean) => {
    if (!allPlugins().some((p) => p.id === id)) throw new Error(`Unknown plugin: ${id}`);
    getStore().updateState((d) => {
      d.pluginSuggestions = { ...(d.pluginSuggestions || {}), [id]: Boolean(on) };
    });
    broadcastState();
    return getStore().getState();
  });

  // The icon you picked for a plugin (null puts its own back)
  handleIpc('orion:setPluginIcon', (_e, id: string, icon: string | null) => {
    if (!allPlugins().some((p) => p.id === id)) throw new Error(`Unknown plugin: ${id}`);
    getStore().updateState((d) => {
      const next = { ...(d.pluginIcons || {}) };
      if (icon && isPluginIcon(icon)) next[id] = icon;
      else delete next[id];
      d.pluginIcons = next;
    });
    broadcastState();
    return getStore().getState();
  });

  // Remove a plugin that comes with Hollo (it goes back to the store), or install it again
  handleIpc('orion:setBuiltinInstalled', (_e, id: string, installed: boolean) => {
    if (!BUILTIN_PLUGINS.some((p) => p.id === id)) throw new Error(`Not a plugin that comes with Hollo: ${id}`);
    getStore().updateState((d) => {
      const removed = new Set(d.pluginsRemoved || []);
      if (installed) removed.delete(id);
      else removed.add(id);
      d.pluginsRemoved = [...removed];
      const added = new Set(d.pluginsAdded || []);
      if (installed) added.add(id);
      else added.delete(id);
      d.pluginsAdded = [...added];
      // Installed again, it starts on, like on a new install
      if (installed) d.plugins = { ...(d.plugins || {}), [id]: true };
      if (installed) addAppCard(d, id);
      // Its screens join your tabs when there is room (a plugin you remove leaves them)
      const views = (BUILTIN_PLUGINS.find((p) => p.id === id)?.nav || []).map((n) => n.view);
      const pins = d.appearance?.pinnedTabs;
      if (views.length && Array.isArray(pins)) {
        d.appearance.pinnedTabs = installed ? [...pins, ...views.filter((v) => !pins.includes(v))].slice(0, Math.max(pins.length, 5)) : pins.filter((v) => !views.includes(v));
      }
    });
    broadcastState();
    return getStore().getState();
  });

  // A plugin's own screen: its page (shown in a sandbox), and its GET actions, the only calls it can make
  handleIpc('orion:pluginScreen', (_e, id: string) => {
    const p = loadUserPlugins().plugins.find((x) => x.id === id);
    if (!p?.screen) return null;
    // A Space's ready-made screen is drawn from its views; any other screen is its own page
    if (p.screen.template && p.data) return spaceScreenHtml({ name: p.name, description: p.description, data: p.data, views: p.screen.views || [] }, assistantNameOf(getStore().getState()));
    if (!p.screen.file) return null;
    const page = path.join(path.dirname(p.file), p.screen.file);
    try {
      return fs.readFileSync(page, 'utf-8');
    } catch {
      return null;
    }
  });
  handleIpc('orion:runPluginAction', async (_e, id: string, action: string, params: Record<string, unknown> = {}) => {
    const st = getStore().getState();
    const p = loadUserPlugins().plugins.find((x) => x.id === id);
    if (!p || !pluginStatuses(st, [p])[0]?.active) return { ok: false, summary: 'This plugin is off.' };
    const spec = p.http?.actions.find((a) => a.name === action);
    if (!spec || (spec.method || 'POST') !== 'GET') return { ok: false, summary: `A screen can only read: "${String(action).slice(0, 40)}" is not one of ${p.name}'s GET actions.` };
    const safe = params && typeof params === 'object' && !Array.isArray(params) ? params : {};
    return executeConnectorAction(pluginConnectorId(id), action, safe);
  });

  // A plugin screen's own settings (hollo.storage in the page): only for an installed plugin that is on
  handleIpc('orion:pluginStorage', (_e, id: string, request: unknown) => {
    const p = loadUserPlugins().plugins.find((x) => x.id === id);
    if (!p || !p.screen || !pluginStatuses(getStore().getState(), [p])[0]?.active) return { ok: false, error: 'This plugin is off.' };
    return pluginStorageOp(PLUGIN_DATA_DIR, id, request);
  });
  // Pictures for a plugin screen (hollo.image): only from the https sites in its http.images
  handleIpc('orion:pluginImage', async (_e, id: string, url: unknown) => {
    const p = loadUserPlugins().plugins.find((x) => x.id === id);
    if (!p || !p.screen || !pluginStatuses(getStore().getState(), [p])[0]?.active) return { ok: false, error: 'This plugin is off.' };
    return pluginImage(p.http?.images, url, netFetcher);
  });
  // What a screen may ask beyond reading, if its plugin.json named it: notifications and its own reminders
  handleIpc('orion:pluginCapability', (_e, id: string, request: unknown) => {
    const p = loadUserPlugins().plugins.find((x) => x.id === id);
    if (!p || !p.screen || !pluginStatuses(getStore().getState(), [p])[0]?.active) return { ok: false, error: 'This plugin is off.' };
    // Its own calendars in the Hollo calendar
    const cal = calendarRequest(p, request);
    if (cal && 'error' in cal) return { ok: false, error: cal.error };
    if (cal?.op === 'list') return { ok: true, data: appCalendarList(p.id) };
    if (cal?.op === 'remove') return removeAppCalendar(p.id, cal.name);
    if (cal?.op === 'set') return setAppCalendar(p.id, cal.name, cal.events, cal.color);
    return runCapability(p, request, {
      now: Date.now(),
      notify: (title, body) => deliver({ kind: 'plugin', title, body, from: p.name, telegram: null, open: pluginScreenView(p.id) }),
      createReminder: (params) => createReminder(params, undefined, { plugin: { id: p.id, name: p.name } }),
      reminders: () => getStore().getState().reminders || [],
      cancelReminder,
    });
  });
  // A Space's records (hollo.data in its screen): list, add, change, delete; only while the plugin is on
  handleIpc('orion:pluginRecords', (_e, id: string, request: unknown) => {
    const p = loadUserPlugins().plugins.find((x) => x.id === id);
    if (!p || !p.data || !pluginStatuses(getStore().getState(), [p])[0]?.active) return { ok: false, error: 'This plugin is off.' };
    const r = runPluginRecords(p, request);
    return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
  });

  // Settings → Plugins: built-in ones, the ones you added, and the ones that couldn't load
  handleIpc('orion:listPlugins', () => {
    const { errors } = loadUserPlugins();
    const st = getStore().getState();
    const following = discoverTopics(st.profile, st.memories, pluginDiscoverTopics(st, allPlugins())).map((t) => t.label);
    return { plugins: pluginStatuses(st, allPlugins()), discoverTopics: following, errors: errors.map((e) => ({ ...e, file: e.file.replace(os.homedir(), '~') })), folder: LOCAL_PLUGINS_DIR.replace(os.homedir(), '~') };
  });
  handleIpc('orion:reloadPlugins', () => {
    reloadUserPlugins();
    broadcastState();
    return true;
  });
  // Add plugin: the AI on this computer writes a manifest; you review it before anything is installed
  handleIpc('orion:draftPlugin', async (_e, description: string) => {
    const text = String(description || '').trim();
    if (text.length < 8) return { ok: false, error: 'Describe what the plugin should do in a sentence or two.' };
    const answer = await quickComplete(getStore().getState(), PLUGIN_WIZARD_SYSTEM, pluginWizardUser(text), 120_000, 'local', (t) => Boolean(extractManifest(t)), { localTries: 2, internalContext: true });
    if (!answer) return { ok: false, error: 'No AI model answered with a plugin. Check that LM Studio (or another model) is running, then try again.' };
    const manifest = extractManifest(answer);
    if (!manifest) return { ok: false, error: 'The model didn’t answer with a manifest. Try again, or describe it differently.' };
    return { ok: true, json: JSON.stringify(manifest, null, 2) };
  });
  // Install (from the wizard, a file, or the catalog), or save an edit of one you added (replace)
  handleIpc('orion:installPlugin', (_e, json: string, opts: { enable?: boolean; replace?: boolean; screenHtml?: string; fromFile?: boolean; fromGallery?: string } = {}) => {
    let raw: unknown;
    try {
      raw = JSON.parse(String(json || ''));
    } catch {
      return { ok: false, error: 'That isn’t valid JSON.' };
    }
    const res = installUserPlugin(raw, { enable: opts.enable, replace: opts.replace, screenHtml: opts.screenHtml });
    // Apps says where each app came from: one added from a file someone shared isn't "Built by you"
    const id = res.ok ? res.id : undefined;
    if (id && (!opts.replace || opts.fromGallery)) {
      getStore().updateState((d) => {
        const from = new Set(d.pluginsFromFile || []);
        if (opts.fromFile && !opts.fromGallery) from.add(id);
        else from.delete(id);
        d.pluginsFromFile = [...from];
        // From the Gallery: which version, so an update can be offered
        const gallery = { ...(d.pluginsFromGallery || {}) };
        if (opts.fromGallery) gallery[id] = opts.fromGallery;
        else if (!opts.replace) delete gallery[id];
        d.pluginsFromGallery = gallery;
      });
      broadcastState();
    }
    return res;
  });
  // The Gallery: the signed list of community apps, and one app's file for the review before Add
  handleIpc('orion:galleryList', async (_e, force?: boolean) => {
    const res = await loadGallery(Boolean(force));
    if ('error' in res && !res.registry) return { ok: false, error: res.error };
    const reg = res.registry!;
    const st = getStore().getState();
    return { ok: true, apps: reg.apps, generated: reg.generated, fetchedAt: res.fetchedAt, installed: st.pluginsFromGallery || {}, error: 'error' in res ? res.error : undefined };
  });
  handleIpc('orion:galleryGet', async (_e, id: string) => {
    const res = await loadGallery(false);
    const app_ = res.registry?.apps.find((a) => a.id === id);
    if (!app_) return { ok: false, error: 'That app is not in the Gallery any more.' };
    try {
      const r = await fetch(new URL(app_.file, GALLERY_URL).toString(), { signal: AbortSignal.timeout(20000) });
      if (!r.ok) return { ok: false, error: `The Gallery answered ${r.status}. Try again later.` };
      const checked = checkAppFile(Buffer.from(await r.arrayBuffer()), app_);
      return 'error' in checked ? { ok: false, error: checked.error } : { ok: true, text: checked.text, version: app_.version };
    } catch {
      return { ok: false, error: 'Could not reach the Gallery. Check the internet connection.' };
    }
  });
  // Share an app you built: its manifest and its screen in one file anyone can add (Apps → Gallery →
  // Add from a file). Its records and keys stay here.
  handleIpc('orion:sharePlugin', async (_e, id: string) => {
    const p = loadUserPlugins().plugins.find((x) => x.id === id);
    if (!p) return { ok: false, error: 'Only apps you built can be shared.' };
    const plugin = JSON.parse(fs.readFileSync(p.file, 'utf-8')) as { screen?: { file?: string } };
    let screen: string | undefined;
    const screenFile = plugin.screen?.file ? path.resolve(path.dirname(p.file), plugin.screen.file) : '';
    if (screenFile && screenFile.startsWith(path.dirname(p.file) + path.sep) && fs.existsSync(screenFile)) screen = fs.readFileSync(screenFile, 'utf-8');
    const res = await dialog.showSaveDialog({ title: 'Share an app', defaultPath: path.join(app.getPath('downloads'), `${id}.hollo-plugin.json`), filters: [{ name: 'Hollo app', extensions: ['json'] }] });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(res.filePath, JSON.stringify({ holloPlugin: 1, plugin, ...(screen ? { screen } : {}) }, null, 2));
    shell.showItemInFolder(res.filePath);
    return { ok: true, path: res.filePath };
  });
  handleIpc('orion:pluginFile', (_e, id: string) => {
    const p = loadUserPlugins().plugins.find((x) => x.id === id);
    return p ? fs.readFileSync(p.file, 'utf-8') : null;
  });
  // Uninstall: the plugin's file goes to the Trash (so it can be put back); its settings and keys
  // stay unless you ticked "Also delete its data"
  // A plugin with its own code, from one file (Apps → Gallery → "Add from a file"): takes effect after a restart
  handleIpc('orion:installExtensionFile', (_e, text: string) => {
    try {
      const r = installExtensionBundle(String(text || ''));
      console.log(`[extensions] installed ${r.id} ${r.version}${r.replaced !== undefined ? ` (replaced ${r.replaced || 'an earlier copy'})` : ''}`);
      return { ok: true, ...r };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
  // The same, from a folder with extension.json (what a developer builds)
  handleIpc('orion:installExtensionFolder', async () => {
    const res = await dialog.showOpenDialog({ title: 'Add a plugin folder', properties: ['openDirectory'] });
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
    try {
      if (!fs.existsSync(path.join(res.filePaths[0], 'extension.json'))) return { ok: false, error: 'That folder has no extension.json, so it isn’t a Hollo plugin.' };
      const text = packExtensionFolder(res.filePaths[0]);
      const meta = (JSON.parse(text) as { extension: { name?: string; version?: string } }).extension;
      return { ok: true, text, name: String(meta.name || ''), version: String(meta.version || '') };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });
  handleIpc('orion:relaunchApp', () => {
    app.relaunch();
    app.quit();
  });
  handleIpc('orion:uninstallPlugin', async (_e, id: string, deleteData = false) => {
    const p = loadUserPlugins().plugins.find((x) => x.id === id);
    const ext = p ? undefined : localExtensionOfPlugin(id);
    if (ext) {
      // A plugin that came with its own code: its whole folder goes to the Trash; gone after a restart
      await shell.trashItem(ext.dir);
      return { ok: true, restart: true };
    }
    if (!p) return { ok: false, error: 'Only plugins you installed can be uninstalled; built-in ones can be turned off.' };
    const target = path.basename(p.file) === 'plugin.json' ? path.dirname(p.file) : p.file;
    await shell.trashItem(target);
    // Its reminders stop with it
    for (const r of (getStore().getState().reminders || []).filter((x) => x.pluginId === id && x.status === 'scheduled')) cancelReminder(r.id);
    // and so do its calendars (and their copies in your accounts)
    await removeAppCalendar(id).catch(() => undefined);
    if (deleteData) {
      const stored = pluginStorageFile(PLUGIN_DATA_DIR, id);
      if (stored) fs.rmSync(stored, { force: true });
      const records = pluginRecordsFile(PLUGIN_DATA_DIR, id);
      if (records) fs.rmSync(records, { force: true });
      const cid = pluginConnectorId(id);
      getStore().updateState((d) => {
        if (d.plugins) delete d.plugins[id];
        d.pluginsFromFile = (d.pluginsFromFile || []).filter((x) => x !== id);
        if (d.pluginsFromGallery?.[id]) { const g = { ...d.pluginsFromGallery }; delete g[id]; d.pluginsFromGallery = g; }
        delete d.connectorConfigs[cid];
        delete d.connectorEnabled[cid];
      });
    }
    reloadUserPlugins();
    broadcastState();
    return { ok: true };
  });

  const WORKSHOP_DIR = path.join(APP_HOME, 'plugin-workshop');
  // The guides ship with the app (package.json "files"); in development they are read from docs/
  const readGuide = (name: string): string => {
    try {
      return fs.readFileSync(path.join(app.getAppPath(), 'docs', name), 'utf-8');
    } catch {
      return '';
    }
  };
  let guideCache: GuideSection[] | null = null;
  const guideSections = (): GuideSection[] =>
    (guideCache ??= [...splitGuide(readGuide('USER_GUIDE.md'), 'user guide'), ...splitGuide(readGuide('PLUGINS.md'), 'plugin guide')]);
  // ---------- Help: the guides, the helper, and plugins built by a coding agent ----------
  // ---------- Characters and clothes you make (Settings → Character, the character maker) ----------
  const CHARACTERS_DIR = path.join(APP_HOME, 'characters');
  handleIpc('orion:characterLibrary', () => listCharacterLibrary(CHARACTERS_DIR, os.homedir()));
  handleIpc('orion:saveCharacter', (_e, character: unknown) => saveUserCharacter(CHARACTERS_DIR, character));
  handleIpc('orion:saveWear', (_e, item: unknown) => saveWardrobeItem(CHARACTERS_DIR, item));
  handleIpc('orion:deleteCharacterItem', (_e, kind: 'character' | 'wear', id: string) => deleteLibraryFile(CHARACTERS_DIR, kind === 'wear' ? 'wear' : 'character', String(id)));
  handleIpc('orion:openCharactersFolder', async () => {
    fs.mkdirSync(path.join(CHARACTERS_DIR, 'wardrobe'), { recursive: true });
    await shell.openPath(CHARACTERS_DIR);
    return CHARACTERS_DIR;
  });
  // Describe it in words: a model picks the parts (a character) or draws the print (something to wear)
  handleIpc('orion:designCharacter', async (_e, kind: 'character' | 'wear', description: string, parts: PartsCatalog) => {
    const text = String(description || '').trim().slice(0, 600);
    if (text.length < 3) return { ok: false, error: 'Describe it in a few words first.' };
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && /^[#a-z0-9:-]{1,40}$/i.test(x)).slice(0, 40) : []);
    const p = parts && typeof parts === 'object' ? parts : ({} as PartsCatalog);
    const catalog: PartsCatalog = { shape: list(p.shape), ears: list(p.ears), material: list(p.material), markings: list(p.markings), iris: list(p.iris), head: list(p.head), face: list(p.face), neck: list(p.neck), shirt: list(p.shirt), footwear: list(p.footwear), lantern: list(p.lantern), colors: list(p.colors) };
    const wear = kind === 'wear';
    const answer = await quickComplete(getStore().getState(), designSystem(wear ? 'wear' : 'character', catalog), text, 90_000, 'cloud',
      (t) => Boolean(wear ? cleanWardrobeItem(parseModelJson(t)) : cleanCharacter(parseModelJson(t))), { localTries: 1, internalContext: true });
    if (!answer) return { ok: false, error: 'No AI model answered. This works best with a cloud model (Claude, ChatGPT or Gemini) in Settings → AI models.' };
    const json = parseModelJson(answer);
    const result = wear ? cleanWardrobeItem(json) : cleanCharacter(json);
    if (!result) return { ok: false, error: 'The model’s answer couldn’t be used. Try again, or describe it a little differently.' };
    return { ok: true, kind: wear ? 'wear' : 'character', result };
  });
  handleIpc('orion:helpInfo', () => ({
    platform: process.platform,
    codingAgents: Object.entries(availableTools()).filter(([t, ok]) => ok && t !== 'local').map(([t]) => t),
    workshop: WORKSHOP_DIR.replace(os.homedir(), '~'),
  }));
  handleIpc('orion:helpAsk', async (_e, question: string, history: HelpTurn[] = [], connectors: Array<{ id: string; name: string; enabled: boolean; status: string }> = []) => {
    const q = String(question || '').trim();
    if (!q) return { ok: false, error: 'Ask a question first.' };
    const state = getStore().getState();
    const plugins = pluginStatuses(state, allPlugins());
    const installed = new Set(plugins.map((p) => p.id));
    const catalog = PLUGIN_CATALOG.map((e) => e.manifest as { id: string; name: string; description: string }).filter((m) => !installed.has(m.id));
    const status = statusBlock({
      platform: process.platform,
      plugins: plugins.map((p) => ({ id: p.id, name: p.name, source: p.source, state: p.active ? 'On' : p.enabled ? `On, waiting for ${p.waitingShort || 'its source'}` : 'Off' })),
      catalog,
      connectors: (Array.isArray(connectors) ? connectors : []).slice(0, 40).map((c) => ({ id: String(c.id), name: String(c.name), enabled: Boolean(c.enabled), status: String(c.status) })),
      codingAgents: Object.entries(availableTools(state)).filter(([t, ok]) => ok && t !== 'local').map(([t]) => t),
    });
    const turns = (Array.isArray(history) ? history : []).filter((t) => t && (t.role === 'user' || t.role === 'assistant')).map((t) => ({ role: t.role, text: String(t.text || '') }));
    // A follow-up ("and on Windows?") finds its section through the question before it
    const lookup = [q, ...turns.filter((t) => t.role === 'user').slice(-1).map((t) => t.text)].join(' ');
    const sections = pickSections(lookup, guideSections());
    const answer = await quickComplete(state, helpSystem(assistantNameOf(state)), helpUser(q, sections, status, HELP_FEATURES, turns), 90_000, 'local', (t) => t.trim().length > 10, { localTries: 1, internalContext: true });
    const found = sections.map((s) => ({ heading: s.heading, doc: s.doc, text: s.text.slice(0, 4000) }));
    if (!answer) return { ok: false, error: 'No AI model answered, so here is what the guide says. Check that LM Studio (or another model) is running to ask follow-up questions.', sections: found };
    const parsed = parseHelpAnswer(answer, catalog.map((c) => c.id));
    return { ok: true, text: parsed.text, actions: parsed.actions, sections: found };
  });
  // Build a plugin with a coding agent: a job in the plugin workshop, reviewed before anything is installed
  handleIpc('orion:buildPlugin', async (_e, description: string, tool?: CodingTool) => {
    const text = String(description || '').trim();
    if (text.length < 8) return { ok: false, summary: 'Describe what the plugin should do in a sentence or two.' };
    try {
      ensureWorkshop(WORKSHOP_DIR, readGuide('PLUGINS.md'), (args, cwd) => {
        execFileSync('git', args, { cwd, env: buildExecEnv(), stdio: 'ignore', timeout: 20000, windowsHide: true });
      });
    } catch (err) {
      return { ok: false, summary: `Couldn’t prepare the plugin workshop. Is git installed? (${err instanceof Error ? err.message : String(err)})` };
    }
    const taken = allPlugins().map((p) => p.id);
    const r = await startJob({ project: 'plugin-workshop', ref: { folder: 'plugin-workshop', title: 'Plugin workshop', path: WORKSHOP_DIR }, task: workshopTask(text, taken), tool });
    return { ok: r.ok, summary: r.summary, jobId: r.job?.id };
  });
  const workshopJob = (jobId: string) => (getStore().getState().codingJobs || []).find((j) => j.id === jobId && j.projectPath === WORKSHOP_DIR);
  handleIpc('orion:pluginBuildResults', (_e, jobId: string) => {
    const job = workshopJob(String(jobId));
    if (!job || !fs.existsSync(job.workdir)) return { plugins: [], servers: [], problems: ['The job’s folder is gone.'] };
    const r = readWorkshopResults(job.workdir);
    return { ...r, servers: r.servers.map((s) => ({ ...s, dir: s.dir.replace(os.homedir(), '~') })) };
  });
  // An MCP server a job wrote: copied into ~/.hollo/mcp-servers and run on the Node.js inside Hollo
  handleIpc('orion:installBuiltServer', (_e, jobId: string, serverId: string) => {
    const job = workshopJob(String(jobId));
    const server = job && fs.existsSync(job.workdir) ? readWorkshopResults(job.workdir).servers.find((s) => s.id === serverId) : undefined;
    if (!server) return { ok: false, error: 'That server isn’t in the job’s folder any more.' };
    const dir = copyServer(server, path.join(APP_HOME, 'mcp-servers'));
    const env: Record<string, string> = { ELECTRON_RUN_AS_NODE: '1' };
    for (const k of server.env) env[k] = '';
    getStore().updateState((d) => {
      d.mcpServers = d.mcpServers.filter((m) => !(m.args || []).includes(path.join(dir, server.entry)));
      d.mcpServers.push({ id: `mcp-${Date.now()}`, name: server.name, transport: 'stdio', command: process.execPath, args: [path.join(dir, server.entry)], env, enabled: true, status: 'disconnected', tools: [] });
    });
    broadcastState();
    return { ok: true, needsKeys: server.env };
  });

  handleIpc('orion:openPluginsFolder', () => {
    fs.mkdirSync(LOCAL_PLUGINS_DIR, { recursive: true });
    return shell.openPath(LOCAL_PLUGINS_DIR);
  });

  handleIpc('orion:setAccent', (_e, accent: ThemeAccentConfig) => {
    getStore().updateState((d) => {
      d.accent = accent;
    });
    broadcastState();
    return getStore().getState();
  });

  handleIpc('orion:setUserName', (_e, userName: string) => {
    getStore().updateState((d) => {
      // An empty name clears it; nothing is filled in for the user
      d.userName = String(userName || '').trim();
    });
    broadcastState();
    return getStore().getState();
  });

  handleIpc('orion:setAssistantName', (_e, name: string) => {
    getStore().setAssistantName(name);
    broadcastState();
    return getStore().getState();
  });

  handleIpc('orion:completeSetup', () => {
    getStore().completeSetup();
    broadcastState();
    return getStore().getState();
  });

  handleIpc('orion:updateVoice', (_e, patch: Partial<VoiceSettings>) => {
    getStore().updateState((d) => {
      d.voice = { ...d.voice, ...patch };
    });
    broadcastState();
    return getStore().getState().voice;
  });

  handleIpc('orion:widgetData', (_e, type: string, config?: Record<string, unknown>, force?: boolean) =>
    getWidgetData(type, config || {}, Boolean(force))
  );

  handleIpc('orion:updateHome', (_e, home: HomeLayout) => {
    getStore().updateState((d) => {
      d.home = home;
    });
    broadcastState();
    return getStore().getState().home;
  });

  handleIpc('orion:macInfo', () => getMacInfo());

  // Settings → Features and Permissions (engine/capabilities.ts). Not callable from the phone (phoneAccess.ts).
  handleIpc('orion:updateCapabilities', (_e, next: CapabilitySettings) => {
    const clean = cleanCapabilities(next);
    getStore().updateState((d) => {
      d.capabilities = clean;
    });
    broadcastState();
    return getStore().getState().capabilities || {};
  });

  // The Hollo calendar (calendarHub.ts): what is shown in a window of days, your own events, its settings
  const dayIso = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  handleIpc('orion:calendarView', async (_e, from: unknown, to: unknown, refresh?: unknown) => {
    const f = dayIso(from), t = dayIso(to);
    if (!f || !t || t < f) throw new Error('A window of days is needed.');
    // At most about four months at once
    if (new Date(`${t}T00:00:00`).getTime() - new Date(`${f}T00:00:00`).getTime() > 125 * 86_400_000) throw new Error('That window is too long.');
    return calendarView(f, t, refresh === true);
  });
  handleIpc('orion:calendarAdd', (_e, input: unknown) => addEvent((input || {}) as Parameters<typeof addEvent>[0]));
  handleIpc('orion:calendarUpdate', (_e, id: unknown, patch: unknown) => updateEvent(String(id || ''), (patch || {}) as Parameters<typeof updateEvent>[1]));
  handleIpc('orion:calendarDelete', (_e, id: unknown) => deleteEvent(String(id || '')));
  handleIpc('orion:calendarSettings', (_e, patch: unknown) => updateCalendarSettings((patch || {}) as Parameters<typeof updateCalendarSettings>[0]));

  // Settings → Suggestions and the "…" menu on a suggestion (engine/suggestions.ts). The phone may use it too.
  handleIpc('orion:updateSuggestions', (_e, next: { prefs?: unknown; stats?: unknown; doneIds?: unknown }) => {
    getStore().updateState((d) => {
      if (next?.prefs !== undefined) d.suggestionPrefs = cleanPrefs(next.prefs);
      if (next?.stats !== undefined) d.suggestionStats = cleanStats(next.stats);
      if (Array.isArray(next?.doneIds) && d.pluginSuggestionInbox?.length) {
        const done = new Set(next.doneIds.filter((x): x is string => typeof x === 'string'));
        d.pluginSuggestionInbox = d.pluginSuggestionInbox.filter((x) => !done.has(x.id));
      }
    });
    broadcastState();
    const st = getStore().getState();
    return { prefs: st.suggestionPrefs || {}, stats: st.suggestionStats || {} };
  });

  handleIpc('orion:updateAppearance', (_e, patch: Partial<AppearanceSettings>) => {
    getStore().updateState((d) => {
      d.appearance = { ...d.appearance, ...patch };
    });
    broadcastState();
    return getStore().getState().appearance;
  });

  handleIpc('orion:updateBrain', (_e, patch: Partial<BrainSettings>) => {
    getStore().updateState((d) => {
      d.brain = { ...d.brain, ...patch };
    });
    broadcastState();
    return getStore().getState().brain;
  });

  // Private sources (WhatsApp…): read on this computer, handled by local models only
  // Morning brief: is one due (first talk of the morning)? Returns today's brief, writing it if needed
  handleIpc('orion:morningBrief', async (_e, opts?: { onlyIfDue?: boolean; force?: boolean }) => {
    const due = briefDue();
    if (opts?.onlyIfDue && !due) return { due: false };
    const brief = await getTodayBrief(Boolean(opts?.force));
    broadcastState();
    return { due, brief };
  });
  handleIpc('orion:markBriefSpoken', () => {
    markBriefSpoken();
    broadcastState();
    return true;
  });
  // Evening summary: tonight's, writing it if needed (engine/evening.ts)
  handleIpc('orion:eveningSummary', async (_e, opts?: { force?: boolean }) => {
    const summary = await getEveningSummary(Boolean(opts?.force));
    broadcastState();
    return { summary };
  });
  handleIpc('orion:markEveningSpoken', () => {
    markEveningSpoken();
    broadcastState();
    return true;
  });
  handleIpc('orion:updatePrivacy', (_e, patch: Partial<PrivacySettings>) => {
    // Turning on WhatsApp or Telegram means you want the Inbox they fill
    if (patch?.whatsappEnabled || patch?.telegramEnabled) {
      getStore().updateState((d) => {
        if (d.pluginsAdded?.includes('needs-you') || d.pluginsRemoved?.includes('needs-you')) return;
        d.pluginsAdded = [...(d.pluginsAdded || []), 'needs-you'];
        addAppCard(d, 'needs-you');
      });
    }
    const out = applyPrivacyPatch(patch || {});
    // Smart inbox switched on (or its people changed): read the mail now
    if (out.mailInbox && ('mailInbox' in (patch || {}) || 'mailVips' in (patch || {}))) void scanMailInbox().then(() => broadcastState());
    return out;
  });
  // Do not disturb: on for N minutes (or until a time), or off (the held things come as one summary)
  handleIpc('orion:setDnd', (_e, opts: unknown) => {
    const o = (opts || {}) as { minutes?: number; until?: number; off?: boolean };
    if (o.off) announceHeld(endDnd());
    else {
      const until = Number(o.until) > Date.now() ? Number(o.until) : Date.now() + Math.min(24 * 60, Math.max(5, Number(o.minutes) || 60)) * 60_000;
      startDnd(until);
    }
    broadcastState();
    return getStore().getState().dnd || null;
  });
  // Smart inbox (mail): read now, or mark one done / not important
  handleIpc('orion:mailScan', async () => {
    await scanMailInbox();
    broadcastState();
    return getStore().getState().mailInbox;
  });
  handleIpc('orion:mailAction', (_e, id: unknown, action: unknown) => {
    const ok = mailAction(String(id || ''), action === 'done' ? 'done' : 'dismiss');
    broadcastState();
    return { ok, summary: ok ? 'Done' : 'That email is no longer in the list' };
  });
  handleIpc('orion:setPrivateChatMode', async (_e, chatId: unknown, mode: unknown) => {
    const r = await setPrivateChatMode(chatId, mode);
    // A chat you stop following stops bringing files that wait (unless it has its own Files setting)
    if (r?.ok && tidyChatFiles()) broadcastState();
    return r;
  });
  handleIpc('orion:updateMessagePreferences', (_e, patch: unknown) => {
    const out = updateMessagePreferences(patch);
    if (out.mailInbox && patch && typeof patch === 'object' && 'mailInbox' in (patch as Record<string, unknown>)) {
      void scanMailInbox().then(() => broadcastState());
    }
    return out;
  });
  handleIpc('orion:packagesRefresh', async () => {
    await refreshPackages();
    broadcastState();
    return getStore().getState().packages;
  });
  handleIpc('orion:packageAdd', async (_e, numbers: string[], label?: string) => {
    await addPackages((numbers || []).map((n) => String(n).trim()).filter(Boolean), label);
    broadcastState();
    return getStore().getState().packages;
  });
  handleIpc('orion:packageRemove', (_e, number: string) => {
    removePackage(number);
    broadcastState();
    return getStore().getState().packages;
  });
  // Telegram sign-in: you type the code (and 2FA password); Hollo passes them to Telegram only
  handleIpc('orion:telegramSendCode', (_e, apiId: string, apiHash: string, phone: string) => telegramSendCode(apiId, apiHash, phone));
  handleIpc('orion:telegramSignIn', async (_e, code: string, password?: string) => {
    const res = await telegramSignIn(code, password);
    broadcastState();
    if (res.ok) void scanPrivateInbox({ notify: false }).then(() => broadcastState());
    return res;
  });
  handleIpc('orion:telegramSignOut', async () => {
    await telegramSignOut();
    broadcastState();
    return { ok: true };
  });
  handleIpc('orion:inboxScan', async () => {
    await scanPrivateInbox({ notify: false, byYou: true });
    broadcastState();
    return getStore().getState().inbox;
  });
  // Your tap on an inbox card: dismiss it, or put the event on your calendar
  // "Remind me" on a suggestion card (tonight's game, what's next on the calendar): set here, not by
  // sending words to the model, so it is the same every time; what was set is said in the chat with its card
  handleIpc('orion:remindAt', async (_e, input: { text?: string; at?: string; minutesBefore?: number }) => {
    const text = String(input?.text || '').trim();
    const chat = chatForNotes();
    const r = createReminder({ text, at: input?.at, ...(Number(input?.minutesBefore) > 0 ? { minutesBefore: Number(input?.minutesBefore) } : {}) }, chat?.id);
    if ('error' in r) return { ok: false, summary: r.error };
    const line = reminderSetText(r);
    getStore().updateState((d) => {
      const conv = chat && d.conversations.find((c) => c.id === chat.id);
      if (!conv) return;
      // Asked twice: the card is already in the chat
      if (conv.messages.some((m) => m.reminder?.id === r.id)) return;
      const now = Date.now();
      conv.messages.push({ id: `msg-remind-${crypto.randomUUID()}`, role: 'assistant', timestamp: now, content: line, reminder: { id: r.id, text: r.text, at: r.at, eventAt: r.eventAt, status: 'set' } });
      conv.updatedAt = now;
    });
    broadcastState();
    return { ok: true, summary: line };
  });

  /** Cards whose reminder or calendar event is being added right now */
  const inboxActing = new Set<string>();
  handleIpc('orion:inboxAction', async (_e, id: string, action: 'dismiss' | 'calendar' | 'remind' | 'both' | 'open', opts?: { remindAt?: string; label?: 'wrong' | 'not_needed' }) => {
    const item = getStore().getState().inbox.items.find((i) => i.id === id);
    if (!item) return { ok: false, summary: 'Not found' };
    if (action === 'open') {
      const appName = item.source === 'telegram' ? 'Telegram' : 'WhatsApp';
      try {
        // 1. Direct Telegram/channel post link: convert https://t.me/... to native tg:// so it opens straight in the app
        if (item.link) {
          const native = nativePostUrl(item.link);
          try {
            await shell.openExternal(native || item.link);
          } catch {
            await shell.openExternal(item.link);
          }
          return { ok: true, summary: `Opened in ${appName}` };
        }
        // 2. Direct 1-on-1 chat deep link (WhatsApp phone or Telegram user)
        const url = chatOpenUrl(item.chatId, item.source === 'whatsapp' ? 'whatsapp' : item.source === 'telegram' ? 'telegram' : undefined);
        if (url) {
          await shell.openExternal(url);
          return { ok: true, summary: `Opened ${item.chatName} in ${appName}` };
        }
        // 3. WhatsApp/Telegram group without a public deep-link URL: copy the group name so Cmd/Ctrl+V finds it immediately
        if (item.chatName) {
          try { clipboard.writeText(item.chatName); } catch { /* ignore */ }
        }
        if (isMac) {
          await executeConnectorAction('mac_system', 'open_app', { appName });
        } else {
          await shell.openExternal(item.source === 'telegram' ? 'tg://' : 'whatsapp://');
        }
        return {
          ok: true,
          summary: item.chatName
            ? `Opened ${appName} — "${item.chatName}" copied (paste in Search)`
            : `Opened ${appName}`,
        };
      } catch (err) {
        return { ok: false, summary: `Could not open ${appName}: ${(err as Error).message}` };
      }
    }
    const labelsOn = getStore().getState().privacy.cardLabels;
    // Adding to the calendar always brings a reminder with it
    if (action === 'calendar' || action === 'remind' || action === 'both') {
      // A second tap while the first is still adding (the calendar takes a second): once is enough
      if (inboxActing.has(id)) return { ok: true, summary: 'Already being added' };
      inboxActing.add(id);
      try {
        const res = await offerAction(getStore().getState().inbox.items.find((i) => i.id === id) || item, action === 'calendar' ? 'both' : action, opts);
        if (res.ok) recordCardLabel(app.getPath('userData'), labelsOn, item, 'accept', { action });
        return res;
      } finally {
        inboxActing.delete(id);
      }
    }
    if (opts?.label === 'wrong' || opts?.label === 'not_needed') recordCardLabel(app.getPath('userData'), labelsOn, item, opts.label);
    getStore().updateState((d) => {
      const it = d.inbox.items.find((i) => i.id === id);
      if (it) it.status = 'dismissed';
    });
    broadcastState();
    return { ok: true, summary: 'Dismissed' };
  });

  // Try a personality live: answer a sample question with (unsaved) persona settings
  handleIpc('orion:personaPreview', async (_e, question: string, personaPatch?: Partial<PersonaSettings>, voiceMode?: boolean) => {
    const base = getStore().getState();
    const previewState = {
      ...base,
      get modelRoutingMode() { return getStore().getState().modelRoutingMode; },
      persona: { ...base.persona, ...(personaPatch || {}) },
    };
    const res = await routeAndExecute(String(question || 'Introduce yourself in two sentences.'), [], previewState, { voiceMode: Boolean(voiceMode) });
    return { text: extractAndStripActions(res.text).cleanText, model: res.routing.selectedModel?.displayName ?? 'No model available' };
  });

  // Open Hollo-owned folders in Finder (data folder, brain folder) — nothing else
  handleIpc('orion:openFolder', (_e, which: 'data' | 'brain' | 'projects') => {
    const st = getStore().getState();
    const target = which === 'data' ? app.getPath('userData') : which === 'brain' ? st.brain.folder : st.brain.projectsFolder;
    fs.mkdirSync(target, { recursive: true });
    return shell.openPath(target);
  });

  handleIpc('orion:clearTtsCache', () => {
    const dir = path.join(app.getPath('userData'), 'tts-cache');
    let removed = 0;
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith('.mp3')) {
          fs.unlinkSync(path.join(dir, f));
          removed += 1;
        }
      }
    }
    return { removed };
  });

  handleIpc('orion:updateDiscover', (_e, action: import('./types').DiscoverAction) => {
    const profile = getStore().getState().profile;
    const patch = discoverPreferencePatch(profile, action);
    return patch ? applyProfilePatch(patch) : profile;
  });

  handleIpc('orion:updateProfile', (_e, patch: Partial<UserProfile>) => applyProfilePatch(patch || {}));

  handleIpc('orion:updatePersona', (_e, patch: Partial<PersonaSettings>) => {
    getStore().updateState((d) => {
      d.persona = { ...d.persona, ...patch };
    });
    broadcastState();
    return getStore().getState().persona;
  });

  handleIpc('orion:tts:synthesize', async (_e, text: string, opts?: { lang?: SpeechLang }) => {
    // Cloud voices would receive the text of private WhatsApp/Telegram answers: those are spoken by
    // this Mac's own voice, as audio the window and the phone both play. Elsewhere the device's own
    // voice says it (the renderer falls back when synthesis is refused).
    if (Date.now() < privateSpeechUntil) {
      const mac = await synthMacVoice(String(text || ''), opts?.lang);
      if (mac) return mac;
      return { ok: false, lang: opts?.lang || 'en', provider: 'system', error: 'private' };
    }
    return synthesizeSpeech(getStore().getState(), String(text || ''), { lang: opts?.lang });
  });

  handleIpc('orion:tts:signature', async (_e, kind: SignatureKind, lang: SpeechLang) => {
    const state = getStore().getState();
    const phrase = pickSignaturePhrase(state, kind, lang);
    // Null: an unknown kind, or a greeting already spoken in the last 30 minutes (stay quiet)
    if (!phrase) return { ok: false, lang, error: 'skipped' };
    const useEleven = state.voice.signatureWithEleven && Boolean(state.credentials.elevenLabsApiKey);
    const res = await synthesizeSpeech(state, phrase, {
      lang,
      cache: true,
      provider: useEleven ? 'elevenlabs' : undefined,
    });
    return { ...res, text: phrase };
  });

  handleIpc('orion:tts:test', (_e, provider: Exclude<TtsProviderId, 'auto'>) =>
    testTtsProvider(getStore().getState(), provider)
  );

  // macOS microphone permission: ask once, report the state, and open the right Settings pane
  handleIpc('orion:ensureMic', async () => {
    if (isWindows) return { status: systemPreferences.getMediaAccessStatus('microphone') };
    if (!isMac) return { status: 'granted' };
    let status = systemPreferences.getMediaAccessStatus('microphone');
    if (status === 'not-determined') {
      const ok = await systemPreferences.askForMediaAccess('microphone');
      status = ok ? 'granted' : systemPreferences.getMediaAccessStatus('microphone');
    }
    return { status };
  });
  handleIpc('orion:openFullDiskAccess', async () => {
    await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles');
    // Also show the app that needs the permission (Hollo.app, or Electron.app when run from source),
    // so it can be dragged into the list — easy to confuse with WhatsApp itself
    const appBundle = process.execPath.match(/^(.*?\.app)\//)?.[1];
    if (appBundle) shell.showItemInFolder(appBundle);
  });
  handleIpc('orion:openAutomationSettings', async () => {
    if (!isWindows) {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation');
    }
  });
  // ---------- Usage (every model call: tokens, time, cost) ----------
  handleIpc('orion:usage:report', (_e, opts: { range?: string; offset?: number; weekStart?: number; locale?: string }) => {
    const range = (['day', 'week', 'month'] as const).find((r) => r === opts?.range) || 'week';
    return usageReport({
      range,
      offset: Math.max(0, Math.min(120, Math.floor(Number(opts?.offset) || 0))),
      weekStart: Number(opts?.weekStart) === 1 ? 1 : 0,
      locale: typeof opts?.locale === 'string' ? opts.locale.slice(0, 20) : undefined,
      connected: connectedProviders(getStore().getState()),
    });
  });
  handleIpc('orion:usage:csv', () => usageCsvAll());
  // What Hollo did (Usage → Actions): the log between two times, newest first
  handleIpc('orion:actionLog', (_e, opts: { from?: number; to?: number }) => {
    const to = Number(opts?.to) || Date.now();
    const from = Number(opts?.from) || to - 86_400_000;
    return logBetween(getStore().getState().actionLog, from, to).slice(0, 300);
  });
  // ---------- Computer care (More → This Mac / This PC) ----------
  // Reads go straight to the engine; deletes go through the connector so the action log records
  // them. The screen asks "Sure?" on the button itself before it calls a delete.
  handleIpc('orion:care', async (e, op: string, arg?: unknown) => {
    // Deleting from the phone is not offered: only on the computer itself
    const remote = Boolean((e as { remote?: boolean } | undefined)?.remote);
    switch (op) {
      case 'report': return careReport(arg === true);
      case 'apps': return installedApps(carePlatform(), arg === true);
      case 'bigFiles': return bigFiles(Math.max(50, Number(arg) || 500) * 1e6);
      case 'reveal': {
        const f = checkUserFile(arg, undefined, { folders: true });
        const appPath = typeof arg === 'string' && arg.endsWith('.app') && macAppPathOk(arg) ? arg : '';
        if (f.ok || appPath) shell.showItemInFolder(f.ok ? f.path : appPath);
        return { ok: f.ok || Boolean(appPath) };
      }
      case 'clean': case 'trash_file': case 'remove_app': case 'open_apps_settings': {
        if (remote && op !== 'open_apps_settings') return { ok: false, summary: 'Cleaning is done on the computer itself.' };
        const params = op === 'clean' ? { item: String(arg || '') } : op === 'open_apps_settings' ? {} : { path: String(arg || '') };
        return executeConnectorAction('computer', op, params);
      }
      default: return null;
    }
  });
  // ---------- Inbox → Files (photos and documents from your chats) ----------
  // The list, keep/skip, each chat's Files setting, and the folder. The phone may look, choose and
  // set a chat; the folder, turning files on and the general settings are changed on the computer.
  handleIpc('orion:chatFiles', async (e, op: string, arg?: unknown) => {
    const remote = Boolean((e as { remote?: boolean } | undefined)?.remote);
    const plugin = BUILTIN_PLUGINS.find((p) => p.id === INBOX_PLUGIN_ID)!;
    const inboxOn = pluginStatuses(getStore().getState(), [plugin])[0]?.active ?? false;
    const active = inboxOn && chatFilesConfig().on;
    const read = inboxMayRead(getStore().getState().capabilities, true);
    const view = () => ({ ...chatFilesState(), folder: chatFilesFolder().replace(os.homedir(), '~'), config: chatFilesConfig(), active: inboxOn && chatFilesConfig().on, inboxOn, readOff: read.ok ? undefined : `${read.reason} (${read.setting})`, whatsappHere: process.platform === 'darwin' });
    switch (op) {
      case 'state': {
        // What waits from chats that no longer want files (or was left from before) goes away
        if (tidyChatFiles()) broadcastState();
        return view();
      }
      case 'scan': {
        if (!active) return { ...view(), error: 'Files are off in Inbox.' };
        if (!read.ok) return { ...view(), error: `${read.reason} Change it in ${read.setting}.` };
        await scanChatFiles({ byYou: true });
        broadcastState();
        return view();
      }
      case 'setChatMode': {
        // One chat's Files setting: Auto-save / Ask me / Off (null = back to the default), and its kinds
        const a = (arg || {}) as { chatId?: unknown; mode?: unknown; kinds?: unknown };
        const chatId = typeof a.chatId === 'string' ? a.chatId : '';
        if (!chatId || !getStore().getState().inbox.chats.some((c) => c.id === chatId)) return { ...view(), error: 'Chat not found.' };
        getStore().updateState((d) => {
          const cur = readConfig(d.connectorConfigs.chat_files as Record<string, unknown> | undefined);
          const perChat = { ...cur.perChat };
          const perChatKinds = { ...cur.perChatKinds };
          if (a.mode === 'auto' || a.mode === 'ask' || a.mode === 'off') perChat[chatId] = a.mode;
          else if (a.mode === null) delete perChat[chatId];
          if (Array.isArray(a.kinds)) perChatKinds[chatId] = a.kinds as never;
          d.connectorConfigs.chat_files = { ...readConfig({ ...cur, perChat, perChatKinds }) };
          // "Nothing from this chat again": what waits from it goes away too
          if (a.mode === 'off' && d.chatFiles) {
            d.chatFiles = { ...d.chatFiles, items: d.chatFiles.items.map((i) => (i.chatId === chatId && i.status === 'new' ? { ...i, status: 'skipped' as const, decidedAt: Date.now() } : i)) };
          }
        });
        tidyChatFiles();
        broadcastState();
        return view();
      }
      case 'keep': case 'skip': {
        if (!active) return { ...view(), error: 'Files are off in Inbox.' };
        const keys = arg === 'all' ? 'all' : Array.isArray(arg) ? arg.map(String) : [];
        const r = await executeConnectorAction('chat_files', op, { keys });
        broadcastState();
        return { ...view(), result: r.summary };
      }
      case 'thumb': {
        // Decode in-process (inherits Hollo's Full Disk Access, unlike QuickLook XPC which returns a generic JPEG icon for WhatsApp's protected container)
        const item = chatFilesState().items.find((i) => i.key === arg);
        const file = [item?.savedTo, item?.localFile].find((p) => p && fs.existsSync(p));
        if (!item || !file || item.kind !== 'photo') return null;
        try {
          const buf = await fs.promises.readFile(file);
          let img = nativeImage.createFromBuffer(buf);
          if (img.isEmpty() && isMac) {
            // HEIC / WebP / formats nativeImage can't decode directly: convert in-process with sips
            const tmpOut = path.join(os.tmpdir(), `hollo-thumb-${crypto.randomBytes(8).toString('hex')}.jpg`);
            try {
              await new Promise<void>((resolve, reject) =>
                execFile('/usr/bin/sips', ['-Z', '240', '-s', 'format', 'jpeg', file, '--out', tmpOut], { timeout: 6000 }, (err) => (err ? reject(err) : resolve()))
              );
              const jpg = await fs.promises.readFile(tmpOut);
              img = nativeImage.createFromBuffer(jpg);
            } finally {
              await fs.promises.unlink(tmpOut).catch(() => undefined);
            }
          }
          if (img.isEmpty()) return null;
          const sz = img.getSize();
          const resized = sz.width > 240 || sz.height > 240 ? img.resize(sz.width >= sz.height ? { width: 240, quality: 'good' } : { height: 240, quality: 'good' }) : img;
          return `data:image/jpeg;base64,${resized.toJPEG(82).toString('base64')}`;
        } catch {
          return null;
        }
      }
      case 'reveal': {
        if (remote) return false;
        const item = chatFilesState().items.find((i) => i.key === arg);
        if (item?.savedTo && fs.existsSync(item.savedTo)) shell.showItemInFolder(item.savedTo);
        return Boolean(item?.savedTo);
      }
      case 'openFolder': {
        if (remote) return false;
        await executeConnectorAction('chat_files', 'open_folder', {});
        return true;
      }
      case 'pickFolder': {
        if (remote) return view();
        const res = await dialog.showOpenDialog({ title: 'Where to keep files from your chats', properties: ['openDirectory', 'createDirectory'], defaultPath: chatFilesFolder() });
        if (!res.canceled && res.filePaths[0]) {
          getStore().updateState((d) => {
            d.connectorConfigs.chat_files = { ...(d.connectorConfigs.chat_files || {}), folder: res.filePaths[0] };
          });
          broadcastState();
        }
        return view();
      }
      case 'setConfig': {
        if (remote || !arg || typeof arg !== 'object') return view();
        const patch = arg as Record<string, unknown>;
        const allowed = ['autoScan', 'everyHours', 'kinds', 'channels', 'autoKeepDocuments', 'on', 'others'];
        getStore().updateState((d) => {
          const next = { ...(d.connectorConfigs.chat_files || {}) } as Record<string, unknown>;
          for (const k of allowed) if (k in patch) next[k] = patch[k];
          d.connectorConfigs.chat_files = { ...readConfig(next) };
        });
        tidyChatFiles();
        broadcastState();
        return view();
      }
      default: return null;
    }
  });
  // ---------- Meetings plugin (registered in electron/ipc/builtinAppsIpc.ts) ----------
  registerMeetingsIpc(handleIpc, allowFile);

  handleIpc('orion:openMicSettings', () =>
    shell.openExternal(isWindows ? 'ms-settings:privacy-microphone' : 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone')
  );

  handleIpc('orion:cancelMessage', (_e, requestId: string) => {
    if (typeof requestId === 'string' && /^reply-[a-z0-9-]{1,80}$/i.test(requestId)) {
      cancelledRequests.add(requestId);
      // Forget it eventually even if the request never reaches the end
      setTimeout(() => cancelledRequests.delete(requestId), 10 * 60_000);
    }
  });

  // Settings → Profile → Followed sources: the remove button
  handleIpc('orion:unfollowSource', (_e, platform: FollowPlatform, target: string) => {
    if ((platform !== 'youtube' && platform !== 'x') || typeof target !== 'string' || !target.trim()) return { ok: false };
    const res = unfollowSource(platform, target);
    clearWidgetCache();
    invalidateRecommendations();
    broadcastState();
    return { ok: res.youtube.length + res.x.length > 0 };
  });
  // ---------- Offline voice models (Kokoro voice, wake word) ----------
  const isLocalModel = (id: unknown): id is LocalModelId => id === 'kokoro' || id === 'wakeword' || id === 'whisper';
  handleIpc('orion:localModels:status', () => ({ kokoro: localModelStatus('kokoro'), wakeword: localModelStatus('wakeword'), whisper: localModelStatus('whisper') }));
  handleIpc('orion:localModels:download', async (e, id: LocalModelId) => {
    if (!isLocalModel(id)) return null;
    const sender = e?.sender as Electron.WebContents | undefined;
    const status = await downloadLocalModel(id, (st) => {
      if (sender && !sender.isDestroyed()) sender.send('orion:localModels:progress', st);
    });
    if (id === 'kokoro' && status.installed) {
      warmUpKokoro();
      broadcastState();
    }
    return status;
  });
  handleIpc('orion:localModels:remove', (_e, id: LocalModelId) => (isLocalModel(id) ? removeLocalModel(id) : null));

  // ---------- "Hey Hollo" (desktop window only: the phone has its own assistant button) ----------
  handleIpc('orion:wake:start', () => {
    const state = getStore().getState();
    if (!state.voice.wakeWord || featureMode(state.capabilities, 'voice') === 'off') return { ok: false, error: 'off' };
    return startWakeWord(wakePhrases(state.voice.wakePhrase, assistantNameOf(state)), state.voice.wakeSensitivity || 'normal');
  });
  handleIpc('orion:wake:reset', () => resetWakeWord());
  handleIpc('orion:wake:stop', () => stopWakeWord());
  ipcMain.on('orion:wake:audio', (e, samples: Float32Array) => {
    if (!(samples instanceof Float32Array) || samples.length > 16000) return;
    const heard = feedWakeAudio(samples);
    if (heard && !e.sender.isDestroyed()) e.sender.send('orion:wake:heard', { phrase: heard });
  });

  handleIpc('orion:stt:status', () => localWhisperStatus());
  handleIpc('orion:stt:restart', () => restartLocalWhisper());
  handleIpc('orion:stt:install', () => installLocalWhisper());

  handleIpc('orion:stt:transcribe', (_e, wav: Uint8Array, language?: 'en-US') => {
    const state = getStore().getState();
    const voice = language === 'en-US' ? { ...state.voice, sttLang: language } : state.voice;
    return transcribeSpeech({ ...state, voice }, Buffer.from(wav));
  });

  handleIpc('orion:azureConnect', async () => {
    const res = await connectAzureSpeechViaCli(getStore().getState());
    if (res.ok && res.key && res.region) {
      getStore().updateState((d) => {
        d.credentials.azureSpeechKey = res.key!;
        d.credentials.azureSpeechRegion = res.region!;
        d.credentials.azureSpeechResource = res.resource || '';
        d.credentials.azureSpeechResourceGroup = res.resourceGroup || '';
        if (d.voice.ttsProvider === 'edge') d.voice.ttsProvider = 'auto';
      });
      broadcastState();
    }
    // Never send the key itself back to the renderer
    return { ok: res.ok, detail: res.detail };
  });

  handleIpc('orion:updateCredentials', (_e, patch: Partial<ProviderCredentials>) => {
    getStore().updateState((d) => {
      d.credentials = { ...d.credentials, ...patch };
    });
    broadcastState();
    return getStore().getState().credentials;
  });

  handleIpc('orion:updateRoutingPolicy', (_e, policy: RoutingPolicy) => {
    getStore().updateState((d) => {
      if (policy === 'privacy_strict') d.modelRoutingMode = 'local_only';
      else if (['balanced', 'local_first', 'frontier_max', 'cost_saver'].includes(policy)) d.routingPolicy = policy;
    });
    broadcastState();
    return getStore().getState();
  });

  handleIpc('orion:setModelRoutingMode', (_e, mode: unknown) => {
    if (!isModelRoutingMode(mode)) throw new Error('Unknown model routing mode');
    return changeModelRoutingMode(mode);
  });

  handleIpc('orion:updateRoutingRule', (_e, rule: RoutingRule) => {
    getStore().updateState((d) => {
      const idx = d.routingRules.findIndex((r) => r.category === rule.category);
      if (idx >= 0) d.routingRules[idx] = rule;
    });
    broadcastState();
    return getStore().getState();
  });

  handleIpc('orion:toggleModel', (_e, modelId: string, enabled: boolean) => {
    getStore().updateState((d) => {
      const m = d.models.find((x) => x.id === modelId);
      if (m) m.enabled = enabled;
    });
    broadcastState();
    return getStore().getState();
  });

  handleIpc('orion:getProviderHealth', async (_e, forceRefresh = false) => {
    return getAllProviderHealth(getStore().getState(), forceRefresh);
  });

  handleIpc('orion:startLmStudio', async () => {
    return startLmStudioServer();
  });

  handleIpc(
    'orion:simulateRoute',
    async (
      _e,
      prompt: string,
      overrideModelId?: string,
      overrideProvider?: ProviderId,
      overrideModelName?: string,
      reasoningEffort?: ReasoningEffort
    ) => {
      const state = getStore().getState();
      const health = await getRoutingProviderHealth(state, prompt);
      return planRoute(
        prompt,
        state,
        health,
        overrideModelId,
        overrideProvider,
        overrideModelName,
        reasoningEffort
      );
    }
  );

  registerEnglishPracticeIpc(handleIpc, broadcastState, (event) =>
    broadcast('orion:stream', { ...event, text: visibleStreamText(String(event.text || '')) }),
  );

  handleIpc('orion:createConversation', (_e, title?: string) => {
    const conv = {
      id: `conv-${crypto.randomUUID()}`,
      title: title || 'New Conversation',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    getStore().updateState((d) => {
      d.conversations.unshift(conv);
      d.activeConversationId = conv.id;
    });
    broadcastState();
    return conv;
  });

  handleIpc('orion:selectConversation', (_e, convId: string) => {
    const store = getStore();
    if (!store.getState().conversations.some((c) => c.id === convId)) throw new Error('This chat is no longer available.');
    store.updateState((d) => { d.activeConversationId = convId; });
    broadcastState();
    return store.getState();
  });

  // ── Chats: stories, continuing one, tidied noise (engine/chatThreads.ts) ──
  handleIpc('orion:chats:continue', (_e, threadId: string) => { const s = continueThread(String(threadId)); broadcastState(); return s; });
  handleIpc('orion:chats:leave', (_e, convId: string) => { const s = leaveThread(String(convId)); broadcastState(); return s; });
  handleIpc('orion:chats:setDone', (_e, threadId: string, done: boolean) => { const s = setThreadDone(String(threadId), Boolean(done)); broadcastState(); return s; });
  handleIpc('orion:chats:toggleItem', (_e, threadId: string, itemId: string) => { const s = toggleThreadItem(String(threadId), String(itemId)); broadcastState(); return s; });
  handleIpc('orion:chats:restore', (_e, ids: string[]) => { const s = restoreNoise(Array.isArray(ids) ? ids.map(String).slice(0, 200) : []); broadcastState(); return s; });
  handleIpc('orion:chats:tend', async () => { await tendChatThreads(broadcastState); return getStore().getState(); });

  handleIpc('orion:renameConversation', (_e, convId: string, title: string) => {
    const name = typeof title === 'string' ? title.trim().replace(/\s+/g, ' ').slice(0, 100) : '';
    if (!name) throw new Error('Enter a name for this chat.');
    const store = getStore();
    store.updateState((d) => {
      const thread = d.conversations.find((c) => c.id === convId);
      if (!thread) throw new Error('This chat is no longer available.');
      thread.title = name;
    });
    broadcastState();
    return store.getState();
  });

  handleIpc('orion:deleteConversation', (_e, convId: string) => {
    getStore().updateState((d) => {
      d.conversations = d.conversations.filter((c) => c.id !== convId);
      if (d.conversations.length === 0) {
        const fresh = {
          id: `conv-${Date.now()}`,
          title: 'New Conversation',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
        };
        d.conversations.push(fresh);
      }
      if (!d.conversations.some((c) => c.id === d.activeConversationId)) {
        d.activeConversationId = d.conversations[0].id;
      }
    });
    broadcastState();
    return getStore().getState();
  });

  // ── Pictures in the chat ──
  const chatImagesDir = () => path.join(app.getPath('userData'), 'chat-images');
  const saveChatImage = (img: ChatImageInput): string => {
    const id = `img-${crypto.randomUUID()}.${img.mime.split('/')[1].replace('jpeg', 'jpg')}`;
    try {
      fs.mkdirSync(chatImagesDir(), { recursive: true });
      fs.writeFileSync(path.join(chatImagesDir(), id), Buffer.from(img.data, 'base64'));
    } catch (err) {
      console.warn('[Hollo] could not keep the picture', err);
    }
    return id;
  };
  const loadChatImages = (ids: string[]): ChatImageInput[] => ids.flatMap((id) => {
    if (!/^img-[a-f0-9-]{36}\.(jpg|png|webp|gif)$/.test(id)) return [];
    try {
      const ext = id.split('.').pop()!;
      return [{ mime: `image/${ext === 'jpg' ? 'jpeg' : ext}`, data: fs.readFileSync(path.join(chatImagesDir(), id)).toString('base64') }];
    } catch {
      return [];
    }
  });
  const chatFilesDir = () => path.join(app.getPath('userData'), 'chat-files');
  /** Keep what was read from a file, so follow-up questions can use it without reading it again */
  const saveChatFile = (r: Awaited<ReturnType<typeof readFiles>>[number]): { id: string; name: string; kind: string; error?: string } => {
    const id = `file-${crypto.randomUUID()}.txt`;
    if ('error' in r) return { id: '', name: r.name, kind: 'error', error: r.error };
    try {
      fs.mkdirSync(chatFilesDir(), { recursive: true });
      fs.writeFileSync(path.join(chatFilesDir(), id), JSON.stringify(r));
    } catch (err) {
      console.warn('[Hollo] could not keep the file text', err);
    }
    return { id, name: r.name, kind: r.kind };
  };
  const loadChatFiles = (ids: string[]): ReadFile[] => ids.flatMap((id) => {
    if (!/^file-[a-f0-9-]{36}\.txt$/.test(id)) return [];
    try {
      return [JSON.parse(fs.readFileSync(path.join(chatFilesDir(), id), 'utf8')) as ReadFile];
    } catch {
      return [];
    }
  });
  /**
   * A message with pictures or files (or a follow-up about the ones just discussed). Pictures go to a
   * model that can see; file text is read here and answered by a local model when there is one.
   */
  const answerAttachmentTurn = async (
    convId: string, userMsg: ChatMessage,
    att: { images: ChatImageInput[]; imageIds: string[]; files: Array<ReadFile | { name: string; error: string }>; fileIds: string[] },
    history: Array<{ role: ChatMessage['role']; content: string }>,
  ): Promise<ChatMessage> => {
    const store = getStore();
    const conv = store.getState().conversations.find((c) => c.id === convId);
    const he = /[֐-׿]/.test(userMsg.content) || (!userMsg.content && Boolean(conv?.messages.slice(-4).some((m) => /[֐-׿]/.test(m.content))));
    const isPrivate = Boolean(conv?.private);
    const mode = store.getState().modelRoutingMode;
    const turns = history.filter((m): m is { role: 'user' | 'assistant'; content: string } => m.role === 'user' || m.role === 'assistant');
    const context = att.files.length ? filesContext(att.files) : '';
    const question = userMsg.content || (att.images.length ? '' : 'Summarize this briefly: what it is and what matters in it.');
    const reply: ChatMessage = { id: `msg-a-${Date.now()}`, role: 'assistant', timestamp: Date.now(), content: '' };
    const done = (text: string, seen?: { label: string; local: boolean }) => {
      reply.content = text;
      if (seen) reply.vision = { ...seen, imageIds: att.imageIds, ...(att.fileIds.length ? { fileIds: att.fileIds } : {}) };
      store.updateState((d) => {
        const target = d.conversations.find((c) => c.id === convId);
        if (target) {
          target.messages.push(reply);
          target.updatedAt = Date.now();
        }
      });
      broadcastState();
      return reply;
    };

    if (att.images.length) {
      const prompt = context ? `${context}\n\n${question || 'What is in this picture?'}` : question;
      const res = await answerAboutImages(store.getState(), prompt, att.images, turns, { privateOnly: isPrivate });
      if (!('error' in res)) return done(res.text, { label: res.label, local: res.local });
      return done(res.error === 'none'
        ? isPrivate || mode === 'local_only'
          ? he ? 'אין לי כרגע מודל מקומי שיודע לראות תמונות, והשיחה הזאת נשארת על המחשב. אפשר לטעון ב-LM Studio מודל עם ראייה (למשל Gemma 4) ולנסות שוב.'
            : "There's no local model that can see pictures right now, and this conversation stays on this computer. Load a vision model in LM Studio (Gemma 4, for example) and try again."
          : he ? 'אין לי כרגע מודל שיודע לראות תמונות. אפשר לטעון ב-LM Studio מודל עם ראייה (למשל Gemma 4), או לחבר מפתח של Gemini, Claude או OpenAI בהגדרות → מודלים.'
            : "I don't have a model that can see pictures yet. Load a vision model in LM Studio (Gemma 4, for example), or add a Gemini, Claude or OpenAI key in Settings → Models."
        : he ? `לא הצלחתי לקרוא את התמונה כרגע. ${res.detail || ''}`.trim() : `I couldn't read the picture right now. ${res.detail || ''}`.trim());
    }

    const readable = att.files.filter((f): f is ReadFile => !('error' in f));
    if (!readable.length) {
      const why = att.files.map((f) => ('error' in f ? `${f.name}: ${f.error}` : f.name)).join('; ');
      return done(he ? `לא הצלחתי לקרוא את הקובץ. ${why}` : `I couldn't read the file. ${why}`);
    }
    const prompt = [
      'The user attached the files below. They were read on this computer; answer from them. Quote numbers and names exactly as they appear, and say when something is not in the file.',
      context,
      `User question: ${question}`,
    ].join('\n\n');
    // Files often hold personal data: a local model reads them first. Only when there is none, and the
    // chat is not private or "local only", a cloud model may answer (and the answer says so).
    let res: Awaited<ReturnType<typeof routeAndExecute>> | null = null;
    try {
      res = await routeAndExecute(prompt, turns, store.getState(), { privateData: true });
    } catch {
      res = null;
    }
    if ((!res || !res.text.trim()) && !isPrivate && mode !== 'local_only') {
      res = await routeAndExecute(prompt, turns, store.getState(), {}).catch(() => null);
    }
    if (!res || !res.text.trim()) {
      return done(he ? 'קראתי את הקובץ, אבל אין לי כרגע מודל זמין שיענה עליו. בדוק ש-LM Studio פתוח עם מודל טעון.'
        : 'I read the file, but no model is available to answer right now. Check that LM Studio is open with a model loaded.');
    }
    const used = res.routing.selectedModel;
    const local = used ? isLocalProvider(used.provider) : true;
    return done(res.text.trim(), { label: used?.modelName || used?.id || 'local model', local });
  };

  handleIpc(
    'orion:sendMessage',
    async (
      e,
      payload: {
        prompt: string;
        projectJob?: ProjectJobRequest;
        conversationId?: string;
        overrideModelId?: string;
        overrideProvider?: ProviderId;
        overrideModelName?: string;
        reasoningEffort?: ReasoningEffort;
        forceDelegate?: boolean;
        voiceMode?: boolean;
        requestId?: string;
        liveCall?: boolean;
        /** Pictures attached to this message: the full one (scaled to ~1600 px) and a small preview */
        images?: Array<{ mime: string; data: string; thumb?: string }>;
        /** Files to read: PDF, Excel, Word, CSV, text */
        files?: Array<{ name: string; mime: string; data: string }>;
      }
    ) => {
      const store = getStore();
      const state = store.getState();
      const convId = payload.conversationId ?? state.activeConversationId;
      const conv = state.conversations.find((c) => c.id === convId);
      if (!conv) throw new Error('This chat is no longer available. Open a chat and send your message again.');
      const previous = conv.messages.at(-1);
      // tidied noise and "Back to an earlier chat" cards are not part of the talk
      const history = conv.messages.filter((m) => !m.noise && !m.resume).slice(-10).map(({ role, content }) => ({ role, content }));
      const story = conv.threadId ? state.chatThreads?.find((t) => t.id === conv.threadId) : undefined;

      const images = cleanImages(payload.images);
      const thumbs = Array.isArray(payload.images) ? payload.images.map((x) => (typeof x?.thumb === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(x.thumb) && x.thumb.length < 200_000 ? x.thumb : '')) : [];
      const imageRefs = images.map((img, i) => ({ id: saveChatImage(img), thumb: thumbs[i] || '' }));
      // Files (PDF, Excel, Word, CSV, text) are read into text right here, on this computer
      const readFilesResult = await readFiles(cleanFiles(payload.files));
      const fileRefs = readFilesResult.map(saveChatFile);
      const userMsg: ChatMessage = {
        id: `msg-u-${crypto.randomUUID()}`,
        role: 'user',
        content: String(payload.prompt || '').trim(),
        timestamp: Date.now(),
        ...(story ? { threadId: story.id } : {}),
        ...(imageRefs.length ? { images: imageRefs } : {}),
        ...(fileRefs.length ? { files: fileRefs } : {}),
      };

      store.updateState((d) => {
        const target = d.conversations.find((c) => c.id === conv.id);
        if (target) {
          if (['New Conversation', 'Welcome', 'Hollo Command Session'].includes(target.title) && !target.messages.some((m) => m.role === 'user')) {
            target.title = userMsg.content.replace(/\s+/g, ' ').slice(0, 64) || (userMsg.images?.length ? 'Picture' : userMsg.files?.[0]?.name || target.title);
          }
          target.messages.push(userMsg);
          target.updatedAt = Date.now();
        }
      });
      broadcastState();

      // The Projects form names the exact folder and tool. Prepare the same approval as a chat
      // coding request without guessing intent or treating the task as another chat command.
      if (payload.projectJob) {
        const { project, tool, model, reasoningEffort } = payload.projectJob;
        const ref = listLocalProjects(state).find((p) => p.folder === project);
        const tools = availableTools(state);
        const options = projectRunOptions(tool, model, reasoningEffort);
        let content = '';
        let pendingActions: PendingAction[] | undefined;
        if (conv.private || isPrivateQuery(state, userMsg.content) || scanPromptPrivacy(userMsg.content, false).forceLocal) {
          content = 'Open a regular chat to start a project job.';
        } else if (state.connectorEnabled.projects === false || state.plugins?.projects === false) {
          content = 'Projects is turned off.';
        } else if (!ref || !userMsg.content) {
          content = 'Choose an available project and describe the work.';
        } else if (!Object.hasOwn(tools, tool) || !tools[tool]) {
          content = 'That coding agent is unavailable on this computer.';
        } else if ('error' in options) {
          content = options.error;
        } else {
          const act = { connector: 'projects', action: 'start_job', params: { project: ref.folder, task: userMsg.content, tool, ...options, conversationId: conv.id } };
          const description = describeAction(act);
          content = `${description.label}?`;
          pendingActions = [{ id: `act-job-${crypto.randomUUID()}`, ...act, ...description, status: 'pending' }];
        }
        const reply: ChatMessage = { id: `msg-a-${crypto.randomUUID()}`, role: 'assistant', timestamp: Date.now(), content, pendingActions };
        store.updateState((d) => {
          const target = d.conversations.find((c) => c.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      // A picture (or a follow-up question about the one just discussed): a model that can see answers it
      const followUp = !images.length && !fileRefs.length && previous?.vision && Date.now() - previous.timestamp < 30 * 60_000
        && !/^(?:new topic|נושא חדש)/i.test(userMsg.content) ? previous.vision : undefined;
      if (images.length || fileRefs.length || followUp) {
        const imageIds = followUp ? followUp.imageIds : imageRefs.map((r) => r.id);
        const fileIds = followUp ? followUp.fileIds || [] : fileRefs.map((r) => r.id).filter(Boolean);
        return answerAttachmentTurn(conv.id, userMsg, {
          images: followUp ? loadChatImages(imageIds) : images,
          imageIds,
          files: followUp ? loadChatFiles(fileIds) : readFilesResult,
          fileIds,
        }, history);
      }

      // "Don't disturb me for two hours" / "אל תפריע לי עד 5" / "אפשר להפריע": do not disturb, read here
      const dndIntent = payload.forceDelegate || images.length ? null : parseDndIntent(userMsg.content, new Date(), store.getState().profile?.wakeTime);
      if (dndIntent) {
        const he = /[\u0590-\u05FF]/.test(userMsg.content);
        let content: string;
        if (dndIntent.action === 'on') {
          content = dndOnText(startDnd(dndIntent.until).until, he);
        } else if (dndIntent.action === 'off') {
          const held = endDnd();
          announceHeld(held);
          const sum = held.length ? heldSummary(held, he) : null;
          content = `${dndOffText(held.length, he)}${sum ? `\n\n${sum.body}` : ''}`;
        } else {
          const dnd = store.getState().dnd;
          content = isDndOn() && dnd ? (he ? `כן, מצב אל תפריע פעיל ${untilText(dnd.until, true)}.` : `Yes, do not disturb is on ${untilText(dnd.until, false)}.`) : he ? 'לא, מצב אל תפריע כבוי.' : 'No, do not disturb is off.';
        }
        const reply: ChatMessage = { id: `msg-dnd-${crypto.randomUUID()}`, role: 'assistant', timestamp: Date.now(), content };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      // "Stop suggesting deals" / "תפסיק להציע לי מבצעים, ובערב רק דברים חשובים": Settings → Suggestions, said in chat
      const suggestCmd = payload.forceDelegate || images.length ? null : parseSuggestionCommand(userMsg.content, allKinds(suggestionGroups(
        allPlugins().filter((p) => pluginSuggests(store.getState(), p)), store.getState().helpers || [])));
      if (suggestCmd) {
        const he = /[\u0590-\u05FF]/.test(userMsg.content);
        store.updateState((d) => {
          d.suggestionPrefs = cleanPrefs(applyCommand(d.suggestionPrefs, suggestCmd));
        });
        const content = (he ? 'בסדר. ככה הבנתי:\n' : 'Okay. This is how I understood it:\n')
          + suggestCmd.lines.map((l) => `• ${l}`).join('\n')
          + (he ? '\n\nאפשר לשנות או לבטל ב-Settings → Suggestions.' : '\n\nYou can change or undo it in Settings → Suggestions.');
        const reply: ChatMessage = { id: `msg-suggest-${crypto.randomUUID()}`, role: 'assistant', timestamp: Date.now(), content };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      // "Summarize my day" / "סכם לי את היום": tonight's evening summary, the same one the evening card plays
      if (!payload.forceDelegate && !images.length && isEveningSummaryRequest(userMsg.content)) {
        const summary = await getEveningSummary().catch(() => null);
        if (summary?.text) {
          markEveningSpoken();
          const reply: ChatMessage = { id: `msg-evening-${crypto.randomUUID()}`, role: 'assistant', timestamp: Date.now(), content: summary.text };
          store.updateState((draft) => {
            const target = draft.conversations.find((item) => item.id === conv.id);
            if (!target) return;
            target.messages.push(reply);
            target.updatedAt = reply.timestamp;
          });
          broadcastState();
          return reply;
        }
      }

      const mode = parseModelModeCommand(userMsg.content, state.assistantName);
      if (mode) {
        changeModelRoutingMode(mode, false);
        const reply: ChatMessage = {
          id: 'msg-mode-' + crypto.randomUUID(),
          role: 'assistant',
          timestamp: Date.now(),
          content: modelModeReply(mode, /[\u05D0-\u05EA]/.test(userMsg.content)),
        };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      // "Stop following @channel on YouTube" / "תפסיק לעקוב אחרי @x בטוויטר"
      const unfollow = payload.forceDelegate ? null : parseUnfollowIntent(userMsg.content, state.assistantName);
      if (unfollow) {
        const hebrew = detectSpeechLang(userMsg.content) === 'he';
        const { youtube: ytGone, x: xGone } = unfollowSource(unfollow.platform, unfollow.target);
        const gone = [...ytGone.map((c) => `${c} (YouTube)`), ...xGone.map((h) => `${h} (X)`)];
        const reply: ChatMessage = {
          id: `msg-unfollow-${crypto.randomUUID()}`,
          role: 'assistant',
          timestamp: Date.now(),
          content: gone.length
            ? hebrew ? `הפסקתי לעקוב אחרי ${gone.join(', ')}. הפוסטים שלהם לא יופיעו יותר בפיד.` : `Stopped following ${gone.join(', ')}. Their posts won't show up in your feed any more.`
            : hebrew ? `לא מצאתי את ${unfollow.target} ברשימת המקורות שבמעקב. הרשימה נמצאת בהגדרות → פרופיל → מקורות במעקב.` : `${unfollow.target} isn't among the sources you follow. The list is in Settings → Profile → Followed sources.`,
        };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (target) {
            target.messages.push(reply);
            target.updatedAt = reply.timestamp;
          }
        });
        if (gone.length) {
          clearWidgetCache();
          invalidateRecommendations();
        }
        broadcastState();
        return reply;
      }

      const pendingYouTube = previous?.id.startsWith('msg-youtube-channel-') &&
        /^(?:@[^\s]+|https?:\/\/(?:www\.|m\.)?youtube\.com\/[^\s]+)[.!?]*$/i.test(userMsg.content);
      const youtube = !payload.forceDelegate && (parseYouTubeTrackingIntent(userMsg.content, state.assistantName)
        ?? (pendingYouTube ? parseYouTubeTrackingIntent(`Follow ${userMsg.content} on YouTube`) : null));
      if (youtube) {
        const hebrew = detectSpeechLang(pendingYouTube ? previous?.content || userMsg.content : userMsg.content) === 'he';
        const added = youtube.channel ? await followYouTubeChannel(youtube.channel) : false;
        const reply: ChatMessage = {
          id: `msg-youtube-${added ? 'tracking' : 'channel'}-${crypto.randomUUID()}`,
          role: 'assistant',
          timestamp: Date.now(),
          content: added
            ? hebrew ? `שמרתי את ${youtube.channel} במקורות YouTube שבמעקב. הסרטונים שלו יופיעו בפיד בדשבורד.`
              : `Saved ${youtube.channel} to your followed YouTube channels. Its videos will appear in your Dashboard feed.`
            : youtube.channel
              ? hebrew ? 'לא הצלחתי לאמת את הערוץ הזה. בדוק את הקישור או את שם המשתמש.' : 'I could not verify that channel. Check the link or @handle.'
              : hebrew ? 'שלח את שם המשתמש עם שטרודל או קישור לערוץ YouTube.' : 'Send the YouTube @handle or channel link.',
        };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (target) {
            target.messages.push(reply);
            target.updatedAt = reply.timestamp;
          }
        });
        if (added) {
          clearWidgetCache();
          invalidateRecommendations();
        }
        broadcastState();
        return reply;
      }

      const pending = previous?.automationDraft && Date.now() - previous.timestamp < 10 * 60_000
        ? previous.automationDraft : undefined;
      const alternatives = userMsg.content.split(/\s+(?:או|or)\s+/i);
      const alternativeSchedules = alternatives.length > 1 ? alternatives.map((choice) => parseAutomationCadence(choice)) : [];
      const multipleTimes = alternativeSchedules.length > 1 && alternativeSchedules.every(Boolean);
      const cadence = multipleTimes ? null : parseAutomationCadence(userMsg.content);
      const pendingX = pending?.kind === 'x' ? pending : undefined;
      const suppliedHandle = pendingX || previous?.id.startsWith('msg-x-profile-') ? parseXProfile(userMsg.content) : undefined;
      const editFrequency = /^(?:please\s+)?(?:change|update|set)\b.*\b(?:frequency|schedule|check)|^(?:בבקשה\s+)?(?:שנה|תשנה|עדכן|תעדכן|קבע|תקבע)\s+.*(?:תדירות|תזמון|בדיק)/iu.test(userMsg.content);
      const cadenceFollowUp = (cadence || multipleTimes) && /^(?:אפשר\s+|בבקשה\s+|בוא\s+)?(?:כל |פעם |every |daily|hourly)/i.test(userMsg.content);
      const explicitTarget = editFrequency ? parseXProfile(userMsg.content.match(/(?:^|\s)@[a-z0-9_]{1,15}(?![a-z0-9_])/i)?.[0] || '') : undefined;
      const earlierX = (cadenceFollowUp || (editFrequency && !explicitTarget)) && !pending
        ? [...conv.messages].slice(-12, -1).reverse().find((item) =>
          item.role === 'user' && parseXTrackingIntent(item.content, state.assistantName)?.handle)
        : undefined;
      const contextHandle = earlierX ? parseXTrackingIntent(earlierX.content, state.assistantName)?.handle : undefined;
      const updateTiming = Boolean((explicitTarget || contextHandle) && (editFrequency || cadenceFollowUp));
      const xTracking = payload.forceDelegate ? null : parseXTrackingIntent(userMsg.content, state.assistantName)
        ?? (updateTiming ? { handle: explicitTarget || contextHandle }
          : suppliedHandle || (pendingX && (cadence || multipleTimes)) ? { handle: suppliedHandle || pendingX?.handle } : null);
      const routineCommand = userMsg.content.match(/^(?:please\s+)?(?:create|set up|add) (?:an? )?automation(?: to)?\s+(.+)$/i)
        ?? userMsg.content.match(/^(?:בבקשה\s+)?(?:תיצור|צור|תגדיר|הגדר|תוסיף)\s+אוטומציה\s+(.+)$/);
      const routine = !payload.forceDelegate && (routineCommand?.[1] || (pending?.kind === 'routine' && cadence ? pending.prompt : undefined));
      if (xTracking || routine) {
        const handle = xTracking?.handle;
        const hebrew = detectSpeechLang(pending ? previous?.content || userMsg.content : userMsg.content) === 'he';
        const timestamp = Date.now();
        const reply: ChatMessage = { id: `msg-automation-${crypto.randomUUID()}`, role: 'assistant', timestamp, content: '' };
        let saved = false;
        store.updateState((draft) => {
          const existing = handle ? draft.automations.find((rule) => rule.xProfile?.handle === handle) : undefined;
          const timing = cadence ?? (xTracking ? pendingX?.timing : undefined)
            ?? (existing && !updateTiming && !multipleTimes ? { schedule: existing.schedule } : undefined);
          if (xTracking && !handle) {
            reply.content = hebrew ? 'מה שם המשתמש ב־X? אפשר לשלוח ‎@שם או קישור לפרופיל.'
              : 'Which X profile? Send its @handle or profile link.';
            reply.automationDraft = { kind: 'x', timing };
          } else if (!timing) {
            const choices = multipleTimes
              ? alternativeSchedules.map((choice) => automationTimeText(choice?.schedule, hebrew)).join(hebrew ? ' או ' : ' or ')
              : '';
            reply.content = choices ? (hebrew ? `איזו תדירות לבחור? ${choices}?` : `Which schedule should I use? ${choices}?`)
              : hebrew ? 'כל כמה זמן להריץ? למשל כל חצי שעה, כל שעה, כל יום ב־9:00, או רק בהפעלה ידנית.'
                : 'How often should it run? For example, every 30 minutes, every hour, daily at 09:00, or manually.';
            reply.automationDraft = handle ? { kind: 'x', handle } : { kind: 'routine', prompt: String(routine) };
          } else {
            const text = String(routine || '');
            const connectorIds = [
              /weather|מזג/i.test(text) ? 'weather' : '',
              /schedule|calendar|tasks|family|יומן|משפח|משימות/i.test(text) ? 'calendar' : '',
              /feeds|youtube|podcasts?|יוטיוב|פודקאסט|פידים/i.test(text) ? 'feeds' : '',
              /my teams|fixtures|לוח משחקים|הקבוצות שלי/i.test(text) ? 'sports' : '',
            ].filter(Boolean);
            const config = applyAutomationSettings({
              name: existing?.name || (handle ? `X · @${handle}` : text.slice(0, 64)),
              description: existing?.description || (handle ? hebrew ? 'עדכונים על פוסטים חדשים' : 'Updates on new posts' : ''),
              trigger: timing.schedule ? 'schedule' : 'manual',
              schedule: timing.schedule,
              connectorIds,
              promptTemplate: text,
              enabled: true,
              xHandle: handle,
            }, existing);
            const id = existing?.id || `auto-${crypto.randomUUID()}`;
            const index = existing ? draft.automations.indexOf(existing) : -1;
            if (index >= 0) draft.automations[index] = { ...config, id };
            else draft.automations.unshift({ ...config, id });
            saved = true;
            const timingText = automationTimeText(timing.schedule, hebrew);
            const wantsXConnection = handle && !(draft.connectorEnabled.feeds && draft.connectorConfigs.feeds?.useSignedInX);
            reply.content = hebrew
              ? `שמרתי באוטומציות את ״${config.name}״. תדירות: ${timingText}. ${wantsXConnection ? 'כדי לבדוק פוסטים, צריך להתחבר ל־X בחיבורי הפידים.' : 'אפשר לערוך את הכלל במסך אוטומציות.'}`
              : `Saved “${config.name}” in Automations. ${timingText}. ${wantsXConnection ? 'Sign in to X in the Feeds connection to check posts.' : 'You can edit the rule in Automations.'}`;
          }
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (target) {
            target.messages.push(reply);
            target.updatedAt = timestamp;
          }
        });
        if (saved) clearWidgetCache();
        broadcastState();
        return reply;
      }

      const teamIntent = !payload.forceDelegate ? parseTeamTrackingIntent(userMsg.content, store.getState(), state.assistantName) : null;
      if (teamIntent) {
        const answer = await answerTeamTracking(teamIntent, detectSpeechLang(userMsg.content) === 'he');
        const reply: ChatMessage = {
          id: `msg-team-${Date.now()}`,
          role: 'assistant',
          timestamp: Date.now(),
          content: answer.content,
          toolTrace: [{
            connectorId: 'profile',
            action: answer.action,
            status: answer.ok ? 'ok' : 'error',
            summary: answer.summary,
          }],
        };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      const tracking = parseChatTrackingIntent(userMsg.content, state.assistantName);
      if (tracking) {
        const answer = answerChatTracking(store.getState(), tracking, detectSpeechLang(userMsg.content) === 'he');
        const reply: ChatMessage = {
          id: `msg-tracking-${Date.now()}`,
          role: 'assistant',
          timestamp: Date.now(),
          content: answer.content,
          pendingActions: answer.follow ? [{
            id: `act-tracking-${Date.now()}`,
            connector: 'messages',
            action: 'follow_chat',
            status: 'pending',
            ...answer.follow,
          }] : undefined,
        };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.private = true;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      // Private messages (WhatsApp…): read on this computer, and from here on this whole conversation
      // stays on local models — no cloud model, no web search, no agent missions
      const privateQuestion = isPrivateQuery(store.getState(), userMsg.content);
      const isPrivate = privateQuestion || scanPromptPrivacy(userMsg.content, false).forceLocal ||
        Boolean(store.getState().conversations.find((c) => c.id === conv.id)?.private);

      // Helpers: "create a helper called Zip to hunt flights to Athens", "show my helpers", "Zip, what did you find?"
      // Also when the job is about your chats ("read the kindergarten group"): a helper that reads chats
      // is planned and run on this computer only (helperRunner)
      const helpersOn = !(isPrivate && !privateQuestion) && !payload.forceDelegate && store.getState().connectorEnabled.helpers !== false;
      const helperIntent = helpersOn ? parseHelperIntent(userMsg.content, state.assistantName) : null;
      const askedHelper = helpersOn && !helperIntent ? addressedHelper(userMsg.content, store.getState().helpers || []) : null;
      if ((helperIntent && (helperIntent.action === 'list' || helperIntent.job)) || askedHelper) {
        const he = detectSpeechLang(userMsg.content) === 'he';
        let content: string;
        let pendingActions: PendingAction[] | undefined;
        let helperReport: ChatMessage['helperReport'];
        const codeTask = askedHelper && !isPrivate
          ? parseCodeTask(userMsg.content, askedHelper.name, listLocalProjects().flatMap((p) => [p.title || '', p.folder]).filter(Boolean))
          : null;
        if (askedHelper && codeTask) {
          // "Pixel, fix the login bug in hollo": a coding job in its own branch; it reports when done
          if (e?.remote) {
            const act = { connector: 'helpers', action: 'give_code_task', params: { id: askedHelper.id, project: codeTask.project, task: codeTask.task, conversationId: conv.id } };
            pendingActions = [{ id: `act-helper-code-${Date.now()}`, ...act, ...describeAction(act), status: 'pending' }];
            content = he ? `לתת ל${askedHelper.name} לעבוד על ${codeTask.project}? הוא יעבוד בענף נפרד וידווח לי כשיסיים.` : `Let ${askedHelper.name} work on ${codeTask.project}? It works on its own branch and reports to me when done.`;
          } else {
            const r = await giveCodeTask(askedHelper.id, codeTask.project, codeTask.task, { conversationId: conv.id });
            content = r.ok
              ? (he ? `${askedHelper.name} התחיל לעבוד על ${codeTask.project}. הוא עובד בענף נפרד, לא דוחף כלום, וידווח לי כשיסיים.` : `${askedHelper.name} started on ${codeTask.project}. It works on its own branch, pushes nothing, and reports to me when done.`)
              : r.summary;
            helperReport = { at: Date.now(), summary: r.ok ? (he ? 'התחלתי לעבוד.' : 'On it.') : r.summary, ...helperBadge(askedHelper), status: 'checked' };
          }
        } else if (askedHelper) {
          const answer = await askHelper(askedHelper, userMsg.content, isPrivate);
          content = answer;
          helperReport = { at: Date.now(), summary: answer, ...helperBadge(askedHelper), status: 'checked' };
        } else if (helperIntent?.action === 'list') {
          content = helpersListText(store.getState().helpers || [], he, true);
        } else if (helperIntent?.action === 'create' && e?.remote) {
          // From the phone, a new helper waits for your OK, like every other change
          const act = { connector: 'helpers', action: 'create_helper', params: { job: helperIntent.job, name: helperIntent.name, conversationId: conv.id } };
          pendingActions = [{ id: `act-helper-${Date.now()}`, ...act, ...describeAction(act), status: 'pending' }];
          content = he ? `ליצור עוזר${helperIntent.name ? ` בשם ${helperIntent.name}` : ''} שיעשה את זה ברקע וידווח לי?` : `Make a helper${helperIntent.name ? ` called ${helperIntent.name}` : ''} that does this in the background and reports to me?`;
        } else {
          const { helper, watch } = await createHelper({ job: helperIntent!.action === 'create' ? helperIntent!.job : '', name: helperIntent!.action === 'create' ? helperIntent!.name : undefined, conversationId: conv.id });
          const every = everyText(watch.everyMinutes, he);
          content = he
            ? `הכנתי את **${helper.name}** (${helper.role}). הוא יבדוק ${every}: ${watch.condition}${chatsLine(watch, true)}\nכשהוא ימצא משהו הוא ידווח לי, ואני אגיד לך. אפשר לשנות לו דמות, מודל ותדירות במסך **עוזרים**.`
            : `Meet **${helper.name}** (${helper.role}). It checks ${every}: ${watch.condition}${chatsLine(watch, false)}\nWhen it finds something it reports to me and I tell you. Change its character, model and timing in **Helpers**.`;
          helperReport = { at: Date.now(), summary: he ? 'מתחיל לעבוד. הבדיקה הראשונה רצה עכשיו.' : 'Starting now. The first check is running.', ...helperBadge(helper), status: 'checked' };
        }
        const reply: ChatMessage = { id: `msg-helper-${crypto.randomUUID()}`, role: 'assistant', timestamp: Date.now(), content, pendingActions, helperReport };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      // "Remind me half an hour before the game tomorrow at 22:00": read here, not by the model (it once
      // tried a 1379-minute Mac timer, subtracted the 30 minutes twice, or said "done" without setting it)
      // In a private chat too: it is read here, on this computer, and the reminder stays off Telegram
      const reminderIntent = !payload.forceDelegate && store.getState().connectorEnabled.reminders !== false
        ? parseReminderIntent(userMsg.content, new Date()) : null;
      if (reminderIntent) {
        const he = detectSpeechLang(userMsg.content) === 'he' || /[\u0590-\u05FF]/.test(userMsg.content);
        const params = reminderIntent.eventAt
          ? { text: reminderIntent.text, at: reminderIntent.eventAt, minutesBefore: Math.round((reminderIntent.eventAt - reminderIntent.at) / 60000), conversationId: conv.id, ...(isPrivate ? { private: true } : {}) }
          : { text: reminderIntent.text, at: reminderIntent.at, conversationId: conv.id, ...(reminderIntent.repeat ? { repeat: reminderIntent.repeat } : {}), ...(isPrivate ? { private: true } : {}) };
        let content: string;
        let pendingActions: PendingAction[] | undefined;
        let reminder: ChatMessage['reminder'];
        if (e?.remote) {
          // From the phone, like every other change, it waits for your OK on a card
          const act = { connector: 'reminders', action: 'remind_at', params };
          pendingActions = [{ id: `act-reminder-${Date.now()}`, ...act, ...describeAction(act), status: 'pending' }];
          content = he ? 'לקבוע את התזכורת?' : 'Set this reminder?';
        } else {
          const r = createReminder(params, conv.id, { private: isPrivate });
          if ('error' in r) {
            content = r.error;
          } else {
            content = reminderSetText(r) + (isPrivate ? (he ? '\n(שיחה פרטית: ההתראה תגיע רק במחשב הזה, לא ב-Telegram)' : '\n(Private chat: the alert comes on this computer only, not on Telegram)') : '');
            reminder = { id: r.id, text: r.text, at: r.at, eventAt: r.eventAt, ...(r.repeat ? { repeat: r.repeat } : {}), status: 'set' };
          }
        }
        const reply: ChatMessage = { id: `msg-reminder-${crypto.randomUUID()}`, role: 'assistant', timestamp: Date.now(), content, pendingActions, reminder };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      // "Tell me when flights to Rome drop under $300": a watch that keeps checking in the background
      const watchIntent = !isPrivate && !payload.forceDelegate && store.getState().connectorEnabled.watches !== false &&
        !isParcelQuestion(userMsg.content) ? parseWatchIntent(userMsg.content, state.assistantName) : null;
      if (watchIntent) {
        const he = detectSpeechLang(userMsg.content) === 'he';
        let content: string;
        let pendingActions: PendingAction[] | undefined;
        if (watchIntent.action === 'list') {
          content = listText(store.getState().watches || [], he);
        } else if (e?.remote) {
          // From the phone, a new background task waits for your OK, like every other change
          const act = { connector: 'watches', action: 'create_watch', params: { request: watchIntent.request, conversationId: conv.id } };
          pendingActions = [{ id: `act-watch-${Date.now()}`, ...act, ...describeAction(act), status: 'pending' }];
          content = he ? 'לפתוח מעקב רקע על זה? אבדוק מדי פעם ואודיע לך כשזה קורה.' : 'Start a background watch for this? I’ll keep checking and tell you when it happens.';
        } else {
          const w = await createWatch(watchIntent.request, { conversationId: conv.id });
          const tg = store.getState().connectorConfigs.telegram?.ownerChatId;
          content = he
            ? `פתחתי מעקב: **${w.title}**\nמתי אודיע: ${w.condition}\nבדיקה ${everyText(w.everyMinutes, true)}${w.deep ? ', עם מחקר לעומק' : ''}. הבדיקה הראשונה רצה עכשיו.\n${tg ? 'ההתראה תגיע כאן ובטלגרם.' : 'ההתראה תגיע כהודעה במחשב (אפשר לחבר טלגרם כדי לקבל אותה גם בטלפון).'} אפשר לנהל את זה במסך **מעקבים**.`
            : `Watching: **${w.title}**\nI’ll tell you when: ${w.condition}\nChecking ${everyText(w.everyMinutes, false)}${w.deep ? ' with deep research' : ''}. The first check runs now.\n${tg ? 'Alerts come here and on Telegram.' : 'Alerts come as a notification on this computer (connect Telegram to get them on your phone too).'} Manage it in **Watches**.`;
        }
        const reply: ChatMessage = { id: `msg-watch-${crypto.randomUUID()}`, role: 'assistant', timestamp: Date.now(), content, pendingActions };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }
      // "Build X in project Y (with Codex)": a coding job, after your OK on a card
      const codingOn = !isPrivate && store.getState().connectorEnabled.projects !== false && store.getState().plugins?.projects !== false;
      // The answer to "which project?" right after a coding request
      const draft = codingOn && previous?.codingDraft && Date.now() - previous.timestamp < 15 * 60 * 1000 ? previous.codingDraft : null;
      const draftProject = draft ? matchProject(userMsg.content, listLocalProjects(store.getState())) : null;
      const codingIntent = draft && draftProject
        ? { project: draftProject, tool: draft.tool as CodingTool | undefined, task: draft.task }
        : codingOn ? parseCodingIntent(userMsg.content, listLocalProjects(store.getState())) : null;
      if (codingIntent) {
        const he = detectSpeechLang(userMsg.content) === 'he';
        const tool = codingIntent.tool || defaultTool(store.getState());
        const project = codingIntent.project;
        let content: string;
        let pendingActions: PendingAction[] | undefined;
        let codingDraft: ChatMessage['codingDraft'];
        if (!tool) {
          content = he
            ? 'אין על המק הזה סוכן קוד שאני יכול להפעיל (Claude Code, Codex או Antigravity). אחרי שתתקין אחד מהם, אוכל להריץ אותו על הפרויקט.'
            : 'There is no coding agent on this computer that I can run (Claude Code, Codex or Antigravity). Install one and I can run it on the project.';
        } else if (!project) {
          const names = listLocalProjects(store.getState()).slice(0, 10).map((p) => p.title || p.folder);
          content = he
            ? `על איזה פרויקט לעבוד?${names.length ? ` הפרויקטים שלך: ${names.join(', ')}.` : ' לא מצאתי פרויקטים, אז כדאי לבחור תיקיית פרויקטים בהגדרות של ה-Brain.'}`
            : `Which project should it work on?${names.length ? ` Your projects: ${names.join(', ')}.` : ' I found no projects: set your projects folder in Settings → Brain.'}`;
          if (names.length) codingDraft = { task: codingIntent.task, tool: codingIntent.tool };
        } else {
          const name = project.title || project.folder;
          content = he
            ? `אפתח ענף חדש ב-${name} ואריץ עליו את ${TOOL_LABEL[tool]}. העבודה תיעשה בתיקייה נפרדת, ושום דבר לא יידחף לגיטהאב. להתחיל?`
            : `I'll open a new branch in ${name} and run ${TOOL_LABEL[tool]} on it, in a separate folder. Nothing is pushed. Start?`;
          const act = { connector: 'projects', action: 'start_job', params: { project: project.folder, task: codingIntent.task, tool, conversationId: conv.id } };
          pendingActions = [{ id: `act-job-${Date.now()}`, ...act, ...describeAction(act), status: 'pending' }];
        }
        const reply: ChatMessage = { id: `msg-a-${Date.now()}`, role: 'assistant', timestamp: Date.now(), content, pendingActions, codingDraft };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      // "Research X in depth": Claude Code with its own web search and page reading
      if (!isPrivate && !codingIntent && wantsDeepResearch(userMsg.content) && deepResearchAvailable(store.getState())) {
        const he = detectSpeechLang(userMsg.content) === 'he';
        broadcast('orion:stream', { streamId: payload.requestId || `stream-${Date.now()}`, conversationId: conv.id, text: he ? 'חוקר ברשת… זה לוקח דקה או שתיים.' : 'Researching on the web… this takes a minute or two.', phase: 'answer', done: false });
        const r = await deepResearch(store.getState(), userMsg.content);
        if (r.ok) {
          const reply: ChatMessage = {
            id: `msg-a-${Date.now()}`,
            role: 'assistant',
            timestamp: Date.now(),
            content: r.text,
            sources: r.sources.length ? r.sources : undefined,
            toolTrace: [{ connectorId: 'web_search', action: 'deep_research', status: 'ok', summary: `Claude Code researched it (${r.sources.length} sources)` }],
          };
          store.updateState((draft) => {
            const target = draft.conversations.find((item) => item.id === conv.id);
            if (!target) return;
            target.messages.push(reply);
            target.updatedAt = reply.timestamp;
          });
          broadcastState();
          return reply;
        }
        // Claude couldn't do it: the usual search below still answers
        console.warn('[Hollo] deep research failed:', r.error);
      }

      const musicQuestion = previous && previous.id.startsWith('msg-music-question-') && Date.now() - previous.timestamp < 120000;
      // Playing music straight from the words skips the model, so it also skips the usual check:
      // when Permissions say to ask first, take the normal path, which asks.
      const musicAsks = needsConfirmation({ connector: 'mac_system', action: 'play_music', params: {} } as ParsedOrionAction);
      const music = !isPrivate && !payload.forceDelegate && !musicAsks && (
        parseMacMusicIntent(userMsg.content, state.assistantName) ||
        (musicQuestion && parseMusicAnswer(userMsg.content, detectSpeechLang(previous.content) === 'he'))
      );
      if (music) {
        const played = music.query ? await executeConnectorAction('mac_system', 'play_music', {
          query: music.query,
          service: 'youtube_music',
        }) : null;
        const reply: ChatMessage = {
          id: `msg-${played ? 'a' : 'music-question'}-${crypto.randomUUID()}`,
          role: 'assistant',
          timestamp: Date.now(),
          content: played ? musicReply(played.data, played.summary, music.hebrew)
            : music.hebrew ? 'איזה שיר לנגן במחשב?' : 'Which song should I play on the computer?',
          toolTrace: played ? [{
            connectorId: 'mac_system',
            action: 'play_music',
            status: played.ok ? 'ok' : 'error',
            summary: played.summary,
          }] : undefined,
        };
        store.updateState((draft) => {
          const target = draft.conversations.find((item) => item.id === conv.id);
          if (!target) return;
          target.messages.push(reply);
          target.updatedAt = reply.timestamp;
        });
        broadcastState();
        return reply;
      }

      const classification = classifyTask(userMsg.content);
      const toolTrace: ChatMessage['toolTrace'] = [];
      // A reminder set in this turn shows as a card under the answer
      let reminderSet: ChatMessage['reminder'];
      const noteReminder = (records: ExecutedActionRecord[]) => {
        for (const r of records) {
          const data = r.data as ChatMessage['reminder'] | undefined;
          if (r.status === 'ok' && data?.status === 'set' && (r.connectorId === 'reminders' || r.connectorId === 'mac_system')) reminderSet = data;
        }
      };
      let sources: ChatMessage['sources'] = undefined;
      const contextBlocks: string[] = [];
      // Chats → Continue: the story's notes and its earlier exchanges, so the answer carries on from there
      if (story) contextBlocks.push(threadContextBlock(story, state.conversations));
      // Replies about private messages are spoken with the computer's own voice, never a cloud voice
      privateSpeechUntil = isPrivate ? Date.now() + 10 * 60_000 : 0;
      if (isPrivate) {
        store.updateState((d) => {
          const target = d.conversations.find((c) => c.id === conv.id);
          if (target) target.private = true;
        });
      }
      const messagesRead = inboxMayRead(store.getState().capabilities, true);
      if (privateQuestion && !messagesRead.ok) {
        contextBlocks.push(inboxRefusalForPrompt(messagesRead));
      } else if (privateQuestion && state.modelRoutingMode !== 'cloud_only') {
        contextBlocks.push(await privateContextFor(store.getState(), userMsg.content));
        // Name the apps actually read, not WhatsApp for everything
        const p = store.getState().privacy;
        const apps = [p.whatsappEnabled && 'WhatsApp', p.telegramEnabled && 'Telegram'].filter(Boolean).join(' and ') || 'messages';
        toolTrace.push({ connectorId: p.whatsappEnabled || !p.telegramEnabled ? 'whatsapp' : 'telegram', action: 'read_local', status: 'ok', summary: `Read ${apps} on this computer — local models only` });
      }

      // "Read ~/Documents/x.txt" / "what does x.pdf in my Downloads say": read here, before the model, on
      // this computer; the answer then comes from a local model only and nothing goes to a web search
      const localFileAsk = mentionsLocalFile(userMsg.content);
      const fileAsk = parseFileReadIntent(userMsg.content);
      let readFileContext = false;
      if (fileAsk) {
        const he = /[\u0590-\u05FF]/.test(userMsg.content);
        const via = store.getState().connectorEnabled.files !== false ? 'files' : 'mac_system';
        const read = (p: string) => executeConnectorAction(via, via === 'files' ? 'read' : 'read_file', { path: p.replace(/^~(?=$|[\\/])/, os.homedir()) });
        let res: Awaited<ReturnType<typeof read>> | null = null;
        let filePath = '';
        if ('path' in fileAsk) {
          filePath = fileAsk.path;
          res = await read(filePath).catch((err) => ({ ok: false, summary: err instanceof Error ? err.message : String(err) }));
        } else {
          if (fileAsk.folder) {
            filePath = path.join(os.homedir(), fileAsk.folder, fileAsk.name);
            if (fs.existsSync(filePath)) res = await read(filePath).catch(() => null);
          }
          if (!res?.ok) {
            const found = await executeConnectorAction(via, via === 'files' ? 'search' : 'find_files', { query: fileAsk.name }).catch(() => null);
            const pick = found?.ok ? pickFoundPath(found.data, fileAsk.name, fileAsk.folder) : null;
            if (pick) {
              filePath = pick;
              res = await read(pick).catch(() => null);
            } else if (!res) {
              res = { ok: false, summary: he ? `לא מצאתי קובץ בשם “${fileAsk.name}”.` : `I couldn't find a file named “${fileAsk.name}”.` };
            }
          }
        }
        if (res) {
          toolTrace.push({ connectorId: via, action: via === 'files' ? 'read' : 'read_file', status: res.ok ? 'ok' : 'error', summary: res.summary });
          if (res.ok) {
            contextBlocks.push(fileContextBlock(filePath, typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? ''), he));
            readFileContext = true;
          } else {
            contextBlocks.push(`Reading the file failed: ${res.summary}. Tell the user exactly that; do not guess what the file says and do not search the web for it.`);
          }
        }
      }

      // "What files did I get on WhatsApp?": the Chat files list, read here before the model (when the
      // plugin is installed and on). A small model once read the chats instead and found nothing.
      const chatFilesAsk = parseChatFilesAsk(userMsg.content);
      const chatFilesPlugin = BUILTIN_PLUGINS.find((p) => p.id === INBOX_PLUGIN_ID);
      const filesRead = inboxMayRead(store.getState().capabilities, true);
      if (chatFilesAsk && chatFilesPlugin && chatFilesConfig().on && pluginStatuses(store.getState(), [chatFilesPlugin])[0]?.active && !filesRead.ok) {
        contextBlocks.push(inboxRefusalForPrompt(filesRead));
      } else if (chatFilesAsk && chatFilesPlugin && chatFilesConfig().on && pluginStatuses(store.getState(), [chatFilesPlugin])[0]?.active) {
        const he = /[\u0590-\u05FF]/.test(userMsg.content);
        const st = chatFilesState();
        const items = itemsForAsk(pendingChatFiles(st), chatFilesAsk);
        contextBlocks.push(chatFilesContextBlock(items, chatFilesAsk, he, st.lastScan));
        toolTrace.push({ connectorId: 'chat_files', action: 'list', status: 'ok', summary: items.length ? `${items.length} waiting: ${summaryText(items)}` : 'Nothing waiting' });
        readFileContext = true;
      }

      // A file or the chat-files list was read into this turn: later turns stay local too
      if (readFileContext && !conv.localOnly) {
        store.updateState((d) => {
          const target = d.conversations.find((c) => c.id === conv.id);
          if (target) target.localOnly = true;
        });
      }

      // Live ecosystem enrichment based on detected connectors
      // Extensions add their live data (e.g. a family calendar) when the request is about it
      // Extensions whose live data is in this turn's prompt: their reads need no second look
      const extensionsInPrompt = new Set<ReturnType<typeof extensions>[number]>();
      for (const ext of extensions()) {
        if (!ext.chatContext) continue;
        const ctx = await ext.chatContext(store.getState(), classification.suggestedConnectors, userLabel(state)).catch(() => null);
        if (!ctx) continue;
        if (ctx.trace) toolTrace.push(ctx.trace);
        contextBlocks.push(ctx.block);
        extensionsInPrompt.add(ext);
      }

      if (classification.suggestedConnectors.includes('weather')) {
        const cityMatch = userMsg.content.match(
          /\b(?:weather|forecast|temperature)\s+(?:in|for|at)\s+([a-zA-Z\s'-]{2,32}?)(?:\s+(?:today|tomorrow|now|right now)|\?|$)/i
        );
        const weatherRes = await executeConnectorAction('weather', 'get_weather', {
          city: cityMatch ? cityMatch[1].trim() : store.getState().profile?.city || undefined,
        });
        toolTrace.push({
          connectorId: 'weather',
          action: 'get_weather',
          status: weatherRes.ok ? 'ok' : 'error',
          summary: weatherRes.summary,
        });
        if (weatherRes.ok) {
          contextBlocks.push(`Live Weather Data (REAL-TIME FROM OPEN-METEO): ${weatherRes.summary}`);
        } else {
          contextBlocks.push(
            `Live Weather Lookup Failed: ${weatherRes.error || weatherRes.summary}. Tell ${userLabel(state)} you could not fetch live weather right now and suggest setting a default city in Connections -> Live Weather.`
          );
        }
      }

      // Live web search: up front when the question clearly needs it, or later as a safety net
      let webSearches = 0;
      // Web pages were read into this answer: text someone else wrote could steer the model, so
      // writes it asks for wait for your OK (permissions.ts)
      let readUntrusted = false;
      const runWebSearch = async (): Promise<string | null> => {
        if (webSearches >= 2 || store.getState().connectorEnabled.web_search === false) return null;
        // never search the web for your own file
        if (localFileAsk) return null;
        // the second search goes deeper: new wording, more pages, all rendered
        const deep = webSearches === 1;
        webSearches += 1;
        const plan = await planWebSearch(
          store.getState(),
          userMsg.content,
          deep ? 'A first search did not find the answer. Use different wording and likely site names (official sites, schedule/table/live pages).' : undefined,
          history
        );
        const webRes = await executeConnectorAction('web_search', 'search', {
          query: userMsg.content,
          deep,
          ...(plan ? { queries: plan.queries, recencyDays: plan.recencyDays } : {}),
        });
        toolTrace.push({
          connectorId: 'web_search',
          action: 'search',
          status: webRes.ok ? 'ok' : 'error',
          summary: webRes.summary,
        });
        if (!webRes.ok || !webRes.data || typeof webRes.data !== 'object') return null;
        const data = webRes.data as { formatted?: string; sources?: Array<{ title: string; url: string }> };
        if (!data.formatted) return null;
        sources = data.sources;
        readUntrusted = true;
        return [
          'Live Web Search Results (numbered sources). Rules for using them:',
          '- Base your answer only on these sources and cite them like [1].',
          '- For "today/yesterday/latest" questions, only state a result, score or event if a source clearly shows it happened on that date (check "published" dates and dates in the text). Today is ' + new Date().toDateString() + '.',
          '- If the sources do not show it clearly, say plainly what you could and could not find (e.g. "I found reports from yesterday saying it was a bad result, but none of the pages I could read shows the exact score") — never guess a score and never contradict yourself.',
          payload.voiceMode
            ? '- Spoken voice reply: keep it natural and concise (no markdown tables or symbols).'
            : '- Formatting (text reply): make it scannable and pleasant to read — never a dense wall of text. For sports scores, schedules, rankings, news roundups or comparisons, group by day/category with clear bullet points and **bold** team names, scores, prices or key highlights (e.g. "- **Real Madrid 4–2 Arsenal** — Mbappé brace [1]").',
          '',
          data.formatted,
        ].join('\n');
      };
      // Parcels: tracking numbers in the message are followed from now on; answer from live carrier data
      if (!isPrivate && isParcelQuestion(userMsg.content)) {
        try {
          contextBlocks.push(await parcelContextFor(userMsg.content));
          toolTrace.push({ connectorId: 'packages', action: 'track', status: 'ok', summary: `Following ${store.getState().packages.length} package(s)` });
        } catch (err) {
          toolTrace.push({ connectorId: 'packages', action: 'track', status: 'error', summary: err instanceof Error ? err.message : String(err) });
        }
      }
      // Follow-up to a web-searched reply ("yes, search", "what about the day before?", "ומה עם אתמול?")
      const prevAssistant = [...(conv.messages || [])].reverse().find((m) => m.role === 'assistant');
      const isWebFollowUp =
        !isPrivate &&
        Boolean(prevAssistant?.sources?.length) &&
        userMsg.content.trim().length <= 140 &&
        /^(yes|yeah|sure|please|search|searching|check|look|try|go ahead|what about|and |how about|also|כן|תבדוק|תחפש|חפש|ומה|מה עם|בדוק|נסה)/i.test(userMsg.content.trim());
      let answeringFromWeb = false;
      if ((classification.suggestedConnectors.includes('web_search') || isWebFollowUp) && !isPrivate) {
        const block = await runWebSearch();
        if (block) {
          contextBlocks.push(block);
          answeringFromWeb = true;
        }
      }

      if (classification.suggestedConnectors.includes('mac_system')) {
        const tel = await collectSystemTelemetry(store.getState().credentials.ollamaUrl);
        toolTrace.push({
          connectorId: 'mac_system',
          action: 'telemetry',
          status: 'ok',
          summary: `CPU ${tel.cpuPercent}% · RAM ${tel.ramPercent}% · Disk ${tel.diskPercent}%`,
        });
        contextBlocks.push(
          `Mac Local Hub (${tel.hostname}): CPU ${tel.cpuPercent}%, RAM ${tel.ramUsedGb}/${tel.ramTotalGb}GB (${tel.ramPercent}%), Disk ${tel.diskPercent}%, Ollama ${tel.ollamaRunning ? `running (${tel.ollamaModels.join(', ') || 'no models'})` : 'stopped'}, Tailscale ${tel.tailscaleConnected ? tel.tailscaleIp : 'disconnected'}.`
        );
      }

      let missionId: string | undefined;
      const delegator = extensions().find((x) => x.delegate);
      if (delegator && !isPrivate && (payload.forceDelegate || classification.shouldDelegate)) {
        const mission = await delegator.delegate!(userMsg.content, undefined, (updated) => {
          broadcast('orion:missionUpdate', updated);
          broadcastState();
        });
        missionId = mission.id;
        toolTrace.push({
          connectorId: delegator.connectors?.[0]?.id || 'agents',
          action: 'dispatch_mission',
          status: mission.status === 'completed' ? 'ok' : 'error',
          summary: `Delegated ${mission.subtasks.length} agents (${mission.subtasks.map((s) => s.agentName).join(', ')})`,
        });

        const assistantMsg: ChatMessage = {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          content:
            mission.synthesis ||
            `Mission "${mission.title}" completed across ${mission.subtasks.length} specialized agents.`,
          timestamp: Date.now(),
          missionId,
          toolTrace,
        };

        store.updateState((d) => {
          const target = d.conversations.find((c) => c.id === conv.id);
          if (target) {
            target.messages.push(assistantMsg);
            target.updatedAt = Date.now();
          }
        });
        broadcastState();
        return assistantMsg;
      }

      const toolInstructions = buildAgentToolInstructions(store.getState());
      const combinedContext = contextBlocks.filter(Boolean).join('\n\n');

      // Live streaming of the reply to the windows (tool-call tags and <think> blocks hidden)
      const streamId = typeof payload.requestId === 'string' && /^reply-[a-z0-9-]{1,80}$/i.test(payload.requestId)
        ? payload.requestId
        : `stream-${Date.now()}`;
      let streamRaw = '';
      const emitStream = (phase: 'answer' | 'final', done = false) =>
        !cancelledRequests.has(streamId) && broadcast('orion:stream', { streamId, conversationId: conv.id, text: visibleStreamText(streamRaw), phase, done });
      const onDelta = (d: string) => {
        streamRaw += d;
        emitStream('answer');
      };
      const onStreamReset = () => {
        streamRaw = '';
        emitStream('answer');
      };

      const result = await routeAndExecute(userMsg.content, history, store.getState(), {
        // The local model says it can't know (no live data)? Search the web and let it try again first.
        onWeakLocal: isPrivate
          ? undefined
          : (reason) => (reason === 'said it could not answer' || reason === 'left placeholders' ? runWebSearch() : Promise.resolve(null)), // 1st or 2nd (deeper) search
        privateData: isPrivate || readFileContext || Boolean(conv.localOnly),
        onDelta,
        onStreamReset,
        // Reading web results well matters more than staying local: Haiku → OpenRouter free → local
        cloudFirst: answeringFromWeb,
        overrideModelId: payload.overrideModelId,
        overrideProvider: payload.overrideProvider,
        overrideModelName: payload.overrideModelName,
        reasoningEffort: payload.reasoningEffort,
        stableSystemContext: toolInstructions,
        extraSystemContext: combinedContext,
        voiceMode: payload.voiceMode,
        lowLatency: payload.liveCall === true && payload.voiceMode === true,
      });
      let answeredRouting = result.routing;

      // Parse & execute any [[ORION_ACTION:...]] emitted autonomously by the assistant
      const firstPass = extractAndStripActions(result.text);
      let actions = firstPass.actions;
      // (a reply that was only stray action JSON is not shown raw)
      let finalReplyText = actions.length > 0 || /"connector"\s*:/.test(result.text) ? firstPass.cleanText : firstPass.cleanText || result.text;

      // "שמרתי את זה בזיכרון" / "reminder set" with no tool tag: nothing happened. Ask the model once
      // more, told plainly, for the tool call; if it still won't and you asked it to remember
      // something, save it here. Whatever is left unbacked is corrected below, before the answer goes out.
      const claimed = actions.length === 0 ? unbackedClaim(userMsg.content, finalReplyText, claimsReminderSet) : null;
      if (claimed) {
        const again = await routeAndExecute(userMsg.content, history, store.getState(), {
          privateData: isPrivate || readFileContext || Boolean(conv.localOnly),
          overrideModelId: payload.overrideModelId,
          overrideProvider: payload.overrideProvider,
          overrideModelName: payload.overrideModelName,
          reasoningEffort: payload.reasoningEffort,
          extraSystemContext: [combinedContext, forceToolNudge(claimed, finalReplyText)].join('\n\n'),
          voiceMode: payload.voiceMode,
        }).catch(() => null);
        const retried = again ? extractAndStripActions(again.text) : null;
        if (retried?.actions.length) {
          actions = retried.actions;
          if (retried.cleanText) finalReplyText = retried.cleanText;
          if (again?.routing) answeredRouting = again.routing;
        } else if (claimed === 'memory') {
          const fact = rememberFact(userMsg.content);
          if (fact) actions = [{ connector: 'memory', action: 'save', params: { ...fact, tags: ['personal'] } }];
        }
      }
      withConversation(actions, conv.id, userMsg.content);

      // Sending messages / external writes wait for the user's OK (also protects against
      // instructions hidden in web pages that the model may have read)
      // In a private conversation only your own setup (teams, interests, which chats to follow) and
      // the connectors an extension marks private-safe may be touched, and those only after your OK
      const privateSafe = ['profile', 'messages', ...extensions().flatMap((x) => x.privateSafeConnectors || [])];
      const privateNeedsOk = (a: ParsedOrionAction) => isPrivate && !['profile', 'messages'].includes(a.connector) && !/^(get|list|read)/.test(a.action);
      resetRecipientLookups(userMsg.content);
      const { ready: preparedActions, notes: actionNotes } = prepareActions(
        isPrivate ? actions.filter((a) => privateSafe.includes(a.connector)) : actions
      );
      const allowedActions = preparedActions;
      // A private chat drops actions it can't take; with nothing else said, the reply would be empty
      const droppedPrivate = isPrivate ? actions.filter((a) => !privateSafe.includes(a.connector)) : [];
      if (droppedPrivate.length && !finalReplyText.trim()) {
        const he = /[\u0590-\u05FF]/.test(userMsg.content);
        finalReplyText = he
          ? 'זו שיחה פרטית, ובה אני לא מבצע את הפעולה הזו. אפשר לבקש אותה בשיחה רגילה.'
          : "This is a private chat, so I don't take that action here. Ask in a regular chat.";
      }
      if (actionNotes.length) finalReplyText = [finalReplyText, ...actionNotes].filter(Boolean).join('\n\n');
      // Where the request came from and what the model had read decide which writes need your OK
      const fromPhone = Boolean(e?.remote);
      // Text someone else wrote: web pages, and anything read before the model (a file, mail, chats,
      // an extension's data) or by its tools. A write's result is Hollo's own words, so it doesn't count.
      const readOthersText = (r: { connectorId: string; action: string; status?: string }) =>
        r.status !== 'error' && isUntrustedSource(r.connectorId, actionPermission(r.connectorId, r.action));
      // A private read (mail, chats, files, notes, meetings) keeps this conversation's answers on local
      // models from now on: the next turn's history would otherwise carry them to the cloud
      const readPrivate = (results: Array<{ connectorId: string; action: string; status?: string }>) => {
        if (!results.some(isPrivateRead)) return false;
        store.updateState((d) => {
          const target = d.conversations.find((c) => c.id === conv.id);
          if (target) target.localOnly = true;
        });
        return true;
      };
      const actionContext = (results: Array<{ connectorId: string; action: string; status?: string }>) => ({
        origin: fromPhone ? ('phone' as const) : ('mac' as const),
        untrustedContent: readUntrusted || readFileContext || Boolean(privateQuestion) || extensionsInPrompt.size > 0
          || (toolTrace || []).some(readOthersText) || results.some(readOthersText),
      });
      const confirmActions = allowedActions.filter((a) => needsConfirmation(a, actionContext([])) || privateNeedsOk(a));
      const autoActions = allowedActions.filter((a) => !confirmActions.includes(a));
      const pendingActions: PendingAction[] = confirmActions.map((a, i) => ({
        id: `act-${Date.now()}-${i}`,
        connector: a.connector,
        action: a.action,
        params: a.params,
        ...describeAction(a),
        status: 'pending',
      }));
      if (pendingActions.length > 0 && !finalReplyText.trim()) {
        finalReplyText = detectSpeechLang(userMsg.content) === 'he' ? 'זה מוכן — לאשר?' : 'Ready when you are — shall I go ahead?';
      }

      let firstRound: ExecutedActionRecord[] = [];
      if (autoActions.length > 0) {
        const executed = await runParsedActions(autoActions);
        firstRound = executed;
        noteReminder(executed);
        for (const rec of executed) {
          toolTrace.push({
            connectorId: rec.connectorId,
            action: rec.action,
            status: rec.status,
            summary: rec.summary,
          });
        }

        // Synthesize a complete, grounded final reply using ALL executed tool outputs
        const formatResults = (records: typeof executed) => records
          .map((r) => {
            const webData = r.connectorId === 'web_search' && r.data && typeof r.data === 'object' ? (r.data as { formatted?: string; sources?: Array<{ title: string; url: string }> }) : null;
            if (webData?.sources) sources = webData.sources;
            // The data itself, not only the one-line summary: search results, file lists, MCP output…
            const extra = webData
              ? `\n(numbered sources — cite like [1])\n${webData.formatted || ''}`
              : r.status === 'ok' && r.data !== undefined && r.data !== null ? `\n${toolDataForModel(r.data, r.connectorId === 'files' && r.action === 'read' ? FILE_TEXT_FOR_MODEL + 200 : 2500)}` : '';
            return `- ${r.connectorId}.${r.action} (${r.status}): ${r.summary}${extra}`;
          })
          .join('\n')
          .slice(0, 12000);
        const toolResultsBlock = formatResults(executed);

        const READ_ACTION = /^(get|list|read|search|find|fetch|query|lookup|show|describe|upcoming|home_summary|clipboard_read|telemetry|calendar)/i;
        // "Let me check what you have today…" and nothing else is not an answer: the model sees
        // the results and answers, in any language (a Hebrew lead-in used to end the reply there)
        const needsFollowup = needsToolFollowup(executed, finalReplyText, {
          readAction: READ_ACTION,
          alwaysFollow: (r) => r.connectorId === 'web_search' || r.connectorId === 'weather' || r.connectorId === 'sports' || r.connectorId.startsWith('mcp:'),
          dataAlreadyInPrompt: (r) => {
            const ext = extensionForConnector(r.connectorId);
            return Boolean(ext && extensionsInPrompt.has(ext));
          },
        });

        const feedActions = ['get_digest', 'fetch_youtube', 'fetch_x'];
        if (executed.length && executed.every((r) => r.connectorId === 'feeds' && feedActions.includes(r.action))) {
          const items = executed.flatMap((r) => r.status === 'ok' && Array.isArray(r.data) ? r.data as FeedItem[] : []);
          const hebrew = detectSpeechLang(userMsg.content) === 'he';
          finalReplyText = items.length
            ? (hebrew ? 'פריטים מהמקורות שבחרת:' : 'Items from your selected sources:')
            : (hebrew ? 'לא מצאתי כרגע פריטים במקורות שנבחרו. בדוק את חיבורי הפידים ואת המקורות שבמעקב.'
              : 'No items found in the selected sources. Check your feed connections and followed sources.');
          sources = items.slice(0, 8).map((item) => ({ title: item.title || item.author || item.source, url: item.url }));
        } else if (executed.some((r) => r.connectorId === 'mac_system' && r.action === 'play_music')) {
          const hebrew = detectSpeechLang(userMsg.content) === 'he';
          finalReplyText = executed.map((r) => r.connectorId === 'mac_system' && r.action === 'play_music'
            ? musicReply(r.data, r.summary, hebrew) : r.summary).join('\n');
          finalReplyText = [finalReplyText, ...actionNotes].join('\n\n');
          if (pendingActions.length > 0) {
            finalReplyText += hebrew ? '\n\nיש גם פעולות שמחכות לאישור שלך.' : '\n\nThere are also actions waiting for your approval.';
          }
        } else if (needsFollowup && toolResultsBlock) {
          // Up to 4 tool rounds in all: the model sees the results and may ask for more
          // (search → read → act). Actions that need your OK stop the loop and become cards.
          const filterActions = (list: ParsedOrionAction[]) =>
            prepareActions(isPrivate ? list.filter((a) => privateSafe.includes(a.connector)) : list);
          const confirmFor = (a: ParsedOrionAction, results: typeof executed) =>
            needsConfirmation(a, actionContext(results)) || privateNeedsOk(a);
          const loop = await continueWithTools(autoActions, executed, {
            followUp: async (results, canAct) => {
              streamRaw = '';
              emitStream('final');
              const synth = await routeAndExecute(
                [
                  'Based ONLY on these live tool execution results, answer the user\'s request directly. Reply in the same language as the user request.',
                  canAct
                    ? 'If you still need more information or must take a step to answer (for example: search, then read a result, then act), emit the [[ORION_ACTION:...]] tags for it now instead of answering; you will see their results. Otherwise just answer.'
                    : 'Answer now from these results; do not request more tools.',
                  '',
                  `User request: ${userMsg.content}`,
                  '',
                  `Tool Results:\n${formatResults(results)}`,
                ].join('\n'),
                [],
                store.getState(),
                {
                  stableSystemContext: canAct ? toolInstructions : undefined,
                  overrideModelId: payload.overrideModelId,
                  overrideProvider: payload.overrideProvider,
                  overrideModelName: payload.overrideModelName,
                  reasoningEffort: payload.reasoningEffort,
                  voiceMode: payload.voiceMode,
                  lowLatency: payload.liveCall === true && payload.voiceMode === true,
                  // Your mail is read by a local model only, like WhatsApp and Telegram
                  privateData: isPrivate || Boolean(conv.localOnly) || readPrivate(results),
                  onDelta: (d) => {
                    streamRaw += d;
                    emitStream('final');
                  },
                  onStreamReset: () => {
                    streamRaw = '';
                    emitStream('final');
                  },
                }
              );
              // The message shows the model that wrote the final answer, not the first round's
              if (synth.routing?.selectedModel) answeredRouting = { ...synth.routing, classification: result.routing.classification };
              return synth.text;
            },
            extract: (raw: string) => {
              const out = extractAndStripActions(raw);
              withConversation(out.actions, conv.id, userMsg.content);
              return out;
            },
            prepare: filterActions,
            needsConfirmation: confirmFor,
            execute: runParsedActions,
            maxRounds: 4,
          });
          noteReminder(loop.executed);
          for (const rec of loop.executed) {
            toolTrace.push({ connectorId: rec.connectorId, action: rec.action, status: rec.status, summary: rec.summary });
          }
          for (const [i, a] of loop.pending.entries()) {
            pendingActions.push({ id: `act-${Date.now()}-r${i}`, connector: a.connector, action: a.action, params: a.params, ...describeAction(a), status: 'pending' });
          }
          finalReplyText = [loop.text || finalReplyText || formatResults([...executed, ...loop.executed]), ...loop.notes].filter(Boolean).join('\n\n');
          if (loop.pending.length && !loop.text.trim()) {
            finalReplyText = [finalReplyText, detectSpeechLang(userMsg.content) === 'he' ? 'זה מוכן — לאשר?' : 'Ready when you are — shall I go ahead?'].filter(Boolean).join('\n\n');
          }
        } else if (!finalReplyText) {
          finalReplyText = executed.map((r) => `${r.status === 'ok' ? 'Done:' : 'Error:'} ${r.summary}`).join('\n');
        }
      }

      // Put on the calendar from chat, with no reminder asked for: offer one, one tap away
      if (!reminderSet && !pendingActions.some((a) => a.connector === 'reminders')) {
        const offer = reminderOfferFor(autoActions, firstRound);
        if (offer) {
          pendingActions.push(offer);
          finalReplyText = [finalReplyText, detectSpeechLang(userMsg.content) === 'he' ? 'לקבוע גם תזכורת?' : 'Want a reminder for it too?'].filter(Boolean).join('\n\n');
        }
      }

      // "Done, I'll remind you" with no reminder behind it: say so instead of letting it pass
      const reminderTried = toolTrace.some((t) => t.status === 'ok' && (t.connectorId === 'reminders' || (t.connectorId === 'mac_system' && t.action === 'set_timer'))) ||
        pendingActions.some((a) => a.connector === 'reminders' || a.action === 'set_timer');
      if (!reminderSet && !reminderTried && /remind|תזכיר|תזכורת|הזכר/i.test(userMsg.content) && claimsReminderSet(finalReplyText)) {
        finalReplyText = /[\u0590-\u05FF]/.test(userMsg.content)
          ? 'לא קבעתי את התזכורת עדיין. תגיד לי מתי, למשל "תזכיר לי בעוד 10 דקות…" או "תזכיר לי מחר ב-21:30…".'
          : 'I haven’t set that reminder yet. Tell me when, like "remind me in 10 minutes to…" or "remind me tomorrow at 21:30 to…".';
      }

      // "I've read the file, the secret word is…" with no file read: say so plainly
      if (localFileAsk && !toolTrace.some((t) => t.status === 'ok' && /^(files|mac_system)$/.test(t.connectorId) && /read|find|search/.test(t.action)) && claimsReadDone(finalReplyText)) {
        finalReplyText = notReadText(/[\u0590-\u05FF]/.test(userMsg.content));
      }

      // "שמרתי את זה בזיכרון" with nothing saved (Memory off, a private chat, the model wouldn't): say so
      const memorySaved = toolTrace.some((t) => t.status === 'ok' && t.connectorId === 'memory' && /save|update/.test(t.action)) ||
        pendingActions.some((a) => a.connector === 'memory');
      if (!memorySaved && asksToRemember(userMsg.content) && (claimsMemorySaved(finalReplyText) || claimsActionDone(finalReplyText))) {
        finalReplyText = memoryNotSavedText(/[\u0590-\u05FF]/.test(userMsg.content));
      } else if (pendingActions.some((a) => a.connector === 'memory') && claimsMemorySaved(finalReplyText)) {
        // Waiting for your OK is not saved yet
        finalReplyText = /[\u0590-\u05FF]/.test(userMsg.content) ? 'לשמור את זה בזיכרון? אשר למטה.' : 'Save this to memory? Approve it below.';
      }

      // "I've prepared that draft" with no tool run and nothing waiting for OK: say so plainly
      if (!reminderSet && !toolTrace.some((t) => t.status === 'ok') && !pendingActions.length && asksForAction(userMsg.content) && claimsActionDone(finalReplyText)) {
        finalReplyText = notDoneText(/[\u0590-\u05FF]/.test(userMsg.content));
      }

      const assistantMsg: ChatMessage = {
        id: `msg-a-${Date.now()}`,
        role: 'assistant',
        content: finalReplyText,
        timestamp: Date.now(),
        routing: answeredRouting,
        sources,
        pendingActions: pendingActions.length > 0 ? pendingActions : undefined,
        toolTrace: toolTrace.length > 0 ? toolTrace : undefined,
        reminder: reminderSet,
      };

      if (cancelledRequests.delete(streamId)) {
        // You talked over it: the next thing you say is the real follow-up, not this answer
        store.updateState((d) => {
          const m = d.conversations.find((c) => c.id === conv.id)?.messages.find((x) => x.id === userMsg.id);
          if (m) m.stopped = true;
        });
        broadcast('orion:stream', { streamId, conversationId: conv.id, text: '', phase: 'final', done: true });
        broadcastState();
        return assistantMsg;
      }
      store.updateState((d) => {
        const target = d.conversations.find((c) => c.id === conv.id);
        if (target) {
          target.messages.push(assistantMsg);
          target.updatedAt = Date.now();
        }
      });
      emitStream('final', true);
      // Long enough to finish reading the private reply aloud
      if (isPrivate) privateSpeechUntil = Date.now() + 3 * 60_000;
      broadcastState();
      // Second brain: quietly learn durable facts about the user from what they said
      void learnFromMessage(userMsg.content)
        .then((n) => {
          if (n > 0) {
            broadcastState();
            broadcast('orion:brainLearned', { count: n });
          }
        })
        .catch(() => undefined);
      return assistantMsg;
    }
  );

  handleIpc('orion:brainSaveFacts', async (_e, facts: NewFact[], source: MemoryItem['source'], pinned?: boolean) => {
    const res = await saveFacts(facts, source || 'manual', Boolean(pinned));
    broadcastState();
    return res;
  });

  handleIpc('orion:brainScanProjects', async () => {
    const res = await scanProjects((done, total, name) => broadcast('orion:brainProgress', { done, total, name }));
    broadcastState();
    return res;
  });

  handleIpc('orion:brainImport', async (e, kind: 'text' | 'chatgpt', text?: string) => {
    const progress = (done: number, total: number, name: string) => broadcast('orion:brainProgress', { done, total, name });
    if (kind === 'text') {
      const res = await importKnowledge({ kind: 'text', text: String(text || '') }, progress);
      broadcastState();
      return res;
    }
    if (e?.remote) return { ok: false, added: 0, updated: 0, sources: 0, detail: 'Pick the export file on the computer.' };
    const pick = await dialog.showOpenDialog({
      title: 'Choose your ChatGPT export',
      message: 'ChatGPT → Settings → Data controls → Export data. Pick the .zip you received (or conversations.json).',
      properties: ['openFile'],
      filters: [{ name: 'ChatGPT export', extensions: ['zip', 'json'] }],
    });
    if (pick.canceled || !pick.filePaths[0]) return { ok: false, added: 0, updated: 0, sources: 0, detail: 'Cancelled' };
    const res = await importKnowledge({ kind: 'chatgpt', file: pick.filePaths[0] }, progress);
    broadcastState();
    return res;
  });

  handleIpc('orion:brainSync', () => ({ file: writeMarkdown() }));
  handleIpc('orion:brainPage', (_e, title: string) => readWikiPage(String(title || '')));
  handleIpc('orion:brainGraph', () => buildBrainGraph());
  handleIpc('orion:brainPortrait', async () => {
    const p = await generatePortrait();
    broadcastState();
    return p;
  });
  handleIpc('orion:brainTend', async () => {
    const entry = await tendBrain();
    broadcastState();
    return entry;
  });

  handleIpc('orion:updateMemory', (_e, memId: string, patch: Partial<MemoryItem>) => {
    withProjectPagesMirrored(() => getStore().updateState((d) => {
      const m = d.memories.find((x) => x.id === memId);
      if (m) Object.assign(m, patch, { updatedAt: Date.now() });
    }));
    scheduleMarkdownSync();
    broadcastState();
    return getStore().getState().memories;
  });

  handleIpc(
    'orion:resolveAction',
    async (_e, conversationId: string, messageId: string, actionId: string, approve: boolean) => {
      const store = getStore();
      const find = () => {
        const conv = store.getState().conversations.find((c) => c.id === conversationId);
        const msg = conv?.messages.find((m) => m.id === messageId);
        return { msg, act: msg?.pendingActions?.find((a) => a.id === actionId) };
      };
      const { act } = find();
      if (!act || act.status !== 'pending') return { ok: false, error: 'This action is no longer waiting for approval.' };
      const update = (patch: Partial<PendingAction>) => {
        store.updateState(() => {
          const { act: target } = find();
          if (target) Object.assign(target, patch);
        });
        broadcastState();
      };
      if (!approve) {
        update({ status: 'cancelled' });
        return { ok: true };
      }
      update({ status: 'running' });
      const [rec] = await runParsedActions([{ connector: act.connector, action: act.action, params: act.params }]);
      update({ status: rec?.status === 'ok' ? 'done' : 'error', result: rec?.summary || 'No result' });
      // An approved reminder shows its card under the message, with a way to cancel it
      const set = rec?.data as ChatMessage['reminder'] | undefined;
      if (rec?.status === 'ok' && set?.status === 'set') {
        store.updateState(() => {
          const { msg } = find();
          if (msg) msg.reminder = set;
        });
        broadcastState();
      }
      // An approved calendar add offers its reminder next to it, as when it went in without asking
      const offer = rec?.status === 'ok' ? reminderOfferFor([act], [rec]) : null;
      if (offer) {
        store.updateState(() => {
          const { msg } = find();
          if (msg && !msg.reminder && !msg.pendingActions?.some((a) => a.connector === 'reminders')) msg.pendingActions = [...(msg.pendingActions || []), offer];
        });
        broadcastState();
      }
      return { ok: rec?.status === 'ok', summary: rec?.summary };
    }
  );

  handleIpc('orion:listConnectors', async () => listConnectorSummaries());

  handleIpc(
    'orion:updateConnector',
    async (_e, connectorId: string, enabled: boolean, config: Record<string, unknown>) => {
      getStore().updateState((d) => {
        const custom = d.customConnectors.find((c) => c.id === connectorId);
        if (custom) {
          custom.enabled = enabled;
          if (config.baseUrl) custom.baseUrl = String(config.baseUrl);
        } else {
          d.connectorEnabled[connectorId] = enabled;
        }
        d.connectorConfigs[connectorId] = { ...(d.connectorConfigs[connectorId] || {}), ...config };
      });
      if (connectorId === 'feeds') {
        clearWidgetCache();
        invalidateRecommendations();
      }
      if (connectorId === 'telegram') syncTelegramChat();
      if (connectorId === 'whatsapp_self') syncWhatsappSelf();
      if (connectorId === 'whatsapp_line') syncWhatsappLine();
      await extensionForConnector(connectorId)?.onConnectorChanged?.(connectorId, enabled);
      broadcastState();
      return listConnectorSummaries();
    }
  );

  handleIpc(
    'orion:executeConnector',
    async (_e, connectorId: string, action: string, params: Record<string, unknown> = {}) => {
      const res = await executeConnectorAction(connectorId, action, params);
      if (connectorId === 'feeds' && action === 'sync_apple_podcasts') clearWidgetCache();
      broadcastState();
      return res;
    }
  );

  handleIpc('orion:addCustomConnector', async (_e, def: CustomConnectorDefinition) => {
    getStore().updateState((d) => {
      const cleanId = def.id || `custom-${Date.now()}`;
      d.customConnectors.push({ ...def, id: cleanId, enabled: true });
      d.connectorConfigs[cleanId] = { baseUrl: def.baseUrl };
    });
    broadcastState();
    return listConnectorSummaries();
  });

  handleIpc('orion:deleteCustomConnector', async (_e, connectorId: string) => {
    getStore().updateState((d) => {
      d.customConnectors = d.customConnectors.filter((c) => c.id !== connectorId);
      delete d.connectorConfigs[connectorId];
    });
    broadcastState();
    return listConnectorSummaries();
  });

  handleIpc('orion:addMcpServer', (_e, server: Omit<McpServerConfig, 'id'>) => {
    const item: McpServerConfig = {
      ...server,
      id: `mcp-${Date.now()}`,
      status: 'disconnected',
      tools: [],
    };
    getStore().updateState((d) => {
      d.mcpServers.push(item);
    });
    broadcastState();
    return getStore().getState().mcpServers;
  });

  handleIpc('orion:removeMcpServer', (_e, serverId: string) => {
    mcpBridge.disconnect(serverId);
    getStore().updateState((d) => {
      d.mcpServers = d.mcpServers.filter((s) => s.id !== serverId);
    });
    broadcastState();
    return getStore().getState().mcpServers;
  });

  handleIpc('orion:discoverMcpTools', async (_e, serverId: string) => {
    const server = getStore().getState().mcpServers.find((s) => s.id === serverId);
    if (!server) throw new Error('MCP server not found');
    try {
      const tools = await mcpBridge.discoverTools(server);
      getStore().updateState((d) => {
        const target = d.mcpServers.find((s) => s.id === serverId);
        if (target) {
          target.status = 'connected';
          target.enabled = true;
          target.tools = tools;
          target.lastError = undefined;
        }
      });
      broadcastState();
      return { ok: true, tools };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      getStore().updateState((d) => {
        const target = d.mcpServers.find((s) => s.id === serverId);
        if (target) {
          target.status = 'error';
          target.lastError = message;
        }
      });
      broadcastState();
      return { ok: false, error: message };
    }
  });

  handleIpc(
    'orion:callMcpTool',
    async (_e, serverId: string, toolName: string, args: Record<string, unknown>) => {
      const server = getStore().getState().mcpServers.find((s) => s.id === serverId);
      if (!server) return { ok: false, error: 'MCP server not found' };
      try {
        const result = await mcpBridge.callTool(server, toolName, args);
        return { ok: true, result };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  handleIpc('orion:addMemory', (_e, item: Omit<MemoryItem, 'id' | 'createdAt'>) => {
    const mem: MemoryItem = {
      ...item,
      id: `mem-${Date.now()}`,
      createdAt: Date.now(),
    };
    withProjectPagesMirrored(() => getStore().updateState((d) => {
      d.memories.unshift(mem);
    }));
    scheduleMarkdownSync();
    broadcastState();
    return getStore().getState().memories;
  });

  handleIpc('orion:togglePinMemory', (_e, memId: string) => {
    withProjectPagesMirrored(() => getStore().updateState((d) => {
      const m = d.memories.find((x) => x.id === memId);
      if (m) m.pinned = !m.pinned;
    }));
    scheduleMarkdownSync();
    broadcastState();
    return getStore().getState().memories;
  });

  handleIpc('orion:deleteMemory', (_e, memId: string) => {
    withProjectPagesMirrored(() => getStore().updateState((d) => {
      d.memories = d.memories.filter((x) => x.id !== memId);
    }));
    scheduleMarkdownSync();
    broadcastState();
    return getStore().getState().memories;
  });

  handleIpc('orion:addAutomation', (_e, settings: AutomationSettings) => {
    const store = getStore();
    store.updateState((d) => {
      const config = applyAutomationSettings(settings);
      if (config.xProfile) {
        const nextSet = new Set((config.xProfile.handles || [config.xProfile.handle]).map((h) => h.toLowerCase()));
        const overlap = d.automations.flatMap((r) => (r.xProfile ? (r.xProfile.handles || [r.xProfile.handle]) : [])).find((h) => nextSet.has(h.toLowerCase()));
        if (overlap) throw new Error(`@${overlap} is already watched by another rule. Edit that rule to manage its list.`);
      }
      d.automations.unshift({ ...config, id: `auto-${crypto.randomUUID()}` });
    });
    clearWidgetCache();
    broadcastState();
    return store.getState().automations;
  });

  handleIpc('orion:updateAutomation', (_e, id: string, settings: AutomationSettings) => {
    const store = getStore();
    store.updateState((d) => {
      const index = d.automations.findIndex((rule) => rule.id === id);
      if (index < 0) throw new Error('This automation is no longer available.');
      const config = applyAutomationSettings(settings, d.automations[index]);
      if (config.xProfile) {
        const nextSet = new Set((config.xProfile.handles || [config.xProfile.handle]).map((h) => h.toLowerCase()));
        const overlap = d.automations.filter((r) => r.id !== id).flatMap((r) => (r.xProfile ? (r.xProfile.handles || [r.xProfile.handle]) : [])).find((h) => nextSet.has(h.toLowerCase()));
        if (overlap) throw new Error(`@${overlap} is already watched by another rule.`);
      }
      d.automations[index] = { ...config, id };
    });
    clearWidgetCache();
    broadcastState();
    return store.getState().automations;
  });

  handleIpc('orion:toggleAutomation', (_e, ruleId: string) => {
    getStore().updateState((d) => {
      const r = d.automations.find((x) => x.id === ruleId);
      if (r) r.enabled = !r.enabled;
    });
    clearWidgetCache();
    broadcastState();
    return getStore().getState().automations;
  });

  handleIpc('orion:deleteAutomation', (_e, ruleId: string) => {
    getStore().updateState((d) => {
      d.automations = d.automations.filter((x) => x.id !== ruleId);
    });
    clearWidgetCache();
    broadcastState();
    return getStore().getState().automations;
  });

  handleIpc('orion:runAutomation', async (_e, ruleId: string) => {
    const res = await runAutomationRule(ruleId, { manual: true });
    broadcastState();
    return { ok: res.ok, output: res.output, error: res.error };
  });

  handleIpc('orion:getTelemetry', async () => {
    return collectSystemTelemetry(getStore().getState().credentials.ollamaUrl);
  });

  handleIpc('orion:toggleWidget', () => {
    toggleWidget();
    return true;
  });

  handleIpc('orion:setWidgetPinned', (_e, pinned: boolean) => {
    widgetWindow?.setAlwaysOnTop(Boolean(pinned), 'floating');
    return widgetWindow?.isAlwaysOnTop() ?? false;
  });
  handleIpc('orion:isWidgetPinned', () => widgetWindow?.isAlwaysOnTop() ?? true);

  handleIpc('orion:hideWidget', () => {
    widgetWindow?.hide();
    return true;
  });

  handleIpc('orion:openMainWindow', (_e, view?: string) => {
    openMainWindow(view);
    return true;
  });
}

// Draw page content (text) on the CPU: Chromium's GPU rasterizer occasionally corrupted glyphs
// ("Voic_", "AI ModeJs") over animated glass layers. WebGL (the 3D orb) still uses the GPU.
app.commandLine.appendSwitch('disable-gpu-rasterization');
// Meetings: the computer's own sound (the other side of a video call) in a capture request.
// macOS 13+ through ScreenCaptureKit; Windows has it built in (WASAPI loopback).
if (isMac) app.commandLine.appendSwitch('enable-features', 'MacLoopbackAudioForScreenShare,MacSckSystemAudioLoopbackOverride');

// Only one Hollo at a time: several copies would overwrite each other's settings,
// run automations twice and fight over the global shortcut.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openMainWindow());
}

/**
 * The Discover topic packs left the plugin store: following a topic is part of Discover. Once, a
 * pack you had on (installed, or switched on back when packs were built in) becomes topics you
 * follow, and an installed pack's file moves to ~/.hollo/plugins-retired (nothing is deleted).
 */
function retireTopicPacks(): void {
  try {
    const st = getStore().getState();
    if (st.topicPacksRetired) return;
    const installed = loadUserPlugins().plugins;
    const follow: string[] = [];
    for (const pack of RETIRED_TOPIC_PACKS) {
      const mine = installed.find((p) => p.id === pack.id);
      if (st.plugins?.[pack.id] === true) follow.push(...pack.topics);
      if (mine) {
        const from = path.basename(mine.file) === 'plugin.json' ? path.dirname(mine.file) : mine.file;
        const to = path.join(APP_HOME, 'plugins-retired', path.basename(from));
        fs.mkdirSync(path.dirname(to), { recursive: true });
        if (!fs.existsSync(to)) fs.renameSync(from, to);
      }
    }
    getStore().updateState((d) => {
      const interests = String(d.profile.interests || '').split(/[,;\n،]/).map((x) => x.trim()).filter(Boolean);
      const key = (v: string) => v.normalize('NFKC').toLowerCase().trim();
      for (const t of follow) if (!interests.some((x) => key(x) === key(t))) interests.push(t);
      d.profile.interests = interests.join(', ');
      const plugins = { ...(d.plugins || {}) };
      for (const pack of RETIRED_TOPIC_PACKS) delete plugins[pack.id];
      d.plugins = plugins;
      d.topicPacksRetired = true;
    });
    reloadUserPlugins();
  } catch (err) {
    console.warn('[Hollo plugins] could not carry over a Discover pack:', err);
  }
}

app.whenReady().then(async () => {
  // Keys open in the background on a Mac. Usually that takes a moment; if macOS is asking you to
  // allow Keychain access, Hollo starts anyway and the keys arrive once you answer.
  await getStore().keysOpened(3000);
  initUsageLog(path.join(app.getPath('userData'), 'usage'));
  initNotifications();
  // Keys saved in Keychain may unlock after startup on macOS: start key-dependent services & refresh windows
  onKeysUnlocked(() => {
    syncTelegramChat({ handlers: ipcHandlers, onChange: broadcastState });
    syncWhatsappSelf({ handlers: ipcHandlers, onChange: broadcastState });
    syncWhatsappLine({ handlers: ipcHandlers, onChange: broadcastState });
    warmUpTts(getStore().getState());
    void applyRemoteSettings();
    broadcastState();
  });
  retireTopicPacks();
  // Coding jobs report progress to every window; jobs cut off by the last quit are marked stopped
  setCodingJobsListener(broadcastState);
  // Spaces: an open screen redraws when its records change (from chat or another device), and a
  // Space made from chat opens on the screens that are showing Hollo
  onPluginDataChanged((id) => broadcast('orion:pluginDataChanged', id));
  onPluginInstalled((id, open) => {
    broadcastState();
    if (open) broadcast('orion:navigate', `plugin:${id}`);
  });
  // A plugin build finished: say so, because you may have left the page while the agent worked
  onJobFinished((job) => {
    if (job.project !== 'Plugin workshop') return;
    const built = job.status === 'done' && fs.existsSync(job.workdir) ? readWorkshopResults(job.workdir) : null;
    const ok = Boolean(built && (built.plugins.length || built.servers.length));
    holloNotification({
      title: ok ? 'Your plugin is ready' : 'The plugin build stopped',
      body: ok ? 'Add it from its card in the chat, or in Apps → Make an app.' : 'Open Apps → Make an app to see what happened.',
      onClick: () => openMainWindow('plugins'),
    });
  });
  markInterruptedJobs();
  // Developer check: write a voice comparison (every engine that is set up) and carry on
  if (process.env.ORION_TTS_SAMPLES_DIR) {
    const dir = process.env.ORION_TTS_SAMPLES_DIR;
    void writeTtsSamples(getStore().getState(), dir)
      .then((report) => console.log(`[Hollo voice] samples written to ${dir}:\n${report.join('\n')}`))
      .catch((err) => console.warn('[Hollo voice] samples failed:', err));
  }
  if (!app.hasSingleInstanceLock()) return;
  // Local speech recognition loads in the background so the first spoken question is fast
  void startLocalWhisper();
  // Allow microphone access cleanly for live voice visualization & speech input
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === 'media' || permission === 'notifications') {
      callback(true);
    } else {
      callback(false);
    }
  });

  // Meetings: a capture request from Hollo's own pages gets the screen (the interface drops the
  // picture at once) with the computer's sound. Nothing else may capture the screen.
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const from = request.frame?.url || request.securityOrigin || '';
    const ours = from.startsWith('file:') || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(from);
    if (!ours) return callback({});
    desktopCapturer
      .getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => callback(sources[0] ? { video: sources[0], audio: 'loopback' } : {}))
      .catch(() => callback({}));
  });

  // Meetings: changes reach every window (and the phone); the tray shows that a recording runs
  let meetingTimer: NodeJS.Timeout | null = null;
  setMeetingsListener(() => {
    if (meetingTimer) return;
    meetingTimer = setTimeout(() => {
      meetingTimer = null;
      broadcast('orion:meetingsChanged', null);
      const recording = listMeetings(5).some((m) => m.status === 'recording');
      if (tray && !tray.isDestroyed()) {
        if (isMac) tray.setTitle(recording ? ' ● REC' : '');
        tray.setToolTip(recording ? 'Hollo — recording a meeting' : `Hollo — Your Personal AI (${isMac ? 'Cmd' : 'Ctrl'}+Shift+Space)`);
      }
    }, 250);
  });
  setMeetingsCommandSink((cmd) => {
    openMainWindow('meetings');
    // Give the window a moment to load if it was closed
    setTimeout(() => mainWindow?.webContents.send('orion:meetingsCommand', cmd), 600);
  });
  setMeetingsFilesListener(() => broadcast('orion:meetingsFiles', null));
  startMeetingWatchers();

  // Links (e.g. answer sources) open in the user's browser, never inside Hollo
  app.on('web-contents-created', (_e, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    // A window whose page crashed would stay blank: load it again (once a minute at most, so a page
    // that crashes on opening doesn't loop)
    let reloadedAt = 0;
    contents.on('render-process-gone', (_event, details) => {
      console.error('[crash] window process gone:', details.reason);
      if (details.reason === 'clean-exit' || Date.now() - reloadedAt < 60_000) return;
      reloadedAt = Date.now();
      setTimeout(() => !contents.isDestroyed() && contents.reload(), 500);
    });
  });

  registerIpcHandlers();
  // Your own Telegram bot as a private line to Hollo (when turned on in Connections → Telegram)
  syncTelegramChat({ handlers: ipcHandlers, onChange: broadcastState });
  // WhatsApp's "Message yourself" chat as a line to Hollo (Connections → WhatsApp: chat with Hollo)
  syncWhatsappSelf({ handlers: ipcHandlers, onChange: broadcastState });
  // Your own WhatsApp Business number as a line to Hollo (Connections → WhatsApp line)
  syncWhatsappLine({ handlers: ipcHandlers, onChange: broadcastState });
  warmUpTts(getStore().getState());
  void applyRemoteSettings();

  // The second brain grows once a day: links, wiki, journal, portrait
  startBrainGardener((entry) => {
    broadcastState();
    broadcast('orion:brainTended', entry);
  }, () => broadcastState());

  // Chats' stories: regrouped and tidied every half hour too (and after each pause in the talk)
  startChatThreads(broadcastState);

  // Everything Hollo announces on its own goes through one place (engine/deliver.ts)
  setDelivery({
    quietHours: () => {
      const p = getStore().getState().privacy;
      return { from: p?.quietFrom, to: p?.quietTo };
    },
    desktop: (d, sound) => {
      holloNotification({ title: d.title, from: d.from, body: d.body, silent: !sound, onClick: () => openMainWindow(d.open || 'home') });
      if (d.kind === 'timer') {
        if (process.platform === 'darwin') execFile('afplay', ['/System/Library/Sounds/Glass.aiff'], () => undefined);
        else shell.beep();
      }
    },
    phone: (d) => {
      // Routines and the brief: the window reads them aloud only if you're at the computer
      if (d.kind === 'routine' || d.kind === 'brief') broadcast('orion:automationResult', { ...d.notice, idleSeconds: powerMonitor.getSystemIdleTime() });
      else broadcast('orion:notice', { title: d.title, body: d.body, ...d.notice, kind: (d.notice?.kind as string | undefined) || d.kind });
    },
    telegram: (text) => notifyOwner(text),
    dnd: () => isDndOn(),
    hold: (d) => holdItem({ kind: d.kind, title: d.title, body: d.body, from: d.from }),
  });
  // Do not disturb ended on its own: one notice with what was held
  startDndWatch((held) => {
    announceHeld(held);
    broadcastState();
  });
  // Scheduled automations (morning brief…): notify, keep in "Briefings", and let the window read it aloud
  // Screens hidden in the old Settings → Navigation become Hidden in Settings → Features
  // Chat files is now part of Inbox (Inbox → Files): once, keep what you had
  getStore().updateState((d) => {
    const m = migrateChatFilesPlugin({ pluginsAdded: d.pluginsAdded, pluginsRemoved: d.pluginsRemoved, pinnedTabs: d.appearance.pinnedTabs, chatFilesConfig: d.connectorConfigs.chat_files as Record<string, unknown> | undefined });
    if (!m) return;
    d.pluginsAdded = m.pluginsAdded;
    d.pluginsRemoved = m.pluginsRemoved;
    if (m.pinnedTabs) d.appearance = { ...d.appearance, pinnedTabs: m.pinnedTabs as never };
    d.connectorConfigs.chat_files = m.chatFilesConfig as never;
  });
  // Files left waiting from chats that no longer want them (the old Chat files looked at every chat)
  tidyChatFiles();
  getStore().updateState((d) => {
    const moved = migrateHiddenNavigation(d.capabilities, d.appearance.hiddenNavigation);
    if (moved) {
      d.capabilities = moved.capabilities;
      d.appearance = { ...d.appearance, hiddenNavigation: moved.hidden };
    }
  });
  startScheduler((rule, output) => {
    broadcastState();
    const brief = isMorningBriefRule(rule);
    // Quiet hours, Telegram and the phone: engine/deliver.ts. A routine that reads your signed-in feeds
    // stays on this computer.
    deliver({
      kind: brief ? 'brief' : 'routine',
      title: rule.name,
      body: output.replace(/[*#_`]/g, '').slice(0, 220),
      telegram: brief || rule.xProfile || rule.connectorIds.includes('feeds') ? null : `${rule.name}\n\n${output}`,
      open: 'conversations',
      notice: { ruleId: rule.id, name: rule.name, output, isBrief: brief },
    });
  }, broadcastState);
  // The morning brief is written soon after you wake up, ready for your first "good morning"
  startMorningBrief(() => broadcastState());
  // Inbox → Files: every few hours, when Inbox and its files are on and it may read your messages,
  // look for new photos and documents. Auto-save chats are copied; one notice says what came.
  const chatFilesTick = () => {
    const st = getStore().getState();
    const plugin = BUILTIN_PLUGINS.find((p) => p.id === INBOX_PLUGIN_ID);
    if (!plugin || !pluginStatuses(st, [plugin])[0]?.active) return;
    const cfg = chatFilesConfig();
    if (!cfg.on || !cfg.autoScan || !shouldScan(st.chatFiles?.lastScan, cfg.everyHours)) return;
    const started = Date.now();
    void scanChatFiles()
      .then((added) => {
        broadcastState();
        const saved = autoSavedSince(started);
        if (!added.length && !saved.length) return;
        const he = userWritesHebrew();
        const noticed = added.filter((i) => i.noticed).length;
        const waiting = added.length - noticed;
        const parts = he
          ? [saved.length && `${saved.length} נשמרו`, waiting && `${waiting} מחכים לך`, noticed && `${noticed} מצ'אטים אחרים`]
          : [saved.length && `${saved.length} saved`, waiting && `${waiting} waiting for you`, noticed && `${noticed} from other chats`];
        deliver({
          kind: 'plugin',
          title: he ? `קבצים חדשים מהצ'אטים: ${parts.filter(Boolean).join(', ')}` : `New files from your chats: ${parts.filter(Boolean).join(', ')}`,
          from: 'Inbox',
          body: he ? (added.length ? 'לשמור או לדלג? פתחו את Inbox.' : 'נשמרו בתיקייה.') : `${summaryText([...saved, ...added])}.${added.length ? ' Keep or skip?' : ''}`,
          telegram: null,
          open: 'needs',
        });
      })
      .catch((err) => console.error('[chat-files]', err));
  };
  setTimeout(chatFilesTick, 90_000);
  setInterval(chatFilesTick, 20 * 60_000);
  // Smart inbox: new mail that needs you (a reply, or something important) comes as one notice per check.
  // The rest is counted, never announced.
  startMailInbox((items) => {
    const he = userWritesHebrew();
    const lines = items.slice(0, 4).map((i) => `${i.from} — ${i.why || i.subject}`);
    const replies = items.filter((i) => i.verdict === 'reply').length;
    deliver({
      kind: 'inbox',
      title: he ? (replies ? `${replies === 1 ? 'מייל אחד מחכה' : `${replies} מיילים מחכים`} לתשובה שלך` : 'מייל חשוב') : replies ? `${replies} email${replies === 1 ? '' : 's'} waiting for your reply` : 'Important email',
      from: assistantNameOf(getStore().getState()),
      body: lines.join('\n'),
      telegram: null,
      open: 'needs',
      notice: { kind: 'inbox' },
      // A security alert, or mail from someone whose mail always matters, comes through do not disturb
      urgent: items.some((i) => i.category === 'security' || (getStore().getState().privacy?.mailVips || []).some((v) => v.trim() && (i.fromAddress === v.trim().toLowerCase() || i.from.toLowerCase().includes(v.trim().toLowerCase())))),
    });
  }, broadcastState);
  // The evening summary, at your evening time: a notification, the "ready" card, and out loud if you're here.
  // It names who waits for your reply, so it never goes to Telegram.
  startEveningSummary((summary) => {
    broadcastState();
    const he = summary.lang === 'he';
    deliver({
      kind: 'brief',
      title: he ? 'סיכום ערב' : 'Evening summary',
      from: assistantNameOf(getStore().getState()),
      body: summary.text.replace(/[*#_`]/g, '').slice(0, 220),
      telegram: null,
      open: 'home',
      notice: { ruleId: 'evening-summary', name: he ? 'סיכום ערב' : 'Evening summary', output: summary.text, isBrief: false, isEvening: true },
    });
  });
  // Extensions found in the extensions folder for the first time: the ones that ask to start off do
  // (Plugins → switch them on), the rest start on
  {
    const first = firstSeenOff(getStore().getState().extensionsSeen, localExtensions(), extensions());
    if (first.seen.length !== (getStore().getState().extensionsSeen || []).length) {
      getStore().updateState((d) => {
        d.extensionsSeen = first.seen;
        for (const id of first.plugins) d.plugins = { ...(d.plugins || {}), [id]: false };
        for (const id of first.connectors) d.connectorEnabled = { ...d.connectorEnabled, [id]: false };
      });
    }
    for (const x of localExtensions()) console.log(`[extensions] ${x.id} ${x.version}: ${x.loaded ? 'loaded' : `not loaded (${x.problem})`}`);
  }
  // Extensions start their background work (e.g. watching a calendar for new items)
  for (const ext of extensions()) {
    ext.start?.({
      notify: (n) => {
        deliver({ kind: (n as { kind?: string }).kind === 'reminder' ? 'reminder' : 'plugin', title: n.title, from: assistantNameOf(getStore().getState()), body: n.body, open: 'home', notice: { ...n } });
      },
      broadcastState,
      broadcast,
      handle: (name, handler, phone) => {
        handleIpc(`orion:ext:${name}`, (_e, ...args) => handler(...args));
        if (phone) openToPhone(name, phone);
      },
      executeConnectorAction,
      // A plugin brings something up in the chat: it waits in the state, and the chat shows it if
      // Settings → Suggestions allow it, at Hollo's pace (src/components/companion/Nudges.tsx)
      suggest: (pluginId, raw) => {
        const st = getStore().getState();
        const m = allPlugins().find((p) => p.id === pluginId);
        if (!m || !pluginSuggests(st, m)) return false;
        const sug = cleanPluginSuggestion(m.id, raw, cleanKindSpecs(m.suggestions));
        if (!sug) return false;
        getStore().updateState((d) => {
          d.pluginSuggestionInbox = addPluginSuggestion(d.pluginSuggestionInbox, sug);
        });
        broadcastState();
        return true;
      },
    });
  }
  // Private inbox: reply reminders and what matters in the groups you follow (local only)
  startPrivateInbox({ onChange: broadcastState, onOpen: () => openMainWindow('needs') });
  startPackageTracker({ onChange: broadcastState, onOpen: () => openMainWindow('home') });
  // Watches ("tell me when…"): checked in the background, alert here and in your Telegram chat
  startWatches({
    onChange: broadcastState,
    onAlert: (watch, text) => {
      deliver({ kind: 'watch', title: watch.title, from: assistantNameOf(getStore().getState()), body: text.replace(/^🔔 .+\n/, '').slice(0, 220), telegram: text, open: 'watches', notice: { title: watch.title, body: text } });
    },
    // A helper reported: Hollo passes it on (the message is already in the chat); a notification only when it found something
    onHelperReport: (helper, watch, text, alerted) => {
      const name = assistantNameOf(getStore().getState());
      if (!alerted) {
        broadcast('orion:notice', { title: `${name} · ${helper.name}`, body: text, kind: 'helper' });
        return;
      }
      // What a helper read in your chats never leaves this computer: Telegram only hears that it found something
      deliver({
        kind: 'helper',
        title: helper.name,
        from: name,
        body: text.slice(0, 220),
        telegram: watch?.chats?.length ? privateReportLine(helper) : `${helper.name} · ${text}`,
        open: 'home',
        notice: { title: `${name} · ${helper.name}`, body: text },
      });
    },
  });
  setHelpersChanged(broadcastState);
  startHelperCodeReports();
  // Reminders at a set time ("remind me half an hour before the game"): the message is already in the
  // chat; here they also come as a notification, a notice on the phone and a Telegram message. A
  // reminder you set for a time is delivered in quiet hours too.
  setMemoryHooks({
    mirror: withProjectPagesMirrored,
    changed: () => {
      scheduleMarkdownSync();
      broadcastState();
    },
  });
  startReminders({
    onChange: broadcastState,
    checkReply: (r) => (r.unlessReply ? chatRepliedSince(r.unlessReply.chatId, r.createdAt) : Promise.resolve(null)),
    onDue: (reminder, text) => {
      if (reminder.timer) {
        const body = `${reminder.text} (${reminder.timer.minutes} min) is up!`;
        deliver({ kind: 'timer', title: 'Timer', body, from: assistantNameOf(getStore().getState()), open: 'home', notice: { title: `⏲ ${reminder.text}`, body } });
        return;
      }
      deliver({
        kind: 'reminder',
        title: reminder.pluginName || (reminder.lang === 'he' ? 'תזכורת' : 'Reminder'),
        from: assistantNameOf(getStore().getState()),
        body: text.replace(/^[^:]+: /, '').slice(0, 220),
        telegram: reminder.private ? null : `⏰ ${text}`,
        open: 'home',
        notice: { title: `⏰ ${reminder.text}`, body: text },
      });
    },
  });
  // "For you today" suggestions stay fresh in the background
  startRecommendationRefresher((set) => broadcast('orion:recommendations', set));
  if (process.platform === 'darwin') {
    const dockIcon = nativeImage.createFromPath(resourcePath('icon.png'));
    if (!dockIcon.isEmpty()) app.dock?.setIcon(dockIcon);
  }
  setupTray();
  // Updates: counts this start (offers to go back after two failed starts of a new version) and
  // checks GitHub Releases in the background
  try {
    await startUpdater({ onStatus: (s) => broadcast('orion:updateStatus', s) });
  } catch (err) {
    console.warn('[Hollo updates] could not start:', err);
  }
  mainWindow = createMainWindow();
  widgetWindow = createWidgetWindow();

  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    toggleWidget();
  });

  app.on('activate', () => {
    openMainWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  stopScheduler();
  stopMorningBrief();
  stopEveningSummary();
  stopMailInbox();
  stopDndWatch();
  for (const ext of extensions()) ext.stop?.();
  stopPrivateInbox();
  stopPackageTracker();
  stopWatches();
  stopReminders();
  stopAllJobs();
  stopRemoteServer();
  stopLocalWhisper();
  stopMeetingWatchers();
  mcpBridge.disposeAll();
  flushUsageLog();
});

app.on('will-quit', (e) => {
  globalShortcut.unregisterAll();
  // The models Hollo loaded in LM Studio to keep replies quick: unloaded, so the memory is free
  // while Hollo is closed (3 s at most, then Hollo quits anyway)
  if (keepsAnyLoaded()) {
    e.preventDefault();
    void releaseLoaded().finally(() => app.quit());
  }
});

/** "It reads: Parents 2B (WhatsApp). Only on this computer." */
function chatsLine(watch: Watch, he: boolean): string {
  if (!watch.chats?.length) return '';
  const names = new Map(getStore().getState().inbox.chats.map((c) => [c.id, c.name]));
  const list = watch.chats.map((id) => names.get(id) || id).join(', ');
  return he ? `\nהוא קורא את: ${list}. רק כאן במחשב, עם מודל מקומי.` : `\nIt reads: ${list}. Only on this computer, with a local model.`;
}

/** Reminders come back in the chat they were set in: the action carries that chat's id. */
function withConversation(actions: ParsedOrionAction[], conversationId: string, userText = ''): ParsedOrionAction[] {
  for (const a of actions) {
    if (a.connector === 'reminders' || (a.connector === 'mac_system' && a.action === 'set_timer')) {
      a.params = { ...(a.params || {}), conversationId };
    }
    // The model sometimes takes the "30 minutes before" off itself and passes it as well
    if (a.connector === 'reminders' && a.action === 'remind_at') a.params = fixDoubleOffset(a.params, userText, new Date());
  }
  return actions;
}
