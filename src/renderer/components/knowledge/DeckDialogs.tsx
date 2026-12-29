import React, { useId, useState } from 'react';
import { deckDisplayName } from '../../../shared/deck-display-name';
import type { DeckTreeNode } from '../../../shared/srs';
import type { TranslationKey } from '../../translations';
import { useThemeLanguage } from '../context/WorkspaceContext';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ChoiceCard } from './ChoiceCard';

const FIELD = 'w-full rounded-xl border border-border bg-surface-raised px-3 py-2.5 text-sm text-text focus-visible:outline-2 focus-visible:outline-focus';

/** The deck with all decks inside it. */
function withInside(deck: DeckTreeNode): DeckTreeNode[] {
  return [deck, ...deck.children.flatMap(withInside)];
}

function useDeckNames() {
  const { t } = useThemeLanguage();
  return {
    name: (deck: { id: string; name: string }) => deckDisplayName(deck, t('highlightCardDefaultDeck')),
    path: (deck: DeckTreeNode) => (deck.parentId ? deck.fullName : deckDisplayName(deck, t('highlightCardDefaultDeck'))),
  };
}

function Ends({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const { t } = useThemeLanguage();
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
      {children}
    </div>
  );
}

function Failed({ message }: { message: string | null }) {
  return message ? <p role="alert" className="text-sm leading-relaxed text-danger">{message}</p> : null;
}

/** REV-12: a new deck, or another name for one. */
export function DeckNameDialog({ deck, decks, onClose, onSave }: {
  /** Null for a new deck. */ deck: DeckTreeNode | null; decks: DeckTreeNode[]; onClose: () => void;
  onSave: (name: string, parentId: string | null) => Promise<unknown>;
}) {
  const { t, dir } = useThemeLanguage();
  const names = useDeckNames();
  const [name, setName] = useState(deck?.name ?? '');
  const [parentId, setParentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setFailed(null);
    try {
      await onSave(name.trim(), parentId || null);
    } catch {
      setFailed(t('deckSaveFailed'));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={deck ? t('deckRenameTitle', { name: names.name(deck) }) : t('deckNewTitle')} size="sm">
      <form dir={dir} className="space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
        <label className="block space-y-1.5 text-sm">
          <span className="font-semibold">{t('deckFieldName')}</span>
          <input type="text" data-deck-create-name={deck ? undefined : true} data-deck-rename-name={deck ? true : undefined} value={name} dir="auto" autoFocus onChange={event => setName(event.target.value)} className={FIELD} />
        </label>
        {!deck && (
          <label className="block space-y-1.5 text-sm">
            <span className="font-semibold">{t('deckFieldInside')}</span>
            <select data-deck-create-parent value={parentId} onChange={event => setParentId(event.target.value)} className={FIELD}>
              <option value="">{t('deckTopLevel')}</option>
              {decks.map(row => <option key={row.id} value={row.id}>{names.path(row)}</option>)}
            </select>
          </label>
        )}
        <Failed message={failed} />
        <Ends onClose={onClose}>
          <Button type="submit" data-deck-create-btn={deck ? undefined : true} data-deck-rename-btn={deck ? true : undefined} loading={busy} disabled={!name.trim()}>{deck ? t('deckRenameSave') : t('deckNewSave')}</Button>
        </Ends>
      </form>
    </Modal>
  );
}

/** REV-12: a deck into another deck. */
export function DeckMoveDialog({ deck, decks, onClose, onSave }: { deck: DeckTreeNode; decks: DeckTreeNode[]; onClose: () => void; onSave: (parentId: string | null) => Promise<unknown> }) {
  const { t, dir } = useThemeLanguage();
  const names = useDeckNames();
  const [parentId, setParentId] = useState(deck.parentId ?? '');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const own = new Set(withInside(deck).map(row => row.id));
  const save = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await onSave(parentId || null);
    } catch {
      setFailed(t('deckSaveFailed'));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('deckMoveTitle', { name: names.name(deck) })} size="sm">
      <div dir={dir} className="space-y-4">
        <label className="block space-y-1.5 text-sm">
          <span className="font-semibold">{t('deckFieldInside')}</span>
          <select data-deck-move-parent value={parentId} onChange={event => setParentId(event.target.value)} className={FIELD}>
            <option value="">{t('deckTopLevel')}</option>
            {decks.filter(row => !own.has(row.id)).map(row => <option key={row.id} value={row.id}>{names.path(row)}</option>)}
          </select>
        </label>
        <Failed message={failed} />
        <Ends onClose={onClose}>
          <Button data-deck-move-btn loading={busy} onClick={() => void save()}>{t('deckMoveSave')}</Button>
        </Ends>
      </div>
    </Modal>
  );
}

/** REV-04: what happens to the cards is the question, and it is asked in words. */
export function DeckDeleteDialog({ deck, decks, onClose, onDelete }: {
  deck: DeckTreeNode; decks: DeckTreeNode[]; onClose: () => void;
  /** The deck that takes the cards, or null when they are deleted too. */ onDelete: (keepIn: string | null) => Promise<unknown>;
}) {
  const { t, dir, lang } = useThemeLanguage();
  const names = useDeckNames();
  const group = useId();
  const inside = withInside(deck).slice(1);
  const own = new Set([deck.id, ...inside.map(row => row.id)]);
  const places = decks.filter(row => !own.has(row.id));
  const filtered = deck.kind !== 'normal';
  const count = deck.totalCardsCount;
  const asks = !filtered && count > 0;
  const [keep, setKeep] = useState(places.length > 0);
  const [keepIn, setKeepIn] = useState(places[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const cards = t(`deckHolds_${new Intl.PluralRules(lang).select(count)}` as TranslationKey, { count: count.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US') });
  const holds = filtered ? t('deckDeleteFiltered')
    : [count ? cards : t('deckHoldsNone'), inside.length ? t('deckHoldsInside', { names: inside.map(row => t('quotedName', { name: row.name })).join(lang === 'ar' ? '، ' : ', ') }) : ''].filter(Boolean).join(' ');
  const remove = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await onDelete(asks && keep ? keepIn : null);
    } catch {
      setFailed(t('deckDeleteFailed'));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t('deckDeleteTitle', { name: names.name(deck) })} description={holds} size="lg">
      <div dir={dir} data-deck-delete-dialog className="space-y-4">
        {asks && (
          <div role="radiogroup" aria-label={t('deckDeleteQuestion')} className="space-y-2.5">
            <ChoiceCard name={group} data-deck-delete-keep checked={keep} disabled={!places.length} onChoose={() => setKeep(true)} title={t('deckDeleteKeep')} hint={places.length ? t('deckDeleteKeepHint') : t('deckDeleteKeepNone')}>
              <select data-deck-delete-to aria-label={t('deckDeleteTo')} value={keepIn} onChange={event => setKeepIn(event.target.value)} className={FIELD}>
                {places.map(row => <option key={row.id} value={row.id}>{names.path(row)}</option>)}
              </select>
            </ChoiceCard>
            <ChoiceCard name={group} data-deck-delete-cards checked={!keep} onChoose={() => setKeep(false)} title={t('deckDeleteCards')} hint={t('deckDeleteCardsHint')} />
          </div>
        )}
        <Failed message={failed} />
        <Ends onClose={onClose}>
          <Button variant="danger" data-deck-delete-btn loading={busy} onClick={() => void remove()}>{t('deckDeleteSave')}</Button>
        </Ends>
      </div>
    </Modal>
  );
}
