'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { deleteSource, moveSource, renameDeck } from '@/app/actions/manage';
import { Button } from '@/components/ui/Button';
import { EmptyBlock } from '@/components/ui/EmptyBlock';
import { t } from '@/copy/zh-CN';
import { hasSources, libraryGroups, librarySubtitle, type LibraryRow } from '@/lib/derive/library';
import type { DeckSummary, LibraryView, ManageFrame, SearchFrameView } from '@/lib/view/types';
import { LibraryGroup } from './LibraryGroup';
import { LibrarySearch } from './LibrarySearch';
import { DeleteSourceDialog, MoveSourceDialog, RenameDeckDialog } from '@/components/manage/SourceDialogs';
import styles from './LibraryScreen.module.css';

type SourceDialog =
  | { kind: 'rename'; deck: DeckSummary; initialName?: string }
  | { kind: 'move'; row: LibraryRow; deck: DeckSummary }
  | { kind: 'delete'; row: LibraryRow; deck: DeckSummary };

type FocusTarget = { kind: 'source'; id: string } | { kind: 'import' };

function rowOf(view: LibraryView, sourceId: string): { row: LibraryRow; deck: DeckSummary } | null {
  for (const group of libraryGroups(view)) {
    const row = group.rows.find((entry) => entry.id === sourceId);
    if (row) {
      const deck = view.groups.find((entry) => entry.deck.id === row.deckId)!.deck;
      return { row, deck };
    }
  }
  return null;
}

export function LibraryScreen({ view, initialManage, searchFrame }: { view: LibraryView; initialManage?: ManageFrame; searchFrame?: SearchFrameView }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [pendingFocus, setPendingFocus] = useState<FocusTarget | null>(null);
  const [pendingMoveFocus, setPendingMoveFocus] = useState<{ sourceId: string; deckId: string } | null>(null);
  const [dialog, setDialog] = useState<SourceDialog | null>(() => {
    if (initialManage?.kind === 'rename-deck') {
      const deck = view.groups.find((group) => group.deck.id === initialManage.deckId)?.deck;
      return deck ? { kind: 'rename', deck, initialName: initialManage.name } : null;
    }
    if (initialManage?.kind === 'move-source' || initialManage?.kind === 'delete-source') {
      const found = rowOf(view, initialManage.sourceId);
      return found ? { kind: initialManage.kind === 'move-source' ? 'move' : 'delete', ...found } : null;
    }
    return null;
  });

  const hiddenCount = view.groups.flatMap((group) => group.sources).filter((source) => hidden.has(source.id)).length;
  const effective: LibraryView = {
    ...view,
    sourceCount: Math.max(0, view.sourceCount - hiddenCount),
    groups: view.groups.map((group) => ({
      ...group,
      sources: group.sources.filter((source) => !hidden.has(source.id)),
    })),
  };
  const groups = libraryGroups(effective);
  const title = <h1 className={styles.title} data-testid="lb-title">{t('library.title')}</h1>;

  useEffect(() => {
    if (!pendingFocus) return;
    const frame = requestAnimationFrame(() => {
      if (pendingFocus.kind === 'source') {
        const row = document.querySelector<HTMLElement>(
          `[data-testid="mg-source-row"][data-source-id="${CSS.escape(pendingFocus.id)}"]`);
        // Running rows have no management button; focus the row link itself (SPEC §5.8).
        const target = row?.querySelector<HTMLElement>('[data-testid="mg-source-manage"]')
          ?? row?.querySelector<HTMLElement>('[data-testid="lb-row"]');
        target?.focus();
      } else {
        document.querySelector<HTMLElement>('[data-testid="lb-import"], [data-testid="lb-empty-cta"]')?.focus();
      }
      setPendingFocus(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingFocus, hidden]);

  useEffect(() => {
    if (!pendingMoveFocus) return;
    const found = view.groups
      .flatMap((group) => group.sources.map((source) => ({ group, source })))
      .find((entry) => entry.source.id === pendingMoveFocus.sourceId);
    if (!found || found.group.deck.id !== pendingMoveFocus.deckId) return;
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-testid="mg-source-row"][data-source-id="${CSS.escape(pendingMoveFocus.sourceId)}"] [data-testid="mg-source-manage"]`)?.focus();
      setPendingMoveFocus(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [view, pendingMoveFocus]);

  function deckFor(row: LibraryRow): DeckSummary {
    return view.groups.find((group) => group.deck.id === row.deckId)!.deck;
  }

  function openMove(row: LibraryRow) {
    setDialog({ kind: 'move', row, deck: deckFor(row) });
  }

  function openRename(row: LibraryRow) {
    setDialog({ kind: 'rename', deck: deckFor(row) });
  }

  function openDelete(row: LibraryRow) {
    setDialog({ kind: 'delete', row, deck: deckFor(row) });
  }

  function isLastSourceInDeck(row: LibraryRow): boolean {
    return groups.flatMap((group) => group.rows).filter((entry) => entry.deckId === row.deckId).length <= 1;
  }

  function nextAfterDelete(row: LibraryRow): FocusTarget {
    const rows = groups.flatMap((group) => group.rows);
    const index = rows.findIndex((entry) => entry.id === row.id);
    const next = rows[index + 1];
    return next ? { kind: 'source', id: next.id } : { kind: 'import' };
  }

  if (!hasSources(effective)) return <div className={styles.page}>
    <header className={styles.header} data-testid="lb-hdr"><div>{title}</div></header>
    <LibrarySearch frameState={searchFrame}>
      <EmptyBlock data-testid="lb-empty" titleTestId="lb-empty-title" bodyTestId="lb-empty-body"
        title={t('library.empty.title')} body={t('library.empty.body')}
        action={<Button href="/import" data-testid="lb-empty-cta">{t('action.import')}</Button>} />
    </LibrarySearch>
  </div>;

  return <div className={styles.page}>
    <header className={styles.header} data-testid="lb-hdr">
      <div>{title}<p className={styles.sub} data-testid="lb-sub">{librarySubtitle(effective)}</p></div>
      <Button href="/import" className={styles.importButton} data-testid="lb-import">{t('action.import')}</Button>
    </header>
    <LibrarySearch frameState={searchFrame}>
      {groups.map(group => <LibraryGroup key={group.deck} group={group}
        initialSourceId={initialManage?.kind === 'source-menu' ? initialManage.sourceId : undefined}
        onMove={openMove} onRename={openRename} onDelete={openDelete} />)}
    </LibrarySearch>
    {dialog?.kind === 'rename' && <RenameDeckDialog deck={dialog.deck} initialName={dialog.initialName}
      otherDeckNames={view.decks.filter((deck) => deck.id !== dialog.deck.id).map((deck) => deck.name)}
      onClose={() => setDialog(null)}
      onRename={async (name) => {
        const result = await renameDeck(dialog.deck.id, name);
        if (result.ok) {
          setDialog(null);
          router.refresh();
        }
        return result;
      }} />}
    {dialog?.kind === 'move' && <MoveSourceDialog source={dialog.row} currentDeck={dialog.deck}
      decks={view.decks}
      onClose={() => setDialog(null)}
      onMove={async (deckId) => {
        const result = await moveSource(dialog.row.id, deckId);
        if (result.ok) {
          setDialog(null);
          setPendingMoveFocus({ sourceId: dialog.row.id, deckId });
          router.refresh();
        }
        return result;
      }} />}
    {dialog?.kind === 'delete' && <DeleteSourceDialog source={dialog.row} deck={dialog.deck}
      lastInDeck={isLastSourceInDeck(dialog.row)}
      onClose={() => setDialog(null)}
      onDelete={async () => {
        const result = await deleteSource(dialog.row.id);
        if (result.ok) {
          const target = nextAfterDelete(dialog.row);
          setHidden((previous) => new Set(previous).add(dialog.row.id));
          setPendingFocus(target);
          setDialog(null);
          router.refresh();
        }
        return result;
      }} />}
  </div>;
}
