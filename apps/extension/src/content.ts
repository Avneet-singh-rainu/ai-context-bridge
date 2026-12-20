// Content script injected into the active tab by the background service worker. It only reads
// the already-rendered DOM when asked, returns plain data, and never changes the page.

import { extractDocument } from './content-extract';
import { isExtractPageMessage } from './protocol';

const scope = globalThis as unknown as Record<string, unknown>;

if (scope.__aicbContentScriptLoaded !== true) {
  scope.__aicbContentScriptLoaded = true;
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!isExtractPageMessage(message)) return;
    if (sender.id !== chrome.runtime.id) {
      sendResponse({ ok: false, error: 'The request did not come from AI Context Bridge.' });
      return;
    }
    try {
      sendResponse({ ok: true, raw: extractDocument(document, window) });
    } catch {
      sendResponse({ ok: false, error: 'The page content could not be read.' });
    }
  });
}
