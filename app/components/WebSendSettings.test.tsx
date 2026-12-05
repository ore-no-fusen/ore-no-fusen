// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSendSettings from '@/components/ui/web-send-settings';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,test') } }));

afterEach(cleanup);

describe('Windows Web send entry', () => {
  it('shows the QR and the preview URL for the registered PC', async () => {
    const pc = '9114e86c-93df-4e11-abea-323cb6a1cabc';
    vi.mocked(invoke).mockResolvedValueOnce({ environment: 'development' }).mockResolvedValueOnce({ pcId: pc, driveKey: 'a'.repeat(64) });
    render(<WebSendSettings english={false} openDriveSettings={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '送信用QRコードを表示' }));
    expect(await screen.findByAltText('ファイル送信ページのQRコード')).toBeTruthy();
    expect(screen.getByText('https://ore-no-fusen-git-develop-uch54s-projects.vercel.app/web-send#pc=' + pc + '&drive=' + 'a'.repeat(64))).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith('fusen_prepare_web_send');
  });

  it('does not expose a send URL if Drive registration fails', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ environment: 'production' }).mockRejectedValueOnce(new Error('Disconnected'));
    const connect = vi.fn();
    render(<WebSendSettings english={false} openDriveSettings={connect} />);
    fireEvent.click(screen.getByRole('button', { name: '送信用QRコードを表示' }));
    expect((await screen.findByRole('status')).textContent).toContain('Drive');
    expect(screen.queryByRole('button', { name: 'URLをコピー' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Drive接続を確認' }));
    expect(connect).toHaveBeenCalledOnce();
  });
});
