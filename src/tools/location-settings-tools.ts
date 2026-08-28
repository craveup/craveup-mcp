import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CraveAdminClient } from '../clients/admin-client.js';
import {
  buildAlwaysOpenSchedule,
  buildBusinessHoursSchedule,
  resolveLocationId,
  type DaySchedule,
} from '../handlers/location-settings.js';
import { encodeApiPathSegment } from '../helpers/api-path.js';
import type { CraveMcpConfig } from '../helpers/config.js';
import { resolveAccessToken } from '../helpers/session.js';

type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

const ok = (payload: unknown): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
});

const fail = (error: unknown): ToolResult => ({
  isError: true,
  content: [
    {
      type: 'text',
      text: error instanceof Error ? error.message : String(error),
    },
  ],
});

const run = async (environment: CraveMcpConfig['environment'], fn: () => Promise<unknown>): Promise<ToolResult> => {
  try {
    const payload = await fn();
    return ok(
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? { environment, ...payload }
        : { environment, data: payload },
    );
  } catch (error) {
    return fail(error);
  }
};

const timeSchema = z.string().regex(/^(1[0-2]|0?[1-9]):[0-5][0-9] (AM|PM)$/);

const dayScheduleSchema = z.object({
  day: z.number().min(0).max(6),
  active: z.boolean(),
  intervals: z.array(
    z.object({
      from: timeSchema,
      to: timeSchema,
    }),
  ),
});

const hoursPresetSchema = z.enum(['always_open', 'business_9am_10pm', 'custom']);

async function adminClient(config: CraveMcpConfig): Promise<CraveAdminClient> {
  const token = await resolveAccessToken();
  return new CraveAdminClient(config.adminBaseUrl, token);
}

function resolveSchedule(preset: z.infer<typeof hoursPresetSchema>, schedule?: DaySchedule[]): DaySchedule[] {
  if (preset === 'custom') {
    if (!schedule || schedule.length !== 7) {
      throw new Error('preset "custom" requires a 7-day schedule array.');
    }
    return schedule;
  }
  if (preset === 'business_9am_10pm') {
    return buildBusinessHoursSchedule();
  }
  return buildAlwaysOpenSchedule();
}

interface LocationSettings {
  id?: string;
  restaurantDisplayName?: string;
  timezone?: string;
  schedule?: DaySchedule[];
  scheduleSource?: 'organization' | 'location' | 'unconfirmed';
  isScheduledOrdersAllowed?: boolean;
  taxRate?: string;
  taxRateInclusive?: boolean;
  pickup?: {
    enabled?: boolean;
    schedule?: DaySchedule[];
    feeFix?: string;
    feeRate?: string;
  };
}

async function fetchLocationSettings(admin: CraveAdminClient, locationId: string): Promise<LocationSettings> {
  return admin.request<LocationSettings>(
    `/api/v1/locations/${encodeApiPathSegment(locationId)}/settings`,
  );
}

export function registerLocationSettingsTools(server: McpServer, config: CraveMcpConfig): void {
  server.registerTool(
    'get_location_settings',
    {
      title: 'Read location store settings',
      description:
        'Fetch store hours, scheduled-order flag, tax settings, and takeout config for a location. ' +
        'Requires craveup login (Clerk session).',
      inputSchema: {
        locationId: z.string().optional().describe('Omit to use CRAVEUP_LOCATION_ID'),
      },
    },
    async ({ locationId }) =>
      run(config.environment, async () => {
        const id = resolveLocationId(locationId);
        const admin = await adminClient(config);
        const location = await fetchLocationSettings(admin, id);
        return {
          locationId: id,
          name: location.restaurantDisplayName,
          timezone: location.timezone,
          isScheduledOrdersAllowed: location.isScheduledOrdersAllowed ?? false,
          taxRate: location.taxRate ?? '0.00',
          taxRateInclusive: location.taxRateInclusive ?? false,
          schedule: location.schedule,
          scheduleSource: location.scheduleSource ?? 'unconfirmed',
          takeoutEnabled: location.pickup?.enabled ?? false,
        };
      }),
  );

  server.registerTool(
    'update_store_hours',
    {
      title: 'Update location store hours',
      description:
        'Set when a location accepts orders. Use preset always_open for dev/demo, or pass a custom ' +
        '7-day schedule. Requires craveup login.',
      inputSchema: {
        locationId: z.string().optional(),
        preset: hoursPresetSchema
          .default('always_open')
          .describe('always_open = 24/7; business_9am_10pm; custom = provide schedule'),
        schedule: z.array(dayScheduleSchema).length(7).optional(),
        scope: z
          .enum(['organization', 'location'])
          .default('location')
          .describe('organization updates the shared default; location creates or updates this location override'),
      },
    },
    async ({ locationId, preset, schedule, scope }) =>
      run(config.environment, async () => {
        const id = resolveLocationId(locationId);
        const admin = await adminClient(config);
        const resolvedSchedule = resolveSchedule(preset, schedule);
        await admin.request(`/api/v1/locations/${encodeApiPathSegment(id)}/store-hours`, {
          method: 'PATCH',
          body: { schedule: resolvedSchedule, scope },
        });
        return {
          locationId: id,
          preset,
          scope,
          message: 'Store hours updated successfully',
          schedule: resolvedSchedule,
        };
      }),
  );

  server.registerTool(
    'set_scheduled_orders_enabled',
    {
      title: 'Enable or disable scheduled orders',
      description:
        'Toggle order-ahead when the restaurant is closed. Preserves existing tax settings unless ' +
        'overridden. Requires craveup login.',
      inputSchema: {
        locationId: z.string().optional(),
        enabled: z.boolean().default(true),
        taxRate: z
          .string()
          .regex(/^\d+(\.\d{1,2})?$/)
          .optional()
          .describe('Omit to keep the location tax rate'),
        taxRateInclusive: z.boolean().optional(),
      },
    },
    async ({ locationId, enabled, taxRate, taxRateInclusive }) =>
      run(config.environment, async () => {
        const id = resolveLocationId(locationId);
        const admin = await adminClient(config);
        const current = await fetchLocationSettings(admin, id);
        await admin.request(`/api/v1/locations/${encodeApiPathSegment(id)}/tax-settings-and-other`, {
          method: 'PATCH',
          body: {
            taxRate: taxRate ?? current.taxRate ?? '0.00',
            taxRateInclusive: taxRateInclusive ?? current.taxRateInclusive ?? false,
            isOrderOrderAheadAllowed: enabled,
          },
        });
        return {
          locationId: id,
          isScheduledOrdersAllowed: enabled,
          message: enabled ? 'Scheduled orders enabled' : 'Scheduled orders disabled',
        };
      }),
  );

  server.registerTool(
    'set_takeout_enabled',
    {
      title: 'Enable or disable takeout pickup',
      description:
        'Turn takeout on/off for a location. Copies the location main schedule when enabling. ' +
        'Requires craveup login.',
      inputSchema: {
        locationId: z.string().optional(),
        enabled: z.boolean().default(true),
      },
    },
    async ({ locationId, enabled }) =>
      run(config.environment, async () => {
        const id = resolveLocationId(locationId);
        const admin = await adminClient(config);
        const current = await fetchLocationSettings(admin, id);
        const schedule =
          current.schedule && current.schedule.length === 7 ? current.schedule : buildAlwaysOpenSchedule();

        await admin.request(`/api/v1/locations/${encodeApiPathSegment(id)}/takeout-settings`, {
          method: 'PATCH',
          body: {
            enabled,
            schedule,
            feeFix: current.pickup?.feeFix ?? '0.00',
            feeRate: current.pickup?.feeRate ?? '0.00',
          },
        });
        return {
          locationId: id,
          takeoutEnabled: enabled,
          message: enabled ? 'Takeout enabled' : 'Takeout disabled',
        };
      }),
  );

  server.registerTool(
    'open_location_for_orders',
    {
      title: 'Unblock ordering for a location',
      description:
        'Fixes "Restaurant is closed. Scheduled orders are not allowed." by setting 24/7 store hours, ' +
        'enabling scheduled orders, and enabling takeout. Requires craveup login.',
      inputSchema: {
        locationId: z.string().optional().describe('Omit to use CRAVEUP_LOCATION_ID'),
      },
    },
    async ({ locationId }) =>
      run(config.environment, async () => {
        const id = resolveLocationId(locationId);
        const admin = await adminClient(config);
        const current = await fetchLocationSettings(admin, id);
        const schedule = buildAlwaysOpenSchedule();

        await admin.request(`/api/v1/locations/${encodeApiPathSegment(id)}/store-hours`, {
          method: 'PATCH',
          body: { schedule, scope: 'location' },
        });

        await admin.request(`/api/v1/locations/${encodeApiPathSegment(id)}/tax-settings-and-other`, {
          method: 'PATCH',
          body: {
            taxRate: current.taxRate ?? '0.00',
            taxRateInclusive: current.taxRateInclusive ?? false,
            isOrderOrderAheadAllowed: true,
          },
        });

        await admin.request(`/api/v1/locations/${encodeApiPathSegment(id)}/takeout-settings`, {
          method: 'PATCH',
          body: {
            enabled: true,
            schedule,
            feeFix: current.pickup?.feeFix ?? '0.00',
            feeRate: current.pickup?.feeRate ?? '0.00',
          },
        });

        return {
          locationId: id,
          name: current.restaurantDisplayName,
          message: 'Location is open for ASAP and scheduled takeout orders',
          changes: {
            storeHours: 'always_open',
            isScheduledOrdersAllowed: true,
            takeoutEnabled: true,
          },
        };
      }),
  );
}
