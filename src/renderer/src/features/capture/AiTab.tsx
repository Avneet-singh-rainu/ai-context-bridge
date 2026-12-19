import { ArrowUp, FileText, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { useCapture } from './CaptureProvider';

/**
 * The pinned AI tab's composer. Captures sent here arrive as chips and a Markdown text package;
 * the user adds a question, then Send copies the message and opens ChatGPT in a new tab.
 */
export function AiTab({ onToast }: { onToast: (text: string) => void }) {
  const { draft, sendDraftToChatGpt } = useCapture();
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);

  const ready = Boolean(draft) || question.trim() !== '';

  const send = async () => {
    if (!ready || sending) return;
    setSending(true);
    const result = await sendDraftToChatGpt(question);
    setSending(false);
    setQuestion('');
    if (!result.copied) onToast('The message could not be copied to the clipboard.');
    else if (result.error) onToast(`Copied the message. ${result.error}`);
    else onToast('Copied the message and opened ChatGPT in a new tab. Paste with Ctrl+V.');
  };

  return (
    <div className="ai-tab-page">
      <div className="ai-inner">
        <div className="ai-logo" aria-hidden="true">
          <FileText size={17} strokeWidth={2} />
        </div>
        <h2>{draft ? 'Say something about this capture' : 'Ask anything'}</h2>
        <div className="composer">
          {draft && draft.chips.length > 0 && (
            <div className="draft-chips">
              {draft.chips.map((chip) => (
                <span className="chip" key={chip}>
                  {chip}
                </span>
              ))}
            </div>
          )}
          {draft && (
            <section className="draft-text" aria-label="Attached context package">
              {draft.text}
            </section>
          )}
          <textarea
            rows={2}
            aria-label="Message for ChatGPT"
            placeholder={
              draft ? 'Add a question, for example: what changed this week?' : 'Message ChatGPT'
            }
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <div className="composer-foot">
            <span className="hint">
              {draft
                ? 'Capture is attached to your message'
                : 'Use Capture or Saved on a site page to attach text here'}
            </span>
            <button
              type="button"
              className={ready ? 'send-circle is-ready' : 'send-circle'}
              aria-label="Send to ChatGPT"
              title={
                ready
                  ? 'Copy the message and open ChatGPT in a new tab'
                  : 'Attach a capture or type a question first'
              }
              disabled={!ready || sending}
              onClick={() => void send()}
            >
              {sending ? <LoaderCircle size={14} className="spin" /> : <ArrowUp size={15} />}
            </button>
          </div>
        </div>
        <p className="ai-note">
          Text only. Send copies the message and opens ChatGPT in a new browser tab, ready to paste.
        </p>
      </div>
    </div>
  );
}
