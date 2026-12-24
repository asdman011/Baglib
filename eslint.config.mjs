import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    settings: { next: { rootDir: 'src/renderer/' } },
  },
  {
    // These Node/Electron entry points run as CommonJS, unlike application TS.
    files: ['**/*.cjs', 'scripts/copy-pdfjs-assets.js', 'scripts/test-runner.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // KEY-589: Stop home screen and core layout files from statically pulling deferred heavy screen
    // folders or CodeMirror/BlockSuite editors into the startup bundle. Use React.lazy(() => import(...))
    // or move tiny helpers into src/renderer/libs|hooks|utils or src/shared.
    files: [
      'src/renderer/components/layout/AppLayout.tsx',
      'src/renderer/components/layout/DeferredOverlays.tsx',
      'src/renderer/components/layout/Titlebar.tsx',
      'src/renderer/components/layout/WorkspaceTabs.tsx',
      'src/renderer/components/layout/StatusBar.tsx',
      'src/renderer/components/tours/TourHost.tsx',
      'src/renderer/components/layout/SupportSheet.tsx',
      'src/renderer/components/layout/MainCanvas.tsx',
      'src/renderer/components/dashboard/HomeDashboardView.tsx',
      'src/renderer/components/dashboard/QuickNoteScratchpad.tsx',
      'src/renderer/components/dashboard/TodayStudyPanel.tsx',
      'src/renderer/components/dashboard/DashboardCalendarModule.tsx',
      'src/renderer/components/dashboard/DashboardEssentialStats.tsx',
      'src/renderer/components/dashboard/KhatmahDashboardModule.tsx',
      'src/renderer/components/dashboard/AthanDashboardModule.tsx',
      'src/renderer/components/dashboard/ActiveReadsModule.tsx',
      'src/renderer/components/dashboard/ReadingAnalyticsModule.tsx',
      'src/renderer/components/dashboard/StudyInsightsModule.tsx',
      'src/renderer/components/dashboard/StudyProgressPanel.tsx',
      'src/renderer/components/dashboard/ReviseNextList.tsx',
      'src/renderer/components/actions/ActionOverlays.tsx',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '../reader/*',
                '../feed/*',
                '../statistics/*',
                '../knowledge/*',
                '../security/*',
                '../ai/*',
                '../research/*',
                '../sunnah/*',
                '../quran/*',
                '../poetry/*',
                '../lectures/*',
                '../courses/*',
                '../notes/StudyNoteEditor',
                '../notes/study-note-live-preview',
                '../notes/slash-search-extension',
                '../notes/QuickNoteFrameHost',
                '../notes/KnowledgeGraph',
                '@codemirror/*',
              ],
              message:
                'Do not statically import deferred screens or heavy editors into layout/home core files; use React.lazy(() => import(...)) or a lightweight helper (KEY-589).',
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "**/.next/**",
    "**/out/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "repos/**",
    ".baglib-data/**",
    "dist/**",
    "release/**",
    "src/renderer/public/**",
    "assets/**",
    "public/vendor/**",
    "libgen-calibre-store-plugin-main/**",
    "research-editor/**",
    // KEY-793: the old guides, kept as they were.
    "docs/features/archive/**",
  ]),
]);

export default eslintConfig;
