import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { MOBILE_RELEASE_WORKFLOWS, easWorkflowClientFromEnv } from '../clients/eas-workflow-client.js';
import { inspectMobileReleaseReadiness } from '../handlers/mobile-release-readiness.js';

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

const run = async (fn: () => Promise<unknown>): Promise<ToolResult> => {
  try {
    return ok(await fn());
  } catch (error) {
    return fail(error);
  }
};

const releaseTargetSchema = z.enum(['ios-testflight', 'android-internal']);
const automatedReleaseTargetSchema = z.literal('ios-testflight');

export function registerMobileReleaseTools(server: McpServer): void {
  server.registerTool(
    'check_mobile_release_readiness',
    {
      title: 'Check mobile app release readiness',
      description:
        'Read-only Expo/EAS preflight for internal TestFlight or Google Play internal testing. ' +
        'Checks app identity, production build profile, generated workflow, internal-only Android ' +
        'track, EAS project link, and EXPO_TOKEN. Run craveup apps configure first.',
      inputSchema: {
        projectPath: z.string().min(1).default('.'),
        target: releaseTargetSchema.default('ios-testflight'),
      },
    },
    async ({ projectPath, target }) => run(() => inspectMobileReleaseReadiness(projectPath, target)),
  );

  server.registerTool(
    'start_mobile_release',
    {
      title: 'Start an approved internal mobile release',
      description:
        'Dispatch the committed Crave Up EAS Workflow for internal TestFlight. This consumes paid ' +
        'EAS build minutes. Requires EXPO_TOKEN from a scoped Expo robot user and the exact ' +
        'confirmation phrase. Android stays CLI-only so the local Play internal-track setting can ' +
        'be verified immediately before submission. This tool cannot publish to the public store.',
      inputSchema: {
        appId: z.string().uuid().describe('EAS project UUID from extra.eas.projectId'),
        gitRef: z.string().min(1).max(200).default('main'),
        target: automatedReleaseTargetSchema,
        changelog: z.string().max(1000).optional(),
        confirmation: z
          .literal('START INTERNAL MOBILE RELEASE')
          .describe('Exact approval phrase required before paid EAS work is queued'),
      },
    },
    async ({ appId, gitRef, target, changelog }) =>
      run(async () => {
        const client = easWorkflowClientFromEnv();
        const fileName = MOBILE_RELEASE_WORKFLOWS[target];
        const result = await client.dispatch({
          appId,
          gitRef,
          fileName,
          ...(changelog ? { inputs: { changelog } } : {}),
        });
        return {
          target,
          publicRelease: false,
          workflowFile: fileName,
          result,
          nextAction: 'Wait for success, then verify the build with internal testers in App Store Connect.',
        };
      }),
  );

  server.registerTool(
    'get_mobile_release_status',
    {
      title: 'Get an EAS mobile release run',
      description:
        'Fetch a previously dispatched EAS Workflow run and its build/submission jobs. ' +
        'Requires the same scoped EXPO_TOKEN used to start the release.',
      inputSchema: {
        workflowRunId: z.string().uuid(),
      },
    },
    async ({ workflowRunId }) =>
      run(async () => {
        const client = easWorkflowClientFromEnv();
        return client.getRun(workflowRunId);
      }),
  );
}
