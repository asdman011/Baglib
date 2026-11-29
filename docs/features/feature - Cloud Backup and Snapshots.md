# Feature: Cloud Backup and Version Snapshots

## Corrections — KEY-497, Claude Code, 2026-11-29

**Snapshots.** Made and checked in their own process (`backup-worker`); the same file as a cloud backup, without sign-ins or keys. Restoring waits for a restart and keeps the replaced library. The "atomic restore" described below, which replaced the open database, is superseded.

## 1. Overview & Objective
This document outlines Baglib's unified multi-cloud storage connector architecture and point-in-time version snapshot and atomic rollback engine (`KEY-147: Task 5.1 — Build Cloud Backup/Import Connectors and Version Snapshots`).

The primary objectives are:
1. **Multi-Cloud Storage Abstraction (`IStorageProvider`)**: Unified interface and concrete implementations for WebDAV/Nextcloud, S3-compatible Object Storage (AWS, MinIO, Cloudflare R2, Wasabi), and generic OAuth/token connectors (Dropbox, Google Drive, OneDrive, Box, SMB, SFTP), supporting both automated backup uploads and remote book/backup browsing and importing.
2. **Version Snapshots & Atomic Safe Rollback Pipeline**: Compressed point-in-time `.zip` archives (`baglib.db`, `settings.json`, `annotations.json`, `manifest.json`) using `fflate.zipSync`, with an atomic restore pipeline that creates `.rollback.bak` before replacing the active database and guarantees automatic rollback on integrity failures.
3. **Bilingual UI & Visual Integration**: A fully localized bilingual (Arabic RTL & English LTR) modal (`CloudSyncModal.tsx`) accessible from both the library toolbar and the full-page reader navigation bar.

---

## 2. Comparative Application Analysis

| Feature Dimension | Readest | Koodo Reader | Baglib Unified Architecture |
| :--- | :--- | :--- | :--- |
| **Cloud Storage Providers** | Local storage + Turso / WebDAV syncing for user data. | WebDAV, Dropbox, Google Drive, OneDrive, S3, FTP/SFTP via fragmented utility files. | Unified `IStorageProvider` abstraction with pluggable drivers: WebDAV/Nextcloud, S3/R2/MinIO, and Generic OAuth/Token providers. |
| **Remote File Browsing & Import** | Manual file import. | Remote file listing with format filtering. | Standardized `listFiles` and `downloadFile` across all providers, allowing remote library browsing and direct book importing. |
| **Version Snapshots** | Database export without version retention or safe rollback. | Compressed `.zip` backup (`jszip`), linear restore without pre-flight rollback guard. | High-performance synchronous compression (`fflate.zipSync`), retention auto-pruning (max 30), atomic `.rollback.bak` protection, and `PRAGMA integrity_check` validation. |
| **Bilingual UI / Layout** | Partial LTR/RTL support. | UI localized to Chinese/English with hardcoded physical CSS properties. | Full first-class Arabic (RTL) and English (LTR) layout with CSS logical properties, bidirectional badges, and localized alerts. |

---

## 3. System Architecture & Call Flows

```mermaid
graph TD
    subgraph UI ["User Interface (Renderer)"]
        MODAL["CloudSyncModal (Bilingual RTL/LTR)"]
        GRID_BTN["LibraryGridView Toolbar Button"]
        READER_BTN["FullPageBookReader Navbar Button"]
        GRID_BTN --> MODAL
        READER_BTN --> MODAL
    end

    subgraph IPC ["Electron IPC Layer"]
        IPC_CLOUD["sync:cloud-*"]
        IPC_SNAP["sync:snapshot-*"]
    end

    subgraph Services ["Main Process Services"]
        STOR_MGR["StorageManagerService (Active Provider)"]
        SNAP_SVC["LibrarySnapshotService (fflate, .rollback.bak)"]
    end

    subgraph Providers ["IStorageProvider Implementations"]
        P_WEBDAV["WebDavStorageProvider (RFC 4918 PROPFIND/MKCOL)"]
        P_S3["S3StorageProvider (AWS SigV4, MinIO, R2)"]
        P_GENERIC["GenericCloudProvider (Dropbox, GDrive, OneDrive, Box)"]
    end

    MODAL --> IPC_CLOUD
    MODAL --> IPC_SNAP

    IPC_CLOUD --> STOR_MGR
    STOR_MGR --> P_WEBDAV
    STOR_MGR --> P_S3
    STOR_MGR --> P_GENERIC
    IPC_SNAP --> SNAP_SVC
    SNAP_SVC -->|"Create / Restore"| STOR_MGR
```

---

## 4. Key Implementation Modules

### 4.1 Multi-Cloud Storage Abstraction (`src/main/services/sync/`)
- **`IStorageProvider`**:
  - `testConnection(): Promise<SyncOperationResult>`
  - `listFiles(remotePath?: string): Promise<RemoteFileInfo[]>`
  - `uploadFile(remotePath: string, content: Buffer | Uint8Array): Promise<SyncOperationResult>`
  - `downloadFile(remotePath: string): Promise<Buffer>`
  - `readFile(remotePath: string): Promise<Buffer>`
  - `deleteFile(remotePath: string): Promise<boolean>`
- **`WebDavStorageProvider`**: Parses RFC 4918 PROPFIND XML responses (`D:multistatus`), handles recursive `MKCOL` collection directory creation, and executes streaming uploads/downloads.
- **`S3StorageProvider`**: Pure Node.js AWS Signature Version 4 (SigV4) HMAC-SHA256 implementation supporting standard AWS, MinIO, Wasabi, and Cloudflare R2 endpoints with ListObjectsV2 XML response parsing.
- **`GenericCloudProvider`**: Standardized token-based REST connector for Dropbox, Google Drive, OneDrive, and Box.

### 4.2 Version Snapshot & Atomic Safe Rollback Engine (`src/main/services/sync/library-snapshot.service.ts`)
- **Point-in-Time Archiving**: Uses `fflate.zipSync` to bundle:
  - Active SQLite database (`baglib.db`)
  - Application configuration (`settings.json`)
  - User annotations and highlights (`annotations.json`)
  - Manifest containing version, file counts, and creation timestamp (`manifest.json`)
- **Auto-Retention Pruning**: Enforces a strict ceiling of 30 snapshots, automatically removing older archives.
- **Atomic Safe Restore Pipeline**:
  1. Creates `.rollback.bak` copy of the active database before taking any destructive action.
  2. Extracts snapshot archive into temporary staging.
  3. Replaces active database file with snapshot contents.
  4. Runs SQLite `PRAGMA integrity_check`.
  5. If integrity check passes, deletes `.rollback.bak` and confirms success.
  6. If integrity check fails, immediately restores active database from `.rollback.bak` and aborts.

### 4.3 Bilingual User Experience (`CloudSyncModal.tsx`)
- Tabbed views: **Cloud Storage**, **Backup**, and **Version Snapshots**.
- Responsive layout adhering to `RULE[bilingual-ui-and-ux.md]` using CSS logical properties (`margin-inline-start`, `padding-inline-end`).
- Interactive test connection badges, loading spinners, file browser dialogs, and rollback confirmation dialogs.
- Accessible directly from the library shelf toolbar and the active reading interface.

---

## 5. Verification & Test Evidence

All automated test suites execute cleanly and verify all synchronization and snapshot mechanics:
- **`tests/services/cloud-storage-provider.test.ts` (6/6 passed)**:
  - WebDAV PROPFIND XML parsing, directory creation, upload, and download.
  - S3 SigV4 signature generation, ListObjectsV2 parsing, and bucket operations.
  - StorageManager active provider switching and remote book discovery.
- **`tests/services/library-snapshot.test.ts` (6/6 passed)**:
  - Point-in-time `.zip` snapshot creation and file verification.
  - Snapshot listing and manifest parsing.
  - Retention limit auto-pruning.
  - Full restore and atomic rollback recovery on corrupted archives.
- **Whole Test Suite**: **601/601 unit tests passing across 67 test suites with 0 failures**.
- **TypeScript Compiler**: `npx tsc --noEmit` exits with **0 errors**.
