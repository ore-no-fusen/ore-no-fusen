/**
 * SaveErrorToast - 保存失敗通知バナー
 *
 * 責務:
 * - 自動保存が全リトライ失敗したことをユーザーに通知
 * - 付箋ウィンドウ下部に固定表示（ブロッキングしない）
 * - ユーザーが確認して閉じることができる
 */

'use client';

import React, { useEffect, useState } from 'react';
import MessageSurface from './MessageSurface';
import type { Language } from '@/lib/i18n';

type SaveErrorToastProps = {
    isVisible: boolean;
    onDismiss: () => void;
    language: Language;
    onSaveAsNew?: () => void;
    savingAsNew?: boolean;
    recoveryFailed?: boolean;
};

export default function SaveErrorToast({ isVisible, onDismiss, language, onSaveAsNew, savingAsNew, recoveryFailed }: SaveErrorToastProps) {
    const [isAnimatingIn, setIsAnimatingIn] = useState(false);

    useEffect(() => {
        if (isVisible) {
            // 次のフレームでアニメーション開始（マウント直後に transition を効かせるため）
            const t = requestAnimationFrame(() => setIsAnimatingIn(true));
            return () => cancelAnimationFrame(t);
        } else {
            setIsAnimatingIn(false);
        }
    }, [isVisible]);

    if (!isVisible) return null;

    return (
        <MessageSurface
            role="alert"
            aria-live="assertive"
            style={{
                position: 'fixed',
                bottom: 0,
                left: 8,
                right: 8,
                zIndex: 99999,
                padding: '10px 12px',
                backgroundColor: '#dc2626',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
                boxShadow: '0 -2px 8px rgba(0,0,0,0.25)',
                // フェードイン
                opacity: isAnimatingIn ? 1 : 0,
                transform: isAnimatingIn ? 'translateY(0)' : 'translateY(8px)',
                transition: 'opacity 0.2s ease, transform 0.2s ease',
            }}
        >
            {/* アイコン＋メッセージ */}
            <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 600, lineHeight: 1.4 }}>
                <span style={{ fontSize: '16px', flexShrink: 0 }}>⚠️</span>
                <span>
                    {onSaveAsNew
                        ? (language === 'en' ? 'The original note could not be read.' : '元の付箋を読み直せず、保存できませんでした。')
                        : (language === 'en' ? 'Automatic save failed.' : '自動保存に失敗しました。')}<br />
                    <span style={{ fontWeight: 400, opacity: 0.85 }}>
                        {onSaveAsNew
                            ? (language === 'en' ? 'Save your unsaved text as a new note.' : '未保存の本文を新しい付箋に残せます。')
                            : language === 'en'
                            ? 'Check the save location connection, available storage, and write permission. Keep this window open so your edits remain available.'
                            : '保存先の接続、空き容量、書き込み権限を確認してください。編集中の内容は画面を閉じずに残してください。'}
                    </span>
                </span>
            </div>

            {onSaveAsNew && (
                <button type="button" disabled={savingAsNew} onClick={onSaveAsNew}>
                    {language === 'en' ? 'Save as new note' : '新しい付箋として保存'}
                </button>
            )}
            {onSaveAsNew && recoveryFailed && (
                <span>{language === 'en' ? 'Could not create the new note. Keep this window open and try again.' : '新しい付箋を保存できませんでした。画面を閉じずに再試行してください。'}</span>
            )}

            {/* 閉じるボタン */}
            <button
                onClick={onDismiss}
                aria-label={language === 'en' ? 'Close' : '閉じる'}
                style={{
                    flexShrink: 0,
                    background: 'rgba(255,255,255,0.2)',
                    border: 'none',
                    borderRadius: '4px',
                    color: '#ffffff',
                    cursor: 'pointer',
                    fontSize: '13px',
                    fontWeight: 700,
                    padding: '4px 8px',
                    lineHeight: 1,
                }}
            >
                ✕
            </button>
        </MessageSurface>
    );
}
