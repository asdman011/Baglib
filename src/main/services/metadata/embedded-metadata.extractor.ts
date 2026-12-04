/**
 * Baglib — Embedded File Metadata & Cover Extractor
 *
 * Extracts internal bibliographic metadata and embedded cover art directly from
 * local EPUB and PDF book files without requiring network access.
 */

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { isValidIsbn, isPlaceholderAuthor, isPlaceholderTitle, isbn10ToIsbn13 } from '../../../shared/validators/metadata-validator';
import { isGarbageTitle, isGarbageAuthor } from './pdf-metadata-reconciler';
import { languageDetectorService } from './language-detector.service';
import { FilenameParser } from './filename-parser';
import { textIsbnScannerService } from './text-isbn-scanner.service';
import { EpubCoverExtractor } from './epub-cover-extractor.service';
import { extractDocxCoreMetadata } from '../../../shared/docx-view';

// Use require for pdf-parse and yauzl
import pdfParse from 'pdf-parse';
import yauzl from 'yauzl';

export interface EmbeddedBookMetadata {
  title?: string;
  authors: string[];
  publisher?: string;
  publicationYear?: number;
  edition?: string;
  pagesCount?: number;
  isbn?: string;
  isbn10?: string;
  isbn13?: string;
  language?: string;
  description?: string;
  coverBuffer?: Buffer;
  coverMimeType?: string;
}

export interface ExtractedPdfCover {
  coverBuffer: Buffer;
  coverMimeType: string;
  dataUrl: string;
  width?: number;
  height?: number;
  isPageOne?: boolean;
  pageIndex: number;
  totalPages: number;
  pageNumber?: number;
}

export class EmbeddedMetadataExtractor {
  /**
   * Extracts embedded metadata and optional cover image from a local file.
   */
  static async extract(filePath: string): Promise<EmbeddedBookMetadata | null> {
    if (!filePath || !fs.existsSync(filePath)) {
      return null;
    }

    const ext = path.extname(filePath).toLowerCase();

    try {
      if (ext === '.pdf') {
        return await this.extractFromPdf(filePath);
      } else if (ext === '.epub') {
        return await this.extractFromEpub(filePath);
      } else if (ext === '.docx') {
        return await this.extractFromDocx(filePath);
      }
    } catch (err) {
      console.warn(`[EmbeddedMetadataExtractor] Failed to extract metadata from ${filePath}:`, err);
    }

    return null;
  }

  /**
   * Extracts the first PDF image resource for legacy/OCR consumers, not a rendered page.
   */
  static extractFirstPdfImage(filePathOrBuffer: string | Buffer): ExtractedPdfCover | null {
    return this.extractPdfImage(filePathOrBuffer, 1);
  }

  /**
   * Extracts a PDF image resource by candidate index (1-based), not document page.
   */
  static extractPdfImage(
    filePathOrBuffer: string | Buffer,
    targetIndex: number = 1
  ): ExtractedPdfCover | null {
    try {
      let pdfBuffer: Buffer;
      if (typeof filePathOrBuffer === 'string') {
        if (!fs.existsSync(filePathOrBuffer)) return null;
        pdfBuffer = fs.readFileSync(filePathOrBuffer);
      } else if (Buffer.isBuffer(filePathOrBuffer)) {
        pdfBuffer = filePathOrBuffer;
      } else {
        return null;
      }

      if (!pdfBuffer || pdfBuffer.length < 50 || !pdfBuffer.slice(0, 1024).toString('latin1').includes('%PDF-')) return null;

      const pdfStr = pdfBuffer.toString('latin1');
      const pageMap = this.findAllPagesXObjectMap(pdfStr);
      const page1XObjectIds = pageMap.get(1) || this.findFirstPageXObjectIds(pdfStr);

      const streamMarker = Buffer.from('stream');
      const endStreamMarker = Buffer.from('endstream');
      const rawCandidates: Array<{
        buffer: Buffer;
        mimeType: string;
        width: number;
        height: number;
        length: number;
        isPageOne: boolean;
        objId?: number;
        pageNumber?: number;
      }> = [];

      let searchPos = 0;
      while (searchPos < pdfBuffer.length) {
        const streamIndex = pdfBuffer.indexOf(streamMarker, searchPos);
        if (streamIndex === -1) break;

        // Skip 'stream' and following newline (\r\n or \n or \r)
        let dataStart = streamIndex + streamMarker.length;
        if (pdfBuffer[dataStart] === 0x0d && pdfBuffer[dataStart + 1] === 0x0a) {
          dataStart += 2;
        } else if (pdfBuffer[dataStart] === 0x0a || pdfBuffer[dataStart] === 0x0d) {
          dataStart += 1;
        }

        // Inspect dictionary before 'stream' to inspect object ID, width, height, subtype
        const dictWindowStart = Math.max(0, streamIndex - 1200);
        const dictStr = pdfBuffer.slice(dictWindowStart, streamIndex).toString('latin1');
        const isImageDict = /\/Subtype\s*\/Image\b/i.test(dictStr);

        // Detect object ID: find the most immediate object declaration preceding this stream
        let objId: number | undefined;
        const allObjMatches = Array.from(dictStr.matchAll(/(\d+)\s+\d+\s+obj\b/g));
        if (allObjMatches.length > 0) {
          objId = parseInt(allObjMatches[allObjMatches.length - 1][1], 10);
        }

        let pageNumber: number | undefined;
        if (objId !== undefined) {
          for (const [pNum, ids] of pageMap.entries()) {
            if (ids.includes(objId)) {
              pageNumber = pNum;
              break;
            }
          }
        }
        const isPageOne = pageNumber === 1 || (objId !== undefined && page1XObjectIds.includes(objId));

        // 1. Check for JPEG (DCTDecode)
        if (
          pdfBuffer[dataStart] === 0xff &&
          pdfBuffer[dataStart + 1] === 0xd8 &&
          pdfBuffer[dataStart + 2] === 0xff
        ) {
          const endStreamIndex = pdfBuffer.indexOf(endStreamMarker, dataStart);
          if (endStreamIndex !== -1) {
            let eoiIndex = -1;
            for (let i = endStreamIndex - 1; i >= dataStart + 2; i--) {
              if (pdfBuffer[i - 1] === 0xff && pdfBuffer[i] === 0xd9) {
                eoiIndex = i + 1;
                break;
              }
            }
            const imgEnd = eoiIndex !== -1 ? eoiIndex : endStreamIndex;
            const imgBuffer = pdfBuffer.slice(dataStart, imgEnd);

            let width = 0;
            let height = 0;
            const allWidthMatches = Array.from(dictStr.matchAll(/\/Width\s+(\d+)/g));
            if (allWidthMatches.length > 0) {
              width = parseInt(allWidthMatches[allWidthMatches.length - 1][1], 10);
            }
            const allHeightMatches = Array.from(dictStr.matchAll(/\/Height\s+(\d+)/g));
            if (allHeightMatches.length > 0) {
              height = parseInt(allHeightMatches[allHeightMatches.length - 1][1], 10);
            }

            rawCandidates.push({
              buffer: imgBuffer,
              mimeType: 'image/jpeg',
              width,
              height,
              length: imgBuffer.length,
              isPageOne,
              objId,
              pageNumber,
            });
          }
        } else if (isImageDict && /\/Filter\s*(?:\[\s*)?\/FlateDecode/i.test(dictStr)) {
          // 2. Check for FlateDecode (PNG / uncompressed raster pixel stream)
          const endStreamIndex = pdfBuffer.indexOf(endStreamMarker, dataStart);
          if (endStreamIndex !== -1) {
            const rawStream = pdfBuffer.slice(dataStart, endStreamIndex);
            try {
              const inflated = zlib.inflateSync(rawStream);
              let width = 0;
              let height = 0;
              const allWidthMatches = Array.from(dictStr.matchAll(/\/Width\s+(\d+)/g));
              if (allWidthMatches.length > 0) {
                width = parseInt(allWidthMatches[allWidthMatches.length - 1][1], 10);
              }
              const allHeightMatches = Array.from(dictStr.matchAll(/\/Height\s+(\d+)/g));
              if (allHeightMatches.length > 0) {
                height = parseInt(allHeightMatches[allHeightMatches.length - 1][1], 10);
              }

              if (width > 0 && height > 0) {
                let rgbBuf: Buffer | null = null;
                if (inflated.length >= width * height * 3) {
                  rgbBuf = inflated;
                } else if (inflated.length >= width * height) {
                  // Convert 8-bit grayscale to 24-bit RGB
                  rgbBuf = Buffer.alloc(width * height * 3);
                  for (let i = 0; i < width * height; i++) {
                    const g = inflated[i];
                    rgbBuf[i * 3] = g;
                    rgbBuf[i * 3 + 1] = g;
                    rgbBuf[i * 3 + 2] = g;
                  }
                }

                if (rgbBuf) {
                  const bmpBuf = this.rgbToBmp(width, height, rgbBuf);
                  rawCandidates.push({
                    buffer: bmpBuf,
                    mimeType: 'image/bmp',
                    width,
                    height,
                    length: bmpBuf.length,
                    isPageOne,
                    objId,
                    pageNumber,
                  });
                }
              }
            } catch {
              // Ignore non-image streams
            }
          }
        }

        searchPos = streamIndex + streamMarker.length;
      }

      if (rawCandidates.length === 0) return null;

      // Filter to significant images (ignore tiny icons or line ornaments)
      let filtered = rawCandidates.filter(
        (c) => c.length >= 500 || (c.width >= 50 && c.height >= 50)
      );
      if (filtered.length === 0) {
        filtered = rawCandidates;
      }

      // Deduplicate candidates by object ID or size
      const seenObjIds = new Set<number>();
      const deduplicated: typeof filtered = [];
      for (const c of filtered) {
        if (c.objId !== undefined) {
          if (seenObjIds.has(c.objId)) continue;
          seenObjIds.add(c.objId);
        }
        deduplicated.push(c);
      }

      // Sort candidates logically:
      // Candidates with known pageNumbers are sorted in page order, then by size descending
      deduplicated.sort((a, b) => {
        const pageA = a.pageNumber || 9999;
        const pageB = b.pageNumber || 9999;
        if (pageA !== pageB) return pageA - pageB;
        return b.length - a.length;
      });

      // Limit candidates to the first 30 pages/images for fast and responsive switching
      const candidateList = deduplicated.slice(0, 30);
      if (candidateList.length === 0) return null;

      const totalPages = candidateList.length;
      const safeIndex = Math.max(1, Math.min(totalPages, targetIndex || 1));
      const chosen = candidateList[safeIndex - 1];

      const base64 = chosen.buffer.toString('base64');
      return {
        coverBuffer: chosen.buffer,
        coverMimeType: chosen.mimeType,
        dataUrl: `data:${chosen.mimeType};base64,${base64}`,
        width: chosen.width,
        height: chosen.height,
        isPageOne: chosen.pageNumber === 1 || safeIndex === 1,
        pageIndex: safeIndex,
        totalPages,
        pageNumber: chosen.pageNumber || safeIndex,
      };
    } catch (err) {
      console.warn('[EmbeddedMetadataExtractor] extractPdfImage error:', err);
      return null;
    }
  }

  /**
   * Helper to map all pages in the PDF to their referenced XObject IDs
   */
  private static findAllPagesXObjectMap(pdfStr: string): Map<number, number[]> {
    const pageMap = new Map<number, number[]>();
    try {
      const pageRegex = /(\d+)\s+\d+\s+obj([\s\S]*?)endobj/g;
      let match;
      let pageNum = 1;
      while ((match = pageRegex.exec(pdfStr)) !== null) {
        const body = match[2];
        if (!/\/Type\s*\/Page\b/.test(body) || /\/Type\s*\/Pages\b/.test(body)) {
          continue;
        }

        const ids: number[] = [];

        // 1. Direct /XObject dictionary
        const xobjectPos = body.indexOf('/XObject');
        if (xobjectPos !== -1) {
          const snippet = body.slice(xobjectPos, xobjectPos + 1000);
          const refRegex = /\/(\w+)\s+(\d+)\s+\d+\s+R/g;
          let refMatch;
          while ((refMatch = refRegex.exec(snippet)) !== null) {
            ids.push(parseInt(refMatch[2], 10));
          }
        }

        // 2. Indirect /Resources dictionary reference: /Resources 15 0 R
        const resMatch = body.match(/\/Resources\s+(\d+)\s+\d+\s+R/);
        if (resMatch) {
          const resObjId = resMatch[1];
          const resObjRegex = new RegExp(`${resObjId}\\s+\\d+\\s+obj([\\s\\S]*?)endobj`);
          const resObjMatch = resObjRegex.exec(pdfStr);
          if (resObjMatch) {
            const resBody = resObjMatch[1];
            const resXPos = resBody.indexOf('/XObject');
            if (resXPos !== -1) {
              const resSnippet = resBody.slice(resXPos, resXPos + 1000);
              const refRegex = /\/(\w+)\s+(\d+)\s+\d+\s+R/g;
              let refMatch;
              while ((refMatch = refRegex.exec(resSnippet)) !== null) {
                ids.push(parseInt(refMatch[2], 10));
              }
            }
          }
        }

        pageMap.set(pageNum, ids);
        pageNum++;
      }
    } catch {
      // Fallback
    }
    return pageMap;
  }

  /**
   * Helper to find XObject object IDs referenced by the first Page in the PDF
   */
  private static findFirstPageXObjectIds(pdfStr: string): number[] {
    try {
      const map = this.findAllPagesXObjectMap(pdfStr);
      return map.get(1) || [];
    } catch {
      return [];
    }
  }

  /**
   * Converts raw RGB buffer to a standard 24-bit uncompressed BMP buffer
   */
  private static rgbToBmp(width: number, height: number, rgbBuffer: Buffer): Buffer {
    const rowSize = Math.floor((24 * width + 31) / 32) * 4;
    const pixelArraySize = rowSize * height;
    const fileSize = 54 + pixelArraySize;
    const buf = Buffer.alloc(fileSize);

    buf.write('BM', 0);
    buf.writeUInt32LE(fileSize, 2);
    buf.writeUInt32LE(0, 6);
    buf.writeUInt32LE(54, 10);

    buf.writeUInt32LE(40, 14);
    buf.writeInt32LE(width, 18);
    buf.writeInt32LE(-height, 22); // Top-down
    buf.writeUInt16LE(1, 26);
    buf.writeUInt16LE(24, 28);
    buf.writeUInt32LE(0, 30);
    buf.writeUInt32LE(pixelArraySize, 34);
    buf.writeInt32LE(2835, 38);
    buf.writeInt32LE(2835, 42);
    buf.writeUInt32LE(0, 46);
    buf.writeUInt32LE(0, 50);

    let srcOffset = 0;
    let dstOffset = 54;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (srcOffset + 2 < rgbBuffer.length) {
          buf[dstOffset] = rgbBuffer[srcOffset + 2]; // B
          buf[dstOffset + 1] = rgbBuffer[srcOffset + 1]; // G
          buf[dstOffset + 2] = rgbBuffer[srcOffset]; // R
        }
        srcOffset += 3;
        dstOffset += 3;
      }
      const padding = rowSize - width * 3;
      for (let p = 0; p < padding; p++) {
        buf[dstOffset++] = 0;
      }
    }
    return buf;
  }

  /**
   * PDF Metadata & Cover Extraction via pdf-parse & extractFirstPdfImage
   */
  private static async extractFromPdf(filePath: string): Promise<EmbeddedBookMetadata | null> {
    const dataBuffer = fs.readFileSync(filePath);
    if (!dataBuffer || dataBuffer.length < 50 || !dataBuffer.slice(0, 1024).toString('latin1').includes('%PDF-')) {
      return null;
    }

    const pdfFn = pdfParse;

    let title: string | undefined;
    const authors: string[] = [];
    let publisher: string | undefined;
    let edition: string | undefined;
    let pagesCount: number | undefined;
    let publicationYear: number | undefined;
    let description: string | undefined;
    let language: string | undefined;
    let isbn: string | undefined;
    let isbn10: string | undefined;
    let isbn13: string | undefined;

    if (typeof pdfFn === 'function') {
      try {
        const pdfData = await pdfFn(new Uint8Array(dataBuffer), { max: 1 }); // only parse first page for fast header info
        const info = pdfData.info || {};

        if (pdfData.numpages && pdfData.numpages > 0) {
          pagesCount = pdfData.numpages;
        }

        if (typeof info.Title === 'string' && info.Title.trim()) {
          title = info.Title.trim();
        }
        if (title && (isPlaceholderTitle(title) || isGarbageTitle(title, filePath))) {
          title = undefined;
        }

        if (typeof info.Author === 'string' && info.Author.trim()) {
          const split = FilenameParser.splitMultiAuthors(info.Author.trim());
          const valid = split.filter(
            (a) => !isPlaceholderAuthor(a) && !isGarbageAuthor(a, filePath)
          );
          authors.push(...valid);
        }

        if (typeof info.Publisher === 'string' && info.Publisher.trim()) {
          publisher = info.Publisher.trim();
        }

        if (typeof info.Edition === 'string' && info.Edition.trim()) {
          edition = info.Edition.trim();
        }

        if (info.CreationDate) {
          // PDF CreationDate format: "D:YYYYMMDD..."
          const yearMatch = String(info.CreationDate).match(/(?:D:)?(18\d{2}|19\d{2}|20\d{2})/);
          if (yearMatch) {
            publicationYear = parseInt(yearMatch[1], 10);
          }
        }

        if (typeof info.Subject === 'string') {
          description = info.Subject.trim();
        }

        if (typeof info.Keywords === 'string' && info.Keywords.trim()) {
          const kwList = info.Keywords.split(/[,;]/).map((k: string) => k.trim()).filter(Boolean);
          for (const kw of kwList) {
            const cleanKw = kw.replace(/[-\s]/g, '');
            if (isValidIsbn(cleanKw)) {
              isbn = cleanKw;
              if (cleanKw.length === 10) {
                isbn10 = cleanKw;
                isbn13 = isbn10ToIsbn13(cleanKw) || undefined;
              } else if (cleanKw.length === 13) {
                isbn13 = cleanKw;
              }
              break;
            }
          }
        }

        if (pdfData.text) {
          if (!edition) {
            edition = this.extractEditionPattern(pdfData.text.slice(0, 4000));
          }
          const langDetect = languageDetectorService.detectLanguage({
            contentSample: pdfData.text,
            title,
            description,
            author: authors[0],
          });
          if (langDetect.isReliable) {
            language = langDetect.language;
          }
        }
      } catch (err) {
        console.warn(`[EmbeddedMetadataExtractor] pdf-parse warning for ${filePath}:`, err);
      }
    }

    if (!pagesCount) {
      const pdfSample = dataBuffer.slice(0, 100000).toString('latin1');
      const countMatch = pdfSample.match(/\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/);
      if (countMatch) {
        pagesCount = parseInt(countMatch[1], 10);
      }
    }

    if (!edition && title) {
      edition = this.extractEditionPattern(title);
    }

    // Calibre Extract ISBN adaptation: Scan PDF text with page budgeting (first 10, then last 5)
    if (!isbn) {
      try {
        const scanned = await textIsbnScannerService.scanPdf(dataBuffer);
        if (scanned?.isbn) {
          isbn = scanned.isbn;
          isbn10 = scanned.isbn10;
          isbn13 = scanned.isbn13;
        }
      } catch (scanErr) {
        console.warn(`[EmbeddedMetadataExtractor] PDF text ISBN scan warning for ${filePath}:`, scanErr);
      }
    }

    return {
      title,
      authors,
      publisher,
      publicationYear,
      edition,
      pagesCount,
      description,
      language,
      isbn,
      isbn10,
      isbn13,
    };
  }

  /**
   * Helper to detect edition phrases in Arabic and English text
   */
  static extractEditionPattern(text?: string): string | undefined {
    if (!text) return undefined;

    // Arabic edition patterns: الطبعة الثانية, ط 2, طبعة خاصة...
    const arMatch = text.match(/(?:^|[^\p{L}\d])(الطبعة\s+(?:الأولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|السابعة|الثامنة|التاسعة|العاشرة|الحادية\s+عشرة|الثانية\s+عشرة|\d+)|ط\s*\d+|طبعة\s+(?:مزيدة\s+ومنقحة|جديدة|خاصة))(?:[^\p{L}\d]|$)/u);
    if (arMatch) {
      return arMatch[1].trim();
    }

    // English edition patterns: 2nd Edition, 3rd ed., Second Edition...
    const enMatch = text.match(/(?:^|[^\w])(\d+(?:st|nd|rd|th)\s+(?:ed(?:ition)?|revised\s+edition)|(?:First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth)\s+(?:Edition|Ed\.)|(?:Edition|Ed\.)\s+\d+|Revised\s+(?:and\s+Expanded\s+)?Edition|International\s+(?:Student\s+)?Edition)(?:[^\w]|$)/i);
    if (enMatch) {
      return enMatch[1].trim();
    }

    return undefined;
  }

  /**
   * EPUB Metadata & Cover Extraction via yauzl
   */
  private static async extractFromEpub(filePath: string): Promise<EmbeddedBookMetadata | null> {
    return new Promise((resolve) => {
      yauzl.open(filePath, { lazyEntries: true, autoClose: false }, (err: unknown, zipfile: yauzl.ZipFile) => {
        if (err || !zipfile) {
          resolve(null);
          return;
        }

        const entries: Record<string, yauzl.Entry> = {};
        let opfPath: string | null = null;
        const coverHref: string | null = null;
        let opfDir = '';
        let totalTextBytes = 0;

        zipfile.readEntry();

        zipfile.on('entry', (entry: yauzl.Entry) => {
          entries[entry.fileName] = entry;

          if (/\.(?:x?html?)$/i.test(entry.fileName)) {
            totalTextBytes += (entry.uncompressedSize || 0);
          }

          // Check if this is the container
          if (entry.fileName === 'META-INF/container.xml') {
            this.readZipEntry(zipfile, entry).then((buf) => {
              const xml = buf.toString('utf8');
              const match = xml.match(/full-path="([^"]+)"/i);
              if (match) {
                opfPath = match[1];
                opfDir = path.posix.dirname(opfPath);
                if (opfDir === '.') opfDir = '';
              }
              zipfile.readEntry();
            });
            return;
          }

          zipfile.readEntry();
        });

        zipfile.on('end', async () => {
          // If we found an OPF path, parse it
          if (!opfPath) {
            // Fallback: look for any .opf entry
            opfPath = Object.keys(entries).find((k) => k.endsWith('.opf')) || null;
            if (opfPath) {
              opfDir = path.posix.dirname(opfPath);
              if (opfDir === '.') opfDir = '';
            }
          }

          if (!opfPath || !entries[opfPath]) {
            resolve(null);
            return;
          }

          try {
            const opfBuf = await this.readZipEntry(zipfile, entries[opfPath]);
            const opfXml = opfBuf.toString('utf8');

            const titleMatch = opfXml.match(/<dc:title[^>]*>([^<]+)<\/dc:title>/i);
            const title = titleMatch ? titleMatch[1].trim() : undefined;

            const authorMatches = [...opfXml.matchAll(/<dc:creator[^>]*>([^<]+)<\/dc:creator>/gi)];
            const rawAuthors = authorMatches.map((m) => m[1].trim()).filter(Boolean);
            const authors = rawAuthors.flatMap((a) => FilenameParser.splitMultiAuthors(a)).filter((a) => !isPlaceholderAuthor(a));

            const publisherMatch = opfXml.match(/<dc:publisher[^>]*>([^<]+)<\/dc:publisher>/i);
            const publisher = publisherMatch ? publisherMatch[1].trim() : undefined;

            const dateMatch = opfXml.match(/<dc:date[^>]*>(18\d{2}|19\d{2}|20\d{2})/i);
            const publicationYear = dateMatch ? parseInt(dateMatch[1], 10) : undefined;

            const langMatch = opfXml.match(/<dc:language[^>]*>([^<]+)<\/dc:language>/i);
            const language = langMatch ? langMatch[1].trim() : undefined;

            const descMatch = opfXml.match(/<dc:description[^>]*>([^<]+)<\/dc:description>/i);
            const description = descMatch ? descMatch[1].trim() : undefined;

            // Find ISBN in dc:identifier
            const idMatches = [...opfXml.matchAll(/<dc:identifier[^>]*>([^<]+)<\/dc:identifier>/gi)];
            let isbn: string | undefined;
            let isbn10: string | undefined;
            let isbn13: string | undefined;
            for (const idm of idMatches) {
              const clean = idm[1].replace(/urn:isbn:/i, '').replace(/[-\s]/g, '').trim();
              if (isValidIsbn(clean)) {
                isbn = clean;
                if (clean.length === 10) {
                  isbn10 = clean;
                  isbn13 = isbn10ToIsbn13(clean) || undefined;
                } else if (clean.length === 13) {
                  isbn13 = clean;
                }
                break;
              }
            }

            // Calibre Extract ISBN adaptation: If not found in dc:identifier, scan EPUB spine files
            if (!isbn) {
              try {
                const scanned = await textIsbnScannerService.scanEpub(filePath);
                if (scanned?.isbn) {
                  isbn = scanned.isbn;
                  isbn10 = scanned.isbn10;
                  isbn13 = scanned.isbn13;
                }
              } catch (scanErr) {
                console.warn(`[EmbeddedMetadataExtractor] EPUB spine text ISBN scan warning for ${filePath}:`, scanErr);
              }
            }

            // Robust 5-Tier Cover Image resolution
            let coverBuffer: Buffer | undefined;
            let coverMimeType: string | undefined;
            try {
              const coverResult = await EpubCoverExtractor.extractCover(filePath);
              if (coverResult.success && coverResult.coverBuffer) {
                coverBuffer = coverResult.coverBuffer;
                coverMimeType = coverResult.coverMimeType;
              }
            } catch (coverErr) {
              console.warn(`[EmbeddedMetadataExtractor] EPUB cover extraction warning for ${filePath}:`, coverErr);
            }

            // Extract sample text from first XHTML/HTML document for content-based language detection
            let chapterText = '';
            const htmlEntry = Object.keys(entries).find((k) => k.endsWith('.xhtml') || k.endsWith('.html') || k.endsWith('.htm'));
            if (htmlEntry && entries[htmlEntry]) {
              try {
                const chapBuf = await this.readZipEntry(zipfile, entries[htmlEntry]);
                chapterText = chapBuf.toString('utf8').replace(/<[^>]+>/g, ' ').slice(0, 4000);
              } catch {}
            }

            const rawLang = langMatch ? langMatch[1].trim() : undefined;
            const langDetect = languageDetectorService.detectLanguage({
              contentSample: chapterText,
              embeddedLanguage: rawLang,
              title,
              description,
              author: authors[0],
            });
            const detectedLanguage = langDetect.isReliable ? langDetect.language : undefined;

            // Extract edition from schema:bookEdition or description or title
            const edMatch = opfXml.match(/<meta\s+property="schema:bookEdition"[^>]*>([^<]+)<\/meta>/i);
            let edition = edMatch ? edMatch[1].trim() : undefined;
            if (!edition) {
              edition = this.extractEditionPattern(title) || this.extractEditionPattern(description);
            }

            // Extract pagesCount from schema:numberOfPages or dc:extent or uncompressed text byte estimation
            const pagesMatch = opfXml.match(/<(?:meta[^>]+(?:property|name)="schema:numberOfPages"[^>]*>|dc:extent[^>]*>)[^0-9]*?(\d+)/i);
            let pagesCount = pagesMatch ? parseInt(pagesMatch[1], 10) : undefined;
            if (!pagesCount && totalTextBytes > 0) {
              // Standard Adobe Digital Editions (ADE) & Calibre algorithm: 1 page ~= 1024 bytes uncompressed text
              pagesCount = Math.max(1, Math.round(totalTextBytes / 1024));
            }
            if (!pagesCount) {
              const spineItems = [...opfXml.matchAll(/<itemref\b[^>]*>/gi)];
              if (spineItems.length > 0) {
                pagesCount = Math.max(1, spineItems.length * 15);
              }
            }

            resolve({
              title,
              authors,
              publisher,
              publicationYear,
              edition,
              pagesCount,
              isbn,
              isbn10,
              isbn13,
              language: detectedLanguage,
              description,
              coverBuffer,
              coverMimeType,
            });
          } catch (e) {
            resolve(null);
          } finally {
            try {
              zipfile.close();
            } catch {}
          }
        });
      });
    });
  }

  /**
   * Public static helper for direct EPUB cover extraction
   */
  private static async extractFromDocx(filePath: string): Promise<EmbeddedBookMetadata | null> {
    const bytes = new Uint8Array(await fs.promises.readFile(filePath));
    const core = extractDocxCoreMetadata(bytes);
    const langDetect = languageDetectorService.detectLanguage({
      title: core.title,
      author: core.creator,
      contentSample: core.plainTextPreview || '',
      embeddedLanguage: core.language,
    });
    return {
      title: core.title,
      authors: core.creator ? [core.creator] : [],
      description: core.description,
      language: langDetect.language,
    };
  }

  public static async extractEpubCover(filePath: string) {
    return EpubCoverExtractor.extractCover(filePath);
  }

  private static readZipEntry(zipfile: yauzl.ZipFile, entry: yauzl.Entry): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      zipfile.openReadStream(entry, (err: unknown, stream: import('node:stream').Readable) => {
        if (err || !stream) {
          reject(err);
          return;
        }
        const chunks: Buffer[] = [];
        stream.on('data', (c: Buffer) => chunks.push(c));
        stream.on('end', () => resolve(Buffer.concat(chunks)));
        stream.on('error', (e: unknown) => reject(e));
      });
    });
  }
}
