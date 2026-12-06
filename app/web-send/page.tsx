'use client';

import { useEffect, useRef, useState } from 'react';
import { generatePKCE } from '../viewer/lib/auth';
import { allocateId, DriveError, driveKeyPattern, findTarget, loginKey, MAX_FILE_BYTES, MAX_MEMO_LENGTH, pcIdPattern, sessionKey, sha256, uploadFile } from './drive';

type Session = { token: string; expiresAt: number };
type Pending = { id: string; folder: string; pcId: string; name: string; digest: string; memo: string };
const pendingKey = 'web-send:pending';

function validDestination(pcId: string, driveKey: string) {
  return pcIdPattern.test(pcId) && driveKeyPattern.test(driveKey);
}
type Availability = 'loading' | 'invalid' | 'login' | 'mismatch' | 'unavailable' | 'ready';

export default function WebSendPage() {
  const [availability, setAvailability] = useState<Availability>('loading');
  const [pcId, setPcId] = useState('');
  const [driveKey, setDriveKey] = useState('');
  const [file, setFile] = useState<File>();
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const session = useRef<Session | undefined>(undefined);
  const folder = useRef<string | undefined>(undefined);
  const upload = useRef<Pending | undefined>(undefined);
  const sending = useRef(false);

  async function verify(target: string, key: string, auth: Session | undefined) {
    folder.current = undefined;
    if (!auth || auth.expiresAt <= Date.now()) {
      setAvailability('login');
      return;
    }
    setAvailability('loading');
    try {
      folder.current = (await findTarget(auth.token, target, key)) ?? undefined;
      setAvailability(folder.current ? 'ready' : 'mismatch');
    } catch (e) {
      setAvailability(e instanceof DriveError && e.status === 401 ? 'login' : 'unavailable');
    }
  }

  useEffect(() => {
    async function init() {
      const params = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.slice(1));
      let target = hash.get('pc') ?? '';
      let key = hash.get('drive') ?? '';
      try {
        if (params.has('state')) {
          const pending = JSON.parse(sessionStorage.getItem(loginKey) ?? 'null') as
            { state: string; pcId: string; driveKey: string; verifier: string } | null;
          sessionStorage.removeItem(loginKey);
          target = pending?.pcId ?? '';
          key = pending?.driveKey ?? '';
          window.history.replaceState(null, '', validDestination(target, key) ? '/web-send#pc=' + target + '&drive=' + key : '/web-send');
          if (!pending || pending.state !== params.get('state') || !validDestination(target, key)) {
            setAvailability('invalid');
            return;
          }
          setPcId(target);
          setDriveKey(key);
          const code = params.get('code');
          if (!code || params.has('error')) throw new Error('Login cancelled');
          const response = await fetch('/api/auth/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, redirect_uri: window.location.origin + '/viewer', code_verifier: pending.verifier }),
          });
          if (!response.ok) throw new Error('Login failed');
          const data = await response.json();
          if (typeof data.access_token !== 'string' || !Number.isFinite(data.expires_in)) throw new Error('Missing token');
          session.current = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
          sessionStorage.setItem(sessionKey, JSON.stringify(session.current));
        } else {
          const saved = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null');
          if (typeof saved?.token === 'string' && Number.isFinite(saved.expiresAt)) session.current = saved;
        }
        setPcId(target);
        setDriveKey(key);
        if (!validDestination(target, key)) setAvailability('invalid');
        else {
          const previous = JSON.parse(sessionStorage.getItem(pendingKey) ?? 'null') as Pending | null;
          if (previous?.pcId === target) {
            upload.current = previous;
            setMemo(previous.memo);
          }
          await verify(target, key, session.current);
        }
      } catch {
        setAvailability(validDestination(target, key) ? 'login' : 'invalid');
        setError('Googleに接続できませんでした。もう一度ログインしてください。');
      }
    }
    void init();
  }, []);

  async function login() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const clientId = process.env.NEXT_PUBLIC_GDRIVE_CLIENT_ID;
      if (!clientId) throw new Error('Google login is not configured');
      const { verifier, challenge } = await generatePKCE();
      const state = 'web-send-' + crypto.randomUUID();
      sessionStorage.setItem(loginKey, JSON.stringify({ state, pcId, driveKey, verifier }));
      sessionStorage.removeItem(sessionKey);
      const params = new URLSearchParams({
        client_id: clientId, state, redirect_uri: window.location.origin + '/viewer',
        response_type: 'code', scope: 'https://www.googleapis.com/auth/drive.file',
        code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
      });
      window.location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + params);
    } catch {
      setError('Googleログインを開けませんでした。');
      setBusy(false);
    }
  }

  async function send() {
    const auth = session.current;
    if (sending.current || !file || !auth || !folder.current || availability !== 'ready') return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const checked = await findTarget(auth.token, pcId, driveKey);
      if (!checked || checked !== folder.current) {
        setAvailability('mismatch');
        return;
      }
      const digest = await sha256(await file.arrayBuffer());
      if (!upload.current) {
        const pending = { id: await allocateId(auth.token), pcId, folder: checked, name: file.name, digest, memo };
        sessionStorage.setItem(pendingKey, JSON.stringify(pending));
        upload.current = pending;
      }
      const pending = upload.current;
      if (pending.folder !== checked || pending.pcId !== pcId) throw new Error('Destination changed');
      if (pending.name !== file.name || pending.digest !== digest) {
        setFile(undefined);
        setError('先ほどと同じファイルを選んでください。');
        return;
      }
      await uploadFile(auth.token, { pcId, folder: checked }, pending.id, file, pending.memo);
      sessionStorage.removeItem(pendingKey);
      upload.current = undefined;
      setDone(true);
      setFile(undefined);
      setMemo('');
    } catch (e) {
      if (e instanceof DriveError && e.status === 401) {
        setAvailability('login');
        setError('認証期限が切れました。ログインをやり直すとファイルの選び直しが必要です。');
      } else {
        setError('送信を確認できませんでした。この画面のまま、もう一度お試しください。');
      }
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }

  const buttonClass = 'rounded-lg bg-blue-700 px-4 py-3 font-semibold text-white disabled:opacity-50';
  return (
    <main className="mx-auto min-h-screen max-w-xl space-y-5 bg-white px-6 py-10 text-slate-900">
      <h1 className="text-2xl font-bold">WebからPCにファイルを送る</h1>
      {availability === 'loading' && <p role="status">送信先を確認しています…</p>}
      {availability === 'invalid' && <p>家のPCの「設定 → WebからPCにファイルを送る」で、送信用QRを読み取ってください。</p>}
      {availability === 'login' && <div className="space-y-3">
        <p>家のPCと同じGoogleアカウントでログインしてください。</p>
        <button className={buttonClass} disabled={busy} onClick={login}>Googleでログイン</button>
      </div>}
      {availability === 'mismatch' && <div className="space-y-3">
        <p>このアカウントでは送信先を確認できません。家のPCと同じGoogleアカウントを選んでください。</p>
        <button className={buttonClass} disabled={busy} onClick={login}>アカウントを切り替える</button>
        <p className="text-sm">PCの「設定 → WebからPCにファイルを送る」で、送信用QRを確認できます。</p>
      </div>}
      {availability === 'unavailable' && <button className={buttonClass} onClick={() => void verify(pcId, driveKey, session.current)}>送信先をもう一度確認</button>}
      {availability === 'ready' && (done ? <div className="space-y-3">
        <p role="status" className="font-semibold text-green-800">送信しました</p>
        <p>PCでの受信待ちです。このタブは閉じてかまいません。</p>
        <button className={buttonClass} onClick={() => setDone(false)}>別のファイルを送る</button>
      </div> : <form className="space-y-4" onSubmit={e => { e.preventDefault(); void send(); }}>
        <p className="text-sm text-green-800">家のPCを確認済み</p>
        <label className="block font-semibold">ファイル（1件・10 MBまで）
          <input className="mt-2 block w-full rounded-lg border p-2" type="file" disabled={busy || (!!upload.current && !!file)}
            onChange={e => {
              const selected = e.target.files?.[0];
              if (selected && (!selected.size || selected.size > MAX_FILE_BYTES || Array.from(selected.name).length > 120)) {
                e.target.value = '';
                setFile(undefined);
                setError('空でない10 MB以下のファイルを選んでください。ファイル名は120文字までです。');
              } else {
                setError('');
                setFile(selected);
              }
            }} />
        </label>
        {file && <p className="break-all text-sm">{file.name}</p>}
        {upload.current && !file && <p className="break-all text-sm">前の送信を再開するには「{upload.current.name}」を選んでください。</p>}
        <label className="block font-semibold">メモ（任意）
          <textarea className="mt-2 block w-full rounded-lg border p-2 font-normal" rows={3} maxLength={MAX_MEMO_LENGTH}
            disabled={busy || !!upload.current} value={memo} onChange={e => setMemo(e.target.value)} />
        </label>
        <button className={buttonClass} disabled={!file || busy} type="submit">{busy ? '送信中…' : upload.current ? 'もう一度送信' : 'PCへ送る'}</button>
        {upload.current && !busy && <button type="button" className="block text-sm text-blue-700 underline"
          onClick={() => {
            sessionStorage.removeItem(pendingKey);
            upload.current = undefined;
            setMemo('');
            setFile(undefined);
            setError('再試行を終了しました。すでに登録された送信が取り消されることはありません。');
          }}>この再試行をやめる</button>}
      </form>)}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
    </main>
  );
}
