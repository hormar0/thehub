export type Holiday = {
  holiday_date: string;
  name: string;
  day_type: 'full' | 'half';
  is_de_facto?: number;
  active?: number;
  country_code?: string;
};

export type ContractMonth = {
  month: string;
  periodStart: string;
  periodEnd: string;
  weekdays: number;
  holidayCount: number;
  holidayDays: number;
  holidays: Holiday[];
  workdays: number;
  defaultHours: number;
  overrideHours: number | null;
  hours: number;
};

export type ContractBudget = {
  inclusiveDays: number;
  weeks: number;
  workingHours: number;
  totalBudget: number;
  countryCode: string;
  months: ContractMonth[];
  monthlyOverrides: Record<string, number>;
};

const DAY_MS = 86400000;

function isoTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) return null;
  return timestamp;
}

function isoDay(timestamp: number) {
  return new Date(timestamp).toISOString().slice(0, 10);
}

export function calculateContractBudget(startDate: string, endDate: string, hourlyRate: number, weeklyHours = 40, countryCode = '', holidays: Holiday[] = [], monthlyOverrides: Record<string, number> = {}): ContractBudget | null {
  const start = isoTime(startDate);
  const end = isoTime(endDate);
  if (start === null || end === null || end < start || !Number.isFinite(hourlyRate) || hourlyRate < 0 || !Number.isFinite(weeklyHours) || weeklyHours <= 0) return null;
  const overrides: Record<string, number> = {};
  for (const [month, value] of Object.entries(monthlyOverrides || {})) {
    if (!/^\d{4}-\d{2}$/.test(month) || value === null || value === undefined || (value as unknown) === '' || !Number.isFinite(Number(value)) || Number(value) < 0) return null;
    overrides[month] = Number(value);
  }
  const country = countryCode.trim().toUpperCase();
  const holidayMap = new Map<string, Holiday[]>();
  for (const holiday of holidays) {
    if (holiday.active === 0 || (holiday.country_code && holiday.country_code.toUpperCase() !== country)) continue;
    const entries = holidayMap.get(holiday.holiday_date) || [];
    entries.push(holiday);
    holidayMap.set(holiday.holiday_date, entries);
  }
  const months: ContractMonth[] = [];
  const startDay = new Date(start);
  let cursor = Date.UTC(startDay.getUTCFullYear(), startDay.getUTCMonth(), 1);
  while (cursor <= end) {
    const current = new Date(cursor);
    const next = Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1);
    const periodStart = Math.max(start, cursor);
    const periodEnd = Math.min(end, next - DAY_MS);
    const month = isoDay(cursor).slice(0, 7);
    let weekdays = 0;
    let holidayDays = 0;
    const monthHolidays: Holiday[] = [];
    for (let day = periodStart; day <= periodEnd; day += DAY_MS) {
      const weekday = new Date(day).getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      weekdays += 1;
      const dayHolidays = holidayMap.get(isoDay(day)) || [];
      if (dayHolidays.length) {
        holidayDays += Math.min(1, dayHolidays.reduce((sum, holiday) => sum + (holiday.day_type === 'half' ? 0.5 : 1), 0));
        monthHolidays.push(...dayHolidays);
      }
    }
    const workdays = Math.max(0, weekdays - holidayDays);
    const defaultHours = workdays * weeklyHours / 5;
    const overrideHours = overrides[month] ?? null;
    months.push({
      month,
      periodStart: isoDay(periodStart),
      periodEnd: isoDay(periodEnd),
      weekdays,
      holidayCount: monthHolidays.length,
      holidayDays,
      holidays: monthHolidays,
      workdays,
      defaultHours,
      overrideHours,
      hours: overrideHours ?? defaultHours,
    });
    cursor = next;
  }
  const inclusiveDays = Math.round((end - start) / DAY_MS) + 1;
  const workingHours = months.reduce((sum, month) => sum + month.hours, 0);
  const totalBudget = Math.round((hourlyRate * workingHours + Number.EPSILON) * 100) / 100;
  return { inclusiveDays, weeks: inclusiveDays / 7, workingHours, totalBudget, countryCode: country, months, monthlyOverrides: overrides };
}
