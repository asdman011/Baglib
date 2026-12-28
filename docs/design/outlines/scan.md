# 03b · Scan and paper books

<!-- Written by docs/design/tools/design.mjs. Do not edit by hand: answers go into designs.json, words into the design itself. -->

The phone as a camera, shelves, places and numbers.

- **State:** approved and built
- **Design:** https://claude.ai/artifact/3jCgBB1BaKUtfwuWspK2R8 (private to the user) · saved 2026-12-28, version 1798417017-5233
- **Plan:** [feature - Add Material and Document Scanner](../../../docs/features/feature%20-%20Add%20Material%20and%20Document%20Scanner.md)
- **Pictures:** 60. A name in `this form` is a picture: `docs/design/previews/scan/<name>.webp`. Its page is `docs/design/canvases/scan/<name>.dc.html`, and online it is `<design>#artboard-<name>`.

## Pages

### Overview

- Overview · `Main`

### English

**Scan a document. One click, then only the camera**

- Scan document: computer · `ScanStart` `ar-ScanStart`
- Phone: the first time only · replaced by the built screen · `PhoneFirst` `ar-PhoneFirst`
- Phone: page after page · replaced by the built screen · `PhonePages` `ar-PhonePages`
- Scan document: pages arrive · `ScanPages` `ar-ScanPages`
- A page is tapped: trim, tilt or turn it · replaced by the built screen · `ScanEdit` `ar-ScanEdit`
- The document is in the library · `ScanDone` `ar-ScanDone`

**Physical books. Choose once, then only the camera**

- Physical books: computer · replaced by the built screen · `BooksStart` `ar-BooksStart`
- Phone: cover after cover · replaced by the built screen · `PhoneCovers` `ar-PhoneCovers`
- The list fills by itself · `BooksList` `ar-BooksList`
- One shelf for all: pick or type · `BooksPick` `ar-BooksPick`
- The numbers follow by themselves · `BooksShelf` `ar-BooksShelf`
- A click opens the book in its place · `BookOpen` `ar-BookOpen`
- The same details, drawn at full length to show every field · `BookAll` `ar-BookAll`
- Book details: the place is now a shelf and a number · `DetailsPlace` `ar-DetailsPlace`
- Only for larger libraries: a room or a wing · `DetailsRoom` `ar-DetailsRoom`

**The phone, as built after your try on 28 December**

- The first time: open the camera · `built-phone-01-first` `ar-built-phone-01-first`
- The camera, between thin bars · `built-phone-02-camera` `ar-built-phone-02-camera`
- One is taken; the next can follow · `built-phone-03-taken` `ar-built-phone-03-taken`
- Title page of this book, in yellow · `built-phone-04-title-page`
- All pictures · `built-phone-05-pictures` `ar-built-phone-05-pictures`
- One picture: retake, turn, trim, delete · `built-phone-06-one` `ar-built-phone-06-one`
- Turned · `built-phone-07-turned` `ar-built-phone-07-turned`
- Trim · `built-phone-08-trim` `ar-built-phone-08-trim`
- Trimmed · `built-phone-09-trimmed` `ar-built-phone-09-trimmed`
- Deleted, with Undo · `built-phone-10-deleted` `ar-built-phone-10-deleted`
- The title page in the list · `built-phone-11-title-in-list`
- Retake · `built-phone-12-retake` `ar-built-phone-12-retake`
- The end · `built-phone-13-end` `ar-built-phone-13-end`

**The computer, as built**

- Physical books: the i beside the cover picture · `built-books-01-start`
- The list fills by itself · `built-books-02-list`

### العربية

**الحاسوب كما بُني**

- الصفحات تصل · `ar-built-scan-01-pages`
- تدوير الصورة · `ar-built-scan-02-turn`
- تدوير الصورة كاملة · `ar-built-scan-03-turn-whole`
