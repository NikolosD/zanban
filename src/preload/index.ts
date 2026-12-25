import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC } from '../shared/ipc-channels.js'
import type { ZanbanApi } from '../shared/api.js'

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const handler = (_e: unknown, payload: T): void => cb(payload)
  ipcRenderer.on(channel, handler as never)
  return () => ipcRenderer.off(channel, handler as never)
}

const api: ZanbanApi = {
  getVersion: () => ipcRenderer.invoke(IPC.app.getVersion),
  revealLog: () => ipcRenderer.invoke(IPC.app.revealLog),
  getEnvInfo: () => ipcRenderer.invoke(IPC.app.getEnvInfo),
  openExternal: (url) => ipcRenderer.invoke(IPC.app.openExternal, url),
  overlay: {
    show: () => ipcRenderer.invoke(IPC.overlay.show),
    hide: () => ipcRenderer.invoke(IPC.overlay.hide),
    toggle: () => ipcRenderer.invoke(IPC.overlay.toggle),
    setIgnoreMouse: (ignore) => ipcRenderer.invoke(IPC.overlay.setIgnoreMouse, ignore),
    setContentHeight: (height) => ipcRenderer.invoke(IPC.overlay.setContentHeight, height),
    setWidth: (width) => ipcRenderer.invoke(IPC.overlay.setWidth, width),
    dragStart: (detachAt) => ipcRenderer.invoke(IPC.overlay.dragStart, detachAt),
    dragEnd: () => ipcRenderer.invoke(IPC.overlay.dragEnd),
    onFocusAsk: (cb) => on(IPC.overlay.focusAsk, () => cb()),
    onAnswerLast: (cb) => on(IPC.overlay.answerLast, () => cb()),
    onSnapshotAsk: (cb) => on(IPC.overlay.snapshotAsk, cb),
    onSnapshotAnswer: (cb) => on(IPC.overlay.snapshotAnswer, cb),
    getStealth: () => ipcRenderer.invoke(IPC.overlay.getStealth),
    setStealth: (on) => ipcRenderer.invoke(IPC.overlay.setStealth, on),
    onStealthChanged: (cb) => on<boolean>(IPC.overlay.stealthChanged, (v) => cb(v)),
    onVisibilityChanged: (cb) => on<boolean>(IPC.overlay.visibilityChanged, (v) => cb(v)),
    onScrollAnswer: (cb) => on<'up' | 'down'>(IPC.overlay.scrollAnswer, (d) => cb(d)),
    onNavigateAnswer: (cb) => on<-1 | 1>(IPC.overlay.navigateAnswer, (step) => cb(step)),
    onToggleSidePanel: (cb) => on(IPC.overlay.toggleSidePanel, () => cb()),
    setSidePanel: (active) => ipcRenderer.invoke(IPC.overlay.setSidePanel, active),
    onToggleExpandCode: (cb) => on(IPC.overlay.toggleExpandCode, () => cb()),
    setExpanded: (expanded) => ipcRenderer.invoke(IPC.overlay.setExpanded, expanded)
  },
  dashboard: {
    show: () => ipcRenderer.invoke(IPC.dashboard.show),
    onOpenSettings: (cb) => on(IPC.dashboard.openSettings, () => cb()),
    onRequestStartSession: (cb) => on(IPC.dashboard.requestStartSession, () => cb()),
    onRequestStopSession: (cb) => on(IPC.dashboard.requestStopSession, () => cb())
  },
  updater: {
    check: () => ipcRenderer.invoke(IPC.updater.check),
    quitAndInstall: () => ipcRenderer.invoke(IPC.updater.quitAndInstall),
    onDownloaded: (cb) => on(IPC.updater.downloaded, cb),
    onError: (cb) => on<string>(IPC.updater.error, (m) => cb(m)),
    onStatus: (cb) => on(IPC.updater.status, cb)
  },
  session: {
    start: (input) => ipcRenderer.invoke(IPC.session.start, input),
    stop: () => ipcRenderer.invoke(IPC.session.stop),
    requestToggle: () => ipcRenderer.invoke(IPC.session.requestToggle),
    onState: (cb) => on(IPC.session.state, cb)
  },
  audio: {
    sendChunk: (channel, buffer) => {
      ipcRenderer.send(IPC.audio.chunk, channel, buffer)
    },
    reportNotice: (notice) => {
      ipcRenderer.send(IPC.audio.notice, notice)
    },
    onNotice: (cb) => on(IPC.audio.notice, cb)
  },
  transcription: {
    onSegment: (cb) => on(IPC.transcription.segment, cb),
    onStatus: (cb) => on(IPC.transcription.status, cb),
    speechModel: () => ipcRenderer.invoke(IPC.transcription.speechModel),
    downloadSpeechModel: () => ipcRenderer.invoke(IPC.transcription.downloadSpeechModel),
    onSpeechModelProgress: (cb) => on(IPC.transcription.speechModelProgress, cb)
  },
  ai: {
    ask: (input) => ipcRenderer.invoke(IPC.ai.ask, input),
    stop: (requestId) => ipcRenderer.invoke(IPC.ai.stop, requestId),
    followUps: (question, answer) => ipcRenderer.invoke(IPC.ai.followUps, { question, answer }),
    onChunk: (cb) => on(IPC.ai.chunk, cb),
    onDone: (cb) => on(IPC.ai.done, cb),
    onError: (cb) => on(IPC.ai.error, cb),
    onSources: (cb) => on(IPC.ai.sources, cb),
    onModelReplaced: (cb) => on(IPC.ai.modelReplaced, cb),
    availableModels: (provider) => ipcRenderer.invoke(IPC.ai.availableModels, provider)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settings.get),
    set: (patch) => ipcRenderer.invoke(IPC.settings.set, patch),
    onChanged: (cb) => on(IPC.settings.changed, cb),
    onHotkeyConflict: (cb) => on(IPC.settings.hotkeyConflict, cb),
    hotkeyConflicts: () => ipcRenderer.invoke(IPC.settings.hotkeyConflicts),
    pickFreeHotkeys: () => ipcRenderer.invoke(IPC.settings.pickFreeHotkeys)
  },
  sessions: {
    list: () => ipcRenderer.invoke(IPC.sessions.list),
    read: (id) => ipcRenderer.invoke(IPC.sessions.read, id),
    revealFolder: () => ipcRenderer.invoke(IPC.sessions.revealFolder),
    delete: (id) => ipcRenderer.invoke(IPC.sessions.delete, id),
    revealFile: (id) => ipcRenderer.invoke(IPC.sessions.revealFile, id),
    exportMarkdown: (id) => ipcRenderer.invoke(IPC.sessions.exportMarkdown, id),
    rename: (id, title) => ipcRenderer.invoke(IPC.sessions.rename, id, title)
  },
  screenshot: {
    capture: () => ipcRenderer.invoke(IPC.screenshot.capture),
    captureWithOcr: () => ipcRenderer.invoke(IPC.screenshot.captureWithOcr),
    captureInstant: () => ipcRenderer.invoke(IPC.screenshot.captureInstant),
    onOcr: (cb) => on(IPC.screenshot.ocr, cb)
  },
  documents: {
    list: () => ipcRenderer.invoke(IPC.documents.list),
    upload: (filePaths) => ipcRenderer.invoke(IPC.documents.upload, filePaths),
    remove: (id) => ipcRenderer.invoke(IPC.documents.remove, id),
    setActive: (id, active) => ipcRenderer.invoke(IPC.documents.setActive, id, active),
    exportSessionPdf: (payload) => ipcRenderer.invoke(IPC.documents.exportSessionPdf, payload),
    // Electron 32 removed `File.path`. The renderer now hands File objects to
    // this bridge to recover the absolute path that the main-process upload
    // handler expects.
    getPathForFile: (file) => webUtils.getPathForFile(file)
  },
  rag: {
    search: (query, k) => ipcRenderer.invoke(IPC.rag.search, query, k),
    deleteSession: (sessionId) => ipcRenderer.invoke(IPC.rag.deleteSession, sessionId),
    count: () => ipcRenderer.invoke(IPC.rag.count)
  },
  personas: {
    list: () => ipcRenderer.invoke(IPC.personas.list),
    create: (input) => ipcRenderer.invoke(IPC.personas.create, input),
    update: (id, patch) => ipcRenderer.invoke(IPC.personas.update, id, patch),
    delete: (id) => ipcRenderer.invoke(IPC.personas.delete, id),
    importJson: (json) => ipcRenderer.invoke(IPC.personas.importJson, json),
    exportJson: (ids) => ipcRenderer.invoke(IPC.personas.exportJson, ids)
  },
  providers: {
    testConnection: (id) => ipcRenderer.invoke(IPC.providers.testConnection, id),
    testStt: (id) => ipcRenderer.invoke(IPC.providers.testStt, id)
  },
  ollama: {
    health: () => ipcRenderer.invoke(IPC.ollama.health),
    pull: (name) => ipcRenderer.invoke(IPC.ollama.pull, name),
    onPullProgress: (cb) => on(IPC.ollama.pullProgress, cb)
  },
  cropper: {
    open: () => ipcRenderer.invoke(IPC.cropper.open),
    submit: (rect) => ipcRenderer.invoke(IPC.cropper.submit, rect),
    cancel: () => ipcRenderer.invoke(IPC.cropper.cancel)
  },
  jobs: {
    onState: (cb) => on(IPC.jobs.state, cb)
  },
  recap: {
    generate: (sessionId, options) => ipcRenderer.invoke(IPC.recap.generate, sessionId, options),
    get: (sessionId) => ipcRenderer.invoke(IPC.recap.get, sessionId),
    delete: (sessionId) => ipcRenderer.invoke(IPC.recap.delete, sessionId),
    onUpdated: (cb) => on<string>(IPC.recap.updated, cb),
    listActionItems: () => ipcRenderer.invoke(IPC.recap.listActionItems)
  }
}

contextBridge.exposeInMainWorld('zanban', api)
