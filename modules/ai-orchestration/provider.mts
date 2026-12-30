export interface AIProviderAdapter {
  readonly name: string;
  generate(request: { instructions: string; input: string }): Promise<unknown>;
}

export class ProviderFailure extends Error {
  constructor(readonly reason: 'unavailable' | 'timeout' | 'limit' | 'refused' | 'invalid') {
    super(reason);
  }
}

export function openAIProvider(apiKey: string, model: string, transport = fetch): AIProviderAdapter {
  return {
    name: 'OpenAI',
    async generate({ instructions, input }) {
      const signal = AbortSignal.timeout(30_000);
      let response: Response;
      try {
        response = await transport('https://api.openai.com/v1/responses', {
          method: 'POST', signal, redirect: 'error',
          headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model, instructions, input, store: false, max_output_tokens: 1400,
            text: { format: { type: 'json_schema', name: 'engineering_advice', strict: true, schema: {
              type: 'object', properties: {
                answer: { type: 'string' },
                warnings: { type: 'array', items: { type: 'string' } },
              },
              required: ['answer', 'warnings'], additionalProperties: false,
            } } },
          }),
        });
      } catch { throw new ProviderFailure(signal.aborted ? 'timeout' : 'unavailable'); }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new ProviderFailure(response.status === 429 ? 'limit' : 'unavailable');
      }
      const json = await response.json().catch(() => {
        throw new ProviderFailure(signal.aborted ? 'timeout' : 'invalid');
      }) as { status?: string; output?: { type?: string; content?: { type?: string; text?: string }[] }[] } | null;
      if (!json || json.status !== 'completed' || !Array.isArray(json.output)) throw new ProviderFailure('invalid');
      const content = json.output.filter(item => item?.type === 'message' && Array.isArray(item.content))
        .flatMap(item => item.content!);
      if (content.some(item => item?.type === 'refusal')) throw new ProviderFailure('refused');
      const text = content.filter(item => item?.type === 'output_text' && typeof item.text === 'string')
        .map(item => item.text).join('');
      if (text.length > 16_000) throw new ProviderFailure('invalid');
      try { return JSON.parse(text); } catch { throw new ProviderFailure('invalid'); }
    },
  };
}
