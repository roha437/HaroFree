import type { MaskDetection, PrivacyOptions } from '../types/harofree';

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_REGEX = /(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?)\d{3,5}[\s.-]?\d{3,5}(?!\w)/g;

function isLikelyPhone(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  // Avoid masking plain currency amounts or short years/numbers
  if (digits.length < 8 || digits.length > 15) return false;
  if (/^\d{4}$/.test(raw.trim())) return false;
  return true;
}

export function detectSensitiveInfo(text: string, customNames: string[] = []): MaskDetection[] {
  const detections: MaskDetection[] = [];
  const used = new Set<string>();

  const pushUnique = (det: MaskDetection) => {
    const key = `${det.start}:${det.end}`;
    if (!used.has(key)) {
      used.add(key);
      detections.push(det);
    }
  };

  for (const m of text.matchAll(EMAIL_REGEX)) {
    const start = m.index ?? -1;
    if (start >= 0) {
      pushUnique({
        id: `email-${start}`,
        type: 'email',
        value: m[0],
        start,
        end: start + m[0].length,
      });
    }
  }

  for (const m of text.matchAll(PHONE_REGEX)) {
    const start = m.index ?? -1;
    if (start >= 0 && isLikelyPhone(m[0])) {
      pushUnique({
        id: `phone-${start}`,
        type: 'phone',
        value: m[0],
        start,
        end: start + m[0].length,
      });
    }
  }

  for (const rawName of customNames) {
    const name = rawName.trim();
    if (name.length < 2) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'gi');
    for (const m of text.matchAll(re)) {
      const start = m.index ?? -1;
      if (start >= 0) {
        pushUnique({
          id: `name-${start}`,
          type: 'name',
          value: m[0],
          start,
          end: start + m[0].length,
        });
      }
    }
  }

  return detections.sort((a, b) => a.start - b.start);
}

/**
 * Produces a redacted copy of text while keeping the caller's original string untouched.
 */
export function applyRedaction(text: string, options: PrivacyOptions): { redacted: string; count: number; detections: MaskDetection[] } {
  const allDetections = detectSensitiveInfo(text, options.maskNames ? options.customNames : []);
  const active = allDetections.filter((d) => {
    if (d.type === 'email') return options.maskEmails;
    if (d.type === 'phone') return options.maskPhones;
    if (d.type === 'name') return options.maskNames;
    return false;
  });

  if (active.length === 0) {
    return { redacted: text, count: 0, detections: allDetections };
  }

  // Filter non-overlapping spans sorted ascending
  const nonOverlapping: MaskDetection[] = [];
  let cursor = -1;
  for (const d of active) {
    if (d.start >= cursor) {
      nonOverlapping.push(d);
      cursor = d.end;
    }
  }

  let out = '';
  let lastIdx = 0;
  for (const d of nonOverlapping) {
    out += text.slice(lastIdx, d.start);
    if (d.type === 'email') out += '[REDACTED_EMAIL]';
    else if (d.type === 'phone') out += '[REDACTED_PHONE]';
    else out += '[REDACTED_NAME]';
    lastIdx = d.end;
  }
  out += text.slice(lastIdx);

  return { redacted: out, count: nonOverlapping.length, detections: allDetections };
}
