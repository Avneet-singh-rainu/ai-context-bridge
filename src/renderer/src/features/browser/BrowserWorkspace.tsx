import {
  Bookmark,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleExclamationPoint,
  Compass,
  House,
  Info,
  LoaderCircle,
  Lock,
  Plus,
  RotateCw,
  Search,
  TriangleExclamationPoint,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PageSecurity } from '../../../../shared/address';
import { useViewNavigation } from '../../components/ViewSwitcher';
import { AiTab } from '../capture/AiTab';
import { CapturePanel } from '../capture/CapturePanel';
import { useCapture } from '../capture/CaptureProvider';
import { networkBytes } from '../capture/capture-package';
import { useNetwork } from '../capture/NetworkProvider';
import { SavedDrawer } from '../capture/SavedDrawer';
import { usePageContent } from '../context/PageContentProvider';
import { formatBytes } from '../screenshots/image-validation';
import { useScreenshots } from '../screenshots/ScreenshotsProvider';
import { BrowserLoginPrompt } from './BrowserLoginPrompt';
import { useBrowser } from './BrowserProvider';

const SECURITY: Record<PageSecurity, { label: string; Icon: typeof Lock }> = {
  secure: { label: 'Secure', Icon: Lock },
  local: { label: 'Local', Icon: House },
  'not-secure': { label: 'Not secure', Icon: TriangleExclamationPoint },
};

const SUGGESTIONS = ['example.com', 'wikipedia.org', 'developer.mozilla.org'];

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Keeps the native browser view over the viewport, except when another page owns the space. */
function useBrowserViewBounds(viewport: React.RefObject<HTMLDivElement | null>, hidden: boolean) {
  useLayoutEffect(() => {
    const element = viewport.current;
    const api = window.bridge;
    if (!element || !api) return;
    let frame = 0;
    const sendNow = () => {
      frame = 0;
      const box = element.getBoundingClientRect();
      api.browserSetBounds({
        x: box.left,
        y: box.top,
        width: box.width,
        height: box.height,
        visible: !hidden,
      });
    };
    // One resize frame can produce several layout events; main only needs the last box.
    const send = () => {
      if (frame === 0) frame = requestAnimationFrame(sendNow);
    };
    sendNow();
    const observer = new ResizeObserver(send);
    observer.observe(element);
    window.addEventListener('resize', send);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', send);
      if (frame !== 0) cancelAnimationFrame(frame);
      // Other workspaces draw in this area, so the page view must not cover them.
      api.browserSetBounds({ x: 0, y: 0, width: 0, height: 0, visible: false });
    };
  }, [viewport, hidden]);
}

/**
 * Browser-first workspace: two calm chrome rows (tabs with the address, then actions), a capture
 * panel in flow above the page, a Saved drawer beside the page, and the pinned AI tab.
 */
export function BrowserWorkspace() {
  const { available, state, navigate, command, newTab, closeTab, selectTab } = useBrowser();
  const recorder = useNetwork();
  const { network } = recorder;
  const {
    aiTabActive,
    openAiTab,
    showSiteTab,
    captureKey,
    beginCapture,
    sendCaptureToAi,
    canSendCapture,
  } = useCapture();
  const { screenshots } = useScreenshots();
  const { pages } = usePageContent();
  const { setActiveView } = useViewNavigation();

  const viewportRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [draft, setDraft] = useState(state.url);
  const [editing, setEditing] = useState(false);
  const [focused, setFocused] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [closedNotice, setClosedNotice] = useState<string | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const hidePage = aiTabActive || !state.hasPage || !available;
  useBrowserViewBounds(viewportRef, hidePage);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!editing) setDraft(state.url);
  }, [state.url, editing]);

  useEffect(() => {
    const api = window.bridge;
    if (!api) return;
    return api.onBrowserFocusAddress(() => inputRef.current?.focus());
  }, []);

  // Opening the capture panel and landing on a new page starts a fresh capture for that page.
  useEffect(() => {
    if (!captureOpen || aiTabActive) return;
    if (!state.hasPage || state.isLoading) return;
    const key = `${state.activeTabId}|${state.url}`;
    if (captureKey !== key) void beginCapture();
  }, [
    captureOpen,
    aiTabActive,
    state.hasPage,
    state.isLoading,
    state.activeTabId,
    state.url,
    captureKey,
    beginCapture,
  ]);

  const go = async (address: string) => {
    setAddressError(null);
    const error = await navigate(address);
    if (error) {
      setAddressError(error);
      return;
    }
    showSiteTab();
    setEditing(false);
    inputRef.current?.blur();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void go(draft);
  };

  const openCapture = () => {
    showSiteTab();
    setSavedOpen(false);
    setCaptureOpen(true);
    void beginCapture();
  };

  const toggleCapturePanel = () => {
    if (captureOpen) {
      setCaptureOpen(false);
      return;
    }
    openCapture();
  };

  const toggleSaved = () => {
    setSavedOpen((current) => !current);
    setCaptureOpen(false);
  };

  const sendFromBar = async () => {
    if (!canSendCapture) return;
    const copied = await sendCaptureToAi();
    showToast(copied ? 'Capture sent to the ChatGPT tab' : 'Capture attached to the ChatGPT tab');
    setCaptureOpen(false);
  };

  const endpoints = network.entries.length;
  const canCapture = state.hasPage && !state.isLoading;
  const idle = (state.hasPage || aiTabActive) && !focused && !editing;
  const security = aiTabActive ? SECURITY.secure : SECURITY[state.security];
  const notice = addressError
    ? { kind: 'error' as const, text: addressError }
    : (state.notice ?? null);
  const networkNoticeKey = network.notice
    ? `${network.startedAt ?? ''}|${network.notice.text}`
    : null;
  const networkNotice = network.notice && networkNoticeKey !== closedNotice ? network.notice : null;
  const savedCount = screenshots.length + pages.length + endpoints;

  const renderTab = (tab: (typeof state.tabs)[number], index: number) => {
    const active = tab.id === state.activeTabId && !aiTabActive;
    const label = tab.title || 'New tab';
    return (
      <div className={active ? 'browser-tab is-active' : 'browser-tab'} key={tab.id}>
        <button
          type="button"
          className="tab-select"
          role="tab"
          aria-selected={active}
          data-active={active}
          data-tab-id={tab.id}
          title={`${index + 1}: ${label}${tab.url ? ` - ${tab.url}` : ''}`}
          onClick={() => {
            selectTab(tab.id);
            showSiteTab();
          }}
          onAuxClick={(event) => {
            if (event.button === 1) closeTab(tab.id);
          }}
        >
          {tab.isLoading ? (
            <LoaderCircle size={12} className="spin" aria-hidden="true" />
          ) : (
            <span className="tab-fav" aria-hidden="true" />
          )}
          <span className="tab-title">{label}</span>
          {network.recording && active && (
            <span className="rec-dot" aria-label="Recording" role="status" />
          )}
        </button>
        <button
          type="button"
          className="tab-close"
          aria-label={`Close tab ${index + 1}: ${label}`}
          title="Close tab"
          onClick={() => closeTab(tab.id)}
        >
          <X size={11} aria-hidden="true" />
        </button>
      </div>
    );
  };

  return (
    <section className="view browser-workspace" aria-label="Browser">
      <header className="browser-chrome">
        <div className="browser-row browser-tabs-row">
          <div className="tabs-group" role="tablist" aria-label="Browser tabs">
            {state.tabs.map(renderTab)}
            <button
              type="button"
              className="tab-add"
              aria-label="New tab"
              title="New tab"
              onClick={() => {
                showSiteTab();
                newTab();
              }}
            >
              <Plus size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>

          <form className="address-form browser-address" onSubmit={submit}>
            <input
              ref={inputRef}
              className={idle ? 'address-input is-masked' : 'address-input'}
              aria-label="Address"
              placeholder="Search DuckDuckGo or enter a web address"
              value={draft}
              disabled={!available}
              spellCheck={false}
              onChange={(event) => {
                setEditing(true);
                setDraft(event.target.value);
              }}
              onFocus={(event) => {
                setFocused(true);
                if (aiTabActive) setDraft('');
                const input = event.currentTarget;
                requestAnimationFrame(() => input.select());
              }}
              onBlur={() => {
                setFocused(false);
                setEditing(false);
              }}
            />
            {idle ? (
              <span className="address-display" aria-hidden="true">
                <security.Icon size={13} strokeWidth={2} data-security={security.label} />
                <span>{aiTabActive ? 'chatgpt.com' : hostOf(state.url)}</span>
              </span>
            ) : (
              <Search size={14} className="address-icon" aria-hidden="true" />
            )}
          </form>

          <div className="ai-tab-wrap">
            <button
              type="button"
              className={aiTabActive ? 'pinned-tab is-active' : 'pinned-tab'}
              aria-pressed={aiTabActive}
              title="ChatGPT tab - attach captures here, then send"
              onClick={() => {
                openAiTab();
                setCaptureOpen(false);
              }}
            >
              <span className="ai-fav" aria-hidden="true" />
              ChatGPT
            </button>
            <span className="ai-badge">AI</span>
          </div>
        </div>

        <div className="browser-row browser-nav-row">
          <div className="nav-group">
            <button
              type="button"
              className="icon-btn"
              aria-label="Back"
              title="Back"
              disabled={!state.canGoBack || aiTabActive}
              onClick={() => command('back')}
            >
              <ChevronLeft size={18} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Forward"
              title="Forward"
              disabled={!state.canGoForward || aiTabActive}
              onClick={() => command('forward')}
            >
              <ChevronRight size={18} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={state.isLoading ? 'Stop' : 'Reload'}
              title={state.isLoading ? 'Stop' : 'Reload'}
              disabled={!state.hasPage || aiTabActive}
              onClick={() => command(state.isLoading ? 'stop' : 'reload')}
            >
              {state.isLoading ? <X size={16} /> : <RotateCw size={16} />}
            </button>
          </div>

          <span className="nav-sep" aria-hidden="true" />

          <div className="capture-wrap">
            <div
              className={captureOpen && !aiTabActive ? 'capture-split is-open' : 'capture-split'}
            >
              <button
                type="button"
                className="capture-main"
                disabled={!canCapture}
                title="Capture this page for AI"
                onClick={openCapture}
              >
                <Camera size={15} strokeWidth={2} aria-hidden="true" />
                Capture
              </button>
              <button
                type="button"
                className="capture-chev"
                aria-label="Capture options"
                aria-expanded={captureOpen && !aiTabActive}
                title="Capture options"
                disabled={!canCapture}
                onClick={toggleCapturePanel}
              >
                <ChevronDown size={13} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          </div>

          {network.recording ? (
            <span className="rec-pill" role="status">
              <span className="rec-dot" aria-hidden="true" />
              <span>
                Recording · {endpoints} response{endpoints === 1 ? '' : 's'} ·{' '}
                {formatBytes(networkBytes(network.entries))}
              </span>
              <button type="button" onClick={() => recorder.stop()}>
                Stop
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-secondary send-nav"
              disabled={!canSendCapture || aiTabActive}
              title={
                canSendCapture
                  ? 'Copy the capture package and attach it in the ChatGPT tab'
                  : 'Open Capture first'
              }
              onClick={() => void sendFromBar()}
            >
              Send to AI tab
            </button>
          )}

          <span className="nav-spacer" />

          <button
            type="button"
            className={savedOpen ? 'saved-btn is-open' : 'saved-btn'}
            aria-expanded={savedOpen}
            title="Saved screenshots and context"
            onClick={toggleSaved}
          >
            <Bookmark size={14} strokeWidth={1.9} aria-hidden="true" />
            Saved
            {savedCount > 0 && <span className="saved-badge">{savedCount}</span>}
          </button>
        </div>

        {state.isLoading && <span className="toolbar-progress" aria-hidden="true" />}
      </header>

      {notice && (
        <div
          className="banner browser-notice"
          data-tone={notice.kind === 'error' ? 'error' : 'warning'}
          role="alert"
        >
          {notice.kind === 'error' ? (
            <CircleExclamationPoint size={16} aria-hidden="true" />
          ) : (
            <Info size={16} aria-hidden="true" />
          )}
          <div className="banner-body">{notice.text}</div>
        </div>
      )}

      {networkNotice && (
        <div
          className="banner browser-notice"
          data-tone={networkNotice.kind === 'error' ? 'error' : 'info'}
          role="status"
        >
          {networkNotice.kind === 'error' ? (
            <CircleExclamationPoint size={16} aria-hidden="true" />
          ) : (
            <Info size={16} aria-hidden="true" />
          )}
          <div className="banner-body">{networkNotice.text}</div>
          <button
            type="button"
            className="icon-btn banner-close"
            aria-label="Close this message"
            title="Close"
            onClick={() => setClosedNotice(networkNoticeKey)}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {captureOpen && !aiTabActive && (
        <CapturePanel onToast={showToast} onSent={() => setCaptureOpen(false)} />
      )}

      <div className="browser-stage">
        <div ref={viewportRef} className="browser-viewport">
          {aiTabActive ? (
            <AiTab onToast={showToast} />
          ) : (
            <>
              {!state.hasPage && (
                <div className="browser-start">
                  <span className="icon-tile">
                    <Compass size={30} strokeWidth={1.6} aria-hidden="true" />
                  </span>
                  <h2>{available ? 'Browse the web' : 'The browser needs the desktop app'}</h2>
                  <p>
                    Type an address or search with DuckDuckGo. Pages open as tabs in their own
                    session, separate from the app. Capture the page, or send saved items, to the AI
                    tab as text for ChatGPT.
                  </p>
                  {available && (
                    <div className="suggestions">
                      {SUGGESTIONS.map((host) => (
                        <button
                          key={host}
                          type="button"
                          className="suggestion"
                          onClick={() => void go(host)}
                        >
                          <Compass size={13} aria-hidden="true" />
                          {host}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <BrowserLoginPrompt />
            </>
          )}
        </div>

        {savedOpen && (
          <SavedDrawer
            onClose={() => setSavedOpen(false)}
            onOpenContext={() => {
              setSavedOpen(false);
              setActiveView('context');
            }}
            onToast={showToast}
            onSent={() => setSavedOpen(false)}
          />
        )}
      </div>

      {toast && (
        <div className="browser-toast" role="status">
          <CircleCheck size={14} aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </section>
  );
}
