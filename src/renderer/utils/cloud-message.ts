import type { TranslationKey } from '../translations';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

const SERVICE = '(Dropbox|Google Drive|OneDrive|Box|S3|WebDAV|SMB|SFTP)';
const PATTERNS: [RegExp, TranslationKey, string[]][] = [
  [new RegExp(`^${SERVICE}(?: Access| OAuth| Developer / OAuth)? Token is required`, 'iu'), 'uiCloudNeedToken', ['service']],
  [new RegExp(`^${SERVICE} authorization failed \\(HTTP (\\d+)\\)`, 'u'), 'uiCloudRefused', ['service', 'status']],
  [new RegExp(`^${SERVICE} connection (?:error|failed): ([\\s\\S]*)$`, 'u'), 'uiCloudError', ['service', 'detail']],
  [new RegExp(`^${SERVICE} Host and .* required`, 'u'), 'uiCloudNeedHost', ['service']],
  [/^Bucket, Access Key ID/u, 'uiCloudNeedS3', []],
  [/^S3 Access Denied/u, 'uiCloudS3Denied', []],
  [/^S3 Bucket "(.*)" does not exist/u, 'uiCloudS3NoBucket', ['name']],
  [/^WebDAV server URL is required/u, 'uiCloudNeedWebdav', []],
  [/^WebDAV authentication failed/u, 'uiCloudWebdavDenied', []],
  [/^WebDAV directory path not found: (.*)$/u, 'uiCloudWebdavNoPath', ['path']],
  [/^(S3|WebDAV) server (?:returned|responded with) status: (\d+)/u, 'uiCloudStatus', ['service', 'status']],
  [/^Failed to connect to (WebDAV) server: ([\s\S]*)$/u, 'uiCloudError', ['service', 'detail']],
  [/^Cloud upload (?:failed for destination|error): ([\s\S]*)$/u, 'uiCloudUploadFailed', ['detail']],
  [/^(?:Failed to download remote backup from|Failed downloading|Error importing book from cloud):? ([\s\S]*)$/u, 'uiCloudDownloadFailed', ['detail']],
  [/^Failed restoring from cloud: ([\s\S]*)$/u, 'uiCloudRestoreFailed', ['detail']],
  [/^Book downloaded from cloud: ([\s\S]*)$/u, 'uiCloudBookDownloaded', ['name']],
];

/** A message of the cloud services, which are written in English in the main process, in the interface's language. */
export function cloudMessage(message: string | undefined, t: Translate): string {
  const text = message ?? '';
  for (const [pattern, key, names] of PATTERNS) {
    const match = pattern.exec(text);
    if (match) return t(key, Object.fromEntries(names.map((name, index) => [name, match[index + 1] ?? ''])));
  }
  return text;
}
