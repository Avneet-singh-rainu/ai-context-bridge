import { Braces, FileText, Image as ImageIcon, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { usePageContent } from '../context/PageContentProvider';
import { formatBytes } from '../screenshots/image-validation';
import { useScreenshots } from '../screenshots/ScreenshotsProvider';
import { useCapture } from './CaptureProvider';
import { approxTokens, formatTokens, pageTokens, screenshotTokens } from './capture-package';
import { useNetwork } from './NetworkProvider';

type SavedTab = 'screenshots' | 'context';

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (date.toDateString() === now.toDateString()) return `Today, ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function endpointShort(endpoint: string): string {
  try {
    const url = new URL(endpoint);
    return `${url.host}${url.pathname}`;
  } catch {
    return endpoint;
  }
}

/** Right-side drawer over the browser's page column: saved Screenshots and Context items. */
export function SavedDrawer({
  onClose,
  onOpenContext,
  onToast,
  onSent,
}: {
  onClose: () => void;
  onOpenContext: () => void;
  onToast: (text: string) => void;
  onSent: () => void;
}) {
  const { screenshots, ocr } = useScreenshots();
  const { pages } = usePageContent();
  const { network, textOf } = useNetwork();
  const {
    sendScreenshotToAi,
    sendPageToAi,
    sendNetworkToAi,
    sendAllScreenshotsToAi,
    sendAllContextToAi,
    clearSavedScreenshots,
    clearSavedContext,
  } = useCapture();
  const [tab, setTab] = useState<SavedTab>('screenshots');

  const contextCount = pages.length + network.entries.length;

  const rows = useMemo(() => {
    if (tab === 'screenshots') {
      return screenshots.map((shot) => {
        const ocrEntry = ocr[shot.id];
        const title = shot.source?.title?.trim() || shot.fileName;
        const tokensText =
          ocrEntry?.status === 'done'
            ? `~${formatTokens(screenshotTokens(ocrEntry))} tokens`
            : ocrEntry?.status === 'running'
              ? 'reading text...'
              : 'no text yet';
        const when = shot.source ? formatWhen(shot.source.capturedAt) : '';
        return {
          id: `shot:${shot.id}`,
          icon: 'image' as const,
          thumbnail: shot.thumbnailUrl,
          title,
          meta: `${when ? `${when} · ` : ''}${shot.width} × ${shot.height} · ${tokensText}`,
          send: () => sendScreenshotToAi(shot.id),
        };
      });
    }
    const pageRows = pages.map((page) => ({
      id: `page:${page.id}`,
      icon: 'page' as const,
      thumbnail: null,
      title: page.extract.title.trim() || page.extract.url,
      meta: `${formatWhen(page.extract.extractedAt)} · ${page.markdown.length.toLocaleString()} characters · ~${formatTokens(pageTokens(page))} tokens`,
      send: () => sendPageToAi(page.id),
    }));
    const networkRows = network.entries.map((entry) => ({
      id: `network:${entry.id}`,
      icon: 'network' as const,
      thumbnail: null,
      title: `${entry.method} ${endpointShort(entry.endpoint)}`,
      meta: `${entry.status} · ${entry.calls} call${entry.calls === 1 ? '' : 's'} · ${formatBytes(entry.originalBytes)} · ~${formatTokens(approxTokens(textOf(entry)))} tokens`,
      send: () => sendNetworkToAi(entry.id),
    }));
    return [...pageRows, ...networkRows];
  }, [
    network.entries,
    ocr,
    pages,
    screenshots,
    sendNetworkToAi,
    sendPageToAi,
    sendScreenshotToAi,
    tab,
    textOf,
  ]);

  const sendRow = async (send: () => Promise<boolean>) => {
    const copied = await send();
    onToast(copied ? 'Sent to the ChatGPT tab' : 'Attached to the ChatGPT tab');
    onSent();
  };

  const sendAll = async () => {
    const send = tab === 'screenshots' ? sendAllScreenshotsToAi : sendAllContextToAi;
    const copied = await send();
    onToast(
      copied
        ? 'Sent all saved items to the ChatGPT tab'
        : 'Attached all saved items to the ChatGPT tab',
    );
    onSent();
  };

  const clearAll = () => {
    if (tab === 'screenshots') {
      clearSavedScreenshots();
      onToast('Cleared saved screenshots');
    } else {
      clearSavedContext();
      onToast('Cleared saved context');
    }
  };

  const empty = rows.length === 0;

  return (
    <aside className="saved-panel" aria-label="Saved items">
      <div className="sp-head">
        <strong>Saved</strong>
        <button type="button" className="sp-close" aria-label="Close saved" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <div className="sp-tabs" role="tablist" aria-label="Saved item type">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'screenshots'}
          className={tab === 'screenshots' ? 'is-active' : undefined}
          onClick={() => setTab('screenshots')}
        >
          Screenshots · {screenshots.length}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'context'}
          className={tab === 'context' ? 'is-active' : undefined}
          onClick={() => setTab('context')}
        >
          Context · {contextCount}
        </button>
      </div>

      <div className="sp-list" role="tabpanel">
        {empty ? (
          <div className="sp-empty">
            Nothing saved yet. Capture a page on a site tab, or add screenshots in the Screenshots
            view.
          </div>
        ) : (
          rows.map((row) => (
            <div className="sp-item" key={row.id}>
              <span className="sp-thumb" data-kind={row.icon} aria-hidden="true">
                {row.thumbnail ? (
                  <img src={row.thumbnail} alt="" />
                ) : row.icon === 'image' ? (
                  <ImageIcon size={15} />
                ) : row.icon === 'page' ? (
                  <FileText size={15} />
                ) : (
                  <Braces size={15} />
                )}
              </span>
              <span className="sp-main">
                <strong>{row.title}</strong>
                <span>{row.meta}</span>
              </span>
              <button
                type="button"
                className="sp-send"
                title="Copy this item's text and attach it in the ChatGPT tab"
                onClick={() => void sendRow(row.send)}
              >
                Send
              </button>
            </div>
          ))
        )}
      </div>

      <button type="button" className="sp-link" onClick={onOpenContext}>
        Open full Context view →
      </button>
      <div className="sp-foot">
        <button type="button" className="btn btn-secondary" disabled={empty} onClick={clearAll}>
          Clear all
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={empty}
          onClick={() => void sendAll()}
        >
          Send all to AI tab
        </button>
      </div>
    </aside>
  );
}
