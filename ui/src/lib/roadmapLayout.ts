export interface RoadmapRow {
  id: string;
  kind: 'wave' | 'project' | 'milestone' | 'go_live';
  track_id: string;
  title: string;
  project_id?: string;
  start_date: string;
  end_date: string;
  projects: any[];
  callout_items: string[];
  calculated_rag?: string;
  milestone_type?: string;
  raw: any;
}

export function roadmapRows(data: any, trackId: string): RoadmapRow[] {
  const items = (data.items || []).filter((item: any) => item.track_id === trackId).map((item: any): RoadmapRow => ({
    id: item.id,
    kind: item.item_type,
    track_id: item.track_id,
    title: item.title,
    project_id: item.project_id,
    start_date: item.start_date,
    end_date: item.end_date,
    projects: item.projects || (item.project ? [item.project] : []),
    callout_items: [],
    raw: item,
  }));
  const itemIds = new Set(items.map((item: RoadmapRow) => item.id));
  const bars = (data.bars || []).filter((bar: any) => bar.track_id === trackId && !itemIds.has(bar.id)).map((bar: any): RoadmapRow => ({
    id: bar.id,
    kind: bar.kind === 'wave' ? 'wave' : 'project',
    track_id: bar.track_id,
    title: bar.title,
    project_id: bar.project_id,
    start_date: bar.start_date,
    end_date: bar.end_date,
    projects: bar.projects || [],
    callout_items: bar.callout_items || [],
    calculated_rag: bar.calculated_rag,
    milestone_type: bar.milestone_type,
    raw: bar,
  }));
  return [...items, ...bars];
}

function roadmapRowHeight(row: RoadmapRow) {
  if (row.kind === 'wave') return 54 + 30 * Math.max(1, row.projects.length) + 16 * Math.min(3, row.callout_items.length);
  if (row.kind === 'milestone' || row.kind === 'go_live') return 52;
  return 44;
}

export function createRoadmapLayout(data: any, yearWidth = 190, left = 150) {
  const settings = data.settings || {};
  const startYear = Number(settings.start_year) || new Date().getFullYear();
  const lengthYears = Math.max(1, Number(settings.length_years) || 5);
  const endYear = startYear + lengthYears - 1;
  const years = Array.from({ length: lengthYears }, (_, index) => startYear + index);
  const axisHeight = 36;
  const quarterHeight = 28;
  const rowsByTrack: Record<string, RoadmapRow[]> = {};
  const laneById = new Map<string, number>();
  const rowTopById = new Map<string, number>();
  const rowHeightById = new Map<string, number>();
  const trackTops: Record<string, number> = {};
  const trackHeights: Record<string, number> = {};
  const trackLaneCounts: Record<string, number> = {};
  let nextTop = axisHeight;

  (data.tracks || []).forEach((track: any) => {
    const rows = roadmapRows(data, track.id).sort((a, b) => a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date) || a.id.localeCompare(b.id));
    rowsByTrack[track.id] = rows;
    const serverTrack = data.track_layout?.[track.id];
    const hasServerMetrics = serverTrack && rows.every(row => Number.isFinite(row.raw?.lane_row) && Number.isFinite(row.raw?.row_top) && Number.isFinite(row.raw?.row_height));
    let trackHeight = 84;
    let laneCount = 0;

    if (hasServerMetrics) {
      rows.forEach(row => {
        laneById.set(row.id, Number(row.raw.lane_row));
        rowTopById.set(row.id, Number(row.raw.row_top));
        rowHeightById.set(row.id, Number(row.raw.row_height));
      });
      trackTops[track.id] = Number(serverTrack.top);
      trackHeight = Math.max(84, Number(serverTrack.height));
      laneCount = Number(serverTrack.lane_count) || 0;
    } else {
      const lanes: Array<{ end: string; height: number; rows: RoadmapRow[] }> = [];
      rows.forEach(row => {
        const start = row.start_date || '0000-01-01';
        const end = row.end_date || start;
        const height = roadmapRowHeight(row);
        let laneIndex = lanes.findIndex(lane => !lane.end || start > lane.end);
        if (laneIndex < 0) {
          laneIndex = lanes.length;
          lanes.push({ end: '', height: 0, rows: [] });
        }
        const lane = lanes[laneIndex];
        lane.end = lane.end > end ? lane.end : end;
        lane.height = Math.max(lane.height, height);
        lane.rows.push(row);
        laneById.set(row.id, laneIndex);
        rowHeightById.set(row.id, height);
      });
      let cursor = 12;
      lanes.forEach(lane => {
        lane.rows.forEach(row => rowTopById.set(row.id, cursor));
        cursor += lane.height + 12;
      });
      trackHeight = Math.max(84, cursor + 4);
      trackTops[track.id] = nextTop;
      laneCount = lanes.length;
    }

    trackHeights[track.id] = trackHeight;
    trackLaneCounts[track.id] = laneCount;
    nextTop += trackHeight;
  });

  const width = left + years.length * yearWidth + 40;
  const height = data.layout_height != null && Number.isFinite(Number(data.layout_height)) ? Number(data.layout_height) : nextTop + quarterHeight;
  const x = (value: string) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return left;
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(5, 7));
    const day = Number(value.slice(8, 10)) || 1;
    const offset = (year - startYear) + (month - 1) / 12 + (day - 1) / 365;
    return Math.max(left, Math.min(left + years.length * yearWidth, left + offset * yearWidth));
  };
  return {
    startYear, endYear, lengthYears, years, yearWidth, left, axisHeight, quarterHeight,
    trackHeight: Math.max(84, ...Object.values(trackHeights)), trackTops, trackHeights, trackLaneCounts,
    rowTopById, rowHeightById, width, height, x, rowsByTrack, laneById,
  };
}

export function orthogonalDependencyPath(sourceX: number, sourceY: number, targetX: number, targetY: number) {
  const middleX = sourceX + (targetX - sourceX) / 2;
  return `M${sourceX},${sourceY} H${middleX} V${targetY} H${targetX}`;
}
