import { hasRemoteConsent } from '../../shared/ai-consent';
import { resolveLearningMode } from '../../shared/ai-learning-mode';
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { writeFile } from 'node:fs/promises';
import { getDatabase } from '../database/connection';
import { PathwayService } from '../services/pathways';
import { copyCoursePicture } from '../services/course-pictures';
import { StudyPrerequisitesService } from '../services/study-prerequisites.service';
import { CurriculumExamService } from '../services/curriculum-exam.service';
import { AIResearchService } from '../services/ai/ai-research.service';
import { AIProviderService } from '../services/ai/ai-provider.service';
import { buildCurriculumDraftPrompt } from '../../shared/utils/ai-prompts';
import { validPartReference, validateParts } from '../../shared/step-parts';
import { parseOutline, pathwayId, validateItem, validatePathway, validateTemplate, type ReferenceFormat } from '../../shared/pathways';

const service = (event: IpcMainInvokeEvent) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
  return new PathwayService(getDatabase());
};
const prereqService = (event: IpcMainInvokeEvent) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
  return new StudyPrerequisitesService(getDatabase());
};
const examService = (event: IpcMainInvokeEvent) => {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (url.username || url.password || !(url.protocol === 'app:' && url.hostname === '-' || url.protocol === 'file:' && !url.hostname || url.origin === 'http://localhost:3000')) throw new Error('invalid-request');
  return new CurriculumExamService(getDatabase());
};
const shortText = (value: unknown, max: number) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error('invalid-request');
  return value.trim();
};

export function registerPathwayIpc(): void {
  // KEY-724: a picture for a lecture course or a pathway on Today. Copied into the profile; null when cancelled.
  ipcMain.handle('course-pictures:choose', async (event) => {
    service(event);
    const options = { properties: ['openFile'] as 'openFile'[], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const choice = await (owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options));
    const picked = choice.canceled ? undefined : choice.filePaths[0];
    return picked ? copyCoursePicture(picked) : null;
  });
  ipcMain.handle('pathways:list', event => service(event).list());
  ipcMain.handle('pathways:task-steps', event => service(event).taskSteps());
  ipcMain.handle('pathways:get', (event, id: unknown) => service(event).get(pathwayId(id)));
  ipcMain.handle('pathways:save', (event, input: unknown) => service(event).save(validatePathway(input)));
  ipcMain.handle('pathways:remove', (event, id: unknown) => service(event).remove(pathwayId(id)));
  ipcMain.handle('pathways:restore', (event, key: unknown) => service(event).restore(pathwayId(key)));
  ipcMain.handle('pathways:add-item', (event, input: unknown) => service(event).addItem(validateItem(input)));
  ipcMain.handle('pathways:add-step', (event, id: unknown, section: unknown, title: unknown) => service(event).addStep(pathwayId(id), typeof section === 'string' ? section.trim().slice(0, 200) : '', shortText(title, 300)));
  ipcMain.handle('pathways:remove-item', (event, id: unknown) => service(event).removeItem(pathwayId(id)));
  ipcMain.handle('pathways:set-pinned', (event, id: unknown, pinned: unknown) => service(event).setPinned(pathwayId(id), pinned === true));
  ipcMain.handle('pathways:set-done', (event, id: unknown, done: unknown) => service(event).setDone(pathwayId(id), done === true));
  ipcMain.handle('pathways:set-parts', (event, id: unknown, parts: unknown) => service(event).setParts(pathwayId(id), validateParts(parts)));
  ipcMain.handle('pathways:rename-step', (event, id: unknown, title: unknown) => service(event).renameStep(pathwayId(id), shortText(title, 300)));
  ipcMain.handle('pathways:holding', (event, reference: unknown) => {
    if (!validPartReference(reference)) throw new Error('invalid-request');
    return service(event).holding(reference);
  });
  ipcMain.handle('pathways:place', (event, input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    if (!validPartReference(row.reference) || !/^(?:book|deck|course):/u.test(row.reference)) throw new Error('invalid-request');
    const total = typeof row.total === 'number' && Number.isInteger(row.total) && row.total > 0 && row.total < 100_000 ? row.total : undefined;
    return service(event).place({ pathwayId: pathwayId(row.pathwayId), reference: row.reference, title: shortText(row.title, 1000), total });
  });
  ipcMain.handle('pathways:unplace', (event, input: unknown) => {
    const row = (input ?? {}) as Record<string, unknown>;
    return service(event).unplace({ itemId: pathwayId(row.itemId), section: '', tag: row.tag === 'made' || row.tag === 'linked' ? row.tag : 'none' });
  });
  ipcMain.handle('pathways:steps-of', (event, reference: unknown) => {
    if (!validPartReference(reference)) throw new Error('invalid-request');
    return service(event).stepsOf(reference);
  });
  ipcMain.handle('pathways:reach', (event, id: unknown, place: unknown, total: unknown) => {
    if (typeof place !== 'number' || !Number.isFinite(place) || place < 0 || place > 1_000_000) throw new Error('invalid-request');
    return service(event).reach(pathwayId(id), place, typeof total === 'number' && Number.isInteger(total) && total > 0 && total < 100_000 ? total : undefined);
  });
  ipcMain.handle('pathways:undo-done', (event, id: unknown) => service(event).undoDone(pathwayId(id)));
  ipcMain.handle('pathways:reorder', (event, id: unknown, ids: unknown) => {
    if (!Array.isArray(ids)) throw new Error('invalid-request');
    service(event).reorder(pathwayId(id), ids.map(pathwayId));
  });
  ipcMain.handle('pathways:export', async (event, id: unknown, format: unknown) => {
    if (format !== 'bibtex' && format !== 'markdown') throw new Error('invalid-request');
    const { name, text } = service(event).exportText(pathwayId(id), format as ReferenceFormat);
    const extension = format === 'bibtex' ? 'bib' : 'md';
    const options = { defaultPath: `${name.replace(/[\\/:*?"<>|]/gu, ' ').trim() || 'references'}.${extension}`, filters: [{ name: format === 'bibtex' ? 'BibTeX' : 'Markdown', extensions: [extension] }] };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const choice = await (owner ? dialog.showSaveDialog(owner, options) : dialog.showSaveDialog(options));
    if (choice.canceled || !choice.filePath) return false;
    await writeFile(choice.filePath, text, 'utf8');
    return true;
  });
  ipcMain.handle('pathways:templates', event => service(event).templates());
  ipcMain.handle('pathways:save-template', (event, input: unknown) => service(event).saveTemplate(validateTemplate(input)));
  ipcMain.handle('pathways:remove-template', (event, id: unknown) => service(event).removeTemplate(pathwayId(id)));
  ipcMain.handle('pathways:draft', async (event, subject: unknown, language: unknown) => {
    service(event);
    const settings = new AIResearchService(getDatabase()).getSettings();
    if (!settings.enabled) throw new Error('ai-unavailable');
    if (resolveLearningMode(settings, 'notes') === 'off') throw new Error('learning-mode-off');
    if (!hasRemoteConsent(settings)) throw new Error('permission-denied');
    const outline = await AIProviderService.getInstance().generateChatCompletion(buildCurriculumDraftPrompt(shortText(subject, 300), language === 'ar' ? 'ar' : 'en'), settings);
    const text = outline.replace(/```[a-z]*\s*/giu, '').trim();
    if (!parseOutline(text).length) throw new Error('ai-unavailable');
    return text;
  });
  ipcMain.handle('pathways:get-prerequisites', (event, id: unknown) =>
    prereqService(event).getPrerequisites(pathwayId(id))
  );
  ipcMain.handle('pathways:save-prerequisites', (event, id: unknown, map: unknown) =>
    prereqService(event).savePrerequisites(pathwayId(id), map)
  );
  ipcMain.handle(
    'pathways:rename-section',
    (event, id: unknown, oldSection: unknown, newSection: unknown) =>
      prereqService(event).renameSection(pathwayId(id), String(oldSection), String(newSection))
  );
  ipcMain.handle('pathways:delete-section', (event, id: unknown, section: unknown) =>
    prereqService(event).deleteSection(pathwayId(id), String(section))
  );
  ipcMain.handle('pathways:get-prerequisite-hints', (event) =>
    prereqService(event).getPrerequisiteHints()
  );
  ipcMain.handle(
    'pathways:dismiss-prerequisite-hint',
    (
      event,
      id: unknown,
      failingSection: unknown,
      weakestPrerequisite: unknown,
      currentFailureCount: unknown
    ) =>
      prereqService(event).dismissHint(
        pathwayId(id),
        String(failingSection),
        String(weakestPrerequisite),
        Number(currentFailureCount) || 0
      )
  );
  ipcMain.handle('pathways:get-exam-config', (event, id: unknown) =>
    examService(event).getExamConfig(pathwayId(id))
  );
  ipcMain.handle('pathways:save-exam-config', (event, config: unknown) =>
    examService(event).saveExamConfig(config)
  );
  ipcMain.handle('pathways:get-replan-preview', (event, id: unknown, lang: unknown, draft: unknown) =>
    examService(event).getReplanPreview(pathwayId(id), lang === 'ar' ? 'ar' : 'en', draft)
  );
  ipcMain.handle('pathways:apply-replan', (event, id: unknown, schedule: unknown) =>
    examService(event).applyReplan(pathwayId(id), schedule as { taskId: string; date: string }[])
  );
}
