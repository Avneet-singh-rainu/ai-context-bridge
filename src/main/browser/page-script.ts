import { extractPage } from '../../../packages/context-core/src/extract.js';

/**
 * Isolated world for the extraction script. 0 is the page's own world and Electron uses 999 for
 * preload scripts; any other id from 1 to 536870911 works.
 */
export const EXTRACT_WORLD_ID = 1001;

/**
 * Runs in an isolated world: it shares the page's DOM but not its JavaScript, so page scripts
 * cannot replace the functions it calls or feed it fake results. It returns plain data only:
 * { title, scope, selection, blocks, truncated }. Main checks the result again
 * (page-result.ts), so these limits only keep the walk itself fast; the real limits live in
 * PAGE_LIMITS.
 *
 * The DOM walker comes from context-core, shared with the browser extension. Desktop keeps
 * image metadata off so existing page output stays the same.
 */
export const EXTRACT_SCRIPT = `(function () { return (${extractPage.toString()})(document, window, { includeImages: false, cleanChrome: false }); })()`;
