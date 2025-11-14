import type { StoredMessage } from './do/ChatMemory';
import { AgentWorkflow } from './workflows/AgentWorkflow';

export interface Env {
  AI: Ai;
  CHAT_MEMORY: DurableObjectNamespace;
  AGENT_WORKFLOW: Workflow;
  ASSETS: Fetcher;
}

const SYSTEM_PROMPT = `You are "Cloudflare Edge Agent", a concise, friendly assistant.
- Be brief unless asked.
- Use bullet points for steps.
- If asked about Cloudflare products, mention what is relevant.
`;

async function readJSON<T = any>(req: Request): Promise<T> {
  try { return await req.json(); } catch { return {} as T; }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/ask' && request.method === 'POST') {
        const { sessionId = 'demo', text = '', audioB64 } = await readJSON(request) as { sessionId?: string; text?: string; audioB64?: string };

        const id = env.CHAT_MEMORY.idFromName(sessionId);
        const stub = env.CHAT_MEMORY.get(id);
        const histRes = await stub.fetch('https://do/history');
        const hist = (histRes.ok ? (await histRes.json()).messages : []) as StoredMessage[];

        let userText = text;
        if (audioB64) {
          const base64 = audioB64.split(',')[1] ?? audioB64;
          const bin = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
          const asr: any = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: Array.from(bin) });
          userText = asr?.text ?? asr?.response ?? text ?? '';
        }

        const messages = [
          { role: 'system', content: SYSTEM_PROMPT },
          ...hist.map(m => ({ role: m.role, content: m.content })),
          { role: 'user', content: userText }
        ] as { role: 'system' | 'user' | 'assistant' | 'tool'; content: string }[];

        const aiResp: any = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
          messages,
          max_tokens: 384,
          temperature: 0.6
        });
        const answer = aiResp?.response ?? aiResp?.text ?? JSON.stringify(aiResp);

        await stub.fetch('https://do/append', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'user', content: userText }) });
        await stub.fetch('https://do/append', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ role: 'assistant', content: answer }) });

        return Response.json({ answer });
      }

      if (url.pathname === '/api/workflow' && request.method === 'POST') {
        const payload = await readJSON(request);
        const instance = await env.AGENT_WORKFLOW.create(payload);
        return Response.json({ instanceId: instance.id });
      }

      if (url.pathname === '/api/workflow/status' && request.method === 'GET') {
        const id = url.searchParams.get('id');
        if (!id) return new Response('Missing id', { status: 400 });
        const inst = await env.AGENT_WORKFLOW.get(id);
        const status = await inst.status();
        return Response.json(status);
      }

      if (url.pathname === '/api/history' && request.method === 'GET') {
        const sessionId = url.searchParams.get('sessionId') ?? 'demo';
        const id = env.CHAT_MEMORY.idFromName(sessionId);
        const stub = env.CHAT_MEMORY.get(id);
        const hist = await stub.fetch('https://do/history');
        return new Response(hist.body, { headers: { 'content-type': 'application/json' } });
      }

      if (url.pathname === '/api/reset' && request.method === 'POST') {
        const { sessionId = 'demo' } = await readJSON(request);
        const id = env.CHAT_MEMORY.idFromName(sessionId);
        const stub = env.CHAT_MEMORY.get(id);
        await stub.fetch('https://do/reset', { method: 'POST' });
        return Response.json({ ok: true });
      }

      if (env.ASSETS) {
        const res = await env.ASSETS.fetch(request);
        if (res.status !== 404) return res;
      }

      return new Response('Not Found', { status: 404 });
    } catch (err: any) {
      return Response.json({ error: err?.message ?? String(err) }, { status: 500 });
    }
  }
} satisfies ExportedHandler<Env>;

export { AgentWorkflow } from './workflows/AgentWorkflow';
