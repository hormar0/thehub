// Zero-dependency chart export: SVG -> 2x PNG via canvas, clipboard write with download fallback.
export async function svgToPngBlob(svgEl: SVGSVGElement, opts: { title?: string; subtitle?: string; background?: string; scale?: number } = {}): Promise<Blob> {
  const scale = opts.scale ?? 2;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const vb = svgEl.viewBox.baseVal;
  const w = vb.width || svgEl.clientWidth || 800;
  const h = vb.height || svgEl.clientHeight || 400;
  const header = (opts.title || opts.subtitle) ? 64 : 0;
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const bg = opts.background ?? '#FFFFFF';
  const parts: string[] = [];
  if (header) {
    parts.push(`<rect width="${w}" height="${h + header}" fill="${bg}"/>`);
    if (opts.title) parts.push(`<text x="24" y="38" font-family="Arial, sans-serif" font-size="22" font-weight="bold" fill="#0F1E3A">${esc(opts.title)}</text>`);
    if (opts.subtitle) parts.push(`<text x="24" y="58" font-family="Arial, sans-serif" font-size="12" fill="#64748B">${esc(opts.subtitle)}</text>`);
    parts.push(`<g transform="translate(0,${header})">${new XMLSerializer().serializeToString(clone)}</g>`);
  } else {
    parts.push(`<rect width="${w}" height="${h}" fill="${bg}"/>${new XMLSerializer().serializeToString(clone)}`);
  }
  const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h + header}">${parts.join('')}</svg>`;
  const img = new Image();
  const blob = await new Promise<Blob>((res, rej) => {
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = w * scale; c.height = (h + header) * scale;
      const ctx = c.getContext('2d')!;
      if (bg !== 'transparent') { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => b ? res(b) : rej(new Error('canvas failed')), 'image/png');
    };
    img.onerror = rej;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
  });
  return blob;
}
function esc(s: string) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

export async function copyPngToClipboard(blob: Blob, filename: string): Promise<'clipboard' | 'download'> {
  try {
    if (navigator.clipboard && (window as any).ClipboardItem) {
      await navigator.clipboard.write([new (window as any).ClipboardItem({ 'image/png': blob })]);
      return 'clipboard';
    }
    throw new Error('no clipboard');
  } catch {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return 'download';
  }
}
export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const todaySlug = () => new Date().toISOString().slice(0, 10);
