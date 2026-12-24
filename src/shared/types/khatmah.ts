export interface KhatmahConfig {
  title: string;
  script: string;
  layout: string;
  startDate: string;
  mode: 'duration' | 'date' | 'pages' | 'juz';
  durationDays: number;
  targetDate: string;
  pagesPerSession: number;
  sessionsPerDay: number;
  juzPerDay: number;
  automatic: boolean;
  /** `prayer`: after that prayer instead of at `time`; `each`: after each of the five prayers, until its share is read. */
  reminder: { enabled: boolean; time: string; language: 'ar' | 'en'; prayer?: WirdPrayer; each?: boolean };
  /** The one plan that is the daily wird. */
  daily?: boolean;
  /** How many days the wird was set to take: 7 follows the manzils, 30 the juz, 60 the hizbs. */
  goal?: number;
  /** The wird begins at this page. */
  startPage?: number;
  /** Show the day's share as five parts, one with each prayer. */
  prayers?: boolean;
}
export type WirdPrayer = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
/** What the wird's own settings hold. `startPage` is null to go on from where the reader is. */
export interface WirdSettings { goal: number; startPage: number | null; prayers: boolean; reminder: KhatmahConfig['reminder'] }

export interface KhatmahBinding {
  script: string;
  layout: string;
  profile: 'hafs' | 'warsh';
  adapted: boolean;
  totalPages: number;
  juzPages: number[];
  juzEndPages: number[];
  /** The last page of each quarter of a hizb and of each manzil; plans made before the daily wird have none. */
  rubEndPages?: number[];
  manzilEndPages?: number[];
}

export interface KhatmahPlan extends KhatmahConfig {
  id: string;
  binding: KhatmahBinding;
  paused: boolean;
  reads: { page: number; date: string }[];
  remindedOn?: string;
  remindedSlot?: string;
}

export interface KhatmahState { plans: KhatmahPlan[]; notificationsSupported: boolean; }
export type KhatmahMutation =
  | { action: 'create'; config: KhatmahConfig }
  | { action: 'daily'; settings: WirdSettings; script: string; layout: string; title: string }
  | { action: 'edit'; id: string; config: KhatmahConfig }
  | { action: 'pause'; id: string; paused: boolean }
  | { action: 'delete'; id: string }
  | { action: 'mark'; id: string; pages: number[]; read: boolean; script: string; layout: string };

export interface KhatmahStats {
  completed: number;
  percent: number;
  streak: number;
  todayPages: number[];
  /** All of today's share, read or not. */
  todayShare: number[];
  readToday: number;
  targetDate: string;
  forecastDate: string;
  schedule: 'ahead' | 'on-track' | 'behind';
  daysRemaining: number;
  future: boolean;
}
