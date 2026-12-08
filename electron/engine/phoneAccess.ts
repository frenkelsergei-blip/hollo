/**
 * What a paired phone may ask the Mac to do. This used to be a list of what it may NOT do, so every
 * new bridge method was open to the phone until someone remembered to block it. Now it is the other
 * way round: only methods named here answer the phone; anything new stays Mac-only until it is
 * added on purpose. Pure, so it is tested (the test also checks that every bridge method is placed
 * in one list or the other).
 */

/** Using Hollo: reading, chatting, voice, your own notes and lists, look and feel. */
export const PHONE_METHODS: ReadonlySet<string> = new Set([
  // State and status
  'getState', 'remoteStatus', 'widgetData', 'macInfo', 'getTelemetry', 'getProviderHealth', 'sttStatus', 'listConnectors', 'isWidgetPinned', 'listPlugins', 'helpInfo', 'helpAsk',
  // Look and names
  'setAccent', 'setUserName', 'setAssistantName', 'updateAppearance', 'updatePersona', 'personaPreview', 'updateHome', 'updateDiscover', 'updateProfile',
  // Voice
  'updateVoice', 'ttsSynthesize', 'ttsSignature', 'ttsTest', 'sttTranscribe', 'sttRestart', 'clearTtsCache',
  // Provider keys: add or replace only, never read (filtered by the server)
  'updateCredentials',
  // Chat (writes asked for from the phone wait for your OK in chat)
  'createConversation', 'renameConversation', 'selectConversation', 'deleteConversation', 'sendMessage', 'cancelMessage', 'resolveAction',
  'setModelRoutingMode', 'toggleModel', 'simulateRoute', 'setPrivateChatMode',
  // Morning brief, Needs you, packages, Discover
  'morningBrief', 'markBriefSpoken', 'inboxScan', 'inboxAction', 'updateMessagePreferences', 'packagesRefresh', 'packageAdd', 'packageRemove', 'unfollowSource',
  // Brain: read it, and your own notes
  'brainPage', 'brainGraph', 'brainPortrait', 'brainTend', 'brainSync', 'brainSaveFacts', 'updateMemory', 'addMemory', 'togglePinMemory', 'deleteMemory',
  // English practice
  'beginEnglishPractice', 'englishPracticeTurn', 'finishEnglishPractice', 'saveEnglishNotes',
  // Connector actions: only those phoneMayRun() allows
  'executeConnector',
  // Turning an automation on or off (making, changing or running one is Mac-only)
  'toggleAutomation',
  // Event subscriptions
  'onStateChanged', 'onMissionUpdate', 'onStream', 'onAutomationResult', 'onNotice', 'onRecommendations', 'onNavigate', 'onBrainProgress', 'onBrainLearned',
]);

/**
 * Mac-only, on purpose: settings that change who can reach Hollo or what it may touch (remote,
 * privacy, connectors, MCP servers, folders, routing), sign-ins, anything that runs code or tools
 * without a confirmation card (automations, missions, MCP tools), and things that act on the computer's
 * own screen.
 */
export const MAC_ONLY_METHODS: ReadonlySet<string> = new Set([
  'updateRemote', 'rotateRemotePin', 'remoteEnableHttps', 'completeSetup', 'updatePrivacy', 'updateBrain',
  'telegramSendCode', 'telegramSignIn', 'telegramSignOut', 'azureConnect',
  'updateConnector', 'addCustomConnector', 'deleteCustomConnector', 'addMcpServer', 'removeMcpServer', 'discoverMcpTools', 'callMcpTool',
  'updateRoutingPolicy', 'updateRoutingRule', 'startLmStudio',
  'brainScanProjects', 'brainImport', 'openFolder', 'openFullDiskAccess', 'setPluginEnabled', 'setPluginSuggests', 'setPluginIcon', 'setBuiltinInstalled', 'pluginScreen', 'runPluginAction', 'reloadPlugins', 'openPluginsFolder', 'draftPlugin', 'installPlugin', 'pluginFile', 'uninstallPlugin', 'buildPlugin', 'pluginBuildResults', 'installBuiltServer',
  'addAutomation', 'updateAutomation', 'deleteAutomation', 'runAutomation', 'invokeExtension',
  'ensureMic', 'openMicSettings', 'toggleWidget', 'hideWidget', 'setWidgetPinned', 'openMainWindow',
  // Offline voice models (downloads to this computer) and "Hey Hollo" (this computer's microphone)
  'localModelsStatus', 'localModelDownload', 'localModelRemove', 'onLocalModelProgress',
  'wakeStart', 'wakeReset', 'wakeStop', 'wakeAudio', 'onWakeHeard',
]);

/** Whether a paired phone may call this bridge method. Unknown methods: no. */
export const phoneMayCall = (method: string): boolean => PHONE_METHODS.has(method);
