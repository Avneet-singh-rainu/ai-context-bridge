# AI Context Bridge Browser Extension — Privacy Policy

**Effective date:** 20 December 2026

This policy explains how the AI Context Bridge browser extension handles information when you use its Chrome or Microsoft Edge extension (Manifest V3). It applies to the browser extension only, not the separate AI Context Bridge desktop application.

## In brief

- The extension reads the active tab's URL and title when its popup opens so it can show which page is active. It does not read the page's content until you choose **Capture Page**.
- A capture is processed locally by the extension. The extension does not send captured page content to an AI provider, the project maintainers, or an AI Context Bridge server.
- The latest capture is stored in the browser's session storage so the popup can restore it during the current browser session.
- You can review and edit the compact preview before choosing **Copy Context**. Copying is a separate, user-initiated action.
- Secret-pattern redaction is best-effort. It is not a guarantee that personal information, credentials, or other sensitive content will always be detected.

## Information the extension handles

### When the popup opens

The extension reads the active tab's URL and title to identify the current page and determine whether it is an eligible `http` or `https` page. The popup displays the active tab URL. The extension does not extract the page body merely because the popup was opened.

### When you choose Capture Page

The extension injects its bundled content script into the active tab and reads information available from the rendered page DOM. Depending on the page, the capture can include:

- The page title and source URL.
- Visible rendered text, headings, paragraphs, lists, tables, links, and code blocks.
- Structured information from repeated card-like page elements, such as product, article, job, or media listings.
- Image metadata such as image URL, alternative text, and dimensions. Image files themselves are not downloaded or attached.
- Text currently selected in the page.
- A capture timestamp and extraction statistics or warnings.

The extractor excludes many non-content elements, including scripts, styles, form controls, hidden elements, and common page-navigation areas. Extraction is based on the rendered DOM and may vary by website. It does not capture every item that a page, browser, or website may know about.

The page body can contain personal or sensitive information. If that information is present in the content that the extractor reads, it may be included in the capture. Form controls are excluded, but this does not guarantee that credentials or personal information elsewhere on a page will be excluded.

### URL handling

The captured source URL is normalized before it is included in the capture: its query string and fragment are removed. This helps avoid including URL parameters that may contain identifiers or other sensitive values.

Separately, the popup displays the active tab's current URL, and the extension uses that active URL as a session-matching key when saving/restoring the last capture. That session key can therefore include the original query string or fragment. It remains in browser session storage and is not sent to a project server. Page text itself may also contain URLs or sensitive strings; source-URL normalization does not rewrite arbitrary text in the page.

## Redaction and limitations

The shared extraction pipeline attempts to replace certain recognizable secret formats—such as some API keys, access tokens, bearer tokens, JSON Web Tokens, and private-key blocks—with a redaction marker before the capture is shown in the popup.

This detection is pattern-based and incomplete. It can miss secrets, personal data, account identifiers, or unusual credential formats, and it can occasionally match text that is not a secret. **Do not treat redaction as a security boundary. Review the capture carefully and remove anything you do not want to share before copying it.**

The extension captures rendered page content, not screenshots or image bytes. Dynamic pages, inaccessible content, browser-protected pages, and content that is hidden or collapsed may not be captured. The extension does not execute page scripts as part of its extraction output.

## Where information is processed and stored

Capture extraction, validation, redaction, formatting, and preview editing run locally in the browser using the extension's bundled code. The extension does not make network requests to transmit captures, and it does not include project-operated analytics, telemetry, user accounts, or cloud synchronization.

The latest capture is saved using `chrome.storage.session` under the extension's session storage area. The saved entry contains the capture and the active tab URL used to match it to the same page when the popup is reopened. Browser session storage is intended for temporary extension state and is cleared by the browser when the session ends; it is not a project cloud account or permanent server archive.

Use **Clear Capture** in the popup to remove the saved capture from session storage and clear the popup's in-memory preview. This does not erase text you have already copied elsewhere, browser-managed clipboard history, or copies you may have pasted into another application.

## Copying and sharing

Nothing is automatically pasted into a chat or submitted to an AI service. When you choose **Copy Context**, the extension writes the editable preview to the system/browser clipboard. You decide whether and where to paste it.

If you paste the copied text into ChatGPT or another third-party website, application, or AI service, that recipient processes the information under its own terms and privacy policy. AI Context Bridge does not control that subsequent processing.

## Browser permissions

The extension requests these permissions:

| Permission | Purpose |
|---|---|
| `activeTab` | Temporarily access the active tab after you invoke the extension, to read its URL/title and capture the page you selected. |
| `scripting` | Inject the extension's bundled content script into the active tab when you choose **Capture Page**. |
| `storage` | Save and restore the latest capture in browser session storage. |

The extension manifest does not request broad `host_permissions`. It uses a restrictive extension-page Content Security Policy and does not load remote executable code.

## Your choices

You can:

- Choose whether to capture a page at all.
- Review and edit the preview before copying.
- Remove sensitive text from the preview before sharing it.
- Choose **Clear Capture** to remove the saved session capture.
- Uninstall the extension through your browser's extension settings.

## Changes to this policy

This policy may be updated when the extension's behavior changes. The effective date at the top indicates the latest revision.

## Contact

For privacy questions or to report a concern, open an issue in the [AI Context Bridge GitHub repository](https://github.com/Avneet-singh-rainu/ai-context-bridge/issues).
