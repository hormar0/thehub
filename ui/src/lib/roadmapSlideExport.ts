import { copyPngToClipboard, downloadBlob, todaySlug } from './chartExport';
function esc(s: any) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
export function roadmapToSvg(d: any): string {
  const W = 1920, H = 1080, left = 160, top = 90, trackH = 170, yearW = (W - left - 40) / 5;
  const years = [2025, 2026, 2027, 2028, 2029];
  const x = (date: string) => {
    if (!date) return left;
    const y = +date.slice(0, 4), m = +date.slice(5, 7);
    return left + ((y - 2025) + (m - 1) / 12) * yearW;
  };
  const ragDot = (r: string) => r === 'red' ? '#EF4444' : r === 'amber' ? '#F59E0B' : '#10B981';
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>`;
  years.forEach((y, i) => { s += `<rect x="${left + i * yearW}" y="40" width="${yearW}" height="40" fill="#0B2249"/><text x="${left + i * yearW + yearW / 2}" y="67" text-anchor="middle" font-size="20" font-weight="bold" fill="#fff" font-family="Inter,Arial">${y}</text>`; });
  (d.releases || []).forEach((r: any) => { const rx = x(r.release_date); s += `<line x1="${rx}" y1="80" x2="${rx}" y2="${H - 60}" stroke="#94a3b8" stroke-dasharray="5 5"/><text x="${rx}" y="36" text-anchor="middle" font-size="13" font-weight="bold" fill="#475569" font-family="Inter,Arial">${esc(r.code)}</text>`; });
  const todayX = x(new Date().toISOString().slice(0, 10));
  s += `<line x1="${todayX}" y1="80" x2="${todayX}" y2="${H - 60}" stroke="#F43F5E" stroke-width="2.5" stroke-dasharray="2 4"/><text x="${todayX}" y="${H - 40}" text-anchor="middle" font-size="13" font-weight="bold" fill="#F43F5E" font-family="Inter,Arial">Today</text>`;
  (d.tracks || []).forEach((t: any, ti: number) => {
    const y = top + ti * trackH;
    s += `<rect x="0" y="${y}" width="${left}" height="${trackH - 10}" fill="${t.color}"/><text x="${left / 2}" y="${y + trackH / 2}" text-anchor="middle" font-size="17" font-weight="bold" fill="#fff" font-family="Inter,Arial">${esc(t.name)}</text>`;
    (d.bars || []).filter((b: any) => b.track_id === t.id).forEach((b: any) => {
      const by = y + 24 + (b.lane_row || 0) * 42;
      const bx = x(b.start_date), bw = Math.max(x(b.end_date) - bx, 60);
      s += `<rect x="${bx}" y="${by}" width="${bw}" height="30" rx="15" fill="${t.color}"/>`;
      s += `<circle cx="${bx + 14}" cy="${by + 15}" r="5" fill="${ragDot(b.calculated_rag)}"/>`;
      s += `<text x="${bx + 26}" y="${by + 20}" font-size="13" font-weight="bold" fill="#fff" font-family="Inter,Arial">${esc(b.title)}${b.kind === 'wave' ? ` (${b.projects.length})` : ''}</text>`;
      const dcol = b.milestone_type === 'template_complete' ? '#0B2249' : '#E85D3F';
      s += `<rect x="${bx + bw - 8}" y="${by + 8}" width="14" height="14" fill="${dcol}" transform="rotate(45 ${bx + bw - 1} ${by + 15})"/>`;
      (b.callout_items || []).slice(0, 5).forEach((c: string, ci: number) => { s += `<text x="${bx + 6}" y="${by + 48 + ci * 16}" font-size="11" fill="#475569" font-family="Inter,Arial">• ${esc(c)}</text>`; });
    });
  });
  s += `</svg>`;
  return s;
}
export async function copyRoadmapSlide(d: any, mode: 'clipboard' | 'download' = 'clipboard') {
  const img = new Image();
  const blob = await new Promise<Blob>((res, rej) => {
    img.onload = () => { const c = document.createElement('canvas'); c.width = 3840; c.height = 2160; const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height); c.toBlob(b => b ? res(b) : rej(new Error('x')), 'image/png'); };
    img.onerror = rej;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(roadmapToSvg(d));
  });
  const slug = `roadmap-${d.program_id}-${todaySlug()}`;
  if (mode === 'download') { downloadBlob(blob, slug + '.png'); return 'download'; }
  return copyPngToClipboard(blob, slug + '.png');
}
