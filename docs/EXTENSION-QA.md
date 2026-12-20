# Browser extension — real-browser QA

This checklist is for release verification of the unpacked Manifest V3 extension in actual Chrome and Microsoft Edge installations. Unit tests and a successful build do not replace these checks.

## Test setup

For each browser, record:

- Browser name and full version.
- Operating system and version.
- Extension version or Git commit tested.
- Date of test.
- Tester.
- Result for every scenario: **Pass**, **Fail**, or **Blocked**.
- A short note for failures, including the exact reproduction steps.

Use a clean browser profile where practical. Build the extension with `npm run build:extension`, load `apps/extension/dist/` as an unpacked extension, and reload the extension and target pages after rebuilding.

Do not attach screenshots or copied output containing real credentials, personal data, private browsing information, or other sensitive content. Use synthetic test content for privacy and redaction checks.

## Browser coverage

| Browser | Minimum supported version | Required |
|---|---:|---|
| Google Chrome | 102 | Yes |
| Microsoft Edge | 102 | Yes |

Record the actual version tested; do not infer compatibility with other Chromium browsers from these two results.

## Scenario matrix

Run every scenario in both Chrome and Edge. Mark each result independently.

| ID | Scenario | Expected result | Chrome | Edge |
|---|---|---|---|---|
| BR-01 | Fresh install and permissions | Extension loads without errors. Manifest requests only the documented `activeTab`, `scripting`, and `storage` permissions; no broad host permission prompt appears. | Pending | Pending |
| BR-02 | Explicit capture on a normal article | Opening the popup does not extract the page. Clicking **Capture Page** produces a readable preview with title and normalized source URL. | Pending | Pending |
| BR-03 | Long page / below-the-fold content | Content rendered below the initial viewport is included when present in the DOM and visible according to the extractor's visibility checks. Output respects documented limits and reports truncation when applicable. | Pending | Pending |
| BR-04 | Structured content | Headings, paragraphs, nested lists, ordered-list numbering, tables, links, and code blocks remain readable and correctly separated in the compact preview. | Pending | Pending |
| BR-05 | Repeated cards on a media listing | Test the previously problematic SolarMovies-style listing. Check that card titles, image metadata, labels, and destination links stay associated with the correct card; repeated quality labels and unrelated text are not incorrectly attached. | Pending | Pending |
| BR-06 | E-commerce and job-listing cards | Repeated product and job cards are structured only when the heuristic has sufficient evidence. Single or mixed-layout items safely fall back to ordinary extraction. | Pending | Pending |
| BR-07 | Nested grids and mixed card layouts | Nested containers do not duplicate card content or merge unrelated groups. Unsupported structures fall back to normal extraction without losing the whole page. | Pending | Pending |
| BR-08 | No-card page | An ordinary page with no repeated card group still produces useful normal text; capture does not fail. | Pending | Pending |
| BR-09 | Hidden content and images | Hidden, collapsed, or zero-layout content is not included. A hidden image is not associated with a visible card. | Pending | Pending |
| BR-10 | URL privacy | Use a test page URL containing synthetic query and fragment values. The capture's source URL omits both. Verify the popup's displayed active-tab URL and same-page restore behavior separately. | Pending | Pending |
| BR-11 | Redaction and sensitive-looking text | Synthetic supported token patterns are redacted and warnings are shown. Also verify ordinary personal-looking text is not assumed to be comprehensively removed. Treat any missed test pattern as a bug; do not interpret a pass as proof of complete secret detection. | Pending | Pending |
| BR-12 | Edit and copy | Edit the preview, click **Copy Context**, and paste into a local plain-text editor. Clipboard content matches the edited preview, not the detailed extraction panel. No chat or website receives an automatic submission. | Pending | Pending |
| BR-13 | Reset to compacted | After editing, **Reset to compacted** restores the original compacted preview. | Pending | Pending |
| BR-14 | Clear Capture | **Clear Capture** clears the visible capture and removes the saved session entry. Reopening the popup does not restore the cleared capture. | Pending | Pending |
| BR-15 | Session restore | Capture a page, close and reopen the popup for the same tab URL, and confirm the capture restores. Test a different URL and confirm the old capture is not presented as belonging to it. | Pending | Pending |
| BR-16 | Browser session end | End the browser session completely and reopen it. Confirm session storage does not restore the previous capture. | Pending | Pending |
| BR-17 | Unsupported pages | Browser internal pages, local files, and non-HTTP(S) URLs show a clear unsupported/restricted state rather than a broken capture. | Pending | Pending |
| BR-18 | Console and service worker errors | Check the popup console, target-page console, and extension service worker console during the scenarios. No uncaught errors or unexpected permission failures remain. | Pending | Pending |

## Release acceptance

- [ ] BR-01 through BR-18 executed in Chrome.
- [ ] BR-01 through BR-18 executed in Edge.
- [ ] Every failure is fixed or documented with an explicit release decision.
- [ ] No sensitive real-world content is included in QA evidence.
- [ ] Browser versions, OS, commit, date, and tester are recorded.
- [ ] Automated build, typecheck, lint, and unit-test results are recorded separately from browser results.

A scenario marked **Blocked** or **Pending** is not a pass. Do not describe the extension as browser-verified until both required browser runs are complete and the results are recorded.

## Test record template

Copy this section into the release notes or PR comment after executing the checks.

| Field | Chrome | Edge |
|---|---|---|
| Browser version | Not run | Not run |
| OS version | Not run | Not run |
| Commit tested | Not run | Not run |
| Test date / tester | Not run | Not run |
| Passed / failed / blocked | Not run | Not run |
| Known issues | Not run | Not run |

## Reporting a failure

For each failure, record the scenario ID, browser/version, OS, commit, exact steps, expected behavior, actual behavior, and a sanitized screenshot or short screen recording where useful. Include only synthetic page content and synthetic query values. Never include credentials, private URLs, or real personal data.
