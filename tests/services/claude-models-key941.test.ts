import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { createTestDatabase } from '../helpers/test-db';
import {
  CLAUDE_MODELS,
  DEFAULT_CLAUDE_MODEL,
  claudeModelName,
  claudeRefusalMessage,
  extractClaudeText,
} from '../../src/shared/claude-models';
import { AIProviderService } from '../../src/main/services/ai/ai-provider.service';
import { AIResearchService, DEFAULT_AI_SETTINGS } from '../../src/main/services/ai/ai-research.service';
import { callModelWithTools } from '../../src/main/services/ai/actions/tool-calling';
import { VoiceTranscriptCleanupService } from '../../src/main/services/ai/voice-transcript-cleanup.service';
import { aiErrorText } from '../../src/renderer/components/ai/ai-error-text';
import { AISettingsModal } from '../../src/renderer/components/ai/AISettingsModal';
import { WorkspaceProvider } from '../../src/renderer/components/context/WorkspaceContext';
import { translations } from '../../src/renderer/translations';
import type { AISettings } from '../../src/shared/types/ai';
import type { VoiceNoteRecord } from '../../src/shared/voice-notes';

const BASE_CLAUDE_SETTINGS: AISettings = {
  ...DEFAULT_AI_SETTINGS,
  enabled: true,
  provider: 'claude',
  claudeApiKey: 'sk-ant-test-only',
  remoteConsent: 'claude',
  temperature: 0.7,
};

function makeTranslator(lang: 'en' | 'ar') {
  return (key: keyof (typeof translations)['en'], params?: Record<string, string | number>): string => {
    let text = String(translations[lang][key] ?? key);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(`{${k}}`, String(v));
      }
    }
    return text;
  };
}

test('claudeModelName maps empty and every retired name to claude-sonnet-5-6 and keeps newer names', () => {
  assert.deepEqual([...CLAUDE_MODELS], ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6']);
  assert.equal(DEFAULT_CLAUDE_MODEL, 'claude-sonnet-5-6');
  assert.equal(DEFAULT_AI_SETTINGS.claudeModel, 'claude-sonnet-5-6');

  const retired = [
    undefined,
    '',
    '   ',
    'claude-1',
    'claude-1.3',
    'claude-1.3-100k',
    'claude-2',
    'claude-2.0',
    'claude-2.1',
    'claude-instant-1',
    'claude-instant-1.2',
    'claude-3-opus-20240229',
    'claude-3-sonnet-20240229',
    'claude-3-haiku-20240307',
    'claude-3-5-sonnet-20240620',
    'claude-3-5-sonnet-20241022',
    'claude-3-5-haiku-20241022',
    'claude-3-7-sonnet-20250219',
    'claude-sonnet-4-20250514',
    'claude-sonnet-4-0',
    'claude-sonnet-4-5',
    'claude-sonnet-4-5-20250929',
    'claude-opus-4-20250514',
    'claude-opus-4-0',
    'claude-opus-4-1',
    'claude-opus-4-1-20250805',
  ];
  for (const name of retired) {
    assert.equal(claudeModelName(name), 'claude-sonnet-5-6', `expected retired "${String(name)}" to map to default`);
  }

  const kept = [
    'claude-sonnet-5-6',
    'claude-haiku-5-5',
    'claude-opus-5-6',
    'claude-sonnet-4-6',
    'claude-opus-4-6',
    'claude-haiku-4-5',
    'claude-sonnet-6-0',
    'claude-opus-6-0-20270301',
  ];
  for (const name of kept) {
    assert.equal(claudeModelName(name), name, `expected active/newer "${name}" to stay unchanged`);
  }
  assert.equal(claudeModelName('  claude-opus-5-6  '), 'claude-opus-5-6');
});

test('retired name saved in SQLite settings is repaired on read, chat, tools, transcript cleanup, and connection test', async () => {
  const db = createTestDatabase();
  const realFetch = globalThis.fetch;
  try {
    // Simulate a legacy settings row saved before Claude 3.5 was retired.
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('ai_settings', ?)").run(
      JSON.stringify({
        enabled: true,
        provider: 'claude',
        claudeApiKey: 'sk-ant-legacy',
        claudeModel: 'claude-3-5-sonnet-20241022',
        remoteConsent: 'claude',
        temperature: 0.7,
      })
    );

    const research = new AIResearchService(db, null);
    const loaded = research.getSettings();
    assert.equal(loaded.claudeModel, 'claude-sonnet-5-6');

    const rawRetiredSettings: AISettings = {
      ...BASE_CLAUDE_SETTINGS,
      claudeModel: 'claude-3-5-haiku-20241022',
    };

    const capturedBodies: Record<string, unknown>[] = [];
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      capturedBodies.push(body);
      return new Response(
        JSON.stringify({
          content: [{ type: 'text', text: '{"segments":[{"text":"Cleaned text.","cueIds":["c1"]}]}' }],
          stop_reason: 'end_turn',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const provider = AIProviderService.getInstance();

    // 1. Chat completion
    await provider.generateChatCompletion(
      { systemPrompt: 'Answer briefly.', userPrompt: 'Hello', temperature: 0.5 },
      rawRetiredSettings
    );
    const chatBody = capturedBodies[0];
    assert.equal(chatBody.model, 'claude-sonnet-5-6');
    assert.equal(chatBody.max_tokens, 16000);
    assert.equal('temperature' in chatBody, false);
    assert.equal('top_p' in chatBody, false);
    assert.equal('top_k' in chatBody, false);
    assert.equal('thinking' in chatBody, false);
    const chatMsgs = chatBody.messages as Array<{ role: string }>;
    assert.equal(chatMsgs[chatMsgs.length - 1].role, 'user');

    // 2. Connection test
    const hc = await provider.healthCheck(rawRetiredSettings);
    assert.equal(hc.success, true);
    const hcBody = capturedBodies[1];
    assert.equal(hcBody.model, 'claude-sonnet-5-6');
    assert.equal(hcBody.max_tokens, 1000);
    assert.equal('temperature' in hcBody, false);
    assert.equal('thinking' in hcBody, false);

    // 3. Tool calling
    let toolBody: Record<string, unknown> | null = null;
    await callModelWithTools(
      { instruction: 'open ayah 2:11', language: 'en' },
      rawRetiredSettings,
      (async (_url, init) => {
        toolBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            content: [{ type: 'tool_use', id: 'tu_1', name: 'open_source', input: { target: 'ayah 2:11' } }],
            stop_reason: 'tool_use',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch
    );
    assert.ok(toolBody);
    assert.equal((toolBody as Record<string, unknown>).model, 'claude-sonnet-5-6');
    assert.equal((toolBody as Record<string, unknown>).max_tokens, 16000);
    assert.equal('temperature' in (toolBody as Record<string, unknown>), false);
    assert.equal('top_p' in (toolBody as Record<string, unknown>), false);
    assert.equal('top_k' in (toolBody as Record<string, unknown>), false);
    assert.equal('thinking' in (toolBody as Record<string, unknown>), false);

    // 4. Transcript cleanup
    const voiceId = '11111111-1111-4111-8111-111111111111';
    const cues = [{ id: 'c1', start: 0, end: 2, text: 'cleaned text' }];
    const voiceNote: VoiceNoteRecord = {
      id: voiceId,
      audioFile: `${voiceId}.webm`,
      mimeType: 'audio/webm',
      durationSeconds: 2,
      language: 'en',
      model: 'ggml-small-q8_0.bin',
      cues,
      text: 'cleaned text',
      rawCues: cues,
      rawText: 'cleaned text',
      createdAt: '2026-12-29T00:00:00Z',
      updatedAt: '2026-12-29T00:00:00Z',
    };
    const cleanup = new VoiceTranscriptCleanupService({
      getSettings: () => rawRetiredSettings,
      saveSettings: () => rawRetiredSettings,
      getVoiceNote: async () => voiceNote,
      complete: (req, s) => provider.generateChatCompletion(req, s),
    });
    assert.equal(cleanup.getProviderInfo().model, 'claude-sonnet-5-6');
    const cleanupRes = await cleanup.runCleanup({ voiceId, level: 'punctuation', allowRemoteConsent: true });
    assert.equal(cleanupRes.ok, true);
    if (cleanupRes.ok) {
      assert.equal(cleanupRes.proposal.model, 'claude-sonnet-5-6');
    }
    const cleanupBody = capturedBodies[2];
    assert.equal(cleanupBody.model, 'claude-sonnet-5-6');
    assert.equal('temperature' in cleanupBody, false);
  } finally {
    globalThis.fetch = realFetch;
    db.close();
  }
});

test('a typed newer Claude model name stays unchanged across chat, tools, transcript cleanup, and connection test', async () => {
  const realFetch = globalThis.fetch;
  const newerModel = 'claude-sonnet-6-0';
  const newerSettings: AISettings = {
    ...BASE_CLAUDE_SETTINGS,
    claudeModel: newerModel,
  };
  try {
    const modelsSent: string[] = [];
    globalThis.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      modelsSent.push(body.model);
      return new Response(
        JSON.stringify({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const provider = AIProviderService.getInstance();
    await provider.generateChatCompletion({ systemPrompt: 's', userPrompt: 'u' }, newerSettings);
    await provider.healthCheck(newerSettings);
    assert.deepEqual(modelsSent, [newerModel, newerModel]);

    let toolModel = '';
    await callModelWithTools(
      { instruction: 'hello', language: 'en' },
      newerSettings,
      (async (_url, init) => {
        toolModel = (JSON.parse(String(init?.body)) as { model: string }).model;
        return new Response(
          JSON.stringify({ content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn' }),
          { status: 200 }
        );
      }) as typeof fetch
    );
    assert.equal(toolModel, newerModel);

    const cleanup = new VoiceTranscriptCleanupService({
      getSettings: () => newerSettings,
      saveSettings: () => newerSettings,
      getVoiceNote: async () => null,
      complete: async () => '',
    });
    assert.equal(cleanup.getProviderInfo().model, newerModel);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Claude answers with [thinking, text, text] join both texts and [thinking, tool_use] returns the tool call', async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          content: [
            { type: 'thinking', thinking: 'Let me reason carefully first.' },
            { type: 'text', text: 'First paragraph of the answer.' },
            { type: 'text', text: 'Second paragraph of the answer.' },
          ],
          stop_reason: 'end_turn',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const provider = AIProviderService.getInstance();
    const reply = await provider.generateChatCompletion(
      { systemPrompt: 'Answer.', userPrompt: 'Explain.' },
      BASE_CLAUDE_SETTINGS
    );
    assert.equal(reply, 'First paragraph of the answer.\nSecond paragraph of the answer.');
    assert.equal(reply.includes('reason carefully'), false);

    assert.equal(
      extractClaudeText([
        { type: 'redacted_thinking', text: 'hidden' },
        { type: 'thinking', text: 'hidden2' },
        { type: 'text', text: 'Visible A' },
        { type: 'text', text: 'Visible B' },
      ]),
      'Visible A\nVisible B'
    );

    const toolRes = await callModelWithTools(
      { instruction: 'create a note', language: 'en' },
      BASE_CLAUDE_SETTINGS,
      (async () =>
        new Response(
          JSON.stringify({
            content: [
              { type: 'thinking', thinking: 'I should call create_note.' },
              { type: 'tool_use', id: 'toolu_think_1', name: 'create_note', input: { title: 'Notes', content: 'Body' } },
            ],
            stop_reason: 'tool_use',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch
    );
    assert.equal(toolRes.ok, true);
    if (!toolRes.ok || toolRes.kind !== 'tool_calls') assert.fail('Expected tool_calls from [thinking, tool_use]');
    assert.equal(toolRes.calls.length, 1);
    assert.equal(toolRes.calls[0].id, 'toolu_think_1');
    assert.equal(toolRes.calls[0].name, 'create_note');
    assert.deepEqual(toolRes.calls[0].arguments, { title: 'Notes', content: 'Body' });
    assert.equal(toolRes.assistantText, undefined);

    // tool_use placed after thinking and between text blocks is still found
    const interleavedRes = await callModelWithTools(
      { instruction: 'open ayah 2:11', language: 'en' },
      BASE_CLAUDE_SETTINGS,
      (async () =>
        new Response(
          JSON.stringify({
            content: [
              { type: 'thinking', thinking: 'Checking reference.' },
              { type: 'text', text: 'Part 1.' },
              { type: 'tool_use', id: 'toolu_mid', name: 'open_source', input: { target: 'ayah 2:11' } },
              { type: 'text', text: 'Part 2.' },
            ],
            stop_reason: 'tool_use',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch
    );
    assert.equal(interleavedRes.ok, true);
    if (!interleavedRes.ok || interleavedRes.kind !== 'tool_calls') assert.fail('Expected interleaved tool_calls');
    assert.equal(interleavedRes.calls.length, 1);
    assert.equal(interleavedRes.calls[0].name, 'open_source');
    assert.equal(interleavedRes.assistantText, 'Part 1.\nPart 2.');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Claude refusal stop_reason returns a plain-words declined message on chat and tools in en and ar', async () => {
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          content: [{ type: 'thinking', thinking: 'Must decline.' }],
          stop_reason: 'refusal',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const provider = AIProviderService.getInstance();

    const enReply = await provider.generateChatCompletion(
      { systemPrompt: 'Reply in English.', userPrompt: 'Ask something' },
      BASE_CLAUDE_SETTINGS
    );
    assert.equal(enReply, claudeRefusalMessage('en'));
    assert.match(enReply, /declined/i);

    const arReply = await provider.generateChatCompletion(
      { systemPrompt: 'Reply in Arabic.', userPrompt: 'سؤال' },
      BASE_CLAUDE_SETTINGS
    );
    assert.equal(arReply, claudeRefusalMessage('ar'));
    assert.match(arReply, /اعتذر/u);

    for (const lang of ['en', 'ar'] as const) {
      const toolRefusal = await callModelWithTools(
        { instruction: lang === 'ar' ? 'نفّذ هذا' : 'do this', language: lang },
        BASE_CLAUDE_SETTINGS,
        (async () =>
          new Response(
            JSON.stringify({
              content: [],
              stop_reason: 'refusal',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )) as typeof fetch
      );
      assert.equal(toolRefusal.ok, true);
      if (!toolRefusal.ok || toolRefusal.kind !== 'message') assert.fail('Expected refusal message');
      assert.equal(toolRefusal.text, claudeRefusalMessage(lang));
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Claude connection test handles 400, 401, and 404 not_found_error cleanly in both English and Arabic', async () => {
  const realFetch = globalThis.fetch;
  const provider = AIProviderService.getInstance();
  try {
    // 400 counts as failure
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'temperature is not supported' } }),
        { status: 400, statusText: 'Bad Request', headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;
    const res400 = await provider.healthCheck(BASE_CLAUDE_SETTINGS);
    assert.equal(res400.success, false);
    assert.equal(res400.code, 'provider-error');

    // 401 -> provider-auth ("key not accepted")
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }),
        { status: 401, statusText: 'Unauthorized', headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;
    const res401 = await provider.healthCheck(BASE_CLAUDE_SETTINGS);
    assert.equal(res401.success, false);
    assert.equal(res401.code, 'provider-auth');
    assert.doesNotMatch(res401.message ?? '', /HTTP 401/i);

    // 404 with not_found_error -> provider-model ("unknown model, choose from list")
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'model: claude-does-not-exist' } }),
        { status: 404, statusText: 'Not Found', headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;
    const res404 = await provider.healthCheck({ ...BASE_CLAUDE_SETTINGS, claudeModel: 'claude-does-not-exist' });
    assert.equal(res404.success, false);
    assert.equal(res404.code, 'provider-model');
    assert.doesNotMatch(res404.message ?? '', /HTTP 404|Not Found/i);

    // Verify localized plain-words messages in both English and Arabic
    for (const lang of ['en', 'ar'] as const) {
      const t = makeTranslator(lang);
      const authMsg = aiErrorText(res401.code!, t);
      const modelMsg = aiErrorText(res404.code!, t);
      const badReqMsg = aiErrorText(res400.code!, t);

      assert.doesNotMatch(authMsg, /HTTP \d+|Unauthorized/i);
      assert.doesNotMatch(modelMsg, /HTTP \d+|Not Found/i);
      assert.doesNotMatch(badReqMsg, /HTTP \d+|Bad Request/i);

      if (lang === 'en') {
        assert.match(authMsg, /key was not accepted/i);
        assert.match(modelMsg, /model name is unknown/i);
        assert.match(modelMsg, /list/i);
      } else {
        assert.match(authMsg, /لم يُقبل المفتاح/u);
        assert.match(modelMsg, /اسم هذا النموذج غير معروف/u);
        assert.match(modelMsg, /القائمة/u);
      }
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

for (const lang of ['en', 'ar'] as const) {
  test(`AISettingsModal repairs retired Claude model, offers datalist, and shows localized 404/401/400 errors (${lang})`, async () => {
    const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
    const keys = ['window', 'document', 'Event', 'React', 'IS_REACT_ACT_ENVIRONMENT'] as const;
    const prev = keys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
    for (const [k, v] of Object.entries({ window, document: window.document, Event: window.Event, React, IS_REACT_ACT_ENVIRONMENT: true })) {
      Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
    }

    let nextTestResult: { success: boolean; error?: string } = { success: false, error: 'provider-model' };
    let savedSettings: AISettings | null = null;
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: {
        getAllBooks: async () => [],
        getAllNotes: async () => [],
        getCategoryTree: async () => [],
        ai: {
          getSettings: async () => ({
            ...BASE_CLAUDE_SETTINGS,
            claudeModel: 'claude-3-5-sonnet-20241022',
          }),
          saveSettings: async (s: AISettings) => {
            savedSettings = s;
            return s;
          },
          testConnection: async () => nextTestResult,
        },
      },
    });

    const t = makeTranslator(lang);
    const root = createRoot(window.document.getElementById('root')!);
    try {
      await act(async () => {
        root.render(
          createElement(WorkspaceProvider, null, createElement(AISettingsModal, { isOpen: true, onClose: () => {}, t }))
        );
      });

      const modelInput = window.document.querySelector<HTMLInputElement>('input[list="baglib-claude-models"]');
      assert.ok(modelInput, 'expected Claude model input linked to datalist');
      assert.equal(modelInput.value, 'claude-sonnet-5-6');
      assert.equal(modelInput.placeholder, 'claude-sonnet-5-6');

      const options = [...window.document.querySelectorAll('#baglib-claude-models option')].map((o) =>
        o.getAttribute('value')
      );
      assert.deepEqual(options, ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6']);

      // Test connection button shows localized 404 (provider-model), 401 (provider-auth), and 400 (provider-error)
      const testBtn = [...window.document.querySelectorAll('button')].find((b) =>
        b.textContent?.includes(t('aiTestConnectionBtn'))
      );
      assert.ok(testBtn, 'expected Test Connection button');

      for (const [errorCode, expectedKey] of [
        ['provider-model', 'aiErrorModel'],
        ['provider-auth', 'aiErrorAuth'],
        ['provider-error', 'assistantErrorEngine'],
      ] as const) {
        nextTestResult = { success: false, error: errorCode };
        await act(async () => {
          testBtn.click();
        });
        assert.ok(
          window.document.body.textContent?.includes(t(expectedKey)),
          `expected ${expectedKey} text in ${lang}`
        );
        assert.doesNotMatch(window.document.body.textContent ?? '', /HTTP 404|Not Found/i);
      }

      // User can still type any newer model name and save it
      const reactPropsKey = Object.keys(modelInput).find((k) => k.startsWith('__reactProps$'));
      assert.ok(reactPropsKey);
      await act(async () => {
        (modelInput as unknown as Record<string, { onChange: (e: { target: { value: string } }) => void }>)[
          reactPropsKey
        ].onChange({ target: { value: 'claude-sonnet-6-0' } });
      });
      assert.equal(modelInput.value, 'claude-sonnet-6-0');

      const saveBtn = [...window.document.querySelectorAll('button')].find((b) =>
        b.textContent?.includes(t('aiSaveSettingsBtn'))
      );
      assert.ok(saveBtn);
      await act(async () => {
        saveBtn.click();
      });
      assert.equal(savedSettings?.claudeModel, 'claude-sonnet-6-0');
    } finally {
      await act(async () => {
        root.unmount();
      });
      for (const [k, desc] of prev) {
        if (desc) Object.defineProperty(globalThis, k, desc);
        else Reflect.deleteProperty(globalThis, k);
      }
    }
  });
}

test('Ollama, OpenAI, Gemini, and Custom providers keep their existing request fields untouched', async () => {
  const realFetch = globalThis.fetch;
  const provider = AIProviderService.getInstance();
  try {
    let lastBody: Record<string, unknown> = {};
    globalThis.fetch = (async (_url, init) => {
      lastBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          message: { content: 'ollama-ok' },
          choices: [{ message: { content: 'openai-ok' } }],
          candidates: [{ content: { parts: [{ text: 'gemini-ok' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    await provider.generateChatCompletion(
      { systemPrompt: 's', userPrompt: 'u', temperature: 0.4 },
      { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'ollama' }
    );
    assert.equal((lastBody.options as { temperature: number }).temperature, 0.4);

    await provider.generateChatCompletion(
      { systemPrompt: 's', userPrompt: 'u', temperature: 0.5 },
      { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'openai', apiKey: 'sk-test', remoteConsent: 'openai' }
    );
    assert.equal(lastBody.temperature, 0.5);

    await provider.generateChatCompletion(
      { systemPrompt: 's', userPrompt: 'u', temperature: 0.6 },
      {
        ...DEFAULT_AI_SETTINGS,
        enabled: true,
        provider: 'gemini',
        geminiApiKey: 'AIza-test',
        geminiModel: 'gemini-2.5-flash',
        remoteConsent: 'gemini',
      }
    );
    assert.equal((lastBody.generationConfig as { temperature: number }).temperature, 0.6);

    await provider.generateChatCompletion(
      { systemPrompt: 's', userPrompt: 'u', temperature: 0.2 },
      {
        ...DEFAULT_AI_SETTINGS,
        enabled: true,
        provider: 'custom',
        customBaseUrl: 'http://127.0.0.1:1234/v1',
        customModel: 'local-model',
      }
    );
    assert.equal(lastBody.temperature, 0.2);
  } finally {
    globalThis.fetch = realFetch;
  }
});
