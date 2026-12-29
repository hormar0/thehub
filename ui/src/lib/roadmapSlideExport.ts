import { copyPngToClipboard, downloadBlob, todaySlug } from './chartExport';
import { createRoadmapLayout, orthogonalDependencyPath } from './roadmapLayout';

function esc(value: unknown) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function exportLayout(data: any) {
  const length = Math.max(1, Number(data.settings?.length_years) || 5);
  const layout = createRoadmapLayout(data, (1920 - 160 - 40) / length, 160);
  const offset = 40;
  return { layout, offset, width: 1920, height: layout.height + offset + 20 };
}

export function roadmapExportSize(data: any) {
  const { width, height } = exportLayout(data);
  return { width, height };
}

export function roadmapToSvg(data: any): string {
  const { layout, offset, width, height } = exportLayout(data);
  const rows = Object.values(layout.rowsByTrack).flat();
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#FFFFFF"/><defs><marker id="export-arrow" markerWidth="8" markerHeight="8" refX="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#2563EB"/></marker><marker id="export-arrow-violation" markerWidth="8" markerHeight="8" refX="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#E85D3F"/></marker></defs>`;
  svg += `<rect x="0" y="${offset}" width="${width}" height="${layout.axisHeight}" fill="#0B2249"/>`;
  layout.years.forEach((year, index) => {
    const x = layout.left + index * layout.yearWidth;
    svg += `<rect x="${x}" y="${offset}" width="${layout.yearWidth}" height="${layout.axisHeight}" fill="#0B2249" stroke="#FFFFFF" stroke-opacity="0.2"/><text x="${x + layout.yearWidth / 2}" y="${offset + 24}" text-anchor="middle" font-size="18" font-weight="bold" fill="#FFFFFF" font-family="Inter,Arial">${year}</text>`;
  });
  (data.tracks || []).forEach((track: any, trackIndex: number) => {
    const trackHeight = layout.trackHeights[track.id] ?? layout.trackHeight;
    const y = offset + (layout.trackTops[track.id] ?? layout.axisHeight + trackIndex * layout.trackHeight);
    svg += `<rect x="0" y="${y}" width="${layout.left}" height="${trackHeight}" fill="${track.color}"/><text x="${layout.left / 2}" y="${y + trackHeight / 2}" text-anchor="middle" font-size="16" font-weight="bold" fill="#FFFFFF" font-family="Inter,Arial">${esc(track.name)}</text><line x1="0" y1="${y + trackHeight}" x2="${width}" y2="${y + trackHeight}" stroke="#E2E8F0"/>`;
    (layout.rowsByTrack[track.id] || []).forEach(row => {
      const x = layout.x(row.start_date);
      const rowY = y + (layout.rowTopById.get(row.id) ?? 12);
      const rowHeight = layout.rowHeightById.get(row.id) ?? 44;
      const rowWidth = Math.max(80, layout.x(row.end_date) - x);
      if (row.kind === 'wave') {
        const waveWidth = Math.max(190, rowWidth);
        svg += `<rect x="${x}" y="${rowY}" width="${waveWidth}" height="${rowHeight - 8}" rx="10" fill="#EFF6FF" stroke="#2563EB" stroke-dasharray="5 3"/><rect x="${x + 4}" y="${rowY + 4}" width="${waveWidth - 8}" height="20" rx="5" fill="#0B2249"/><text x="${x + 10}" y="${rowY + 18}" font-size="11" font-weight="bold" fill="#FFFFFF" font-family="Inter,Arial">${esc(row.title)} (${row.projects.length})</text>`;
        row.projects.forEach((project, index) => {
          const scope = (project.entity_scopes || []).map((entity: any) => entity.name).filter(Boolean).join(', ') || project.entity_name || 'No entity scope';
          svg += `<text x="${x + 8}" y="${rowY + 36 + index * 24}" font-size="9" fill="#28374F" font-family="Inter,Arial">${esc(project.id)} · ${esc(project.name)} · ${esc(scope)}</text>`;
        });
      } else if (row.kind === 'milestone' || row.kind === 'go_live') {
        const color = row.kind === 'go_live' ? '#E85D3F' : '#0B2249';
        svg += `<path d="M${x},${rowY - 7} L${x + 7},${rowY} L${x},${rowY + 7} L${x - 7},${rowY} Z" fill="${color}"/><text x="${x + 12}" y="${rowY + 4}" font-size="11" font-weight="bold" fill="#475569" font-family="Inter,Arial">${esc(row.title)}</text>`;
      } else {
        svg += `<rect x="${x}" y="${rowY}" width="${rowWidth}" height="30" rx="15" fill="${track.color}"/><circle cx="${x + 14}" cy="${rowY + 15}" r="4" fill="#FFFFFF"/><text x="${x + 24}" y="${rowY + 20}" font-size="12" font-weight="bold" fill="#FFFFFF" font-family="Inter,Arial">${esc(row.title)}</text>`;
      }
    });
  });
  (data.dependencies || []).forEach((dependency: any) => {
    const source = rows.find(row => row.id === dependency.source_item_id);
    const target = rows.find(row => row.id === dependency.target_item_id);
    if (!source || !target) return;
    const sourceTrack = (data.tracks || []).findIndex((track: any) => track.id === source.track_id);
    const targetTrack = (data.tracks || []).findIndex((track: any) => track.id === target.track_id);
    if (sourceTrack < 0 || targetTrack < 0) return;
    const sourceY = offset + (layout.trackTops[source.track_id] ?? layout.axisHeight + sourceTrack * layout.trackHeight) + (layout.rowTopById.get(source.id) ?? 12) + (layout.rowHeightById.get(source.id) ?? 44) / 2;
    const targetY = offset + (layout.trackTops[target.track_id] ?? layout.axisHeight + targetTrack * layout.trackHeight) + (layout.rowTopById.get(target.id) ?? 12) + (layout.rowHeightById.get(target.id) ?? 44) / 2;
    const violation = Boolean(dependency.is_violation);
    svg += `<path d="${orthogonalDependencyPath(layout.x(source.end_date), sourceY, layout.x(target.start_date), targetY)}" fill="none" stroke="${violation ? '#E85D3F' : '#2563EB'}" stroke-width="2" ${violation ? 'stroke-dasharray="6 4"' : ''} marker-end="url(#${violation ? 'export-arrow-violation' : 'export-arrow'})"/>`;
  });
  const quarterY = offset + layout.height - layout.quarterHeight;
  layout.years.forEach(year => {
    [1, 2, 3, 4].forEach(quarter => {
      const index = layout.years.indexOf(year) * 4 + quarter - 1;
      const x = layout.left + index * (layout.yearWidth / 4);
      svg += `<rect x="${x}" y="${quarterY}" width="${layout.yearWidth / 4}" height="${layout.quarterHeight}" fill="#F8FAFC" stroke="#E2E8F0"/><text x="${x + layout.yearWidth / 8}" y="${quarterY + 19}" text-anchor="middle" font-size="11" font-weight="bold" fill="#64748B" font-family="Inter,Arial">Q${quarter}</text>`;
    });
  });
  return svg + '</svg>';
}

export async function copyRoadmapSlide(data: any, mode: 'clipboard' | 'download' = 'clipboard') {
  const svg = roadmapToSvg(data);
  const size = roadmapExportSize(data);
  const image = new Image();
  const blob = await new Promise<Blob>((resolve, reject) => {
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = size.width * 2;
      canvas.height = size.height * 2;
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
    image.onerror = () => reject(new Error('Roadmap rendering failed'));
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  const slug = `roadmap-${data.program_id}-${layoutYear(data.settings?.start_year)}-${todaySlug()}`;
  if (mode === 'download') {
    await downloadBlob(blob, slug + '.png');
    return 'download';
  }
  return copyPngToClipboard(blob, slug + '.png');
}

function layoutYear(value: unknown) {
  return Number(value) || new Date().getFullYear();
}
