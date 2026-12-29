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

export function createRoadmapLayout(data: any, yearWidth = 190, left = 150) {
  const settings = data.settings || {};
  const startYear = Number(settings.start_year) || new Date().getFullYear();
  const lengthYears = Math.max(1, Number(settings.length_years) || 5);
  const endYear = startYear + lengthYears - 1;
  const years = Array.from({ length: lengthYears }, (_, index) => startYear + index);
  const rowsByTrack: Record<string, RoadmapRow[]> = {};
  const laneById = new Map<string, number>();
  let maximumLanes = 1;
  (data.tracks || []).forEach((track: any) => {
    const rows = roadmapRows(data, track.id).sort((a, b) => a.start_date.localeCompare(b.start_date));
    rowsByTrack[track.id] = rows;
    const laneEnds: string[] = [];
    rows.forEach(row => {
      let lane = laneEnds.findIndex(end => !end || row.start_date > end);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = row.end_date || row.start_date;
      laneById.set(row.id, lane);
    });
    maximumLanes = Math.max(maximumLanes, laneEnds.length);
  });
  const axisHeight = 36;
  const quarterHeight = 28;
  const trackHeight = Math.max(180, maximumLanes * 72 + 44);
  const width = left + years.length * yearWidth + 40;
  const height = axisHeight + (data.tracks || []).length * trackHeight + quarterHeight;
  const x = (value: string) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return left;
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(5, 7));
    const day = Number(value.slice(8, 10)) || 1;
    const offset = (year - startYear) + (month - 1) / 12 + (day - 1) / 365;
    return Math.max(left, Math.min(left + years.length * yearWidth, left + offset * yearWidth));
  };
  return { startYear, endYear, lengthYears, years, yearWidth, left, axisHeight, quarterHeight, trackHeight, width, height, x, rowsByTrack, laneById };
}

export function orthogonalDependencyPath(sourceX: number, sourceY: number, targetX: number, targetY: number) {
  const middleX = sourceX + (targetX - sourceX) / 2;
  return `M${sourceX},${sourceY} H${middleX} V${targetY} H${targetX}`;
}
