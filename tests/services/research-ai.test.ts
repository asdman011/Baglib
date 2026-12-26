import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerForInsert, parseAnswerCitations, providerReady, type ResearchAiSource } from '../../src/shared/research-ai';
import type { AISettings } from '../../src/shared/types/ai';

test('parseAnswerCitations normalises Arabic digits, drops invented numbers, orders by first use', () => {
  const sources: ResearchAiSource[] = [
    { n: 1, ref: 'quran:hafs:2:255', label: 'البقرة ٢٥٥', text: '' },
    { n: 2, ref: 'note:n1', label: 'فوائد', text: '' },
  ];
  const parsed = parseAnswerCitations('التوحيد أصل [٢] وهو في الآية [1][9].', sources);
  assert.equal(parsed.text, 'التوحيد أصل [2] وهو في الآية [1].');
  assert.deepEqual(parsed.citations.map(c => c.n), [2, 1]);
  assert.equal(answerForInsert(parsed.text, parsed.citations), 'التوحيد أصل (فوائد) وهو في الآية (البقرة ٢٥٥).');
});

test('providerReady needs a key except for Ollama', () => {
  assert.equal(providerReady({ provider: 'ollama' }), true);
  assert.equal(providerReady({ provider: 'gemini' }), false);
  assert.equal(providerReady({ enabled: true, remoteConsent: 'gemini', provider: 'gemini', geminiApiKey: 'k' }), true);
  assert.equal(providerReady({ provider: 'openai', apiKey: 'k', enabled: false }), false);
});

test('Gemini calls send the key in the x-goog-api-key header, never in the URL, and move retired models', async () => {
  const { AIProviderService } = await import('../../src/main/services/ai/ai-provider.service');
  const original = globalThis.fetch;
  const seen: { url: string; headers: Record<string, string> }[] = [];
  globalThis.fetch = (async (url: string, init?: { headers?: Record<string, string> }) => {
    seen.push({ url: String(url), headers: init?.headers ?? {} });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const service = AIProviderService.getInstance();
    const settings = { enabled: true, remoteConsent: 'gemini', provider: 'gemini', geminiApiKey: 'secret-key', geminiModel: 'gemini-1.5-flash' } as AISettings;
    await service.generateChatCompletion({ systemPrompt: 's', userPrompt: 'u' }, settings);
    await service.healthCheck(settings);
    assert.equal(seen.length, 2);
    for (const call of seen) {
      assert.ok(!call.url.includes('secret-key'), call.url);
      assert.equal(call.headers['x-goog-api-key'], 'secret-key');
    }
    assert.match(seen[0].url, /models\/gemini-flash-lite-latest:generateContent$/);
  } finally {
    globalThis.fetch = original;
  }
});

test('Gemini falls back to the lite models when the chosen one is overloaded, skips thought parts, and reports every failure', async () => {
  const { AIProviderService } = await import('../../src/main/services/ai/ai-provider.service');
  const original = globalThis.fetch;
  const models: string[] = [];
  let mode: 'busy-then-ok' | 'all-quota' | 'bad-request' = 'busy-then-ok';
  globalThis.fetch = (async (url: string) => {
    const model = /models\/([^:]+):/.exec(String(url))![1];
    models.push(model);
    if (mode === 'bad-request') return new Response(JSON.stringify({ error: { message: 'Invalid argument' } }), { status: 400 });
    if (mode === 'all-quota') return new Response(JSON.stringify({ error: { message: 'You exceeded your current quota' } }), { status: 429 });
    if (model === 'gemini-busy-model') return new Response(JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } }), { status: 503 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text: 'الجواب' }] } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const service = AIProviderService.getInstance();
    const settings = { enabled: true, remoteConsent: 'gemini', provider: 'gemini', geminiApiKey: 'k', geminiModel: 'gemini-busy-model' } as AISettings;
    assert.equal(await service.generateChatCompletion({ systemPrompt: 's', userPrompt: 'u' }, settings), 'الجواب');
    assert.deepEqual(models, ['gemini-busy-model', 'gemini-flash-lite-latest']);
    // The failed model cools down: the next request goes straight to the fallback.
    models.length = 0;
    await service.generateChatCompletion({ systemPrompt: 's', userPrompt: 'u' }, settings);
    assert.deepEqual(models, ['gemini-flash-lite-latest']);
    mode = 'all-quota';
    await assert.rejects(service.generateChatCompletion({ systemPrompt: 's', userPrompt: 'u' }, { ...settings, geminiModel: 'gemini-other' } as AISettings), /provider-quota/);
    mode = 'bad-request';
    models.length = 0;
    await assert.rejects(service.generateChatCompletion({ systemPrompt: 's', userPrompt: 'u' }, { ...settings, geminiModel: 'gemini-third' } as AISettings), /provider-error/);
    assert.deepEqual(models, ['gemini-third'], 'a request error is not retried on other models');
  } finally {
    globalThis.fetch = original;
  }
});

test('provider errors map to actionable codes and never echo a key', async () => {
  const { providerErrorCode, providerErrorDetail } = await import('../../src/shared/ai-errors');
  assert.equal(providerErrorCode('Gemini request failed: gemini-flash-latest: HTTP 429: quota | lite: HTTP 503: high demand'), 'provider-quota');
  assert.equal(providerErrorCode('Gemini request failed: m: no answer within 50 s'), 'provider-busy');
  assert.equal(providerErrorCode('Google Gemini API key is missing.'), 'provider-auth');
  assert.equal(providerErrorCode('HTTP 400: Invalid argument'), 'provider-error');
  assert.equal(providerErrorDetail('failed ?key=AIzaSyFAKEtestKEY0000000000 and AQ.FAKEtestKEY0000000000'), 'failed ?key=… and …');
});

test('study assistant keeps verified citations, drops unverifiable ones, and accepts a one-item array', async () => {
  const { validateAssistantAnswer, assistantResponseSchema } = await import('../../src/shared/study-assistant');
  const sources = [{ id: 'S1', label: 'فوائد', target: 'note:n1', text: 'التشبيه البليغ ما حذفت فيه الأداة ووجه الشبه.' }];
  const answer = validateAssistantAnswer(JSON.stringify([{ answer: 'جواب', abstained: false, citations: [{ source: 'S1', quote: 'التشبيه البليغ' }, { source: 'S1', quote: 'نص مختلق' }, { source: 'S9', quote: 'x' }] }]), sources, 'qa');
  assert.deepEqual(answer.citations.map(c => c.quote), ['التشبيه البليغ']);
  assert.throws(() => validateAssistantAnswer(JSON.stringify({ answer: 'جواب', abstained: false, citations: [{ source: 'S1', quote: 'نص مختلق' }] }), sources, 'qa'), /invalid-output/);
  const cards = validateAssistantAnswer(JSON.stringify({ answer: '', abstained: false, citations: [], cards: [{ front: 'س', back: 'ج', source: 'S1', quote: 'ووجه الشبه' }, { front: 'س٢', back: 'ج٢', source: 'S1', quote: 'مختلق' }] }), sources, 'cards');
  assert.equal(cards.cards.length, 1);
  assert.deepEqual((assistantResponseSchema('cards') as { required: string[] }).required, ['answer', 'abstained', 'citations', 'cards']);
});

test('remote consent is asked once per provider and address; a local Ollama needs none', async () => {
  const { hasRemoteConsent, isLocalAi, remoteConsentKey } = await import('../../src/shared/ai-consent');
  assert.equal(isLocalAi({ provider: 'ollama', ollamaEndpoint: 'http://127.0.0.1:11434' }), true);
  assert.equal(remoteConsentKey({ provider: 'ollama' }), null);
  assert.equal(remoteConsentKey({ provider: 'ollama', ollamaEndpoint: 'http://192.168.1.5:11434' }), 'ollama|http://192.168.1.5:11434');
  assert.equal(remoteConsentKey({ provider: 'gemini' }), 'gemini');
  assert.equal(remoteConsentKey({ provider: 'custom', customBaseUrl: 'https://llm.example/v1/' }), 'custom|https://llm.example/v1');
  assert.equal(hasRemoteConsent({ provider: 'gemini' }), false);
  assert.equal(hasRemoteConsent({ provider: 'gemini', remoteConsent: 'gemini' }), true);
  assert.equal(hasRemoteConsent({ provider: 'claude', remoteConsent: 'gemini' }), false, 'a new provider asks again');
  assert.equal(hasRemoteConsent({ provider: 'custom', customBaseUrl: 'https://other.example', remoteConsent: 'custom|https://llm.example/v1' }), false, 'a new address asks again');
});
