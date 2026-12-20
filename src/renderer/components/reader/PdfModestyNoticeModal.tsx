'use client';

import React from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { useThemeLanguage } from '../context/WorkspaceContext';

export interface PdfModestyNoticeModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Calm, one-time notice shown whenever the user turns the modesty filter ON
 * for a PDF from the reader's ⋯ menu (KEY-685).
 */
export const PdfModestyNoticeModal: React.FC<PdfModestyNoticeModalProps> = ({ open, onClose }) => {
  const { t, dir } = useThemeLanguage();
  return (
    <Modal open={open} onClose={onClose} size="sm" title={t('readerModestyPdfNoticeTitle')}>
      <div dir={dir} data-pdf-modesty-notice className="space-y-3 text-start">
        <p className="text-sm leading-relaxed text-text">
          {t('readerModestyPdfNoticeBody')}
        </p>
        <p className="text-xs leading-relaxed text-text-muted">
          {t('readerModestyPdfNoticeTip')}
        </p>
        <div className="flex justify-end pt-1">
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-pdf-modesty-notice-dismiss
            onClick={onClose}
          >
            {t('readerModestyPdfNoticeGotIt')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
