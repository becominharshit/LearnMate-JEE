import DOMPurify from 'isomorphic-dompurify';

const SAFE_ANIMATE_ATTRS = new Set([
  'stroke',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-opacity',
  'stroke-width',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'opacity',
  'fill',
  'fill-opacity',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'd',
  'transform',
]);

let hooksRegistered = false;

function ensureSvgSanitizerHooks(): void {
  if (hooksRegistered || typeof DOMPurify?.addHook !== 'function') return;
  hooksRegistered = true;

  DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
    const attrName = String(data.attrName || '').toLowerCase();
    const attrVal = String(data.attrValue || '').trim();
    const tagName = String((node as Element)?.tagName || '').toLowerCase();

    // Reject all event-handler attributes regardless of tag
    if (attrName.startsWith('on')) {
      data.keepAttr = false;
      return;
    }

    // Reject dangerous URI schemes anywhere in URL-bearing attributes
    if (
      attrName === 'href' ||
      attrName === 'xlink:href' ||
      attrName === 'src' ||
      attrName === 'action' ||
      attrName === 'formaction' ||
      attrName === 'to' ||
      attrName === 'from' ||
      attrName === 'values'
    ) {
      if (/(?:javascript|vbscript|data\s*:\s*text\/html)/i.test(attrVal)) {
        data.keepAttr = false;
        return;
      }
      if ((attrName === 'href' || attrName === 'xlink:href') && !/^#[a-zA-Z0-9_-]+$/.test(attrVal)) {
        // Only local fragment IDs like href="#arrow" are allowed inside SVGs (e.g., <use>, <mpath>)
        data.keepAttr = false;
        return;
      }
    }

    // Prevent SMIL animations from mutating href or event/script targets
    if ((tagName === 'animate' || tagName === 'animatemotion') && attrName === 'attributename') {
      if (!SAFE_ANIMATE_ATTRS.has(attrVal.toLowerCase())) {
        data.keepAttr = false;
        return;
      }
    }
  });
}

export function escapeXmlText(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHexOrCssColor(raw: string, fallback = '#2563EB'): string {
  const trimmed = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  if (/^[a-zA-Z]{3,20}$/.test(trimmed)) return trimmed;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

/**
 * Sanitizes untrusted or AI-generated SVG markup using DOMPurify (strict SVG profile)
 * before dangerouslySetInnerHTML or download, eliminating regex bypasses.
 */
export function sanitizeSvgMarkup(rawSvg: string): string {
  if (!rawSvg || typeof rawSvg !== 'string') return '';
  ensureSvgSanitizerHooks();

  const stripped = rawSvg
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '');

  const svgMatch = stripped.match(/<svg\b[\s\S]*?<\/svg>/i);
  if (!svgMatch) {
    return '';
  }

  const sanitized = DOMPurify.sanitize(svgMatch[0], {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['animate', 'animateMotion', 'mpath'],
    ADD_ATTR: [
      'attributeName',
      'dur',
      'repeatCount',
      'begin',
      'end',
      'from',
      'to',
      'values',
      'keyTimes',
      'calcMode',
      'path',
      'rotate',
      'markerWidth',
      'markerHeight',
      'refX',
      'refY',
      'orient',
      'marker-end',
      'marker-start',
      'stroke-dasharray',
      'stroke-dashoffset',
      'dominant-baseline',
      'text-anchor',
    ],
    FORBID_TAGS: [
      'script',
      'style',
      'foreignObject',
      'iframe',
      'object',
      'embed',
      'applet',
      'meta',
      'link',
      'base',
      'form',
      'input',
      'textarea',
      'button',
      'a',
      'set',
      'image',
      'feImage',
    ],
    FORBID_ATTR: ['style'],
  });

  const clean = String(sanitized || '').trim();
  if (!/^<svg\b/i.test(clean)) return '';
  return clean;
}
