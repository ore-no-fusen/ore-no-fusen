import React from 'react';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
const ipc = vi.hoisted(()=>({invoke:vi.fn(),handlers:new Map<string,(e:any)=>void>()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:ipc.invoke}));
vi.mock('@tauri-apps/api/event',()=>({listen:vi.fn(async(name:string,handler:any)=>{ipc.handlers.set(name,handler);return ()=>ipc.handlers.delete(name);})}));
import MemberSettings from './MemberSettings';
beforeEach(()=>{ipc.handlers.clear();ipc.invoke.mockReset();ipc.invoke.mockImplementation(async(command:string)=>command==='get_settings'?{analytics_consent:'granted',language:'ja'}:{generalNumber:10000});});
afterEach(cleanup);

it('週次報告を停止していても、表示した回数を明示操作でだけ単発送信できる', async () => {
  const counts = { note_edited: 7, note_pin: 1 };
  const history = { months: { '2026-09': { note_edited: 4, tag_add: 2 }, '2026-11': counts }, legacy: { note_created: 2 } };
  ipc.invoke.mockImplementation(async (command: string) => {
    if (command === 'get_settings') return { analytics_consent: 'denied' };
    if (command === 'member_local_usage') return history;
    if (command === 'member_share_local_usage') throw new Error('offline');
    return { generalNumber: 10000 };
  });
  render(<MemberSettings language="ja"/>);
  await screen.findByText('現在の設定：送信しない');
  fireEvent.click(screen.getByRole('button', { name: '現在の回数を表示する' }));
  await screen.findByRole('heading', { name: '月ごとの利用推移' });
  expect(screen.getByRole('combobox', { name: '明細に表示する月' })).toHaveProperty('value', '2026-11');
  const chart = screen.getByRole('img', { name: '機能別の月間利用回数' });
  expect(chart.querySelectorAll('[data-feature=note_pin] circle')).toHaveLength(1);
  expect(chart.querySelector('[data-feature-label=note_edited]')?.textContent).toBe('付箋の編集 (7)');
  expect(screen.getByRole('list', { name: 'グラフに表示中の項目' }).textContent).toContain('付箋の編集');
  expect(screen.getByRole('heading', { name: '機能紹介と使いこなし実績' })).toBeTruthy();
  expect(screen.getByText('BASIC')).toBeTruthy();
  expect(screen.getByText('プールウィンドウ方式')).toBeTruthy();
  const editLine = chart.querySelector('[data-feature=note_edited] path');
  const tagLine = chart.querySelector('[data-feature=tag_add] path');
  expect(editLine?.getAttribute('d')?.match(/M/g)).toHaveLength(2);
  expect(editLine?.getAttribute('stroke')).not.toBe(tagLine?.getAttribute('stroke'));
  expect(chart.textContent).toContain('26/10');
  for (const name of ['すぐ書ける', '強調できる', 'そこにある']) {
    expect(screen.getByRole('group', { name: new RegExp(name) })).toBeTruthy();
  }
  expect(screen.getByRole('rowheader', { name: /3-02.*検索画面を開く/ })).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'タグの追加' }));
  expect(chart.querySelector('[data-feature=tag_add]')).toBeNull();
  expect(chart.querySelector('[data-feature=note_edited]')).toBeTruthy();
  expect(ipc.invoke.mock.calls.some(([name]) => name === 'member_share_local_usage')).toBe(false);
  const send = screen.getByRole('button', { name: 'この月だけ送信する' });
  fireEvent.click(send);
  await screen.findByText(/送信の完了を確認できませんでした/);
  ipc.invoke.mockResolvedValue(undefined);
  fireEvent.click(send);
  await screen.findByText('利用回数を送信しました。');
  expect(ipc.invoke).toHaveBeenLastCalledWith('member_share_local_usage', { months: { '2026-11': counts }, legacy: {} });
  fireEvent.click(screen.getByRole('button', { name: '記録済みの全期間を送信する' }));
  await screen.findByText('利用回数を送信しました。');
  expect(ipc.invoke).toHaveBeenLastCalledWith('member_share_local_usage', history);
  expect(screen.getByText('現在の設定：送信しない')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '現在の回数をたたむ' }));
  expect(screen.queryByRole('heading', { name: '月ごとの利用推移' })).toBeNull();
  expect(screen.getByRole('button', { name: '現在の回数を表示する' })).toBeTruthy();
});
it('初回と同じ設定として表示し、停止時にサーバー同期も行う',async()=>{
 render(<MemberSettings language="ja"/>);
 await screen.findByText('現在の設定：協力する');
 expect(screen.getByText(/利用情報を送信するかどうかを、ここで選択・変更/)).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'送信しない・停止する'}));
 await screen.findByText('現在の設定：送信しない');
 await waitFor(()=>expect(ipc.invoke).toHaveBeenCalledWith('member_sync_usage'));
 expect(ipc.invoke).toHaveBeenCalledWith('save_settings',{settings:{analytics_consent:'denied',analytics_consent_reconfirmation_version:1,language:'ja'}});
 expect(ipc.invoke).not.toHaveBeenCalledWith('member_set_consent',expect.anything());
});
it('別画面の設定変更を受けて表示を更新する',async()=>{
 render(<MemberSettings language="ja"/>);
 await screen.findByText('現在の設定：協力する');
 ipc.invoke.mockResolvedValue({generalNumber:10000,consent:false});
 ipc.handlers.get('settings_updated')?.({payload:{analytics_consent:'denied'}});
 await screen.findByText('現在の設定：送信しない');
});
it('保存失敗を成功と表示しない',async()=>{
 render(<MemberSettings language="ja"/>);
 await screen.findByText('現在の設定：協力する');
 ipc.invoke.mockRejectedValue(new Error('save failed'));
 fireEvent.click(screen.getByRole('button',{name:'送信しない・停止する'}));
 await screen.findByRole('status');
 expect(screen.getByText('現在の設定：協力する')).toBeTruthy();
});
it('自分のFirestore同期済み星ポイントを会員番号の横に表示する',async()=>{
 ipc.invoke.mockImplementation(async(command:string)=>command==='get_settings'?{analytics_consent:'granted',language:'ja'}:{generalNumber:10000,partnerStars:4});
 render(<MemberSettings language="ja"/>);
 await screen.findByText('俺の付箋は、使う人と一緒に育っていきます。');
 await screen.findByLabelText('星ポイント 4 個');
 expect(screen.getByRole('heading',{name:/会員番号：10000.*星ポイント 4 個/})).toBeTruthy();
 expect(screen.getByLabelText('改善パートナー称号').textContent).toContain('継続パートナー');
 expect(screen.getByText('次の「改善アンバサダー」まであと8★です。')).toBeTruthy();
 expect(screen.getByText(/同意した利用報告がサーバーに届いた週に、★を1つ/)).toBeTruthy();
 expect(screen.getByText(/あなたの毎日も少しよくなる/)).toBeTruthy();
 expect(screen.getByText(/小さな「ありがとう」のたねです.*助言を改善に活かし/)).toBeTruthy();
});
