import { contextBridge, ipcRenderer } from 'electron';
import {
  AutomationSettings,
  CustomConnectorDefinition,
  McpServerConfig,
  MemoryItem,
  ModelRoutingMode,
  Mission,
  HolloAppState,
  HolloTheme,
  HomeLayout,
  UserProfile,
  AppearanceSettings,
  BrainSettings,
  PrivacySettings,
  PrivateChatMode,
  MessagePreferences,
  PersonaSettings,
  ProviderCredentials,
  RemoteAccessSettings,
  SignatureKind,
  SpeechLang,
  TtsProviderId,
  ProviderId,
  ReasoningEffort,
  ProjectJobRequest,
  RoutingPolicy,
  RoutingRule,
  ThemeAccentConfig,
  VoiceSettings,
} from './types';

const holloApi = {
  getState: (): Promise<HolloAppState> => ipcRenderer.invoke('orion:getState'),
  remoteStatus: () => ipcRenderer.invoke('orion:remoteStatus'),
  updateRemote: (patch: Partial<RemoteAccessSettings>) => ipcRenderer.invoke('orion:updateRemote', patch),
  rotateRemotePin: () => ipcRenderer.invoke('orion:rotateRemotePin'),
  remoteEnableHttps: () => ipcRenderer.invoke('orion:remoteEnableHttps'),
  setPluginEnabled: (id: string, enabled: boolean): Promise<HolloAppState> => ipcRenderer.invoke('orion:setPluginEnabled', id, enabled),
  setPluginSuggests: (id: string, on: boolean): Promise<HolloAppState> => ipcRenderer.invoke('orion:setPluginSuggests', id, on),
  setPluginIcon: (id: string, icon: string | null): Promise<HolloAppState> => ipcRenderer.invoke('orion:setPluginIcon', id, icon),
  setBuiltinInstalled: (id: string, installed: boolean): Promise<HolloAppState> => ipcRenderer.invoke('orion:setBuiltinInstalled', id, installed),
  pluginScreen: (id: string): Promise<string | null> => ipcRenderer.invoke('orion:pluginScreen', id),
  runPluginAction: (id: string, action: string, params?: Record<string, unknown>) => ipcRenderer.invoke('orion:runPluginAction', id, action, params),
  pluginStorage: (id: string, request: unknown) => ipcRenderer.invoke('orion:pluginStorage', id, request),
  pluginRecords: (id: string, request: unknown) => ipcRenderer.invoke('orion:pluginRecords', id, request),
  pluginCapability: (id: string, request: unknown) => ipcRenderer.invoke('orion:pluginCapability', id, request),
  pluginImage: (id: string, url: string) => ipcRenderer.invoke('orion:pluginImage', id, url),
  listPlugins: () => ipcRenderer.invoke('orion:listPlugins'),
  extensionBundles: () => ipcRenderer.invoke('orion:extensionBundles'),
  localExtensions: () => ipcRenderer.invoke('orion:localExtensions'),
  reloadPlugins: (): Promise<boolean> => ipcRenderer.invoke('orion:reloadPlugins'),
  openPluginsFolder: (): Promise<string> => ipcRenderer.invoke('orion:openPluginsFolder'),
  draftPlugin: (description: string): Promise<{ ok: boolean; json?: string; error?: string }> => ipcRenderer.invoke('orion:draftPlugin', description),
  installPlugin: (json: string, opts?: { enable?: boolean; replace?: boolean; screenHtml?: string; fromFile?: boolean; fromGallery?: string }): Promise<{ ok: boolean; id?: string; error?: string }> => ipcRenderer.invoke('orion:installPlugin', json, opts),
  galleryList: (force?: boolean) => ipcRenderer.invoke('orion:galleryList', force),
  galleryGet: (id: string) => ipcRenderer.invoke('orion:galleryGet', id),
  pluginFile: (id: string): Promise<string | null> => ipcRenderer.invoke('orion:pluginFile', id),
  sharePlugin: (id: string) => ipcRenderer.invoke('orion:sharePlugin', id),
  installExtensionFile: (text: string) => ipcRenderer.invoke('orion:installExtensionFile', text),
  installExtensionFolder: () => ipcRenderer.invoke('orion:installExtensionFolder'),
  relaunchApp: () => ipcRenderer.invoke('orion:relaunchApp'),
  uninstallPlugin: (id: string, deleteData?: boolean): Promise<{ ok: boolean; error?: string; restart?: boolean }> => ipcRenderer.invoke('orion:uninstallPlugin', id, deleteData),
  characterLibrary: () => ipcRenderer.invoke('orion:characterLibrary'),
  saveCharacter: (character: unknown) => ipcRenderer.invoke('orion:saveCharacter', character),
  saveWear: (item: unknown) => ipcRenderer.invoke('orion:saveWear', item),
  deleteCharacterItem: (kind: 'character' | 'wear', id: string) => ipcRenderer.invoke('orion:deleteCharacterItem', kind, id),
  openCharactersFolder: () => ipcRenderer.invoke('orion:openCharactersFolder'),
  designCharacter: (kind: 'character' | 'wear', description: string, parts: unknown) => ipcRenderer.invoke('orion:designCharacter', kind, description, parts),
  helpInfo: () => ipcRenderer.invoke('orion:helpInfo'),
  helpAsk: (question: string, history?: unknown[], connectors?: unknown[]) => ipcRenderer.invoke('orion:helpAsk', question, history, connectors),
  buildPlugin: (description: string, tool?: string) => ipcRenderer.invoke('orion:buildPlugin', description, tool),
  pluginBuildResults: (jobId: string) => ipcRenderer.invoke('orion:pluginBuildResults', jobId),
  installBuiltServer: (jobId: string, serverId: string) => ipcRenderer.invoke('orion:installBuiltServer', jobId, serverId),
  setAccent: (accent: ThemeAccentConfig): Promise<HolloAppState> => ipcRenderer.invoke('orion:setAccent', accent),
  setUserName: (name: string): Promise<HolloAppState> => ipcRenderer.invoke('orion:setUserName', name),
  setAssistantName: (name: string): Promise<HolloAppState> => ipcRenderer.invoke('orion:setAssistantName', name),
  completeSetup: (): Promise<HolloAppState> => ipcRenderer.invoke('orion:completeSetup'),
  updateVoice: (patch: Partial<VoiceSettings>) => ipcRenderer.invoke('orion:updateVoice', patch),
  updateCredentials: (patch: Partial<ProviderCredentials>) => ipcRenderer.invoke('orion:updateCredentials', patch),
  updatePersona: (patch: Partial<PersonaSettings>) => ipcRenderer.invoke('orion:updatePersona', patch),
  widgetData: (type: string, config?: Record<string, unknown>, force?: boolean) =>
    ipcRenderer.invoke('orion:widgetData', type, config, force),
  updateHome: (home: HomeLayout) => ipcRenderer.invoke('orion:updateHome', home),
  updateDiscover: (action: import('./types').DiscoverAction) => ipcRenderer.invoke('orion:updateDiscover', action),
  updateProfile: (patch: Partial<UserProfile>) => ipcRenderer.invoke('orion:updateProfile', patch),
  macInfo: () => ipcRenderer.invoke('orion:macInfo'),
  updateAppearance: (patch: Partial<AppearanceSettings>) => ipcRenderer.invoke('orion:updateAppearance', patch),
  updateCapabilities: (next: unknown) => ipcRenderer.invoke('orion:updateCapabilities', next),
  updateSuggestions: (next: unknown) => ipcRenderer.invoke('orion:updateSuggestions', next),
  calendarView: (from: string, to: string, refresh?: boolean) => ipcRenderer.invoke('orion:calendarView', from, to, refresh),
  calendarAdd: (input: unknown) => ipcRenderer.invoke('orion:calendarAdd', input),
  calendarUpdate: (id: string, patch: unknown) => ipcRenderer.invoke('orion:calendarUpdate', id, patch),
  calendarDelete: (id: string) => ipcRenderer.invoke('orion:calendarDelete', id),
  calendarSettings: (patch: unknown) => ipcRenderer.invoke('orion:calendarSettings', patch),
  updateBrain: (patch: Partial<BrainSettings>) => ipcRenderer.invoke('orion:updateBrain', patch),
  morningBrief: (opts?: { onlyIfDue?: boolean; force?: boolean }) => ipcRenderer.invoke('orion:morningBrief', opts),
  markBriefSpoken: () => ipcRenderer.invoke('orion:markBriefSpoken'),
  eveningSummary: (opts?: { force?: boolean }) => ipcRenderer.invoke('orion:eveningSummary', opts),
  mailScan: () => ipcRenderer.invoke('orion:mailScan'),
  setDnd: (opts: { minutes?: number; until?: number; off?: boolean }) => ipcRenderer.invoke('orion:setDnd', opts),
  mailAction: (id: string, action: 'done' | 'dismiss') => ipcRenderer.invoke('orion:mailAction', id, action),
  markEveningSpoken: () => ipcRenderer.invoke('orion:markEveningSpoken'),
  updatePrivacy: (patch: Partial<PrivacySettings>) => ipcRenderer.invoke('orion:updatePrivacy', patch),
  setPrivateChatMode: (chatId: string, mode: PrivateChatMode) => ipcRenderer.invoke('orion:setPrivateChatMode', chatId, mode),
  updateMessagePreferences: (patch: Partial<MessagePreferences>) => ipcRenderer.invoke('orion:updateMessagePreferences', patch),
  inboxScan: () => ipcRenderer.invoke('orion:inboxScan'),
  telegramSendCode: (apiId: string, apiHash: string, phone: string) => ipcRenderer.invoke('orion:telegramSendCode', apiId, apiHash, phone),
  telegramSignIn: (code: string, password?: string) => ipcRenderer.invoke('orion:telegramSignIn', code, password),
  telegramSignOut: () => ipcRenderer.invoke('orion:telegramSignOut'),
  packagesRefresh: () => ipcRenderer.invoke('orion:packagesRefresh'),
  packageAdd: (numbers: string[], label?: string) => ipcRenderer.invoke('orion:packageAdd', numbers, label),
  packageRemove: (number: string) => ipcRenderer.invoke('orion:packageRemove', number),
  openFullDiskAccess: () => ipcRenderer.invoke('orion:openFullDiskAccess'),
  openAutomationSettings: () => ipcRenderer.invoke('orion:openAutomationSettings'),
  remindAt: (input: { text: string; at: string; minutesBefore?: number }): Promise<{ ok: boolean; summary: string }> => ipcRenderer.invoke('orion:remindAt', input),
  inboxAction: (id: string, action: 'dismiss' | 'calendar' | 'remind' | 'both' | 'open', opts?: { remindAt?: string; label?: 'wrong' | 'not_needed' }) => ipcRenderer.invoke('orion:inboxAction', id, action, opts),
  personaPreview: (question: string, personaPatch?: Partial<PersonaSettings>, voiceMode?: boolean) =>
    ipcRenderer.invoke('orion:personaPreview', question, personaPatch, voiceMode),
  openFolder: (which: 'data' | 'brain' | 'projects') => ipcRenderer.invoke('orion:openFolder', which),
  clearTtsCache: () => ipcRenderer.invoke('orion:clearTtsCache'),
  brainSaveFacts: (facts: Array<{ title: string; content: string; category?: string }>, source?: string, pinned?: boolean) =>
    ipcRenderer.invoke('orion:brainSaveFacts', facts, source, pinned),
  brainScanProjects: () => ipcRenderer.invoke('orion:brainScanProjects'),
  brainImport: (kind: 'text' | 'chatgpt', text?: string) => ipcRenderer.invoke('orion:brainImport', kind, text),
  brainSync: () => ipcRenderer.invoke('orion:brainSync'),
  brainPage: (title: string) => ipcRenderer.invoke('orion:brainPage', title),
  brainGraph: () => ipcRenderer.invoke('orion:brainGraph'),
  brainPortrait: () => ipcRenderer.invoke('orion:brainPortrait'),
  brainTend: () => ipcRenderer.invoke('orion:brainTend'),
  updateMemory: (memId: string, patch: Partial<MemoryItem>) => ipcRenderer.invoke('orion:updateMemory', memId, patch),
  onBrainProgress: (cb: (ev: { done: number; total: number; name: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: { done: number; total: number; name: string }) => cb(ev);
    ipcRenderer.on('orion:brainProgress', handler);
    return () => ipcRenderer.removeListener('orion:brainProgress', handler);
  },
  onBrainLearned: (cb: (ev: { count: number }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: { count: number }) => cb(ev);
    ipcRenderer.on('orion:brainLearned', handler);
    return () => ipcRenderer.removeListener('orion:brainLearned', handler);
  },
  ttsSynthesize: (text: string, opts?: { lang?: SpeechLang }) => ipcRenderer.invoke('orion:tts:synthesize', text, opts),
  ttsSignature: (kind: SignatureKind, lang: SpeechLang) => ipcRenderer.invoke('orion:tts:signature', kind, lang),
  ttsTest: (provider: Exclude<TtsProviderId, 'auto'>) => ipcRenderer.invoke('orion:tts:test', provider),
  azureConnect: () => ipcRenderer.invoke('orion:azureConnect'),
  unfollowSource: (platform: 'youtube' | 'x', target: string) => ipcRenderer.invoke('orion:unfollowSource', platform, target),
  sttTranscribe: (wav: Uint8Array, language?: 'en-US') => ipcRenderer.invoke('orion:stt:transcribe', wav, language),
  cancelMessage: (requestId: string) => ipcRenderer.invoke('orion:cancelMessage', requestId),
  localModelsStatus: () => ipcRenderer.invoke('orion:localModels:status'),
  localModelDownload: (id: 'kokoro' | 'wakeword' | 'whisper') => ipcRenderer.invoke('orion:localModels:download', id),
  localModelRemove: (id: 'kokoro' | 'wakeword' | 'whisper') => ipcRenderer.invoke('orion:localModels:remove', id),
  onLocalModelProgress: (cb: (ev: { id: 'kokoro' | 'wakeword' | 'whisper'; installed: boolean; sizeMb: number; progress?: number; error?: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: Parameters<typeof cb>[0]) => cb(ev);
    ipcRenderer.on('orion:localModels:progress', handler);
    return () => ipcRenderer.removeListener('orion:localModels:progress', handler);
  },
  wakeStart: () => ipcRenderer.invoke('orion:wake:start'),
  wakeReset: () => ipcRenderer.invoke('orion:wake:reset'),
  wakeStop: () => ipcRenderer.invoke('orion:wake:stop'),
  wakeAudio: (samples: Float32Array) => ipcRenderer.send('orion:wake:audio', samples),
  onWakeHeard: (cb: (ev: { phrase: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: { phrase: string }) => cb(ev);
    ipcRenderer.on('orion:wake:heard', handler);
    return () => ipcRenderer.removeListener('orion:wake:heard', handler);
  },
  sttStatus: () => ipcRenderer.invoke('orion:stt:status'),
  sttRestart: () => ipcRenderer.invoke('orion:stt:restart'),
  sttInstall: () => ipcRenderer.invoke('orion:stt:install'),
  ensureMic: () => ipcRenderer.invoke('orion:ensureMic'),
  openMicSettings: () => ipcRenderer.invoke('orion:openMicSettings'),
  updateRoutingPolicy: (policy: RoutingPolicy) => ipcRenderer.invoke('orion:updateRoutingPolicy', policy),
  setModelRoutingMode: (mode: ModelRoutingMode) => ipcRenderer.invoke('orion:setModelRoutingMode', mode),
  updateRoutingRule: (rule: RoutingRule) => ipcRenderer.invoke('orion:updateRoutingRule', rule),
  toggleModel: (modelId: string, enabled: boolean) => ipcRenderer.invoke('orion:toggleModel', modelId, enabled),
  getProviderHealth: (forceRefresh = false) => ipcRenderer.invoke('orion:getProviderHealth', forceRefresh),
  startLmStudio: () => ipcRenderer.invoke('orion:startLmStudio'),
  simulateRoute: (
    prompt: string,
    overrideModelId?: string,
    overrideProvider?: ProviderId,
    overrideModelName?: string,
    reasoningEffort?: ReasoningEffort
  ) =>
    ipcRenderer.invoke(
      'orion:simulateRoute',
      prompt,
      overrideModelId,
      overrideProvider,
      overrideModelName,
      reasoningEffort
    ),

  beginEnglishPractice: (conversationId: string, topic?: string) => ipcRenderer.invoke('orion:beginEnglishPractice', conversationId, topic),
  englishPracticeTurn: (sessionId: string, text: string, spoken: boolean, requestId: string) =>
    ipcRenderer.invoke('orion:englishPracticeTurn', sessionId, text, spoken, requestId),
  finishEnglishPractice: (sessionId: string) => ipcRenderer.invoke('orion:finishEnglishPractice', sessionId),
  saveEnglishNotes: (notes: string) => ipcRenderer.invoke('orion:saveEnglishNotes', notes),

  createConversation: (title?: string) => ipcRenderer.invoke('orion:createConversation', title),
  renameConversation: (id: string, title: string) => ipcRenderer.invoke('orion:renameConversation', id, title),
  selectConversation: (convId: string) => ipcRenderer.invoke('orion:selectConversation', convId),
  chatsContinue: (threadId: string) => ipcRenderer.invoke('orion:chats:continue', threadId),
  chatsLeave: (convId: string) => ipcRenderer.invoke('orion:chats:leave', convId),
  chatsSetDone: (threadId: string, done: boolean) => ipcRenderer.invoke('orion:chats:setDone', threadId, done),
  chatsToggleItem: (threadId: string, itemId: string) => ipcRenderer.invoke('orion:chats:toggleItem', threadId, itemId),
  chatsRestore: (ids: string[]) => ipcRenderer.invoke('orion:chats:restore', ids),
  chatsTend: () => ipcRenderer.invoke('orion:chats:tend'),
  deleteConversation: (convId: string) => ipcRenderer.invoke('orion:deleteConversation', convId),
  sendMessage: (payload: {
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
    images?: Array<{ mime: string; data: string; thumb?: string }>;
    files?: Array<{ name: string; mime: string; data: string }>;
  }) => ipcRenderer.invoke('orion:sendMessage', payload),

  resolveAction: (conversationId: string, messageId: string, actionId: string, approve: boolean) =>
    ipcRenderer.invoke('orion:resolveAction', conversationId, messageId, actionId, approve),
  /** Calls a handler that an extension registered (electron/extensions.ts) */
  /** The operating system (process.platform), for window chrome and platform words */
  platform: process.platform,
  invokeExtension: (name: string, ...args: unknown[]) => ipcRenderer.invoke(`orion:ext:${name}`, ...args),

  // Usage screen (electron/engine/usageLog.ts)
  actionLog: (opts: { from?: number; to?: number }) => ipcRenderer.invoke('orion:actionLog', opts),
  usageReport: (opts: { range: string; offset?: number; weekStart?: number; locale?: string }) => ipcRenderer.invoke('orion:usage:report', opts),
  usageCsv: () => ipcRenderer.invoke('orion:usage:csv'),
  // Computer care (electron/engine/computerCare.ts)
  care: (op: string, arg?: unknown) => ipcRenderer.invoke('orion:care', op, arg),
  chatFiles: (op: string, arg?: unknown) => ipcRenderer.invoke('orion:chatFiles', op, arg),
  // Meetings plugin (electron/engine/meetings.ts)
  meetingsList: () => ipcRenderer.invoke('orion:meetings:list'),
  meetingsGet: (id: string) => ipcRenderer.invoke('orion:meetings:get', id),
  meetingsBegin: (opts: { title?: string; source: string; file?: string; startedAt?: number }) => ipcRenderer.invoke('orion:meetings:begin', opts),
  meetingsAudio: (id: string, pcm: Uint8Array, at: number) => ipcRenderer.invoke('orion:meetings:audio', id, pcm, at),
  meetingsFinish: (id: string, duration?: number) => ipcRenderer.invoke('orion:meetings:finish', id, duration),
  meetingsSummarize: (id: string) => ipcRenderer.invoke('orion:meetings:summarize', id),
  meetingsRename: (id: string, title: string) => ipcRenderer.invoke('orion:meetings:rename', id, title),
  meetingsDelete: (id: string, withNote?: boolean) => ipcRenderer.invoke('orion:meetings:delete', id, withNote),
  meetingsAddTasks: (id: string, indexes: number[]) => ipcRenderer.invoke('orion:meetings:addTasks', id, indexes),
  meetingsSettings: (patch?: Record<string, unknown>) => ipcRenderer.invoke('orion:meetings:settings', patch),
  meetingsPickFiles: () => ipcRenderer.invoke('orion:meetings:pickFiles'),
  meetingsPickFolder: () => ipcRenderer.invoke('orion:meetings:pickFolder'),
  meetingsPendingFiles: () => ipcRenderer.invoke('orion:meetings:pendingFiles'),
  meetingsReadFile: (file: string) => ipcRenderer.invoke('orion:meetings:readFile', file),
  meetingsSkipFile: (file: string) => ipcRenderer.invoke('orion:meetings:skipFile', file),
  meetingsShowNote: (id: string) => ipcRenderer.invoke('orion:meetings:showNote', id),
  meetingsCaptureStatus: () => ipcRenderer.invoke('orion:meetings:captureStatus'),
  meetingsOpenCaptureSettings: () => ipcRenderer.invoke('orion:meetings:openCaptureSettings'),
  onMeetingsChanged: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('orion:meetingsChanged', handler);
    return () => ipcRenderer.removeListener('orion:meetingsChanged', handler);
  },
  onMeetingsCommand: (cb: (cmd: { action: 'start' | 'stop'; title?: string }) => void) => {
    const handler = (_e: unknown, cmd: { action: 'start' | 'stop'; title?: string }) => cb(cmd);
    ipcRenderer.on('orion:meetingsCommand', handler);
    return () => ipcRenderer.removeListener('orion:meetingsCommand', handler);
  },
  onMeetingsFiles: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('orion:meetingsFiles', handler);
    return () => ipcRenderer.removeListener('orion:meetingsFiles', handler);
  },

  listConnectors: () => ipcRenderer.invoke('orion:listConnectors'),
  updateConnector: (connectorId: string, enabled: boolean, config: Record<string, unknown>) =>
    ipcRenderer.invoke('orion:updateConnector', connectorId, enabled, config),
  executeConnector: (connectorId: string, action: string, params?: Record<string, unknown>) =>
    ipcRenderer.invoke('orion:executeConnector', connectorId, action, params),
  addCustomConnector: (def: CustomConnectorDefinition) => ipcRenderer.invoke('orion:addCustomConnector', def),
  deleteCustomConnector: (connectorId: string) => ipcRenderer.invoke('orion:deleteCustomConnector', connectorId),

  addMcpServer: (server: Omit<McpServerConfig, 'id'>) => ipcRenderer.invoke('orion:addMcpServer', server),
  removeMcpServer: (serverId: string) => ipcRenderer.invoke('orion:removeMcpServer', serverId),
  discoverMcpTools: (serverId: string) => ipcRenderer.invoke('orion:discoverMcpTools', serverId),
  callMcpTool: (serverId: string, toolName: string, args: Record<string, unknown>) =>
    ipcRenderer.invoke('orion:callMcpTool', serverId, toolName, args),

  addMemory: (item: Omit<MemoryItem, 'id' | 'createdAt'>) => ipcRenderer.invoke('orion:addMemory', item),
  togglePinMemory: (memId: string) => ipcRenderer.invoke('orion:togglePinMemory', memId),
  deleteMemory: (memId: string) => ipcRenderer.invoke('orion:deleteMemory', memId),

  updateAutomation: (id: string, settings: AutomationSettings) => ipcRenderer.invoke('orion:updateAutomation', id, settings),
  addAutomation: (rule: AutomationSettings) => ipcRenderer.invoke('orion:addAutomation', rule),
  toggleAutomation: (ruleId: string) => ipcRenderer.invoke('orion:toggleAutomation', ruleId),
  deleteAutomation: (ruleId: string) => ipcRenderer.invoke('orion:deleteAutomation', ruleId),
  runAutomation: (ruleId: string) => ipcRenderer.invoke('orion:runAutomation', ruleId),

  getTelemetry: () => ipcRenderer.invoke('orion:getTelemetry'),
  toggleWidget: () => ipcRenderer.invoke('orion:toggleWidget'),
  hideWidget: () => ipcRenderer.invoke('orion:hideWidget'),
  setWidgetPinned: (pinned: boolean): Promise<boolean> => ipcRenderer.invoke('orion:setWidgetPinned', pinned),
  isWidgetPinned: (): Promise<boolean> => ipcRenderer.invoke('orion:isWidgetPinned'),
  openMainWindow: (view?: string) => ipcRenderer.invoke('orion:openMainWindow', view),

  /** Settings → Updates (engine/appUpdate.ts) */
  updates: {
    status: () => ipcRenderer.invoke('orion:updates:status'),
    check: () => ipcRenderer.invoke('orion:updates:check'),
    download: () => ipcRenderer.invoke('orion:updates:download'),
    install: () => ipcRenderer.invoke('orion:updates:install'),
    rollback: () => ipcRenderer.invoke('orion:updates:rollback'),
    setPrefs: (patch: { auto?: boolean; channel?: 'stable' | 'beta' }) => ipcRenderer.invoke('orion:updates:setPrefs', patch),
    openBackups: () => ipcRenderer.invoke('orion:updates:openBackups'),
    onStatus: (cb: (status: unknown) => void) => {
      const handler = (_e: Electron.IpcRendererEvent, s: unknown) => cb(s);
      ipcRenderer.on('orion:updateStatus', handler);
      return () => ipcRenderer.removeListener('orion:updateStatus', handler);
    },
  },

  onStateChanged: (cb: (state: HolloAppState) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, state: HolloAppState) => cb(state);
    ipcRenderer.on('orion:stateChanged', handler);
    return () => ipcRenderer.removeListener('orion:stateChanged', handler);
  },
  onMissionUpdate: (cb: (mission: Mission) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, mission: Mission) => cb(mission);
    ipcRenderer.on('orion:missionUpdate', handler);
    return () => ipcRenderer.removeListener('orion:missionUpdate', handler);
  },
  onStream: (cb: (ev: { streamId: string; conversationId: string; text: string; phase: 'answer' | 'final'; done: boolean }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: { streamId: string; conversationId: string; text: string; phase: 'answer' | 'final'; done: boolean }) => cb(ev);
    ipcRenderer.on('orion:stream', handler);
    return () => ipcRenderer.removeListener('orion:stream', handler);
  },
  onAutomationResult: (cb: (ev: { ruleId: string; name: string; output: string; isBrief?: boolean; idleSeconds?: number }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: { ruleId: string; name: string; output: string; isBrief?: boolean; idleSeconds?: number }) => cb(ev);
    ipcRenderer.on('orion:automationResult', handler);
    return () => ipcRenderer.removeListener('orion:automationResult', handler);
  },
  onNotice: (cb: (ev: { title: string; body: string; kind: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, ev: { title: string; body: string; kind: string }) => cb(ev);
    ipcRenderer.on('orion:notice', handler);
    return () => ipcRenderer.removeListener('orion:notice', handler);
  },
  onRecommendations: (cb: (set: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, set: unknown) => cb(set);
    ipcRenderer.on('orion:recommendations', handler);
    return () => ipcRenderer.removeListener('orion:recommendations', handler);
  },
  onPluginDataChanged: (cb: (id: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, id: string) => cb(id);
    ipcRenderer.on('orion:pluginDataChanged', handler);
    return () => ipcRenderer.removeListener('orion:pluginDataChanged', handler);
  },
  onNavigate: (cb: (view: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, view: string) => cb(view);
    ipcRenderer.on('orion:navigate', handler);
    return () => ipcRenderer.removeListener('orion:navigate', handler);
  },
};

contextBridge.exposeInMainWorld('hollo', holloApi);
