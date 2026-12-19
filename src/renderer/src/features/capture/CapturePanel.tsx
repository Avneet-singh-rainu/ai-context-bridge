import {
  AlignLeft,
  Braces,
  Check,
  Image,
  LoaderCircle,
  ShieldCheck,
  TriangleExclamationPoint,
} from 'lucide-react';
import { formatBytes } from '../screenshots/image-validation';
import { useCapture } from './CaptureProvider';
import type { CaptureKey } from './capture-package';
import {
  formatTokens,
  networkBytes,
  networkTokens,
  pageTokens,
  screenshotTokens,
} from './capture-package';
import { useNetwork } from './NetworkProvider';

/** The capture choices for the active page: text-only items, token estimates, and send buttons. */
export function CapturePanel({
  onToast,
  onSent,
}: {
  onToast: (text: string) => void;
  onSent: () => void;
}) {
  const {
    captureStatus,
    captureError,
    captureShotError,
    capturePageError,
    capturedShot,
    capturedOcr,
    capturedPage,
    captureNetwork,
    captureRows,
    setCaptureRow,
    captureText,
    canSendCapture,
    copyCapture,
    sendCaptureToAi,
    recordError,
    reloadAndRecord,
  } = useCapture();
  const { network } = useNetwork();
  const recording = network.recording;

  const count = captureNetwork.length;
  const apiBytes = networkBytes(captureNetwork.map((source) => source.entry));
  const screenshotCost = capturedOcr?.status === 'done' ? screenshotTokens(capturedOcr) : 0;
  const pageCost = capturedPage ? pageTokens(capturedPage) : 0;
  const apiCost = networkTokens(captureNetwork);
  const total =
    (captureRows.screenshot ? screenshotCost : 0) +
    (captureRows.text ? pageCost : 0) +
    (captureRows.api ? apiCost : 0);

  let screenshotDesc = 'Image read as text in the app';
  if (capturedShot) {
    const dims = `${capturedShot.width} × ${capturedShot.height}`;
    if (captureRows.screenshot && capturedOcr && capturedOcr.status !== 'done') {
      screenshotDesc =
        capturedOcr.status === 'running'
          ? `Image read as text in the app · ${dims} · reading text...`
          : `Image read as text in the app · ${dims} · text failed`;
    } else {
      screenshotDesc = `Image read as text in the app · ${dims}`;
    }
  } else if (captureShotError) {
    screenshotDesc = captureShotError;
  } else if (captureStatus === 'capturing') {
    screenshotDesc = 'Capturing the screenshot...';
  }

  let pageDesc = 'Page text is read into the capture';
  if (capturedPage) {
    const title = capturedPage.extract.title.trim() || 'Untitled page';
    pageDesc = `${title} · ${capturedPage.markdown.length.toLocaleString()} characters`;
  } else if (capturePageError) {
    pageDesc = capturePageError;
  } else if (captureStatus === 'capturing') {
    pageDesc = 'Reading page text...';
  }

  let apiDesc = 'Starts recording when ticked';
  if (recording && count === 0) apiDesc = 'Recording started · 0 responses';
  else if (count > 0) {
    apiDesc = `${count} response${count === 1 ? '' : 's'} · ${formatBytes(apiBytes)}${recording ? ' · recording' : ' kept'}`;
  }

  const screenshotSettled =
    capturedOcr?.status === 'done' ||
    capturedOcr?.status === 'failed' ||
    captureShotError !== null ||
    (captureStatus === 'ready' && !capturedShot);
  const pageSettled =
    capturedPage !== null || capturePageError !== null || captureStatus === 'ready';
  const screenshotLabel = screenshotSettled ? `~${formatTokens(screenshotCost)}` : '...';
  const pageLabel = pageSettled ? `~${formatTokens(pageCost)}` : '...';
  const apiLabel = count > 0 ? `~${formatTokens(apiCost)}` : '0';
  const showApiExtra = captureRows.api && (recording || count > 0 || recordError !== null);

  const toggle = (key: CaptureKey, on: boolean) => setCaptureRow(key, on);

  const copyOnly = async () => {
    const ok = await copyCapture();
    onToast(
      ok
        ? 'Copied the capture to the clipboard'
        : 'Copy failed. Click inside the window and try again.',
    );
  };

  const sendToAi = async () => {
    const copied = await sendCaptureToAi();
    onToast(copied ? 'Capture sent to the ChatGPT tab' : 'Capture attached to the ChatGPT tab');
    onSent();
  };

  return (
    <section className="capture-panel" aria-label="Capture this page for AI">
      <div className="cp-head">
        <strong>Capture this page for AI</strong>
        <span>Text only, for ChatGPT</span>
      </div>

      {captureStatus === 'error' && (
        <div className="cp-error" role="alert">
          <TriangleExclamationPoint size={14} aria-hidden="true" />
          {captureError ?? 'The page could not be captured.'}
        </div>
      )}

      <label className={captureRows.screenshot ? 'cp-row is-on' : 'cp-row'}>
        <input
          type="checkbox"
          className="cp-input"
          checked={captureRows.screenshot}
          disabled={!capturedShot}
          onChange={(event) => toggle('screenshot', event.target.checked)}
        />
        <span className="check" aria-hidden="true">
          <Check size={11} strokeWidth={3.2} />
        </span>
        <span className="ci-tile blue" aria-hidden="true">
          {captureStatus === 'capturing' && !capturedShot && !captureShotError ? (
            <LoaderCircle size={15} className="spin" />
          ) : (
            <Image size={15} strokeWidth={2} />
          )}
        </span>
        <span className="cp-main">
          <strong>Screenshot text</strong>
          <span>{screenshotDesc}</span>
        </span>
        <span className="cp-cost">{screenshotLabel}</span>
      </label>

      <label className={captureRows.text ? 'cp-row is-on' : 'cp-row'}>
        <input
          type="checkbox"
          className="cp-input"
          checked={captureRows.text}
          disabled={!capturedPage}
          onChange={(event) => toggle('text', event.target.checked)}
        />
        <span className="check" aria-hidden="true">
          <Check size={11} strokeWidth={3.2} />
        </span>
        <span className="ci-tile blue" aria-hidden="true">
          {captureStatus === 'capturing' && !capturedPage && !capturePageError ? (
            <LoaderCircle size={15} className="spin" />
          ) : (
            <AlignLeft size={15} strokeWidth={2} />
          )}
        </span>
        <span className="cp-main">
          <strong>Page text</strong>
          <span>{pageDesc}</span>
        </span>
        <span className="cp-cost">{pageLabel}</span>
      </label>

      <label className={captureRows.api ? 'cp-row is-on' : 'cp-row'}>
        <input
          type="checkbox"
          className="cp-input"
          checked={captureRows.api}
          onChange={(event) => toggle('api', event.target.checked)}
        />
        <span className="check" aria-hidden="true">
          <Check size={11} strokeWidth={3.2} />
        </span>
        <span className="ci-tile red" aria-hidden="true">
          <Braces size={15} strokeWidth={2} />
        </span>
        <span className="cp-main">
          <strong>Data the page loaded</strong>
          <span>{apiDesc}</span>
        </span>
        <span className="cp-cost">{apiLabel}</span>
      </label>

      {showApiExtra && (
        <div className="api-extra" role="status">
          <span>
            {recordError
              ? recordError
              : recording && count === 0
                ? 'Data loaded before this is not captured. Reload the page to record it.'
                : recording
                  ? 'Recording is on for this tab. Reload to capture more requests.'
                  : `${count} response${count === 1 ? '' : 's'} kept. Reload to record them again.`}
          </span>
          <button type="button" onClick={() => void reloadAndRecord()}>
            Reload and record
          </button>
        </div>
      )}

      <div className="cp-privacy">
        <ShieldCheck size={14} strokeWidth={1.9} aria-hidden="true" />
        Tokens and personal info in links are removed
      </div>

      <div className="cp-foot">
        <span className="cp-total">
          Total <b>~{formatTokens(total)} tokens</b>
        </span>
        <span className="cp-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!canSendCapture}
            title={
              canSendCapture
                ? 'Copy the text package to the clipboard'
                : 'Wait for the capture to finish'
            }
            onClick={() => void copyOnly()}
          >
            Copy only
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canSendCapture}
            title={
              canSendCapture
                ? 'Copy the package and attach it in the ChatGPT tab'
                : 'Wait for the capture to finish'
            }
            onClick={() => void sendToAi()}
          >
            Send to AI tab
          </button>
        </span>
      </div>
      <span className="visually-hidden" aria-live="polite">
        {captureText.length > 0 && canSendCapture ? `${formatTokens(total)} tokens ready` : ''}
      </span>
    </section>
  );
}
