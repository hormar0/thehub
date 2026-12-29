export type ContractBudget = {
  inclusiveDays: number;
  weeks: number;
  workingHours: number;
  totalBudget: number;
};

const DAY_MS = 86400000;

function isoTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) return null;
  return timestamp;
}

export function calculateContractBudget(startDate: string, endDate: string, hourlyRate: number, weeklyHours = 40): ContractBudget | null {
  const start = isoTime(startDate);
  const end = isoTime(endDate);
  if (start === null || end === null || end < start || !Number.isFinite(hourlyRate) || hourlyRate < 0 || !Number.isFinite(weeklyHours) || weeklyHours <= 0) return null;
  const inclusiveDays = Math.round((end - start) / DAY_MS) + 1;
  const weeks = inclusiveDays / 7;
  const workingHours = weeks * weeklyHours;
  const totalBudget = Math.round((hourlyRate * workingHours + Number.EPSILON) * 100) / 100;
  return { inclusiveDays, weeks, workingHours, totalBudget };
}
