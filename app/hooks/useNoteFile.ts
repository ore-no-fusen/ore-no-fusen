/**
 * ノートファイルのCRUD操作を管理するカスタムHook
 *
 * 責務:
 * - ファイル読み込み
 * - 自動保存（800msデバウンス）
 * - フロントマター管理
 * - リネーム検知
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import * as Sentry from '@sentry/nextjs';
import { invoke } from '@tauri-apps/api/core';
import { readNote, saveNote, Note, NoteMeta } from '@/app/api/notes';
import { trackLocalUsage, trackLocalUsageOnce } from '@/app/utils/localUsageFeatures';
import { splitFrontMatter, updateFrontmatterValue, removeFrontmatterKey } from '@/app/utils/splitFrontMatter';
import { pathsEqual } from '@/app/utils/pathUtils';

const ORIGINAL_NOTE_UNREADABLE = '古い名前での再作成を止めました';

export type UseNoteFileOptions = {
    path: string | null;
    isNew: boolean;
    onPathChange?: (newPath: string) => void;
    /** 自動保存が全リトライ失敗したときに呼ばれるコールバック */
    onSaveError?: () => void;
};


type SaveIssue = { path: string; body: string; conflict: boolean; allowRename: boolean };
const isSaveConflict = (error: unknown) => /古い画面(?:から)?の保存を止めました/.test(String(error));

export type UseNoteFileReturn = {
    saveIssue: SaveIssue | null;
    dismissSaveIssue: () => void;
    retrySave: () => Promise<boolean>;
    note: Note | null;
    content: string;
    rawFrontmatter: string;
    loading: boolean;
    savePending: boolean;
    recoveryBody: string | null;
    saveAsNewNote: () => Promise<boolean>;

    loadNote: (forceReload?: boolean) => Promise<string>;
    saveNoteContent: (body: string, frontmatter: string, allowRename: boolean) => Promise<boolean>;
    updateFrontmatter: (key: string, value: any) => void;
    removeFrontmatter: (key: string) => void;
    setSavePending: (pending: boolean) => void;
    setContent: (content: string) => void;
    setRawFrontmatter: React.Dispatch<React.SetStateAction<string>>;
    hydrateLoadedContent: (path: string, rawContent: string, meta?: Partial<NoteMeta>) => string;
    pathRef: React.MutableRefObject<string | null>; // 同期アクセス用（stale closure 対策）
};

export function useNoteFile({ path, isNew, onPathChange, onSaveError }: UseNoteFileOptions): UseNoteFileReturn {

    const [note, setNote] = useState<Note | null>(null);
    const [content, setContent] = useState<string>('');
    const [rawFrontmatter, setRawFrontmatter] = useState<string>('');
    // 既存ノートは最初からロード中扱い（pool window で一瞬空エディタが映るのを防ぐ）
    const [loading, setLoading] = useState<boolean>(!!path && !isNew);
    const [savePending, setSavePending] = useState(false);
    const [saveIssue, setSaveIssue] = useState<SaveIssue | null>(null);
    const [failedSave, setFailedSave] = useState<{ path: string; body: string } | null>(null);
    const recoveredBodyRef = useRef<{ path: string; body: string } | null>(null);
    const recoveringRef = useRef(false);

    const isRenamingRef = useRef(false);
    // loadNote が content に依存しないように ref で現在値を保持
    const contentRef = useRef(content);
    useEffect(() => { contentRef.current = content; }, [content]);
    // path を ref で保持（stale closure 対策 - setDynamicUrlPath の非同期 setState を回避）
    const pathRef = useRef(path);
    const previousPathPropRef = useRef(path);
    if (previousPathPropRef.current !== path) {
        pathRef.current = path;
        previousPathPropRef.current = path;
    }
    const saveRevision = useRef(0);
    const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
    // isNew を ref で保持（saveNoteContent の deps を [onPathChange] に保ったまま最新値を診断に使うため）
    const isNewRef = useRef(isNew);
    isNewRef.current = isNew;
    // [H-1 Safe Guard] 最初のロード完了前に空ボディで保存することを防ぐ
    // 新規ノートは最初から空で意図的なのでフラグをtrueで初期化する
    const hasLoadedRef = useRef(isNew);
    // プール窓がisNew=trueに昇格した場合に同期（初期値はfalseだったため）
    if (isNew && !hasLoadedRef.current) hasLoadedRef.current = true;

    /**
     * ノートファイルを読み込む
     */
    const loadedPathRef = useRef<string | null>(isNew ? path : null);
    const loadFailedPathRef = useRef<string | null>(null);

    useEffect(() => {
        if (isNew) {
            hasLoadedRef.current = true;
            loadedPathRef.current = path;
            loadFailedPathRef.current = null;
            return;
        }
        if (path && (!loadedPathRef.current || !pathsEqual(loadedPathRef.current, path))) {
            hasLoadedRef.current = false;
        }
    }, [path, isNew]);

    const loadNote = useCallback(async (forceReload = false): Promise<string> => {
        if (!path) return '';

        // リネームによるURL更新の場合は、再読み込みをスキップ
        if (isRenamingRef.current) {
            isRenamingRef.current = false;
            if (!forceReload) return contentRef.current; // ref 経由で取得（stale closure 回避）
        }

        console.log('[DBG:loadNote] START path=', path, 'stack=', new Error().stack?.split('\n').slice(1,4).join(' | '));
        setLoading(true);
        try {
            const loadedNote = await readNote(path);
            const { front, body } = splitFrontMatter(loadedNote.body);
            try {
                const { getCurrentWindow } = await import('@tauri-apps/api/window');
                await invoke('fusen_set_opacity', {
                    windowLabel: getCurrentWindow().label,
                    opacity: loadedNote.meta.opacity ?? 1.0,
                });
            } catch (e) {
                console.warn('[useNoteFile] Failed to apply opacity:', e);
            }

            setNote(loadedNote);
            setRawFrontmatter(front);
            setContent(body);
            hasLoadedRef.current = true;
            loadedPathRef.current = path;
            loadFailedPathRef.current = null;

            console.log('[DBG:loadNote] END body=', JSON.stringify(body.slice(0, 50)));
            return body;
        } catch (error) {
            console.error('[useNoteFile] Failed to load note:', error);
            hasLoadedRef.current = false;
            loadFailedPathRef.current = path;
            return '';
        } finally {
            setLoading(false);
        }
    }, [path]); // content を依存配列から除去 → loadNote が毎回再生成されなくなる

    const hydrateLoadedContent = useCallback((loadedPath: string, rawContent: string, meta?: Partial<NoteMeta>): string => {
        const { front, body } = splitFrontMatter(rawContent);
        pathRef.current = loadedPath;
        loadedPathRef.current = loadedPath;
        loadFailedPathRef.current = null;
        hasLoadedRef.current = true;
        setNote({
            body: rawContent,
            frontmatter: front,
            meta: { path: loadedPath, seq: 0, context: '', updated: '', ...meta },
        });
        setRawFrontmatter(front);
        setContent(body);
        setLoading(false);
        return body;
    }, []);

    /**
     * ノートを保存する（リネーム対応）
     */
    const performSaveNoteContent = useCallback(async (
        body: string,
        frontmatter: string,
        allowRename: boolean
    ) => {
        // pathRef.current を使う（stale closure 対策: setDynamicUrlPath の非同期 setState を回避）
        const currentPath = pathRef.current;
        if (!currentPath) {
            const msg = '[useNoteFile] BLOCKED: path is null (promote setState not yet processed). Rethrowing to abort endEditing.';
            console.error(msg);
            throw new Error(msg);
        }

        // [Safe Guard H-1] ロード完了前に空ボディで保存しようとした場合はブロック
        // 先頭の設定欄（---で囲まれた部分）が存在していても、
        // ロード前の空ボディ保存はデータ消失を引き起こすため防ぐ
        console.log('[DBG:saveNoteContent] START path=', currentPath.slice(-30), 'body=', JSON.stringify(body.slice(0, 50)), 'fm=', JSON.stringify(frontmatter.slice(0, 30)), 'hasLoaded=', hasLoadedRef.current);

        if (
            !isNewRef.current &&
            (!hasLoadedRef.current || !loadedPathRef.current || !pathsEqual(loadedPathRef.current, currentPath))
        ) {
            const msg = '[useNoteFile] BLOCKED: Attempted to save an existing note before a successful load for the current path.';
            console.error(msg);
            Sentry.captureMessage(msg, {
                level: 'warning',
                extra: {
                    currentPath,
                    loadedPath: loadedPathRef.current,
                    loadFailedPath: loadFailedPathRef.current,
                    bodyLen: body.length,
                    frontmatterLen: frontmatter.length,
                },
            });
            return false;
        }

        if (!hasLoadedRef.current && body.trim() === '') {
            const msg = '[useNoteFile] BLOCKED: Attempted to save empty body before first successful load. Possible initialization race condition.';
            console.error(msg);
            // [A] 空保存はスキップして静かに return する（throw による未処理例外＝Sentryノイズを出さない）。
            //     saveNote を呼ぶ前に return するので空はディスクに届かない＝データ保護は維持。
            // [B] なぜ空になったかを次回特定するための診断。本文・フルパスは送らない（PII回避）。
            Sentry.captureMessage(msg, {
                level: 'warning',
                extra: {
                    hasLoaded: hasLoadedRef.current,
                    bodyLen: body.length,
                    frontmatterLen: frontmatter.length,
                    contentLen: contentRef.current.length,
                    isNew: isNewRef.current,
                    hasPath: !!pathRef.current,
                },
            });
            return false;
        }

        // [Safe Guard] Prevent saving empty content if the note hasn't been loaded yet.
        // This protects against race conditions where save is triggered before load completes.
        if (body.trim() === '' && !frontmatter) {
            const msg = '[useNoteFile] BLOCKED: Attempted to save empty content and empty frontmatter. This indicates initialization failure.';
            console.error(msg);
            // [A] 空保存はスキップして静かに return する（throw による未処理例外＝Sentryノイズを出さない）。
            //     saveNote を呼ぶ前に return するので空はディスクに届かない＝データ保護は維持。
            // [B] なぜ空になったかを次回特定するための診断。本文・フルパスは送らない（PII回避）。
            Sentry.captureMessage(msg, {
                level: 'warning',
                extra: {
                    hasLoaded: hasLoadedRef.current,
                    bodyLen: body.length,
                    frontmatterLen: frontmatter.length,
                    contentLen: contentRef.current.length,
                    isNew: isNewRef.current,
                    hasPath: !!pathRef.current,
                },
            });
            return false;
        }

        try {
            const newPath = await saveNote(currentPath, body, frontmatter, allowRename);
            trackLocalUsage('markdown_save');
            trackLocalUsageOnce('atomic_save');
            trackLocalUsageOnce('auto_save');
            if (isNewRef.current) trackLocalUsageOnce('auto_filename');
            if (/\*\*[^*\n]+\*\*/.test(body)) trackLocalUsageOnce('bold_highlight');
            if (/^#{1,6}\s+\S/m.test(body)) trackLocalUsageOnce('heading_format');
            if (/^- \[[ xX]\]\s/m.test(body)) trackLocalUsageOnce('checklist_format');
            if (/^\|.+\|$/m.test(body)) trackLocalUsageOnce('table_format');
            if (/```mermaid/m.test(body)) trackLocalUsageOnce('mermaid_diagram');
            // Commit before React renders or another queued save starts.
            pathRef.current = newPath;

            // パスが変更された場合（リネーム）
            if (!pathsEqual(newPath, currentPath)) {
                if (allowRename) trackLocalUsage('filename_follow');
                isRenamingRef.current = true;

                if (onPathChange) {
                    onPathChange(newPath);
                }
            }

            setContent(body);
            setRawFrontmatter(frontmatter);
            hasLoadedRef.current = true; // 保存成功 = ロード済みとみなす（以降の auto-save を有効化）
            console.log('[DBG:saveNoteContent] END saved ok body=', JSON.stringify(body.slice(0, 50)));
            loadedPathRef.current = newPath;
            loadFailedPathRef.current = null;
            setSaveIssue(previous => previous?.path === currentPath ? null : previous);
            setFailedSave(previous => previous?.path === currentPath ? null : previous);
            return true;
        } catch (e) {
            console.error('[useNoteFile] Failed to save note:', e);
            if (String(e).includes(ORIGINAL_NOTE_UNREADABLE) && body.trim()) {
                setSaveIssue(null);
                const recovered = recoveredBodyRef.current;
                if (recovered?.path !== currentPath || recovered.body !== body) {
                    setFailedSave({ path: currentPath, body });
                }
                return false;
            }
            if (allowRename && currentPath === pathRef.current) {
                // Editing ends even on failure. Retain the text, but never schedule a stale write.
                setSavePending(false);
                setFailedSave(null);
                setContent(body);
                setSaveIssue({ path: currentPath, body, conflict: isSaveConflict(e), allowRename });
            }
            throw e;
        }
    }, [onPathChange]);

    const saveNoteContent = useCallback((body: string, frontmatter: string, allowRename: boolean) => {
        saveRevision.current++;
        const task = saveQueueRef.current.then(() => performSaveNoteContent(body, frontmatter, allowRename));
        // A failed save must not prevent the next explicit retry.
        saveQueueRef.current = task.then(() => undefined, () => undefined);
        return task;
    }, [performSaveNoteContent]);

    const renderedRevision = saveRevision.current;
    const retrySave = async () => {
        if (!saveIssue || saveIssue.conflict || savePending) return false;
        const task = saveQueueRef.current.then(async () => {
            // An intervening write may have changed metadata even when the text matches.
            if (saveRevision.current !== renderedRevision) return false;
            if (pathRef.current !== saveIssue.path || contentRef.current !== saveIssue.body) return false;
            try {
                return await performSaveNoteContent(saveIssue.body, rawFrontmatter, saveIssue.allowRename);
            } catch (e) {
                if (isSaveConflict(e)) {
                    setSaveIssue(previous => previous === saveIssue ? { ...previous, conflict: true } : previous);
                }
                return false;
            }
        });
        saveQueueRef.current = task.then(() => undefined, () => undefined);
        return task;
    };

    const recoveryBody = failedSave?.path === path ? failedSave?.body ?? null : null;
    const saveAsNewNote = async () => {
        if (!failedSave || failedSave.path !== pathRef.current || recoveringRef.current) return false;
        recoveringRef.current = true;
        try {
            await invoke('fusen_save_recovered_note', { body: failedSave.body });
            recoveredBodyRef.current = failedSave;
            setFailedSave(previous =>
                previous?.path === failedSave.path && previous.body === failedSave.body ? null : previous,
            );
            return true;
        } finally {
            recoveringRef.current = false;
        }
    };

    /**
     * フロントマターの値を更新する
     */
    const updateFrontmatter = useCallback((key: string, value: any) => {
        setRawFrontmatter(prev => updateFrontmatterValue(prev, key, value));
        setSavePending(true);
    }, []);

    /**
     * フロントマターのキー行を削除する
     */
    const removeFrontmatter = useCallback((key: string) => {
        setRawFrontmatter(prev => removeFrontmatterKey(prev, key));
        setSavePending(true);
    }, []);

    /**
     * 自動保存ロジック（800msデバウンス、失敗時は最大3回リトライ）
     */
    useEffect(() => {
        if (!path || !savePending || !content) return;
        if (!hasLoadedRef.current) return; // ロード完了前の auto-save をブロック

        const MAX_RETRY = 3;
        let cancelled = false;
        const timers: ReturnType<typeof setTimeout>[] = [];

        const attemptSave = async (attempt: number) => {
            if (cancelled) return;
            try {
                await saveNoteContent(content, rawFrontmatter, false);
                if (!cancelled) setSavePending(false);
            } catch (e) {
                if (cancelled) return;
                if (isSaveConflict(e)) {
                    try {
                        const currentPath = pathRef.current;
                        if (currentPath) {
                            const latest = await readNote(currentPath);
                            const { front, body } = splitFrontMatter(latest.body);
                            if (body === content) {
                                if (!cancelled) {
                                    setRawFrontmatter(front);
                                    setSavePending(false);
                                }
                                return;
                            }
                        }
                    } catch (reloadError) {
                        console.error('[useNoteFile] Failed to inspect the applied iPhone return:', reloadError);
                    }
                    // The editor contains different text. Keep it visible and do not retry an
                    // obsolete save or replace it with the returned body.
                    if (!cancelled) {
                        setSavePending(false);
                        setSaveIssue({ path, body: content, conflict: true, allowRename: false });
                        onSaveError?.();
                    }
                    return;
                }
                console.error(`[useNoteFile] Auto-save failed (attempt ${attempt}/${MAX_RETRY}):`, e);
                if (attempt < MAX_RETRY) {
                    const delay = 1000 * Math.pow(2, attempt); // 2s, 4s
                    const t = setTimeout(() => attemptSave(attempt + 1), delay);
                    timers.push(t);
                } else {
                    console.error('[useNoteFile] Auto-save failed after all retries. Data may be lost.');
                    setSavePending(false);
                    setSaveIssue({ path, body: content, conflict: false, allowRename: false });
                    onSaveError?.();
                }

            }
        };

        const initialTimer = setTimeout(() => attemptSave(1), 800);
        timers.push(initialTimer);

        return () => {
            cancelled = true;
            timers.forEach(clearTimeout);
        };
    }, [path, savePending, content, rawFrontmatter, saveNoteContent, onSaveError]);

    return {
        note,
        content,
        rawFrontmatter,
        loading,
        savePending,
        saveIssue: saveIssue?.path === path ? saveIssue : null,
        dismissSaveIssue: () => setSaveIssue(null),
        retrySave,
        recoveryBody,
        saveAsNewNote,
        loadNote,
        saveNoteContent,
        updateFrontmatter,
        removeFrontmatter,
        setSavePending,
        setContent,
        setRawFrontmatter,
        hydrateLoadedContent,
        pathRef
    };
}
