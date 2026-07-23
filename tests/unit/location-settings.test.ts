import { describe, expect, it } from 'vitest';
import { buildAlwaysOpenSchedule, buildBusinessHoursSchedule } from '../../src/handlers/location-settings.js';

describe('location schedule presets', () => {
  it('buildAlwaysOpenSchedule returns 7 active days', () => {
    const schedule = buildAlwaysOpenSchedule();
    expect(schedule).toHaveLength(7);
    expect(schedule.map((d) => d.day).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(schedule.every((d) => d.active && d.intervals.length === 1)).toBe(true);
  });

  it('buildBusinessHoursSchedule uses the requested window', () => {
    const schedule = buildBusinessHoursSchedule('9:00 AM', '10:00 PM');
    expect(schedule[1]?.intervals[0]).toEqual({ from: '9:00 AM', to: '10:00 PM' });
  });
});
