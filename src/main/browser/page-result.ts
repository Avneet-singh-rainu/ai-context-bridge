// Kept as a compatibility re-export. Extraction checks live in context-core; the desktop
// build adapter and redaction step are imported from the same package.

export { buildPageExtract } from '../../../packages/context-core/src/page-result';
export {
  type SanitizedExtraction,
  sanitizeExtraction,
} from '../../../packages/context-core/src/validation';
