import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';
import {
  type BridgeApi,
  type BrowserLoginRequest,
  type BrowserLoginResponse,
  type BrowserState,
  IPC_CHANNELS,
} from '../shared/ipc-contract';
import type { NetworkState } from '../shared/network';

// The only bridge between the renderer and the main process. Keep the API small and typed.
const bridge: BridgeApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.getAppInfo),
  recognizeText: (request) => ipcRenderer.invoke(IPC_CHANNELS.recognizeText, request),
  saveContextPackage: (request) => ipcRenderer.invoke(IPC_CHANNELS.saveContextPackage, request),
  browserNavigate: (input) => ipcRenderer.invoke(IPC_CHANNELS.browserNavigate, input),
  browserCommand: (command) => ipcRenderer.invoke(IPC_CHANNELS.browserCommand, command),
  browserNewTab: () => ipcRenderer.invoke(IPC_CHANNELS.browserNewTab),
  browserOpenTab: (input) => ipcRenderer.invoke(IPC_CHANNELS.browserOpenTab, input),
  browserCloseTab: (id) => ipcRenderer.invoke(IPC_CHANNELS.browserCloseTab, id),
  browserSelectTab: (id) => ipcRenderer.invoke(IPC_CHANNELS.browserSelectTab, id),
  browserSetBounds: (bounds) => ipcRenderer.send(IPC_CHANNELS.browserSetBounds, bounds),
  browserGetState: () => ipcRenderer.invoke(IPC_CHANNELS.browserGetState),
  onBrowserFocusAddress: (listener) => {
    const handler = (_event: IpcRendererEvent) => listener();
    ipcRenderer.on(IPC_CHANNELS.browserFocusAddress, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.browserFocusAddress, handler);
  },
  browserCapture: () => ipcRenderer.invoke(IPC_CHANNELS.browserCapture),
  browserExtract: () => ipcRenderer.invoke(IPC_CHANNELS.browserExtract),
  onBrowserState: (listener) => {
    // Pass only the state on: the renderer never sees the IPC event object.
    const handler = (_event: IpcRendererEvent, state: BrowserState) => listener(state);
    ipcRenderer.on(IPC_CHANNELS.browserState, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.browserState, handler);
  },
  browserLoginResponse: (response: BrowserLoginResponse) =>
    ipcRenderer.send(IPC_CHANNELS.browserLoginResponse, response),
  onLoginRequest: (listener) => {
    const handler = (_event: IpcRendererEvent, request: BrowserLoginRequest) => listener(request);
    ipcRenderer.on(IPC_CHANNELS.browserLoginRequest, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.browserLoginRequest, handler);
  },
  onLoginClosed: (listener) => {
    const handler = (_event: IpcRendererEvent, requestId: string) => listener(requestId);
    ipcRenderer.on(IPC_CHANNELS.browserLoginClosed, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.browserLoginClosed, handler);
  },
  networkStart: () => ipcRenderer.invoke(IPC_CHANNELS.networkStart),
  networkStop: () => ipcRenderer.invoke(IPC_CHANNELS.networkStop),
  networkClear: () => ipcRenderer.invoke(IPC_CHANNELS.networkClear),
  networkRemove: (id) => ipcRenderer.invoke(IPC_CHANNELS.networkRemove, id),
  networkGetState: () => ipcRenderer.invoke(IPC_CHANNELS.networkGetState),
  onNetworkState: (listener) => {
    const handler = (_event: IpcRendererEvent, state: NetworkState) => listener(state);
    ipcRenderer.on(IPC_CHANNELS.networkState, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.networkState, handler);
  },
};

contextBridge.exposeInMainWorld('bridge', bridge);
