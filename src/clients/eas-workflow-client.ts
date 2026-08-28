import { assertSafeApiPath, encodeApiPathSegment } from '../helpers/api-path.js';

const EAS_API_URL = 'https://api.expo.dev';

export type MobileReleaseTarget = 'ios-testflight' | 'android-internal';

export const MOBILE_RELEASE_WORKFLOWS: Record<MobileReleaseTarget, string> = {
  'ios-testflight': 'craveup-testflight.yml',
  'android-internal': 'craveup-play-internal.yml',
};

export interface WorkflowDispatchInput {
  appId: string;
  gitRef: string;
  fileName: string;
  inputs?: Record<string, string | number | boolean>;
}

export class EasWorkflowError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class EasWorkflowClient {
  constructor(private readonly token: string) {}

  async dispatch(input: WorkflowDispatchInput): Promise<unknown> {
    return this.request('/v2/workflows/dispatch', {
      method: 'POST',
      body: input,
    });
  }

  async getRun(workflowRunId: string): Promise<unknown> {
    return this.request(`/v2/workflows/runs/${encodeApiPathSegment(workflowRunId)}`);
  }

  private async request(path: string, options: { method?: string; body?: unknown } = {}): Promise<unknown> {
    assertSafeApiPath(path);
    const response = await fetch(`${EAS_API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      redirect: 'error',
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new EasWorkflowError(response.status, readErrorMessage(payload, response.status));
    }
    return payload;
  }
}

export function easWorkflowClientFromEnv(env: NodeJS.ProcessEnv = process.env): EasWorkflowClient {
  const token = env.EXPO_TOKEN?.trim();
  if (!token) {
    throw new Error(
      'EXPO_TOKEN is required for MCP release automation. Use a scoped Expo robot-user token in the MCP environment.',
    );
  }
  return new EasWorkflowClient(token);
}

function readErrorMessage(payload: Record<string, unknown>, status: number): string {
  if (typeof payload.message === 'string') return payload.message;
  const errors = Array.isArray(payload.errors) ? payload.errors : [];
  const messages = errors
    .map((error) =>
      error !== null && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : null,
    )
    .filter((message): message is string => message !== null);
  return messages.length > 0 ? messages.join('; ') : `EAS Workflow API error (HTTP ${status})`;
}
