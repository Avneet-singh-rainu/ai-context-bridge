import {
  Check,
  Copy,
  FileText,
  Globe,
  Layers,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { isAllowedPageUrl } from '../../../../packages/context-core/src/address';
import type { PageCapture } from '../../../../packages/context-core/src/page-capture';
import { clearSavedCapture, displayDomain, formatCapturedTime, pageCounts, writeClipboard } from '../popup-actions';
import {
  type CaptureResponseMessage,
  MESSAGE,
  parseActiveTabResponse,
  parseCaptureResponse,
} from '../protocol';

const STORAGE_KEY = 'aicb:lastCapture';

type Phase = 'checking' | 'restricted' | 'ready' | 'capturing' | 'captured' | 'error';

interface TabInfo {
  url: string;
  title: string;
  capturable: boolean;
}

interface SavedCapture {
  url: string;
  capture: PageCapture;
}

function readSavedCapture(value: unknown, url: string): SavedCapture | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as { url?: unknown; capture?: unknown };
  if (record.url !== url) return null;
  return { url, capture: record.capture as PageCapture };
}

/** Legacy in-document copy used only if the async Clipboard API is unavailable or refuses. */
function legacyCopyText(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '-1000px';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.focus();
  area.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } finally {
    area.remove();
  }
  return copied;
}

function statusLabel(phase: Phase, restored: boolean): string {
  switch (phase) {
    case 'checking':
      return 'Checking the active page...';
    case 'restricted':
      return "This page can't be captured. Open a regular web page.";
    case 'ready':
      return 'Ready to capture visible page content.';
    case 'capturing':
      return 'Reading the page locally...';
    case 'captured':
      return restored
        ? 'Restored the last capture from this browser session.'
        : 'Page captured locally.';
    case 'error':
      return 'The capture did not finish.';
  }
}

export function App() {
  const [phase, setPhase] = useState<Phase>('checking');
  const [tab, setTab] = useState<TabInfo | null>(null);
  const [capture, setCapture] = useState<PageCapture | null>(null);
  const [draft, setDraft] = useState('');
  const [edited, setEdited] = useState(false);
  const [restored, setRestored] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      let info: TabInfo;
      try {
        const raw = await chrome.runtime.sendMessage({ type: MESSAGE.getActiveTab });
        const parsed = parseActiveTabResponse(raw);
        if (!active) return;
        if (!parsed) {
          setError('The extension could not read the active tab.');
          setPhase('error');
          return;
        }
        if (!parsed.ok) {
          setError(parsed.error);
          setPhase('error');
          return;
        }
        info = {
          url: parsed.tab.url,
          title: parsed.tab.title,
          capturable: isAllowedPageUrl(parsed.tab.url),
        };
      } catch {
        if (active) {
          setError('The extension could not read the active tab. Reload the page and try again.');
          setPhase('error');
        }
        return;
      }

      setTab(info);
      if (!info.capturable) {
        setPhase('restricted');
        return;
      }

      try {
        const stored = await chrome.storage.session.get(STORAGE_KEY);
        if (!active) return;
        const saved = readSavedCapture(stored[STORAGE_KEY], info.url);
        if (saved) {
          const parsed = parseCaptureResponse({ ok: true, capture: saved.capture });
          if (parsed?.ok) {
            setCapture(parsed.capture);
            setDraft(parsed.capture.compactText);
            setRestored(true);
            setPhase('captured');
            return;
          }
        }
      } catch {
        // Session storage is a convenience only; a failed read just starts with no preview.
      }
      if (active) setPhase('ready');
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const counts = useMemo(() => pageCounts(draft), [draft]);
  const hasCapture = capture !== null;
  const hasCopyableText = draft.trim() !== '';
  const busy = phase === 'capturing' || phase === 'checking';

  const handleCapture = useCallback(async () => {
    if (!tab?.capturable || phase === 'capturing' || phase === 'checking') return;
    setPhase('capturing');
    setError(null);
    setCopied(false);
    setCopyError(null);
    try {
      const raw = await chrome.runtime.sendMessage({ type: MESSAGE.captureActiveTab });
      const parsed: CaptureResponseMessage | null = parseCaptureResponse(raw);
      if (!parsed?.ok) {
        setError(parsed ? parsed.error : 'The capture returned an unexpected response.');
        setPhase('error');
        return;
      }
      setCapture(parsed.capture);
      setDraft(parsed.capture.compactText);
      setEdited(false);
      setRestored(false);
      setPhase('captured');
      try {
        await chrome.storage.session.set({
          [STORAGE_KEY]: { url: tab.url, capture: parsed.capture },
        });
      } catch {
        // The capture is still usable in the open popup if session storage is unavailable.
      }
    } catch {
      setError('The capture did not finish. Reload the page and try again.');
      setPhase('error');
    }
  }, [phase, tab]);

  const handleDraftChange = useCallback((value: string) => {
    setDraft(value);
    setEdited(true);
    setCopied(false);
    setCopyError(null);
  }, []);

  const handleReset = useCallback(() => {
    if (!capture) return;
    setDraft(capture.compactText);
    setEdited(false);
    setCopied(false);
    setCopyError(null);
  }, [capture]);

  const handleClear = useCallback(async () => {
    if (!capture || busy) return;
    try {
      await clearSavedCapture(chrome.storage.session, STORAGE_KEY);
      setCapture(null);
      setDraft('');
      setEdited(false);
      setRestored(false);
      setError(null);
      setCopied(false);
      setCopyError(null);
      setPhase(tab?.capturable ? 'ready' : 'restricted');
    } catch {
      setError('The saved capture could not be cleared. Try again.');
    }
  }, [busy, capture, tab]);

  const handleCopy = useCallback(async () => {
    if (!hasCopyableText) return;
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    const ok = await writeClipboard(draft, {
      clipboard: clipboard ?? null,
      fallback: () => legacyCopyText(draft),
    });
    if (ok) {
      setCopied(true);
      setCopyError(null);
    } else {
      setCopied(false);
      setCopyError('Copy failed. Select the text in the preview and copy it manually.');
    }
  }, [draft, hasCopyableText]);

  const pageTitle = capture?.page.title.trim() || tab?.title.trim() || 'Untitled page';
  const pageUrl = tab?.url ?? '';
  const domain = tab ? displayDomain(tab.url) || 'Page' : 'Active page';
  const capturedAt = capture ? formatCapturedTime(capture.page.extractedAt) : '';
  const rawSelection = capture?.page.selection.trim() ?? '';
  const hasRawText = (capture?.rawMarkdown.trim() ?? '') !== '' || rawSelection !== '';

  return (
    <div className="popup">
      <header className="header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Layers size={16} strokeWidth={2.2} />
          </span>
          <div>
            <h1>AI Context Bridge</h1>
            <p>Page context capture</p>
          </div>
        </div>
        <span
          className="local-badge"
          title="All processing runs in this browser. Nothing is sent to a server."
        >
          <ShieldCheck size={12} aria-hidden="true" />
          Local only
        </span>
      </header>

      <main className="content">
        <section className="card page-card" aria-label="Active page">
          <span className="page-icon" aria-hidden="true">
            <Globe size={15} />
          </span>
          <div className="page-info">
            <div className="page-title">{pageTitle}</div>
            <div className="page-domain">{domain}</div>
            {pageUrl ? (
              <div className="page-url" title={pageUrl}>
                {pageUrl}
              </div>
            ) : null}
          </div>
        </section>

        <div className="status-row" role="status" aria-live="polite">
          <span className={`status-dot status-${phase}`} aria-hidden="true" />
          <span className="status-text">{statusLabel(phase, restored)}</span>
        </div>

        {error ? (
          <div className="notice notice-error" role="alert">
            <TriangleAlert size={14} aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {capture && capture.warnings.length > 0 ? (
          <ul className="notice notice-warn" aria-label="Extraction warnings">
            {capture.warnings.map((warning) => (
              <li key={warning}>
                <TriangleAlert size={13} aria-hidden="true" />
                <span>{warning}</span>
              </li>
            ))}
          </ul>
        ) : null}

        <section className="card preview-card" aria-label="Context preview">
          <div className="preview-head">
            <label htmlFor="context-preview">Context preview</label>
            <span className="counts">
              {counts.characters.toLocaleString()} characters &middot; ~
              {counts.tokens.toLocaleString()} tokens
            </span>
          </div>
          {hasCapture ? (
            <>
              <textarea
                id="context-preview"
                className="preview-text"
                value={draft}
                onChange={(event) => handleDraftChange(event.target.value)}
                spellCheck={false}
                aria-label="Editable context preview"
              />
              <div className="preview-meta">
                <span>
                  {edited ? (
                    <>
                      Edited{' '}
                      <button type="button" className="link-btn" onClick={handleReset}>
                        Reset to compacted
                      </button>
                    </>
                  ) : (
                    'Compacted from extracted page text'
                  )}
                </span>
                {capturedAt ? <span>Captured {capturedAt}</span> : null}
              </div>
            </>
          ) : (
            <div className="empty-state">
              {phase === 'capturing'
                ? 'Reading visible page content...'
                : 'Select Capture Page to read the visible content of this page.'}
            </div>
          )}
        </section>

        {capture && hasRawText ? (
          <details className="raw-details">
            <summary>
              <span className="raw-title">
                <FileText size={13} aria-hidden="true" />
                Detailed extraction
              </span>
              <span className="raw-note">Kept separate</span>
            </summary>
            <div className="raw-body">
              {rawSelection ? (
                <>
                  <div className="raw-label">Selected text</div>
                  <pre>{rawSelection}</pre>
                </>
              ) : null}
              {capture.rawMarkdown.trim() !== '' ? (
                <>
                  <div className="raw-label">Page text</div>
                  <pre>{capture.rawMarkdown}</pre>
                </>
              ) : null}
            </div>
          </details>
        ) : null}
      </main>

      <footer className="footer">
        <div className="actions">
          <button
            type="button"
            className={`btn ${hasCapture ? 'btn-secondary' : 'btn-primary'}`}
            onClick={() => void handleCapture()}
            disabled={!tab?.capturable || busy}
          >
            {phase === 'capturing' ? (
              <LoaderCircle className="spin" size={14} aria-hidden="true" />
            ) : (
              <RefreshCw size={14} aria-hidden="true" />
            )}
            {phase === 'capturing' ? 'Capturing...' : 'Capture Page'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleCopy()}
            disabled={!hasCopyableText}
          >
            {copied ? (
              <Check size={14} aria-hidden="true" />
            ) : (
              <Copy size={14} aria-hidden="true" />
            )}
            {copied ? 'Copied' : 'Copy Context'}
          </button>
          {hasCapture ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleClear()}
              disabled={busy}
            >
              <Trash2 size={14} aria-hidden="true" />
              Clear Capture
            </button>
          ) : null}
        </div>
        {copyError ? (
          <div className="copy-error" role="alert">
            {copyError}
          </div>
        ) : null}
        <p className="local-note">
          <ShieldCheck size={12} aria-hidden="true" />
          Processed locally. Nothing is sent automatically.
        </p>
      </footer>
    </div>
  );
}
