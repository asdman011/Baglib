import type React from 'react';
import { ElectronAPI } from '@preload/index';

declare global {
  interface Window {
    electronAPI: ElectronAPI;
    baglib?: {
      extensions: ElectronAPI['browserExtensions'];
    };
  }
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'browser-action-list': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & { partition?: string; alignment?: string; tab?: number | string },
        HTMLElement
      >;
    }
  }
}
