/**
 * Local fake OpenAI-compatible provider for the ocproxy demo.
 *
 * Listens on 127.0.0.1:${DEMO_PROVIDER_PORT:-7421}. It serves made-up models
 * (`demo-chat` and `demo-fast`) and returns deterministic replies. No API key
 * or external account is involved.
 */
const port = Number(process.env.DEMO_PROVIDER_PORT ?? '7421');

const models = ['demo-chat', 'demo-fast'];

function replyFor(messages: unknown): string {
  const list = Array.isArray(messages) ? messages : [];
  const last = [...list].reverse().find((item) => item && typeof item === 'object');
  const content = last && typeof last === 'object' ? (last as { content?: unknown }).content : '';
  const text = typeof content === 'string' ? content : '';
  if (!text) return 'Hello from the ocproxy demo provider.';
  return `Demo reply: ${text.slice(0, 160)}`;
}

function usage(promptText: string, completion: string) {
  return {
    prompt_tokens: Math.max(1, Math.ceil(promptText.length / 4)),
    completion_tokens: Math.max(1, Math.ceil(completion.length / 4)),
    total_tokens: Math.max(2, Math.ceil((promptText.length + completion.length) / 4)),
  };
}

const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return Response.json({ ok: true });
    if (url.pathname === '/v1/models' && req.method === 'GET') {
      return Response.json({
        object: 'list',
        data: models.map((id) => ({ id, object: 'model', owned_by: 'demo' })),
      });
    }
    if (url.pathname === '/v1/chat/completions' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as {
        model?: string;
        messages?: Array<{ content?: string }>;
        stream?: boolean;
      };
      const model = body.model && models.includes(body.model) ? body.model : 'demo-chat';
      const prompt = (body.messages ?? []).map((m) => m?.content ?? '').join(' ');
      const text = replyFor(body.messages);
      const counts = usage(prompt, text);
      const id = `chatcmpl-demo-${Date.now().toString(36)}`;
      const created = Math.floor(Date.now() / 1000);
      if (!body.stream) {
        return Response.json({
          id,
          object: 'chat.completion',
          created,
          model,
          choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
          usage: counts,
        });
      }
      const encoder = new TextEncoder();
      const chunks = [text.slice(0, Math.ceil(text.length / 2)), text.slice(Math.ceil(text.length / 2))].filter(
        Boolean,
      );
      const stream = new ReadableStream({
        async start(controller) {
          const send = (data: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
          send({
            id,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }],
          });
          for (const chunk of chunks) {
            await Bun.sleep(120);
            send({
              id,
              object: 'chat.completion.chunk',
              created,
              model,
              choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }],
            });
          }
          send({
            id,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
            usage: counts,
          });
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(stream, {
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
      });
    }
    return Response.json({ error: 'not found' }, { status: 404 });
  },
});

console.log(`Fake demo provider listening on http://127.0.0.1:${server.port}/v1`);
