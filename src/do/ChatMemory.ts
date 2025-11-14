import type { DurableObjectState } from 'cloudflare:workers';

export interface StoredMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  ts: number;
}

export class ChatMemory {
  state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/history') {
      const messages = (await this.state.storage.get<StoredMessage[]>('messages')) ?? [];
      return Response.json({ messages });
    }

    if (request.method === 'POST' && url.pathname === '/append') {
      const body = await request.json() as Partial<StoredMessage>;
      const role = body.role ?? 'user';
      const content = (body.content ?? '').toString();
      if (!content) return new Response('Missing content', { status: 400 });
      const messages = (await this.state.storage.get<StoredMessage[]>('messages')) ?? [];
      messages.push({ role, content, ts: Date.now() });
      // Keep last 20 messages for lightweight memory
      const trimmed = messages.slice(-20);
      await this.state.storage.put('messages', trimmed);
      return Response.json({ ok: true, count: trimmed.length });
    }

    if (request.method === 'POST' && url.pathname === '/reset') {
      await this.state.storage.delete('messages');
      return Response.json({ ok: true });
    }

    return new Response('Not Found', { status: 404 });
  }
}
