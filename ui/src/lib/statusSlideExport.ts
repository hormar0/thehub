import { svgToPngBlob, copyPngToClipboard, downloadBlob, todaySlug } from './chartExport';

function esc(s: string) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// Render a weekly status report as a crisp 1920x1080 (16:9) slide SVG -> PNG
export function statusReportToSvg(r: any): string {
  const ragColor = r.hub_rag === 'red' ? '#EF4444' : r.hub_rag === 'amber' ? '#F59E0B' : '#10B981';
  const results: string[] = JSON.parse(r.results_achieved_json || '[]');
  const preview: string[] = JSON.parse(r.previewed_activities_json || '[]');
  const dels = r.deliverables || [];
  const raid = r.raid || [];
  const bullets = (arr: string[], x: number, y: number) => arr.map((b, i) => `<text x="${x}" y="${y + i * 30}" font-family="Inter, Arial, sans-serif" font-size="17" fill="#28374F">${i + 1}. ${esc(b)}</text>`).join('');
  const delRows = dels.slice(0, 7).map((d: any, i: number) => `<text x="70" y="${700 + i * 34}" font-size="15" fill="#28374F" font-family="Inter, Arial, sans-serif">${esc(d.id)}  ${esc(d.title).slice(0, 46)}  —  ${esc(d.status)}</text>`).join('');
  const raidRows = raid.slice(0, 6).map((x: any, i: number) => `<text x="1030" y="${700 + i * 34}" font-size="15" fill="#28374F" font-family="Inter, Arial, sans-serif">${esc(x.type)}  ${esc(x.title).slice(0, 40)}  ${esc(x.severity)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <rect width="1920" height="1080" fill="#FFFFFF"/>
  <rect width="1920" height="130" fill="#2563EB"/>
  <text x="60" y="58" font-family="Inter, Arial, sans-serif" font-size="34" font-weight="bold" fill="#FFFFFF">Weekly Status Report · ${esc(r.project_id || '')} ${esc(r.project_name || '')}</text>
  <text x="60" y="98" font-family="Inter, Arial, sans-serif" font-size="20" fill="#DCE9FF">${esc(r.week_label)} (${esc(r.week_start)} → ${esc(r.week_end)}) · Lead: ${esc(r.lead_name || r.lead_username || '')}</text>
  <rect x="1560" y="35" width="300" height="60" rx="30" fill="${ragColor}"/>
  <text x="1710" y="74" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="bold" fill="#FFFFFF">${esc((r.hub_rag || 'green').toUpperCase())}</text>
  <text x="60" y="185" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="bold" fill="#0F1E3A">Overview</text>
  <text x="60" y="225" font-family="Inter, Arial, sans-serif" font-size="18" fill="#28374F">${esc(r.summary || '')}</text>
  <text x="60" y="260" font-family="Inter, Arial, sans-serif" font-size="15" fill="#64748B">${esc(r.hub_rag_reason || '')}</text>
  <text x="60" y="340" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="bold" fill="#0F1E3A">Results Achieved (Current Week)</text>
  ${bullets(results, 60, 380)}
  <text x="1000" y="340" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="bold" fill="#0F1E3A">Previewed Activities (Next Week)</text>
  ${bullets(preview, 1000, 380)}
  <text x="60" y="660" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="bold" fill="#0F1E3A">Deliverables</text>
  ${delRows}
  <text x="1000" y="660" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="bold" fill="#0F1E3A">RAID</text>
  ${raidRows}
</svg>`;
}

export async function copyStatusSlide(r: any, mode: 'clipboard' | 'download' = 'clipboard') {
  const svgStr = statusReportToSvg(r);
  const img = new Image();
  const blob = await new Promise<Blob>((res, rej) => {
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 1920 * 2; c.height = 1080 * 2;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => b ? res(b) : rej(new Error('fail')), 'image/png');
    };
    img.onerror = rej;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
  });
  const slug = `status-${r.project_id || 'report'}-${r.iso_year}-W${String(r.iso_week).padStart(2, '0')}-${todaySlug()}`;
  if (mode === 'download') { downloadBlob(blob, slug + '.png'); return 'download'; }
  return copyPngToClipboard(blob, slug + '.png');
}
export { svgToPngBlob };
