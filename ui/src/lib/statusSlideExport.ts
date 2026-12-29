import { copyPngToClipboard, downloadBlob, todaySlug } from './chartExport';
import { stringArray } from '../utils';

function esc(value: unknown) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function statusReportToSvg(report: any): string {
  const ragColor = report.hub_rag === 'red' ? '#EF4444' : report.hub_rag === 'amber' ? '#F59E0B' : '#10B981';
  const results = stringArray(report.results_achieved_json);
  const preview = stringArray(report.previewed_activities_json);
  const deliverables = report.deliverables || [];
  const raid = report.raid || [];
  const bullets = (items: string[], x: number, y: number) => items.map((item, index) => `<text x="${x}" y="${y + index * 30}" font-family="Inter, Arial, sans-serif" font-size="17" fill="#28374F">${index + 1}. ${esc(item)}</text>`).join('');
  const deliverableRows = deliverables.slice(0, 7).map((item: any, index: number) => `<text x="70" y="${700 + index * 34}" font-size="15" fill="#28374F" font-family="Inter, Arial, sans-serif">${esc(item.id)}  ${esc(item.title).slice(0, 46)}  —  ${esc(item.status)}</text>`).join('');
  const raidRows = raid.slice(0, 6).map((item: any, index: number) => `<text x="1030" y="${700 + index * 34}" font-size="15" fill="#28374F" font-family="Inter, Arial, sans-serif">${esc(item.type)}  ${esc(item.title).slice(0, 40)}  ${esc(item.severity)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <rect width="1920" height="1080" fill="#FFFFFF"/>
  <rect width="1920" height="130" fill="#2563EB"/>
  <text x="60" y="58" font-family="Inter, Arial, sans-serif" font-size="34" font-weight="bold" fill="#FFFFFF">Weekly Status Report · ${esc(report.project_id || '')} ${esc(report.project_name || '')}</text>
  <text x="60" y="98" font-family="Inter, Arial, sans-serif" font-size="20" fill="#DCE9FF">${esc(report.week_label)} (${esc(report.week_start)} → ${esc(report.week_end)}) · Lead: ${esc(report.lead_name || report.lead_username || '')}</text>
  <rect x="1560" y="35" width="300" height="60" rx="30" fill="${ragColor}"/>
  <text x="1710" y="74" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="bold" fill="#FFFFFF">${esc((report.hub_rag || 'green').toUpperCase())}</text>
  <text x="60" y="185" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="bold" fill="#0F1E3A">Overview</text>
  <text x="60" y="225" font-family="Inter, Arial, sans-serif" font-size="18" fill="#28374F">${esc(report.summary || '')}</text>
  <text x="60" y="260" font-family="Inter, Arial, sans-serif" font-size="15" fill="#64748B">${esc(report.hub_rag_reason || '')}</text>
  <text x="60" y="340" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="bold" fill="#0F1E3A">Results Achieved (Current Week)</text>
  ${bullets(results, 60, 380)}
  <text x="1000" y="340" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="bold" fill="#0F1E3A">Previewed Activities (Next Week)</text>
  ${bullets(preview, 1000, 380)}
  <text x="60" y="660" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="bold" fill="#0F1E3A">Deliverables</text>
  ${deliverableRows}
  <text x="1000" y="660" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="bold" fill="#0F1E3A">RAID</text>
  ${raidRows}
</svg>`;
}

export async function copyStatusSlide(report: any, mode: 'clipboard' | 'download' = 'clipboard') {
  const svg = statusReportToSvg(report);
  const image = new Image();
  const blob = await new Promise<Blob>((resolve, reject) => {
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 3840;
      canvas.height = 2160;
      const context = canvas.getContext('2d');
      if (!context) {
        reject(new Error('Canvas is not available'));
        return;
      }
      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('PNG export failed')), 'image/png');
    };
    image.onerror = () => reject(new Error('Slide rendering failed'));
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  const slug = `status-${report.project_id || 'report'}-${report.iso_year}-W${String(report.iso_week).padStart(2, '0')}-${todaySlug()}`;
  if (mode === 'download') {
    await downloadBlob(blob, slug + '.png');
    return 'download';
  }
  return copyPngToClipboard(blob, slug + '.png');
}
