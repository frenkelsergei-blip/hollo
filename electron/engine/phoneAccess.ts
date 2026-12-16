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
  'getState', 'remoteStatus', 'widgetData', 'macInfo', 'getTelemetry', 'getProviderHealth', 'sttStatus', 'listConnectors', 'isWidgetPinned', 'listPlugins', 'galleryList', 'extensionBundles', 'localExtensions', 'helpInfo', 'helpAsk',
  // Look and names
  'setAccent', 'setUserName', 'setAssistantName', 'updateAppearance', 'updateSuggestions', 'characterLibrary', 'saveCharacter', 'saveWear', 'deleteCharacterItem', 'designCharacter', 'updatePersona', 'personaPreview', 'updateHome', 'updateDiscover', 'updateProfile',
  // Voice
  'updateVoice', 'ttsSynthesize', 'ttsSignature', 'ttsTest', 'sttTranscribe', 'sttRestart', 'clearTtsCache',
  // Provider keys: add or replace only, never read (filtered by the server)
  'updateCredentials',
  // Chat (writes asked for from the phone wait for your OK in chat)
  'createConversation', 'renameConversation', 'selectConversation', 'chatsContinue', 'chatsLeave', 'chatsSetDone', 'chatsToggleItem', 'chatsRestore', 'chatsTend', 'deleteConversation', 'sendMessage', 'cancelMessage', 'resolveAction',
  'setModelRoutingMode', 'toggleModel', 'simulateRoute', 'setPrivateChatMode',
  // Morning brief, Needs you, packages, Discover
  'morningBrief', 'markBriefSpoken', 'eveningSummary', 'markEveningSpoken', 'mailScan', 'mailAction', 'setDnd', 'inboxScan', 'inboxAction', 'remindAt', 'updateMessagePreferences', 'packagesRefresh', 'packageAdd', 'packageRemove', 'unfollowSource',
  // Brain: read it, and your own notes
  'brainPage', 'brainGraph', 'brainPortrait', 'brainTend', 'brainSync', 'brainSaveFacts', 'updateMemory', 'addMemory', 'togglePinMemory', 'deleteMemory',
  // Usage: the report and its CSV (read-only)
  'usageReport', 'usageCsv', 'actionLog',
  // Computer care: the phone may look; orion:care refuses cleaning when the call comes from the phone
  'care',
  // Chat files: look and keep/skip from the phone; its folder and settings are changed on the computer
  'chatFiles',
  // Meetings: read the notes, and send a recording from the phone (it is transcribed on the computer)
  'meetingsList', 'meetingsGet', 'meetingsBegin', 'meetingsAudio', 'meetingsFinish', 'onMeetingsChanged',
  // English practice
  'beginEnglishPractice', 'englishPracticeTurn', 'finishEnglishPractice', 'saveEnglishNotes',
  // Spaces on the phone: a plugin's own records, and the event that redraws its screen
  'pluginRecords', 'onPluginDataChanged',
  // The Hollo calendar: look, and change your own events and what is shown
  'calendarView', 'calendarAdd', 'calendarUpdate', 'calendarDelete', 'calendarSettings',
  // Connector actions: only those phoneMayRun() allows
  'executeConnector',
  // Plugins: open their screens (GET actions and their own small store only), and sketch one from the
  // phone. Building runs a coding agent and installing adds code, so both happen at the computer.
  'pluginScreen', 'runPluginAction', 'pluginStorage', 'pluginCapability', 'pluginImage', 'reloadPlugins', 'draftPlugin', 'pluginBuildResults',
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
  'buildPlugin', 'installPlugin', 'galleryGet',
  'updateRemote', 'rotateRemotePin', 'remoteEnableHttps', 'completeSetup', 'updatePrivacy', 'updateBrain', 'updateCapabilities',
  'telegramSendCode', 'telegramSignIn', 'telegramSignOut', 'azureConnect',
  'updateConnector', 'addCustomConnector', 'deleteCustomConnector', 'addMcpServer', 'removeMcpServer', 'discoverMcpTools', 'callMcpTool',
  'updateRoutingPolicy', 'updateRoutingRule', 'startLmStudio',
  'brainScanProjects', 'brainImport', 'openFolder', 'openFullDiskAccess', 'openAutomationSettings', 'openCharactersFolder', 'setPluginEnabled', 'setPluginSuggests', 'setPluginIcon', 'setBuiltinInstalled', 'openPluginsFolder', 'pluginFile', 'sharePlugin', 'installExtensionFile', 'installExtensionFolder', 'relaunchApp', 'uninstallPlugin', 'installBuiltServer',
  'addAutomation', 'updateAutomation', 'deleteAutomation', 'runAutomation', 'invokeExtension',
  'meetingsSettings', 'meetingsSummarize', 'meetingsRename', 'meetingsDelete', 'meetingsAddTasks', 'meetingsPickFiles', 'meetingsPickFolder', 'meetingsPendingFiles',
  'meetingsReadFile', 'meetingsSkipFile', 'meetingsShowNote', 'meetingsCaptureStatus', 'meetingsOpenCaptureSettings', 'onMeetingsCommand', 'onMeetingsFiles',
  // Settings → Updates (hollo.updates.*): installing a version is done at the computer
  'status', 'check', 'download', 'install', 'rollback', 'setPrefs', 'openBackups', 'onStatus',
  'ensureMic', 'openMicSettings', 'toggleWidget', 'hideWidget', 'setWidgetPinned', 'openMainWindow',
  // Offline voice models (downloads to this computer) and "Hey Hollo" (this computer's microphone)
  'localModelsStatus', 'localModelDownload', 'localModelRemove', 'onLocalModelProgress', 'sttInstall',
  'wakeStart', 'wakeReset', 'wakeStop', 'wakeAudio', 'onWakeHeard',
]);

/** Whether a paired phone may call this bridge method. Unknown methods: no. */
export const phoneMayCall = (method: string): boolean => PHONE_METHODS.has(method);
