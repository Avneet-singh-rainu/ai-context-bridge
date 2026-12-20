import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { captureFileName } from '../../../../shared/address';
import type { CaptureResponse, PageExtractResponse } from '../../../../shared/ipc-contract';
import type { NetworkEntry } from '../../../../shared/network';
import { useBrowser } from '../browser/BrowserProvider';
import { usePageContent } from '../context/PageContentProvider';
import type { PageEntry } from '../context/page-store';
import type { Screenshot } from '../screenshots/import-screenshots';
import type { OcrEntry } from '../screenshots/ocr-store';
import { useScreenshots } from '../screenshots/ScreenshotsProvider';
import {
  type CaptureKey,
  type CaptureRows,
  type CaptureSources,
  captureItems,
  DEFAULT_CAPTURE_ROWS,
  draftChips,
  networkContextItem,
  networkEntriesForPage,
  pageContextItem,
  renderCapturePackage,
  screenshotContextItem,
} from './capture-package';
import { useNetwork } from './NetworkProvider';

export type CaptureStatus = 'capturing' | 'ready' | 'error';

interface CaptureRecord {
  /** `${tabId}|${url}` of the page the capture belongs to. */
  key: string;
  pageUrl: string;
  status: CaptureStatus;
  screenshotId: string | null;
  pageId: string | null;
  /** Data URL of the captured page frame, shown frozen behind the panel while capturing. */
  previewUrl: string | null;
  shotError: string | null;
  pageError: string | null;
  error: string | null;
}

export interface AiDraft {
  /** Short labels for what is attached, shown as chips in the AI tab composer. */
  chips: string[];
  /** The Markdown text package attached to the message. */
  text: string;
}

export interface SendResult {
  copied: boolean;
  error: string | null;
}

const CHATGPT_URL = 'https://chatgpt.com/';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function pngDataUrl(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

interface CaptureContextValue {
  // AI tab
  capturePreviewUrl: string | null;
  aiTabActive: boolean;
  openAiTab: () => void;
  showSiteTab: () => void;
  draft: AiDraft | null;
  clearDraft: () => void;
  /** Copies the message (question and attached package) and opens ChatGPT in a new tab. */
  sendDraftToChatGpt: (question: string) => Promise<SendResult>;

  // Capture panel for the active page
  captureStatus: CaptureStatus | 'idle';
  captureError: string | null;
  captureShotError: string | null;
  capturePageError: string | null;
  captureKey: string | null;
  capturedShot: Screenshot | null;
  capturedOcr: OcrEntry | undefined;
  capturedPage: PageEntry | null;
  captureNetwork: readonly { entry: NetworkEntry; text: string }[];
  captureRows: CaptureRows;
  setCaptureRow: (key: CaptureKey, on: boolean) => void;
  /** Captures the active page (screenshot + OCR and page text) unless the same page is ready. */
  beginCapture: (force?: boolean) => Promise<void>;
  resetCapture: () => void;
  captureText: string;
  canSendCapture: boolean;
  ocrPending: boolean;
  copyCapture: () => Promise<boolean>;
  sendCaptureToAi: () => Promise<boolean>;
  recordError: string | null;
  clearRecordError: () => void;
  /** Starts recording when needed, then reloads the active page so its requests are caught. */
  reloadAndRecord: () => Promise<void>;

  // Saved drawer
  sendScreenshotToAi: (id: string) => Promise<boolean>;
  sendPageToAi: (id: string) => Promise<boolean>;
  sendNetworkToAi: (id: string) => Promise<boolean>;
  sendAllScreenshotsToAi: () => Promise<boolean>;
  sendAllContextToAi: () => Promise<boolean>;
  clearSavedScreenshots: () => void;
  clearSavedContext: () => void;
}

const CaptureContext = createContext<CaptureContextValue | null>(null);

/**
 * Holds the page capture draft, the AI tab's attached draft, and the "send to AI tab" actions.
 * Sits inside BrowserProvider and the content providers, so it can copy a package, switch to the
 * pinned AI tab, and attach the text.
 */
export function CaptureProvider({ children }: { children: ReactNode }) {
  const browser = useBrowser();
  const { screenshots, ocr, addCapture, recognizeOne, clear: clearScreenshots } = useScreenshots();
  const { pages, addPage, clearPages } = usePageContent();
  const recorder = useNetwork();
  const { network, textOf } = recorder;

  const [aiTabActive, setAiTabActive] = useState(false);
  const [draft, setDraft] = useState<AiDraft | null>(null);
  const [capture, setCapture] = useState<CaptureRecord | null>(null);
  const [captureRows, setCaptureRows] = useState<CaptureRows>(DEFAULT_CAPTURE_ROWS);
  const [recordError, setRecordError] = useState<string | null>(null);

  const captureRef = useRef(capture);
  captureRef.current = capture;
  const networkRef = useRef(network);
  networkRef.current = network;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const capturingKeyRef = useRef<string | null>(null);

  const openAiTab = useCallback(() => setAiTabActive(true), []);
  const showSiteTab = useCallback(() => setAiTabActive(false), []);
  const clearDraft = useCallback(() => setDraft(null), []);
  const clearRecordError = useCallback(() => setRecordError(null), []);

  const { activeTabId, url, hasPage } = browser.state;
  const currentKey = activeTabId && hasPage ? `${activeTabId}|${url}` : null;

  // An old capture belongs to a tab or page that is no longer open here.
  useEffect(() => {
    if (capture && currentKey !== null && capture.key !== currentKey) {
      setCapture(null);
    }
  }, [capture, currentKey]);

  const beginCapture = useCallback(
    async (force = false) => {
      const api = window.bridge;
      const active = browser.state;
      if (!api || !active.activeTabId || !active.hasPage || active.isLoading) return;
      const key = `${active.activeTabId}|${active.url}`;
      const existing = captureRef.current;
      if (!force && existing?.key === key && existing.status === 'ready') return;
      if (capturingKeyRef.current === key) return;
      capturingKeyRef.current = key;
      setCapture({
        key,
        pageUrl: active.url,
        status: 'capturing',
        screenshotId: null,
        pageId: null,
        previewUrl: null,
        shotError: null,
        pageError: null,
        error: null,
      });

      const shotFlow = (async () => {
        const response = await api
          .browserCapture()
          .catch((): CaptureResponse => ({ ok: false, error: 'The page could not be captured.' }));
        if (!response.ok) {
          return {
            screenshotId: null as string | null,
            previewUrl: null as string | null,
            error: response.error,
          };
        }
        const { source } = response;
        const previewUrl = pngDataUrl(response.bytes);
        setCapture((current) =>
          current && current.key === key ? { ...current, previewUrl } : current,
        );
        const fileName = captureFileName(source.url, new Date(source.capturedAt));
        const file = new File([new Uint8Array(response.bytes)], fileName, {
          type: 'image/png',
          lastModified: Date.parse(source.capturedAt),
        });
        const result = await addCapture(file, source);
        const added = result?.added[0];
        if (!added) {
          const error = result
            ? (result.rejected[0]?.reason ?? 'The capture was not added.')
            : 'Another import is running. Try again in a moment.';
          return { screenshotId: null, previewUrl, error };
        }
        // OCR runs in the background; the panel shows "reading text" until it finishes.
        void recognizeOne(added.id);
        return { screenshotId: added.id, previewUrl, error: null };
      })();

      const pageFlow = (async () => {
        const response = await api
          .browserExtract()
          .catch((): PageExtractResponse => ({ ok: false, error: 'The page could not be read.' }));
        if (!response.ok) return { pageId: null as string | null, error: response.error };
        const result = addPage(response.page);
        if (!result.ok) return { pageId: null, error: result.error };
        return { pageId: result.id, error: null };
      })();

      const [shotResult, pageResult] = await Promise.all([shotFlow, pageFlow]);
      if (capturingKeyRef.current === key) capturingKeyRef.current = null;
      setCapture((current) => {
        if (!current || current.key !== key) return current;
        const bothFailed = shotResult.error !== null && pageResult.error !== null;
        return {
          ...current,
          status: bothFailed ? 'error' : 'ready',
          screenshotId: shotResult.screenshotId,
          pageId: pageResult.pageId,
          shotError: shotResult.error,
          pageError: pageResult.error,
          error: bothFailed ? shotResult.error : null,
        };
      });
    },
    [addCapture, addPage, browser.state, recognizeOne],
  );

  const resetCapture = useCallback(() => {
    capturingKeyRef.current = null;
    setCapture(null);
  }, []);

  const capturedShot = useMemo(
    () =>
      capture?.screenshotId
        ? (screenshots.find((s) => s.id === capture.screenshotId) ?? null)
        : null,
    [capture, screenshots],
  );
  const capturedOcr = capturedShot ? ocr[capturedShot.id] : undefined;
  const capturedPage = useMemo(
    () => (capture?.pageId ? (pages.find((page) => page.id === capture.pageId) ?? null) : null),
    [capture, pages],
  );
  const captureNetwork = useMemo(
    () =>
      capture
        ? networkEntriesForPage(network.entries, capture.pageUrl).map((entry) => ({
            entry,
            text: textOf(entry),
          }))
        : [],
    [capture, network.entries, textOf],
  );

  const ocrPending = Boolean(
    capture?.screenshotId &&
      captureRows.screenshot &&
      (!capturedOcr || capturedOcr.status === 'running'),
  );

  const sources: CaptureSources = useMemo(
    () => ({
      screenshot: capturedShot ? { shot: capturedShot, ocr: capturedOcr } : null,
      page: capturedPage,
      network: captureNetwork,
    }),
    [capturedShot, capturedOcr, capturedPage, captureNetwork],
  );

  const captureText = useMemo(
    () => renderCapturePackage(captureItems(captureRows, sources)),
    [captureRows, sources],
  );

  const hasSelectedContent = useMemo(() => {
    const items = captureItems(captureRows, sources);
    return items.some((item) => item.included);
  }, [captureRows, sources]);

  const captureStatus: CaptureStatus | 'idle' = capture?.status ?? 'idle';
  const canSendCapture =
    captureStatus === 'ready' && hasSelectedContent && !ocrPending && capture?.key === currentKey;

  const setCaptureRow = useCallback(
    (key: CaptureKey, on: boolean) => {
      setCaptureRows((current) => ({ ...current, [key]: on }));
      if (key === 'api') {
        setRecordError(null);
        if (on) {
          void recorder.start().then((error) => {
            if (error) setRecordError(error);
          });
        } else if (networkRef.current.recording) {
          recorder.stop();
        }
      }
    },
    [recorder],
  );

  const reloadAndRecord = useCallback(async () => {
    setRecordError(null);
    setCaptureRows((current) => (current.api ? current : { ...current, api: true }));
    if (!networkRef.current.recording) {
      const error = await recorder.start();
      if (error) {
        setRecordError(error);
        return;
      }
    }
    browser.command('reload');
  }, [browser, recorder]);

  const copyCapture = useCallback(async () => {
    if (!canSendCapture) return false;
    return copyText(captureText);
  }, [canSendCapture, captureText]);

  const sendCaptureToAi = useCallback(async () => {
    if (!canSendCapture) return false;
    const copied = await copyText(captureText);
    const chips: string[] = [];
    if (captureRows.screenshot && capturedShot) chips.push('Screenshot text');
    if (captureRows.text && capturedPage) {
      chips.push(`Page text · ${capturedPage.markdown.length.toLocaleString()} chars`);
    }
    if (captureRows.api && captureNetwork.length > 0) {
      chips.push(`${captureNetwork.length} API response${captureNetwork.length === 1 ? '' : 's'}`);
    }
    setDraft({ chips, text: captureText });
    setAiTabActive(true);
    return copied;
  }, [canSendCapture, captureNetwork.length, captureRows, capturedPage, capturedShot, captureText]);

  const pushDraft = useCallback(async (text: string, chips: string[]) => {
    const copied = await copyText(text);
    setDraft({ chips, text });
    setAiTabActive(true);
    return copied;
  }, []);

  const sendDraftToChatGpt = useCallback(async (question: string): Promise<SendResult> => {
    const attached = draftRef.current;
    const message = [question.trim(), attached?.text.trim() ?? ''].filter(Boolean).join('\n\n');
    if (message === '') return { copied: false, error: null };
    const copied = await copyText(message);
    const api = window.bridge;
    if (!api) return { copied, error: 'Opening ChatGPT needs the desktop app.' };
    const response = await api
      .browserOpenTab(CHATGPT_URL)
      .catch((): { ok: false; error: string } => ({
        ok: false,
        error: 'ChatGPT could not be opened.',
      }));
    setDraft(null);
    setAiTabActive(false);
    return { copied, error: response.ok ? null : response.error };
  }, []);

  const sendScreenshotToAi = useCallback(
    async (id: string) => {
      const shot = screenshots.find((item) => item.id === id);
      if (!shot) return false;
      const ocrEntry = ocr[id];
      const text = renderCapturePackage([screenshotContextItem(shot, ocrEntry)]);
      const title = shot.source?.title?.trim() || shot.fileName;
      return pushDraft(text, ['Screenshot text', title]);
    },
    [ocr, pushDraft, screenshots],
  );

  const sendPageToAi = useCallback(
    async (id: string) => {
      const page = pages.find((item) => item.id === id);
      if (!page) return false;
      const text = renderCapturePackage([pageContextItem(page)]);
      const title = page.extract.title.trim() || page.extract.url;
      return pushDraft(text, ['Page text', title]);
    },
    [pages, pushDraft],
  );

  const sendNetworkToAi = useCallback(
    async (id: string) => {
      const entry = network.entries.find((item) => item.id === id);
      if (!entry) return false;
      const text = renderCapturePackage([networkContextItem({ entry, text: textOf(entry) })]);
      return pushDraft(text, ['API response', `${entry.method} ${entry.endpoint}`]);
    },
    [network.entries, pushDraft, textOf],
  );

  const sendAllScreenshotsToAi = useCallback(async () => {
    const items = screenshots.map((shot) => screenshotContextItem(shot, ocr[shot.id]));
    if (items.length === 0) return false;
    const text = renderCapturePackage(items);
    const titles = screenshots.map((shot) => shot.source?.title?.trim() || shot.fileName);
    return pushDraft(text, draftChips(titles, ['Screenshots']));
  }, [ocr, pushDraft, screenshots]);

  const sendAllContextToAi = useCallback(async () => {
    const pageItems = pages.map((page) => pageContextItem(page));
    const networkItems = network.entries.map((entry) =>
      networkContextItem({ entry, text: textOf(entry) }),
    );
    const items = [...pageItems, ...networkItems];
    if (items.length === 0) return false;
    const text = renderCapturePackage(items);
    const titles = [
      ...pages.map((page) => page.extract.title.trim() || page.extract.url),
      ...network.entries.map((entry) => `${entry.method} ${entry.endpoint}`),
    ];
    return pushDraft(text, draftChips(titles, ['Context']));
  }, [network.entries, pages, pushDraft, textOf]);

  const clearSavedScreenshots = useCallback(() => {
    clearScreenshots();
    capturingKeyRef.current = null;
    setCapture(null);
  }, [clearScreenshots]);

  const clearSavedContext = useCallback(() => {
    clearPages();
    recorder.clear();
    capturingKeyRef.current = null;
    setCapture(null);
  }, [clearPages, recorder]);

  const value = useMemo<CaptureContextValue>(
    () => ({
      capturePreviewUrl: capture?.previewUrl ?? null,
      aiTabActive,
      openAiTab,
      showSiteTab,
      draft,
      clearDraft,
      sendDraftToChatGpt,
      captureStatus,
      captureError: capture?.error ?? null,
      captureShotError: capture?.shotError ?? null,
      capturePageError: capture?.pageError ?? null,
      captureKey: capture?.key ?? null,
      capturedShot,
      capturedOcr,
      capturedPage,
      captureNetwork,
      captureRows,
      setCaptureRow,
      beginCapture,
      resetCapture,
      captureText,
      canSendCapture,
      ocrPending,
      copyCapture,
      sendCaptureToAi,
      recordError,
      clearRecordError,
      reloadAndRecord,
      sendScreenshotToAi,
      sendPageToAi,
      sendNetworkToAi,
      sendAllScreenshotsToAi,
      sendAllContextToAi,
      clearSavedScreenshots,
      clearSavedContext,
    }),
    [
      capture?.previewUrl,
      aiTabActive,
      openAiTab,
      showSiteTab,
      draft,
      clearDraft,
      sendDraftToChatGpt,
      captureStatus,
      capture,
      capturedShot,
      capturedOcr,
      capturedPage,
      captureNetwork,
      captureRows,
      setCaptureRow,
      beginCapture,
      resetCapture,
      captureText,
      canSendCapture,
      ocrPending,
      copyCapture,
      sendCaptureToAi,
      recordError,
      clearRecordError,
      reloadAndRecord,
      sendScreenshotToAi,
      sendPageToAi,
      sendNetworkToAi,
      sendAllScreenshotsToAi,
      sendAllContextToAi,
      clearSavedScreenshots,
      clearSavedContext,
    ],
  );

  return <CaptureContext.Provider value={value}>{children}</CaptureContext.Provider>;
}

export function useCapture(): CaptureContextValue {
  const value = useContext(CaptureContext);
  if (!value) throw new Error('useCapture must be used inside CaptureProvider');
  return value;
}
