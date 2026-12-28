// KEY-877: with no AI on this computer, the assistant says that none is set up, not that "the model is busy".
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import Database from 'better-sqlite3';
import { AIProviderService } from '../../src/main/services/ai/ai-provider.service';
import { callModelWithTools } from '../../src/main/services/ai/actions/tool-calling';
import { runAssistantChat } from '../../src/main/services/ai/assistant-chat';
import { aiErrorText } from '../../src/renderer/components/ai/ai-error-text';
import { translations } from '../../src/renderer/translations';
import type { AISettings } from '../../src/shared/types/ai';

/** An address on this computer where nothing listens. */
async function closedAddress(): Promise<string> {
  const server = net.createServer();
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as net.AddressInfo;
  await new Promise(done => server.close(done));
  return `http://127.0.0.1:${port}`;
}
const prompt = { systemPrompt: 's', userPrompt: 'u' };
const service = AIProviderService.getInstance();

test('a local AI that does not answer is "not set up", in the chat, the actions and the connection test', async () => {
  const address = await closedAddress(), db = new Database(':memory:');
  try {
    for (const settings of [{ enabled: true, provider: 'ollama', ollamaEndpoint: address }, { enabled: true, provider: 'custom', customBaseUrl: `${address}/v1`, customModel: 'm' }] as AISettings[]) {
      await assert.rejects(service.generateChatCompletion(prompt, settings), { message: 'not-configured' });
      const chat = await runAssistantChat({ messages: [{ role: 'user', text: 'hello' }], sources: [], lang: 'en', allowRemote: false }, { db, settings, resolve: async () => [], complete: (request, own) => service.generateChatCompletion(request, own) });
      assert.equal(chat.ok ? '' : chat.error, 'not-configured');
      const action = await callModelWithTools({ instruction: 'Create a note', language: 'en' }, settings);
      assert.equal(action.ok ? '' : action.error, 'not-configured');
      assert.equal((await service.healthCheck(settings)).code, 'not-configured');
    }
  } finally { db.close(); }
});

test('a local AI that answers with an error, and a service on the internet, keep their own messages', async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('overloaded', { status: 503 })) as typeof fetch;
    await assert.rejects(service.generateChatCompletion(prompt, { enabled: true, provider: 'ollama' } as AISettings), { message: 'provider-busy' });
    globalThis.fetch = (async () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }) }); }) as typeof fetch;
    await assert.rejects(service.generateChatCompletion(prompt, { enabled: true, provider: 'openai', apiKey: 'test', remoteConsent: 'openai' } as AISettings), { message: 'provider-busy' });
  } finally { globalThis.fetch = real; }
});

test('the messages name no Google model, and "not set up" points to the settings, in both languages', () => {
  for (const lang of ['en', 'ar'] as const) {
    const t = (key: keyof (typeof translations)['en']) => translations[lang][key] as string;
    for (const code of ['not-configured', 'provider-busy', 'provider-quota'] as const) assert.doesNotMatch(aiErrorText(code, t), /gemini/iu);
    assert.notEqual(aiErrorText('not-configured', t), aiErrorText('provider-busy', t));
    assert.match(aiErrorText('not-configured', t), lang === 'en' ? /No AI is set up yet.*AI settings/u : /لم يُضبط الذكاء الاصطناعي بعد.*إعدادات الذكاء الاصطناعي/u);
  }
});
