// KEY-634 live check: real Windows protection (Electron safeStorage) on a throwaway database.
// Build and run: node scripts/key634-key-protection-live/run.mjs
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/database/migrator';
import { migrations } from '../../src/main/database/migrations';
import { AIResearchService } from '../../src/main/services/ai/ai-research.service';
import { electronCipher } from '../../src/main/services/ai/ai-secret-store';

const out = process.env.KEY634_OUT as string;
app.setPath('userData', path.join(path.dirname(out), 'profile'));
void app.whenReady().then(() => {
  const result: Record<string, unknown> = {};
  try {
    const db = new Database(':memory:');
    runMigrations(db, migrations);
    db.prepare("INSERT INTO app_settings (key, value) VALUES ('ai_settings', ?)").run(JSON.stringify({ provider: 'gemini', geminiApiKey: 'AIza-live-old-key' }));
    const cipher = electronCipher();
    result.available = cipher?.available() ?? false;
    const service = new AIResearchService(db, cipher);
    result.readOld = service.getSettings().geminiApiKey === 'AIza-live-old-key';
    const rowAfterRead = String((db.prepare("SELECT value FROM app_settings WHERE key='ai_settings'").get() as { value: string }).value);
    result.oldKeyGoneFromRow = !rowAfterRead.includes('AIza-live-old-key') && rowAfterRead.includes('enc:v1:');
    service.saveSettings({ claudeApiKey: 'sk-ant-live-new' });
    const row = String((db.prepare("SELECT value FROM app_settings WHERE key='ai_settings'").get() as { value: string }).value);
    result.newKeyGoneFromRow = !row.includes('sk-ant-live-new');
    const again = new AIResearchService(db, electronCipher()).getSettings();
    result.bothReadBack = again.geminiApiKey === 'AIza-live-old-key' && again.claudeApiKey === 'sk-ant-live-new';
  } catch (error) {
    result.error = String(error);
  }
  fs.writeFileSync(out, JSON.stringify(result, null, 2));
  app.exit(0);
});
