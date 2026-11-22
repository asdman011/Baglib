import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { getDatabase } from '../database/connection';
import { TranscriptionService } from '../services/transcription/transcription.service';
import { VoiceNotesService } from '../services/transcription/voice-notes';
import { VoiceTranscriptCleanupService } from '../services/ai/voice-transcript-cleanup.service';
import type {
  TranscribeChunkRequest,
  TranscribeFileRequest,
  WhisperSettings,
} from '../../shared/transcription';
import type {
  SaveVoiceAudioRequest,
  SaveVoiceNoteRequest,
  VoiceTranscriptCue,
} from '../../shared/voice-notes';
import type {
  TranscriptCleanupLevel,
  VoiceCleanupRunRequest,
} from '../../shared/voice-transcript-cleanup';

function authorizeSender(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) throw new Error('invalid-request');
  const url = new URL(frame.url);
  if (
    url.username ||
    url.password ||
    !(
      (url.protocol === 'app:' && url.hostname === '-') ||
      (url.protocol === 'file:' && !url.hostname) ||
      url.origin === 'http://localhost:3000'
    )
  ) {
    throw new Error('invalid-request');
  }
}

let sharedService: TranscriptionService | null = null;
let sharedVoiceService: VoiceNotesService | null = null;
let sharedCleanupService: VoiceTranscriptCleanupService | null = null;

export function getVoiceNotesService(): VoiceNotesService {
  if (!sharedVoiceService) {
    sharedVoiceService = new VoiceNotesService(
      app.getPath('userData'),
      () => getDatabase()
    );
  }
  return sharedVoiceService;
}

export function getVoiceCleanupService(): VoiceTranscriptCleanupService {
  if (!sharedCleanupService) {
    sharedCleanupService = VoiceTranscriptCleanupService.createDefault(
      voiceId => getVoiceNotesService().get(voiceId)
    );
  }
  return sharedCleanupService;
}

export function getTranscriptionService(): TranscriptionService {
  if (!sharedService) {
    sharedService = new TranscriptionService({
      getDb: () => getDatabase(),
      getUserDataPath: () => app.getPath('userData'),
    });
    sharedService.onProgress(progress => {
      for (const win of BrowserWindow.getAllWindows()) {
        try {
          if (!win.isDestroyed()) {
            win.webContents.send('transcription:progress', progress);
          }
        } catch {
          // Ignore closed windows.
        }
      }
    });
  }
  return sharedService;
}

export function registerTranscriptionIpc(): void {
  ipcMain.handle('transcription:status', (event, preferredModel: unknown) => {
    authorizeSender(event);
    return getTranscriptionService().getStatus(typeof preferredModel === 'string' ? preferredModel : undefined);
  });

  ipcMain.handle('transcription:get-settings', event => {
    authorizeSender(event);
    return getTranscriptionService().getSettings();
  });

  ipcMain.handle('transcription:save-settings', (event, input: unknown) => {
    authorizeSender(event);
    const partial = (input && typeof input === 'object' ? input : {}) as Partial<WhisperSettings>;
    return getTranscriptionService().saveSettings(partial);
  });

  ipcMain.handle('transcription:begin-wav-upload', (event, options: unknown) => {
    authorizeSender(event);
    const opts = (options && typeof options === 'object' ? options : {}) as { sampleRate?: number };
    return getTranscriptionService().beginWavUpload(opts);
  });

  ipcMain.handle('transcription:append-wav-chunk', (event, uploadId: unknown, pcm16Base64: unknown) => {
    authorizeSender(event);
    if (typeof uploadId !== 'string' || typeof pcm16Base64 !== 'string') throw new Error('invalid-request');
    return getTranscriptionService().appendWavChunk(uploadId, pcm16Base64);
  });

  ipcMain.handle('transcription:abort-wav-upload', (event, uploadId: unknown) => {
    authorizeSender(event);
    if (typeof uploadId !== 'string') return;
    return getTranscriptionService().abortWavUpload(uploadId);
  });

  ipcMain.handle('transcription:transcribe-file', (event, request: unknown) => {
    authorizeSender(event);
    if (!request || typeof request !== 'object') throw new Error('invalid-request');
    return getTranscriptionService().transcribeFile(request as TranscribeFileRequest);
  });

  ipcMain.handle('transcription:transcribe-chunk', (event, request: unknown) => {
    authorizeSender(event);
    if (!request || typeof request !== 'object') throw new Error('invalid-request');
    return getTranscriptionService().transcribeChunk(request as TranscribeChunkRequest);
  });

  ipcMain.handle('transcription:cancel', (event, jobId: unknown) => {
    authorizeSender(event);
    return getTranscriptionService().cancel(typeof jobId === 'string' ? jobId : undefined);
  });

  ipcMain.handle('voice-notes:save-audio', (event, request: unknown) => {
    authorizeSender(event);
    if (!request || typeof request !== 'object') throw new Error('invalid-request');
    return getVoiceNotesService().saveAudio(request as SaveVoiceAudioRequest);
  });

  ipcMain.handle('voice-notes:save', (event, request: unknown) => {
    authorizeSender(event);
    if (!request || typeof request !== 'object') throw new Error('invalid-request');
    return getVoiceNotesService().save(request as SaveVoiceNoteRequest);
  });

  ipcMain.handle('voice-notes:get', (event, voiceId: unknown) => {
    authorizeSender(event);
    if (typeof voiceId !== 'string') return null;
    return getVoiceNotesService().get(voiceId);
  });

  ipcMain.handle('voice-notes:audio-path', (event, voiceId: unknown) => {
    authorizeSender(event);
    if (typeof voiceId !== 'string') return null;
    return getVoiceNotesService().getAudioPath(voiceId);
  });

  ipcMain.handle('voice-notes:update-transcript', (event, voiceId: unknown, cues: unknown) => {
    authorizeSender(event);
    if (typeof voiceId !== 'string' || !Array.isArray(cues)) throw new Error('invalid-request');
    return getVoiceNotesService().updateTranscript(voiceId, cues as VoiceTranscriptCue[]);
  });

  ipcMain.handle('voice-notes:apply-cleaned', (event, voiceId: unknown, cleaned: unknown) => {
    authorizeSender(event);
    if (typeof voiceId !== 'string' || !cleaned || typeof cleaned !== 'object') throw new Error('invalid-request');
    const body = cleaned as {
      cues?: unknown;
      text?: unknown;
      level?: unknown;
      provider?: unknown;
      model?: unknown;
    };
    if (!Array.isArray(body.cues)) throw new Error('invalid-request');
    return getVoiceNotesService().applyCleaned(voiceId, {
      cues: body.cues as VoiceTranscriptCue[],
      ...(typeof body.text === 'string' ? { text: body.text } : {}),
      ...(typeof body.level === 'string' ? { level: body.level as TranscriptCleanupLevel } : {}),
      ...(typeof body.provider === 'string' ? { provider: body.provider } : {}),
      ...(typeof body.model === 'string' ? { model: body.model } : {}),
    });
  });

  ipcMain.handle('voice-notes:restore-original', (event, voiceId: unknown) => {
    authorizeSender(event);
    if (typeof voiceId !== 'string') return null;
    return getVoiceNotesService().restoreOriginal(voiceId);
  });

  ipcMain.handle('voice-notes:cleanup-provider-info', event => {
    authorizeSender(event);
    return getVoiceCleanupService().getProviderInfo();
  });

  ipcMain.handle('voice-notes:cleanup-run', (event, request: unknown) => {
    authorizeSender(event);
    if (!request || typeof request !== 'object') throw new Error('invalid-request');
    return getVoiceCleanupService().runCleanup(request as VoiceCleanupRunRequest, progress => {
      for (const win of BrowserWindow.getAllWindows()) {
        try {
          if (!win.isDestroyed()) {
            win.webContents.send('voice-notes:cleanup-progress', progress);
          }
        } catch {
          // Ignore closed windows.
        }
      }
    });
  });

  ipcMain.handle('voice-notes:cleanup-cancel', (event, jobId: unknown) => {
    authorizeSender(event);
    return getVoiceCleanupService().cancel(typeof jobId === 'string' ? jobId : undefined);
  });

  ipcMain.handle('voice-notes:remove', (event, voiceId: unknown) => {
    authorizeSender(event);
    if (typeof voiceId !== 'string') return false;
    return getVoiceNotesService().remove(voiceId);
  });

  ipcMain.handle('voice-notes:list-all', event => {
    authorizeSender(event);
    return getVoiceNotesService().listAll();
  });
}
