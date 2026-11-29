/** How far an Anki package import or export is (KEY-485). */
export type AnkiPackageStage = 'reading' | 'media' | 'notes' | 'cards' | 'history' | 'packing';
export interface AnkiPackageProgress { stage: AnkiPackageStage; done: number; total: number }
