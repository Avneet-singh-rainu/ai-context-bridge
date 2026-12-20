// Manifest V3 background service worker. It answers messages from the popup, injects the content
// script into the active tab on a Capture Page click, and runs the shared capture processing.

import { createBackgroundService } from './background-service';
import { isCaptureActiveTabMessage, isGetActiveTabMessage } from './protocol';

const service = createBackgroundService({
  async queryActiveTab() {
    const focused = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (focused.length > 0) return focused[0];
    const current = await chrome.tabs.query({ active: true, currentWindow: true });
    return current[0];
  },
  async getTab(tabId) {
    return chrome.tabs.get(tabId);
  },
  async executeContentScript(tabId) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  },
  async sendMessageToTab(tabId, message) {
    return chrome.tabs.sendMessage(tabId, message);
  },
  now() {
    return new Date();
  },
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (isGetActiveTabMessage(message)) {
    service.getActiveTab().then(sendResponse, () => {
      sendResponse({ ok: false, error: 'The active tab could not be read.' });
    });
    return true;
  }
  if (isCaptureActiveTabMessage(message)) {
    service.captureActiveTab().then(sendResponse, () => {
      sendResponse({ ok: false, error: 'The page could not be captured.' });
    });
    return true;
  }
  return undefined;
});
