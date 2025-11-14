import { WorkflowEntrypoint, WorkflowEvent, WorkflowStep } from 'cloudflare:workers';
import type { StoredMessage } from '../do/ChatMemory';

export interface AgentPayload {
  sessionId: string;
  text?: string;
  audioB64?: string;
}

interface Env {
  AI: Ai;
  CHAT_MEMORY: DurableObjectNamespace;
}

export class AgentWorkflow extends WorkflowEntrypoint<Env, AgentPayload> {
  private async getHistory(sessionId: string): Promise<StoredMessage[]> {
    const id = this.env.CHAT_MEMORY.idFromName(sessionId);
    const stub = this.env.CHAT_MEMORY.get(id);
    const res = await stub.fetch('https://do/history');
    if (!res.ok) return [];
    const data = await res.json<any>();
    return (data.messages ?? []) as StoredMessage[];
  }

  private async append(sessionId: string, role: StoredMessage['role'], content: string) {
    const id = this.env.CHAT_MEMORY.idFromName(sessionId);
    const stub = this.env.CHAT_MEMORY.get(id);
    await stub.fetch('https://do/append', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role, content })
    });
  }

  async run(event: WorkflowEvent<AgentPayload>, step: WorkflowStep) {
    const { sessionId, text, audioB64 } = event.payload;
    const sysPrompt =
      'You are a helpful, concise assistant. Keep answers under 150 words unless the user asks for more. If the user asks for code, include minimal, runnable snippets.';

    const userText = await step.do('prepare user input', async () => {
      if (audioB64) {
        const u = audioB64.split(',')[1] ? audioB64.split(',')[1] : audioB64;
        const bytes = Uint8Array.from(atob(u), c => c.charCodeAt(0));
        const res: any = await this.env.AI.run('@cf/openai/whisper-large-v3-turbo', {
          audio: Array.from(bytes)
        });
        const t = res?.text ?? res?.response ?? '';
        return t || (text ?? '');
      }
      return text ?? '';
    });

    const answer = await step.do('generate answer', async () => {
      const history = await this.getHistory(sessionId);
      const messages = [
        { role: 'system', content: sysPrompt },
        ...history.map(m => ({ role: m.role, content: m.content })),
        { role: 'user', content: userText }
      ] as { role: 'system' | 'user' | 'assistant' | 'tool'; content: string }[];

      const resp: any = await this.env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
        messages,
        max_tokens: 512,
        temperature: 0.6
      });

      const textOut = resp?.response ?? resp?.text ?? JSON.stringify(resp);
      return textOut;
    });

    await step.do('persist memory', async () => {
      await this.append(sessionId, 'user', userText);
      await this.append(sessionId, 'assistant', answer);
      return true;
    });

    return { sessionId, answer };
  }
}
