import type { ScreenshotSource } from '../../../../shared/ipc-contract';
import type { ImageFormat } from './image-validation';

/** One imported or captured image, kept in memory for this app session. */
export interface Screenshot {
  id: string;
  /** The original file, kept unchanged for OCR. */
  file: File;
  /** Set for captures from the built-in browser: the page it was taken from. */
  source?: ScreenshotSource;
  fileName: string;
  format: ImageFormat;
  mimeType: string;
  sizeBytes: number;
  lastModified: number;
  width: number;
  height: number;
  /** A small WEBP data URL; the CSP already allows `data:` images. */
  thumbnailUrl: string;
}
