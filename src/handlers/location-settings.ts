export interface DayInterval {
  from: string;
  to: string;
}

export interface DaySchedule {
  day: number;
  active: boolean;
  intervals: DayInterval[];
}

/** dayjs day(): 0 = Sunday … 6 = Saturday */
export function buildAlwaysOpenSchedule(): DaySchedule[] {
  return [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    active: true,
    intervals: [{ from: '12:00 AM', to: '11:59 PM' }],
  }));
}

export function buildBusinessHoursSchedule(
  open = '9:00 AM',
  close = '10:00 PM',
): DaySchedule[] {
  return [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    active: true,
    intervals: [{ from: open, to: close }],
  }));
}

export function resolveLocationId(
  locationId: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const resolved = locationId?.trim() || env.CRAVEUP_LOCATION_ID?.trim();
  if (!resolved) {
    throw new Error(
      'locationId is required (or set CRAVEUP_LOCATION_ID on the MCP server).',
    );
  }
  return resolved;
}
