/**
 * Camera barcode reading.
 *
 * Uses the browser's built-in BarcodeDetector where it exists (Chrome on Android, ChromeOS, recent Edge),
 * and otherwise the ZXing WebAssembly reader from the `barcode-detector` package, which works in every
 * modern browser (Firefox, Safari, desktop Chrome on Windows/Linux). The WebAssembly file is bundled with
 * the app, so scanning works without internet access beyond the app server itself.
 */

// .ts extension so node's test runner can load this file directly.
import { tr } from '../i18n/core.ts';

/** The 1D and 2D formats shops meet on product packaging and shelf labels. */
export const SCAN_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'code_93',
  'itf',
  'codabar',
  'qr_code',
  'data_matrix',
] as const;

export interface DetectedCode {
  rawValue: string;
  format: string;
}

export interface Detector {
  detect(source: HTMLVideoElement): Promise<DetectedCode[]>;
}

interface NativeDetectorCtor {
  new (opts?: { formats?: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

/**
 * Why the camera cannot be used here, or null if it can.
 * Browsers only expose the camera on HTTPS pages and on localhost.
 */
export function cameraUnavailableReason(): string | null {
  if (typeof window === 'undefined') return tr('No browser window.');
  if (!window.isSecureContext) {
    return tr('The browser only allows the camera on a secure (https://) address or on localhost. Open this app over HTTPS to scan with the camera, or use a USB scanner or type the code.');
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return tr('This browser does not support camera access. Use a USB scanner or type the code.');
  }
  return null;
}

let detectorPromise: Promise<Detector> | null = null;

async function createDetector(): Promise<Detector> {
  const Native = (window as unknown as { BarcodeDetector?: NativeDetectorCtor }).BarcodeDetector;
  if (Native) {
    try {
      const supported = await Native.getSupportedFormats();
      const formats = SCAN_FORMATS.filter((f) => supported.includes(f));
      // Only trust the native detector if it reads the common retail formats.
      if (formats.includes('ean_13') && formats.includes('code_128')) return new Native({ formats });
    } catch {
      /* fall back to ZXing */
    }
  }
  // Loaded on first use only, so the WebAssembly reader does not slow down the rest of the app.
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
    },
  });
  return new BarcodeDetector({ formats: [...SCAN_FORMATS] }) as unknown as Detector;
}

/** One shared detector for the whole session. */
export function getDetector(): Promise<Detector> {
  if (!detectorPromise) {
    detectorPromise = createDetector().catch((e) => {
      detectorPromise = null; // allow a retry
      throw e;
    });
  }
  return detectorPromise;
}

/** A plain-language message for a getUserMedia failure. */
export function cameraErrorMessage(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return tr('Camera permission was refused. Allow the camera for this site in the browser settings, then try again.');
    case 'NotFoundError':
    case 'OverconstrainedError':
      return tr('No camera was found on this device.');
    case 'NotReadableError':
    case 'AbortError':
      return tr('The camera is busy in another app or tab. Close it there and try again.');
    default:
      return err instanceof Error && err.message ? tr('Could not start the camera: {reason}', { reason: err.message }) : tr('Could not start the camera.');
  }
}

/**
 * Suppresses repeat reads of the same code while it stays in front of the camera.
 * Returns true when a code should be accepted.
 */
export function createRepeatGuard(cooldownMs: number, now: () => number = Date.now) {
  let lastCode: string | null = null;
  let lastSeen = 0;
  return (code: string): boolean => {
    const t = now();
    const same = code === lastCode && t - lastSeen < cooldownMs;
    // Refresh the timer while the same code keeps being seen, so holding it in view adds it only once.
    if (code === lastCode) lastSeen = t;
    if (same) return false;
    lastCode = code;
    lastSeen = t;
    return true;
  };
}
