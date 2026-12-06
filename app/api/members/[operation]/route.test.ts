import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemberService } from '../lib/service';
import { GET, POST } from './route';
import { requireReportToken } from '../lib/report-auth';

const request = (token?: string) => new Request('https://example.test/api/members/lookup', {
  headers: token ? { Authorization: `Bearer ${token}` } : {},
});

describe('member lookup report authentication', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('accepts only the configured full bearer token', () => {
    vi.stubEnv('MEMBER_REPORT_TOKEN', 'correct-report-token-with-at-least-32-chars');
    expect(() => requireReportToken(request('correct-report-token-with-at-least-32-chars'))).not.toThrow();
    expect(() => requireReportToken(request('wrong-report-token-with-at-least-32-chars'))).toThrowError(
      expect.objectContaining({ status: 403 }),
    );
    expect(() => requireReportToken(request())).toThrowError(expect.objectContaining({ status: 403 }));
  });

  it('stays unavailable when the server secret is not configured safely', () => {
    vi.stubEnv('MEMBER_REPORT_TOKEN', 'short');
    expect(() => requireReportToken(request('short'))).toThrow('Member report access is not configured');
  });
});

describe('member API version', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('publishes the running version without credentials or caching', async () => {
    const response = await GET(new Request('https://example.test/api/members/version'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ version: '1.2.0' });
    expect(response.headers.get('X-Member-API-Version')).toBe('1.2.0');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('preserves legacy error responses while identifying their API version', async () => {
    vi.stubEnv('MEMBER_ENVIRONMENT', 'development');
    const url = 'https://example.test/api/members/heartbeat';
    const get = await GET(new Request(url));
    expect(get.status).toBe(405);
    expect(await get.json()).toEqual({ error: 'Method not allowed' });
    expect(get.headers.get('X-Member-API-Version')).toBe('1.2.0');
    const post = await POST(new Request(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ environment: 'other' }),
    }));
    expect(post.status).toBe(400);
    expect(await post.json()).toEqual({ error: 'Wrong environment' });
    expect(post.headers.get('X-Member-API-Version')).toBe('1.2.0');
  });
});

describe('announcement interval configuration', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
  it('sends the configured interval through the existing heartbeat and applies safe defaults', async () => {
    const heartbeat = vi.spyOn(MemberService.prototype, 'heartbeat').mockResolvedValue({
      acknowledgedReads: undefined, lastSeenAt: '2026-11-28', announcements: [],
    });
    for (const [key, value] of Object.entries({
      MEMBER_API_ENABLED: 'true', FIREBASE_PROJECT_ID: 'test', FIREBASE_CLIENT_EMAIL: 'test',
      FIREBASE_PRIVATE_KEY: 'test', VERCEL_ENV: 'production', MEMBER_ENVIRONMENT: 'production',
      MEMBER_ANNOUNCEMENT_READS_ENABLED: 'false',
    })) vi.stubEnv(key, value);
    const report = (announcementAudienceVersion?: unknown) => POST(new Request('https://example.test/api/members/heartbeat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberId: '123e4567-e89b-42d3-a456-426614174000', secretToken: 'a'.repeat(43),
        environment: 'production', includeAnnouncements: false, announcementReads: [], announcementAudienceVersion }),
    }));
    for (const [setting, expected] of [['', 1440], ['5', 1440], ['0', 1440], ['720', 720], ['2880', 2880], ['10081', 1440]] as const) {
      vi.stubEnv('MEMBER_ANNOUNCEMENT_INTERVAL_MINUTES', setting);
      const response = await report();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ announcementIntervalMinutes: expected, announcementReadsEnabled: false });
    }
    expect(heartbeat.mock.calls.every(call => call[7] === false && call[8] === undefined)).toBe(true);
    expect(heartbeat.mock.calls.every(call => call[9] === false)).toBe(true);
    await report(1);
    expect(heartbeat.mock.lastCall?.[9]).toBe(true);
    await report('1');
    expect(heartbeat.mock.lastCall?.[9]).toBe(false);
  });
});
