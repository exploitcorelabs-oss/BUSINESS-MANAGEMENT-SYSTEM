import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cameraErrorMessage, cameraUnavailableReason, createRepeatGuard, getDetector } from '../lib/barcodeScanner';
import { useT } from '../i18n/I18nProvider';
import { Modal } from './ui';

const CAMERA_KEY = 'bms.cameraId';
const SCAN_INTERVAL_MS = 120;
const REPEAT_COOLDOWN_MS = 1500;

interface Props {
  title?: string;
  /**
   * Called for each code read. In single mode the scanner closes after the first read.
   * In continuous mode (checkout) it keeps scanning; the same code is ignored until it leaves the view.
   */
  onDetected: (code: string) => void;
  onClose: () => void;
  continuous?: boolean;
  /** Shown under the video, for example the result of the last scan. */
  status?: ReactNode;
}

function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 1400;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
    osc.onended = () => ctx.close();
  } catch {
    /* sound is optional */
  }
  navigator.vibrate?.(60);
}

export default function CameraScanner({ title, onDetected, onClose, continuous = false, status }: Props) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(() => cameraUnavailableReason());
  const [starting, setStarting] = useState(true);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraId, setCameraId] = useState<string>(() => localStorage.getItem(CAMERA_KEY) ?? '');
  const [torch, setTorch] = useState<{ available: boolean; on: boolean }>({ available: false, on: false });
  const [lastCode, setLastCode] = useState<string | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  // Keep the latest callbacks without restarting the camera when the parent re-renders.
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  onDetectedRef.current = onDetected;
  onCloseRef.current = onClose;

  useEffect(() => {
    if (cameraUnavailableReason()) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const accept = createRepeatGuard(REPEAT_COOLDOWN_MS);
    setStarting(true);
    setError(null);

    const start = async () => {
      try {
        const video: MediaTrackConstraints = cameraId
          ? { deviceId: { exact: cameraId } }
          : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        } catch (err) {
          // A remembered camera may have been unplugged: fall back to any camera.
          if (!cameraId || (err as Error).name !== 'OverconstrainedError') throw err;
          localStorage.removeItem(CAMERA_KEY);
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        }
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const track = stream.getVideoTracks()[0];
        trackRef.current = track;
        const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
        setTorch({ available: !!caps.torch, on: false });
        const el = videoRef.current!;
        el.srcObject = stream;
        await el.play().catch(() => {});
        // Device labels are only filled in after permission is granted.
        navigator.mediaDevices
          .enumerateDevices()
          .then((all) => !stopped && setCameras(all.filter((d) => d.kind === 'videoinput')))
          .catch(() => {});
        const detector = await getDetector();
        if (stopped) return;
        setStarting(false);

        const tick = async () => {
          if (stopped) return;
          if (el.readyState >= 2 && el.videoWidth > 0) {
            try {
              const found = await detector.detect(el);
              const code = found.find((f) => f.rawValue.trim())?.rawValue.trim();
              if (code && !stopped && accept(code)) {
                beep();
                setLastCode(code);
                onDetectedRef.current(code);
                if (!continuous) {
                  stopped = true;
                  onCloseRef.current();
                  return;
                }
              }
            } catch {
              /* a frame that could not be read: try the next one */
            }
          }
          timer = setTimeout(tick, SCAN_INTERVAL_MS);
        };
        tick();
      } catch (err) {
        if (!stopped) {
          setError(cameraErrorMessage(err));
          setStarting(false);
        }
      }
    };
    start();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      trackRef.current = null;
    };
  }, [cameraId, continuous]);

  const toggleTorch = async () => {
    const track = trackRef.current;
    if (!track) return;
    const on = !torch.on;
    try {
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      setTorch({ available: true, on });
    } catch {
      setTorch({ available: false, on: false });
    }
  };

  const chooseCamera = (id: string) => {
    if (id) localStorage.setItem(CAMERA_KEY, id);
    else localStorage.removeItem(CAMERA_KEY);
    setCameraId(id);
  };

  return (
    <Modal title={title ?? t('Scan with camera')} onClose={onClose}>
      {error ? (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      ) : (
        <div className="camera-view">
          <video ref={videoRef} className="camera-video" muted playsInline aria-label={t('Camera preview')} />
          <div className="camera-frame" aria-hidden />
          {starting && <div className="camera-overlay">{t('Starting camera…')}</div>}
        </div>
      )}
      {!error && (
        <p className="muted small camera-hint">
          {t('Hold the barcode inside the box, about 10–20 cm from the camera.')}
          {continuous && ` ${t('Each item is added once; move it away and back to add another.')}`}
        </p>
      )}
      {status && <div className="camera-status">{status}</div>}
      {!status && lastCode && continuous && <div className="camera-status muted">{t('Last scan: {code}', { code: lastCode })}</div>}
      <div className="actions camera-actions">
        {cameras.length > 1 && (
          <select value={cameraId} onChange={(e) => chooseCamera(e.target.value)} aria-label={t('Camera')}>
            <option value="">{t('Back camera (default)')}</option>
            {cameras.map((c, i) => (
              <option key={c.deviceId} value={c.deviceId}>
                {c.label || t('Camera {n}', { n: i + 1 })}
              </option>
            ))}
          </select>
        )}
        {torch.available && (
          <button type="button" className="btn" onClick={toggleTorch}>
            {torch.on ? t('Light off') : t('Light on')}
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>
          {continuous ? t('Done') : t('Cancel')}
        </button>
      </div>
    </Modal>
  );
}

/** A small button that opens the camera scanner. */
export function CameraButton({ onClick, label, className = 'btn' }: { onClick: () => void; label?: string; className?: string }) {
  const t = useT();
  return (
    <button
      type="button"
      className={className + ' camera-btn'}
      onClick={(e) => {
        e.preventDefault(); // may sit inside a <label>: do not move focus to its input
        onClick();
      }}
      title={t('Scan a barcode with the camera')}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2" />
        <path d="M7 8v8M10 8v8M13 8v8M16 8v8" />
      </svg>
      <span>{label ?? t('Camera')}</span>
    </button>
  );
}
