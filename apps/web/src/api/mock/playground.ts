import { mockDb } from './state';

/** Mock handler context shared by every mock domain module. */
export interface MockRequest {
  path: string;
  method: string;
  body: any;
}

export function mockPlayground<T>({ path, method, body }: MockRequest): T {
  if (path === '/api/playground/token' && method === 'POST') {
    return { token: 'ocp_mock_playground_token', rotated: false } as unknown as T;
  }
  if (path === '/openai/v1/models' && method === 'GET') {
    return {
      object: 'list',
      data: Object.entries(mockDb.config.models ?? {}).flatMap(([provider, ids]) =>
        ((ids as string[]) ?? []).map((id) => ({ id, object: 'model', owned_by: provider })),
      ),
    } as unknown as T;
  }
  if (path === '/openai/v1/chat/completions' && method === 'POST') {
    const model = body.model || 'claude-3-5-sonnet-20241022';
    const content = `Mock reply from ocproxy routing model [${model}]. Your prompt was received successfully and routed through a provider.`;
    return {
      id: `chatcmpl-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 42, completion_tokens: 38, total_tokens: 80 },
    } as unknown as T;
  }

  throw new Error(`Unhandled mock route: ${method} ${path}`);
}
