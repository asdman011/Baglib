import type { PdfCloudConfig, PdfCloudProvider } from '../../../shared/types/pdf-cloud';

export interface CloudTokens { access: string; refresh?: string; expires: number }
/** `clientSecret` is typed by the user when the provider asks for one. It is never returned to the renderer. */
export interface CloudAccount { config: PdfCloudConfig & { clientSecret?: string; server?: string; loginName?: string }; tokens?: CloudTokens }
/** Backups sign in on their own, with a narrower permission than the PDF tools. */
export type CloudSlot = PdfCloudProvider | `${'google' | 'microsoft' | 'dropbox' | 'nextcloud'}-backup`;
export interface CloudStore { get<T>(key: string): T | undefined; set(key: string, value: unknown): void; delete(key: string): unknown }
export interface CloudCipher { isEncryptionAvailable(): boolean; encryptString(value: string): Buffer; decryptString(value: Buffer): string; getSelectedStorageBackend?(): string }
const prefix = 'private.pdf-cloud.v1:';
export class CloudVault {
  constructor(private store: CloudStore, private cipher: CloudCipher) {}
  available(): boolean { return this.cipher.isEncryptionAvailable() && this.cipher.getSelectedStorageBackend?.() !== 'basic_text'; }
  read(provider: CloudSlot): CloudAccount {
    const value = this.store.get<string>(prefix + provider);
    if (!value) return { config: { clientId: '', tenant: 'common' } };
    if (!this.available()) throw new Error('secure-storage-unavailable');
    try { return JSON.parse(this.cipher.decryptString(Buffer.from(value, 'base64'))) as CloudAccount; }
    catch { throw new Error('secure-storage-unavailable'); }
  }
  write(provider: CloudSlot, account: CloudAccount): void {
    if (!this.available()) throw new Error('secure-storage-unavailable');
    this.store.set(prefix + provider, this.cipher.encryptString(JSON.stringify(account)).toString('base64'));
  }
  clearTokens(provider: CloudSlot): void { this.write(provider, { config: this.read(provider).config }); }
}
