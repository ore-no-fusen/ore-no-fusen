'use client';

import React, { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Button } from './button';
import { SHARED_WEB_PUBLIC_URL, SHARED_WEB_TEST_URL } from '@/app/components/SharedWebQr';

export default function WebSendSettings({ english, openDriveSettings }: { english: boolean; openDriveSettings: () => void }) {
  const [result, setResult] = useState<{ url: string; qr: string }>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function prepare() {
    setBusy(true);
    setStatus('');
    try {
      const { environment } = await invoke<{ environment: string }>('member_get');
      const base = environment === 'production' ? SHARED_WEB_PUBLIC_URL : environment === 'development' ? SHARED_WEB_TEST_URL : '';
      if (!base) throw new Error('Unknown environment');
      const { pcId, driveKey } = await invoke<{ pcId: string; driveKey: string }>('fusen_prepare_web_send');
      const url = new URL('/web-send', base);
      url.hash = new URLSearchParams({ pc: pcId, drive: driveKey }).toString();
      const { default: QRCode } = await import('qrcode');
      const qr = await QRCode.toDataURL(url.href, { width: 240, margin: 4 });
      setResult({ url: url.href, qr });
    } catch {
      setResult(undefined);
      setStatus(english ? 'Could not prepare the link. Check the Drive connection and try again.' : '送信用リンクを準備できませんでした。Driveの接続を確認して、もう一度お試しください。');
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-4">
    <h2 className="text-xl font-bold">{english ? 'Send files from Web to PC' : 'WebからPCにファイルを送る'}</h2>
    <p>{english ? 'Scan the QR code, bookmark the page, and sign in with the same Google account as this PC.' : 'QRコードを読み取り、送信ページをブックマークします。このPCと同じGoogleアカウントでログインしてください。'}</p>
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} onClick={() => void prepare()}>{english ? 'Show QR code' : '送信用QRコードを表示'}</Button>
      <Button variant="outline" onClick={openDriveSettings}>{english ? 'Check Drive connection' : 'Drive接続を確認'}</Button>
    </div>
    {result && <div className="space-y-2">
      <img src={result.qr} width={240} height={240} alt={english ? 'QR code for the file sending page' : 'ファイル送信ページのQRコード'} />
      <p className="break-all select-all text-sm">{result.url}</p>
      <Button variant="outline" onClick={() => {
        void navigator.clipboard.writeText(result.url).then(
          () => setStatus(english ? 'Link copied' : 'リンクをコピーしました'),
          () => setStatus(english ? 'Select and copy the link above' : '上のリンクを選択してコピーしてください'),
        );
      }}>{english ? 'Copy link' : 'URLをコピー'}</Button>
    </div>}
    {status && <p role="status">{status}</p>}
  </section>;
}
