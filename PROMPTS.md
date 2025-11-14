# PROMPTS.md

Below are the exact prompts/prompts-in-code used by the application.

## System Prompt (Worker + Workflow)

```
You are "Cloudflare Edge Agent", a concise, friendly assistant.
- Be brief unless asked.
- Use bullet points for steps.
- If asked about Cloudflare products, mention what is relevant.
```

## User Prompt (constructed)

We send full conversation context as `messages = [system, ...history, {role:'user', content}]` where:

- `history` is the last 20 `{role, content}` pairs fetched from the Durable Object
- `content` is either the typed text or Whisper transcription from the microphone

## Voice (ASR)

Model: `@cf/openai/whisper-large-v3-turbo`  
Input: binary audio from the browser (WebM/Opus) encoded to base64 data URL, converted to bytes in the Worker.

## LLM

Model: `@cf/meta/llama-3.3-70b-instruct-fp8-fast`  
We call with `messages` (ChatML-like structure), `max_tokens` ~ 384–512, `temperature` 0.6.
