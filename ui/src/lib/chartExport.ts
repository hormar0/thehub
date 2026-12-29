export async function svgToPngBlob(svgElement: SVGSVGElement, options: { title?: string; subtitle?: string; background?: string; scale?: number } = {}): Promise<Blob> {
  const scale = options.scale ?? 2;
  const clone = svgElement.cloneNode(true) as SVGSVGElement;
  const viewBox = svgElement.viewBox.baseVal;
  const width = viewBox.width || svgElement.clientWidth || 800;
  const height = viewBox.height || svgElement.clientHeight || 400;
  const header = options.title || options.subtitle ? 64 : 0;
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const background = options.background ?? '#FFFFFF';
  const parts: string[] = [];
  if (header) {
    parts.push(`<rect width="${width}" height="${height + header}" fill="${background}"/>`);
    if (options.title) parts.push(`<text x="24" y="38" font-family="Arial, sans-serif" font-size="22" font-weight="bold" fill="#0F1E3A">${esc(options.title)}</text>`);
    if (options.subtitle) parts.push(`<text x="24" y="58" font-family="Arial, sans-serif" font-size="12" fill="#64748B">${esc(options.subtitle)}</text>`);
    parts.push(`<g transform="translate(0,${header})">${new XMLSerializer().serializeToString(clone)}</g>`);
  } else {
    parts.push(`<rect width="${width}" height="${height}" fill="${background}"/>${new XMLSerializer().serializeToString(clone)}`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height + header}">${parts.join('')}</svg>`;
  const image = new Image();
  return new Promise<Blob>((resolve, reject) => {
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = (height + header) * scale;
      const context = canvas.getContext('2d');
      if (!context) {
        reject(new Error('Canvas is not available'));
        return;
      }
      if (background !== 'transparent') {
        context.fillStyle = background;
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG export failed')), 'image/png');
    };
    image.onerror = () => reject(new Error('Chart rendering failed'));
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

function esc(value: unknown) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function saveBlob(blob: Blob, filename: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function copyPngToClipboard(blob: Blob, filename: string): Promise<'clipboard' | 'download'> {
  try {
    if (!navigator.clipboard || !(window as any).ClipboardItem) throw new Error('Clipboard unavailable');
    await navigator.clipboard.write([new (window as any).ClipboardItem({ 'image/png': blob })]);
    return 'clipboard';
  } catch {
    saveBlob(blob, filename);
    return 'download';
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  saveBlob(blob, filename);
}

export const todaySlug = () => new Date().toISOString().slice(0, 10);
