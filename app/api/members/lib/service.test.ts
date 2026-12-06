import { describe, expect, it, vi } from 'vitest';
import type { Change, MemberDatabase, Row } from './database';
import { MemberService } from './service';

class MemoryDb implements MemberDatabase {
  rows=new Map<string,Row>(); version=0;
  async get<T>(path:string){return (this.rows.get(path) as Row<T>|undefined)??null;}
  async commit(changes:Change[]){
    if(changes.some(c=>c.version===null&&this.rows.has(c.path)))return false;
    for(const c of changes)this.rows.set(c.path,{value:c.value,version:String(++this.version)}); return true;
  }
  async list<T>(collection:string){return [...this.rows].filter(([p])=>p.startsWith(`${collection}/`)).map(([path,row])=>({path,...row as Row<T>}));}
  async listPaths(collection:string,documentPrefix:string){return [...this.rows.keys()].filter(p=>p.startsWith(`${collection}/${documentPrefix}`));}
  async remove(paths:string[]){for(const path of paths)this.rows.delete(path);}
}
const auth={memberId:'123e4567-e89b-42d3-a456-426614174000',secretToken:'a'.repeat(43)};

describe('optional local usage report', () => {
  it('authenticates, deduplicates snapshots, and leaves weekly sharing settings intact', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db);
    const reporter = '123e4567-e89b-42d3-a456-426614174001';
    await service.register(auth);
    await service.recordUsage(auth, '2026-W43', [], false, 0, 3);
    await expect(service.shareLocalUsage({ ...auth, secretToken: 'b'.repeat(43) }, reporter, { note_edited: 3 })).rejects.toThrow();
    await expect(service.shareLocalUsage(auth, reporter, { note_body: 1 })).rejects.toMatchObject({ status: 400 });
    expect(await db.list('local_usage_reports')).toHaveLength(0);
    await service.shareLocalUsage(auth, reporter, { note_edited: 3 });
    await service.shareLocalUsage(auth, reporter, { note_edited: 3 });
    await service.shareLocalUsage(auth, reporter, { note_edited: 2, tag_add: 1 });
    expect((await db.list('local_usage_reports')).map(row => row.value)).toEqual([{ counts: { note_edited: 3, tag_add: 1 } }]);
    await expect(service.shareLocalUsage(auth, reporter, {}, { '2026-13': { note_edited: 1 } })).rejects.toMatchObject({ status: 400 });
    await service.shareLocalUsage(auth, reporter, {}, { '2026-09': { note_edited: 8 }, '2026-11': { tag_add: 2, note_pin: 1 } });
    await service.shareLocalUsage(auth, reporter, {}, { '2026-09': { note_edited: 5 } });
    expect((await db.list('local_usage_reports')).map(row => row.value)).toEqual([{
      counts: { note_edited: 3, tag_add: 1 },
      months: { '2026-09': { note_edited: 8 }, '2026-11': { tag_add: 2, note_pin: 1 } },
    }]);
    await expect(service.recordUsage(auth, '2026-W43', ['note_pin'], true, 0, 3)).rejects.toMatchObject({ status: 400 });
    expect(await db.list('usage_history')).toHaveLength(0);
    expect((await service.authenticate(auth)).value).toMatchObject({ usageConsent: false, partnerStars: 0 });
  });
});

describe('member registration',()=>{
  it('案内前・未回答・保留を別々に保存し、同意や機能履歴を作らない',async()=>{
    const db=new MemoryDb(),service=new MemberService(db);
    await service.register(auth);
    for(const status of ['not_presented','unanswered','postponed'] as const){
      await service.recordUsage(auth,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,status);
      const member=(await db.get<any>(`members/${auth.memberId}`))!.value;
      expect(member.usageConsent).toBeNull();
      expect(member.usageConsentStatus).toBe(status);
      expect(member.partnerStars).toBe(0);
      expect(member.usageFeatures).toBeUndefined();
      expect(await db.list('usage_history')).toHaveLength(0);
    }
    await service.recordUsage(auth,'2026-W43',[],false,0,3);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({usageConsent:false,usageConsentStatus:'denied'});
  });
  it('assigns a sequential public number and a separate stable analysis id',async()=>{
    const service=new MemberService(new MemoryDb(),()=>new Date('2026-09-05T00:00:00Z'));
    const first=await service.register(auth); const retry=await service.register(auth);
    expect(first.generalNumber).toBe(10000); expect(first.analyticsSubject).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(retry.analyticsSubject).toBe(first.analyticsSubject); expect(first).not.toHaveProperty('secretHash');
  });
  it('starts every member with zero partner stars',async()=>{
    const service=new MemberService(new MemoryDb(),()=>new Date('2026-09-05T00:00:00Z'));
    expect((await service.register(auth)).partnerStars).toBe(0);
  });
  it('looks up only the analysis mapping for one general member number',async()=>{
    const service=new MemberService(new MemoryDb(),()=>new Date('2026-09-05T00:00:00Z'));
    const registered=await service.register(auth);
    await expect(service.lookupByGeneralNumber(registered.generalNumber)).resolves.toEqual({
      generalNumber:10000,
      analyticsSubject:registered.analyticsSubject,
      registeredAt:'2026-09-05T00:00:00.000Z',
      paidNumber:null,
    });
    await expect(service.lookupByGeneralNumber(9999)).rejects.toMatchObject({status:400});
    await expect(service.lookupByGeneralNumber(10001)).rejects.toMatchObject({status:404});
  });
});

describe('member heartbeat', () => {
  it('登録前のお便りを新規会員へ返さず、共有一覧でも既存会員の配信を維持する', async () => {
    const db = new MemoryDb();
    let now = new Date('2026-09-01T00:00:00Z');
    const service = new MemberService(db, () => now);
    await service.register(auth);
    const newer = { memberId: '123e4567-e89b-42d3-a456-426614174001', secretToken: 'b'.repeat(43) };
    now = new Date('2026-10-21T00:00:00Z');
    await service.register(newer);
    for (const [id, createdAt] of [
      ['old', '2026-09-27T00:00:00Z'],
      ['before', '2026-10-20T23:59:59.999Z'],
      ['boundary', '2026-10-21T09:00:00+09:00'],
      ['after', '2026-10-21T00:00:00.001Z'],
      ['invalid', 'unknown'],
      ['future', '2026-10-23T00:00:00Z'],
    ]) db.rows.set(`announcements/${id}`, { version: '1', value: {
      title: id, body: id, segment: 'all', active: true, createdAt, expiresAt: '2026-12-01T00:00:00Z',
    } });
    now = new Date('2026-10-22T00:00:00Z');
    // Exercise the same shared-list path as Firestore's delivery cache.
    const cachedDb: MemberDatabase = {
      get: db.get.bind(db), commit: db.commit.bind(db), list: db.list.bind(db), listPaths: db.listPaths.bind(db), remove: db.remove.bind(db),
      deliveryAnnouncements: <T,>() => db.list<T>('announcements'),
    };
    const cachedService = new MemberService(cachedDb, () => now);
    for (const source of [service, cachedService]) {
      for (const read of [source.announcements.bind(source), source.heartbeat.bind(source)]) {
        expect((await read(newer)).announcements.map(a => a.title)).toEqual(['boundary', 'after']);
        expect((await read(auth)).announcements.map(a => a.title)).toEqual(['old', 'before', 'boundary', 'after']);
      }
    }
    const before = JSON.stringify([...db.rows]);
    await service.register(newer); // Re-registration must not move the original cutoff.
    expect((await service.announcements(newer)).announcements.map(a => a.title)).toEqual(['boundary', 'after']);
    expect(JSON.stringify([...db.rows])).toBe(before);
  });

  it('checks letters without changing the daily member report and authenticates before reading', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db, () => new Date('2026-10-12T12:00:00Z'));
    await service.register(auth);
    await service.heartbeat(auth);
    for (const [id, segment, active, expiresAt] of [
      ['personal', 'member:10000', true, '2026-11-01T00:00:00Z'],
      ['other', 'member:10001', true, '2026-11-01T00:00:00Z'],
      ['stopped', 'all', false, '2026-11-01T00:00:00Z'],
      ['expired', 'all', true, '2026-10-12T12:00:00Z'],
    ] as const) db.rows.set(`announcements/${id}`, { version: '1', value: {
      title: id, body: id, segment, active, expiresAt, createdAt: '2026-10-12T12:00:00Z',
    } });
    const before = JSON.stringify([...db.rows]);
    expect((await service.announcements(auth)).announcements.map(a => a.title)).toEqual(['personal']);
    expect(JSON.stringify([...db.rows])).toBe(before);
    await expect(service.announcements({ ...auth, secretToken: 'b'.repeat(43) })).rejects.toMatchObject({ status: 403 });
  });
  it('delivers AND audiences only to compatible PCs that pass server conditions', async () => {
    const db = new MemoryDb();
    const now = new Date('2026-11-28T00:00:00Z');
    const service = new MemberService(db, () => now);
    await service.register(auth);
    for (const [id, segment] of [
      ['legacy', 'all'],
      ['mixed', 'and:v1:+all,-feature_active'],
      ['excluded', 'and:v1:-member:10000,-feature_active'],
      ['personal', 'and:v1:+member:10000,-disabled'],
      ['invalid', 'and:v1:+all,-unrecognized'],
      ['version', 'and:v2:+all'],
    ]) db.rows.set(`announcements/${id}`, { version: '1', value: {
      title: id, body: id, segment, active: true, createdAt: now.toISOString(), expiresAt: '2026-12-01T00:00:00Z',
    } });
    expect((await service.announcements(auth)).announcements.map(a => a.title)).toEqual(['legacy']);
    expect((await service.heartbeat(auth)).announcements.map(a => a.title)).toEqual(['legacy']);
    expect((await service.announcements(auth, true)).announcements.map(a => a.title)).toEqual(['legacy', 'mixed', 'personal']);
    const heartbeat = await service.heartbeat(auth, undefined, undefined, undefined, undefined, undefined, undefined, true, undefined, true);
    expect(heartbeat.announcements.map(a => a.title)).toEqual(['legacy', 'mixed', 'personal']);
  });
  it('accepts launcher usage only from the measured schema and resets support for old reports', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db, () => new Date('2026-10-11T00:00:00Z'));
    await service.register(auth);
    await service.heartbeat(auth, '2026-W41', ['launcher_store'], true, 10, '5.7.0', 2);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({ usageSchema: 2, usageFeatures: ['launcher_store'] });
    await expect(service.recordUsage(auth, '2026-W41', ['launcher_store'], true, 10)).rejects.toMatchObject({ status: 400 });
    await expect(service.recordUsage(auth, '2026-W41', [], true, 10, 99)).rejects.toMatchObject({ status: 400 });
    await service.recordUsage(auth, '2026-W41', [], true, 10, 2);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({ usageSchema: 2, usageFeatures: ['launcher_store'] });
    await service.recordUsage(auth, '2026-W41', [], false, 10);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({ usageSchema: 1, usageConsent: false });
  });

  it('does not let a second same-week heartbeat overwrite features or measurement support',async()=>{
    const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-12T12:00:00Z'));
    await service.register(auth);
    await service.heartbeat(auth,'2026-W41',['launcher_store'],true,0,'5.8.0',3);
    await service.heartbeat(auth,'2026-W41',['note_edited'],true,0,'5.7.0',2);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({usageSchema:3,usageWeek:'2026-W41',usageFeatures:['launcher_store','note_edited']});
  });
  it('preserves the communication instant across Japan midnight', async () => {
    const db = new MemoryDb();
    let instant = new Date('2026-10-10T14:59:59Z');
    const service = new MemberService(db, () => instant);
    await service.register(auth);
    await service.heartbeat(auth);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value.lastSeenTimestamp).toBe('2026-10-10T14:59:59.000Z');
    instant = new Date('2026-10-10T15:00:00Z');
    await service.heartbeat(auth);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({ lastSeenAt: '2026-10-10', lastSeenTimestamp: '2026-10-10T15:00:00.000Z' });
  });
  it('stores the consented usage snapshot with the heartbeat in one member update', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db, () => new Date('2026-09-23T12:00:00Z'));
    await service.register(auth);
    await service.heartbeat(auth, '2026-W39', ['note_edited', 'note_edited'], true, 1440, '5.5.1');
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({
      lastSeenAt: '2026-09-23', appVersion: '5.5.1', usageWeek: '2026-W39', usageFeatures: ['note_edited'], usageConsent: true, usageOpenMinutes: 1440,
    });
    await expect(service.heartbeat(auth, '2026-W39', ['invalid'], true, 1440)).rejects.toMatchObject({ status: 400 });
  });

  it('does not let a delayed previous-week device report roll back the latest compatible snapshot',async()=>{
    const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-20T12:00:00Z'));
    await service.register(auth);
    await service.recordUsage(auth,'2026-W42',['tag_add'],true,10,3);
    await service.recordUsage(auth,'2026-W41',['note_edited'],true,5,2);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({usageWeek:'2026-W42',usageFeatures:['tag_add'],usageSchema:3});
  });

  it('archives consented daily history idempotently per installation and retains same-week features', async()=>{
    const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-12T12:00:00Z'));
    await service.register(auth);
    const history={week:'2026-W41',schema:3,appVersion:'5.8.0',supportedFeatures:['note_edited','tag_add'],measurementStartedAt:'2026-10-01T10:00:00Z',features:{note_edited:{count:1,activeDays:['2026-10-12'],lastUsedDay:'2026-10-12',firstUsedAt:'2026-10-12T11:00:00Z',lastUsedAt:'2026-10-12T11:00:00Z'}},days:{'2026-10-12':{observedAt:'2026-10-12T10:00:00Z',observedThrough:'2026-10-12T12:00:00Z',supportedFeatures:['note_edited','tag_add'],features:{note_edited:{count:1,activeDays:['2026-10-12'],lastUsedDay:'2026-10-12',firstUsedAt:'2026-10-12T11:00:00Z',lastUsedAt:'2026-10-12T11:00:00Z'}}}}};
    const reporter='123e4567-e89b-42d3-a456-426614174000';
    await service.recordUsage(auth,'2026-W41',['note_edited'],true,1,3,[history],reporter,'2026-10-12T11:00:00Z');
    await service.recordUsage(auth,'2026-W41',['tag_add'],true,1,3,[{...history,features:{tag_add:{count:1,activeDays:['2026-10-12'],lastUsedDay:'2026-10-12',firstUsedAt:'2026-10-12T11:30:00Z',lastUsedAt:'2026-10-12T11:30:00Z'}},days:{'2026-10-12':{...history.days['2026-10-12'],features:{tag_add:{count:1,activeDays:['2026-10-12'],lastUsedDay:'2026-10-12',firstUsedAt:'2026-10-12T11:30:00Z',lastUsedAt:'2026-10-12T11:30:00Z'}}}}}],reporter,'2026-10-12T11:00:00Z');
    const subject=(await db.get<any>(`members/${auth.memberId}`))!.value.analyticsSubject;
    const rows=await db.list<any>('usage_history');
    expect(rows).toHaveLength(1);
    expect(rows[0].value.analyticsSubject).toBe(subject);
    expect(rows[0].value.reports[reporter].days['2026-10-12'].features).toHaveProperty('note_edited');
    expect(rows[0].value.reports[reporter].days['2026-10-12'].features).toHaveProperty('tag_add');
    expect(rows[0].value.reports[reporter].features).toHaveProperty('note_edited');
    expect(rows[0].value.reports[reporter].features).toHaveProperty('tag_add');
    expect((await db.get<any>(`members/${auth.memberId}`))!.value.usageFeatures).toEqual(['note_edited','tag_add']);
    await service.recordUsage(auth,'2026-W41',[],false,0,3);
    expect(await db.list<any>('usage_history')).toHaveLength(0);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({usageConsent:false,usageFeatures:[]});
    expect((await db.get<any>(`members/${auth.memberId}`))!.value.firstRealUseAt).toBeUndefined();
  });

  it('keeps reports from multiple installations separate and rejects malformed or unsupported history',async()=>{
    const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-12T12:00:00Z'));
    await service.register(auth);
    const report={week:'2026-W41',schema:3,appVersion:'5.8.0',supportedFeatures:['note_edited'],features:{},days:{'2026-10-12':{observedAt:'2026-10-12T10:00:00Z',observedThrough:'2026-10-12T12:00:00Z',supportedFeatures:['note_edited'],features:{}}}};
    await service.recordUsage(auth,'2026-W41',[],true,0,3,[report],'123e4567-e89b-42d3-a456-426614174000',null);
    await service.recordUsage(auth,'2026-W41',[],true,0,3,[report],'123e4567-e89b-42d3-a456-426614174001',null);
    const stored=await db.list<any>('usage_history'); expect(stored).toHaveLength(2);
    await expect(service.recordUsage(auth,'2026-W41',[],true,0,3,[{...report,days:{'2026-10-12':{observedAt:'2026-10-12T10:00:00Z',observedThrough:'2026-10-12T12:00:00Z',supportedFeatures:['note_edited'],features:{private_note:{count:1}}}}}],'123e4567-e89b-42d3-a456-426614174002',null)).rejects.toMatchObject({status:400});
  });

  it('stores unknown consent separately from refusal and clears previously consented reports without usage fields',async()=>{
    const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-12T12:00:00Z'));
    await service.register(auth);
    const report={week:'2026-W41',schema:3,appVersion:'5.8.0',supportedFeatures:['note_edited'],features:{},days:{'2026-10-12':{observedAt:'2026-10-12T10:00:00Z',observedThrough:'2026-10-12T12:00:00Z',supportedFeatures:['note_edited'],features:{}}}};
    await service.recordUsage(auth,'2026-W41',[],true,0,3,[report],'123e4567-e89b-42d3-a456-426614174000',null,'granted');
    expect(await db.list<any>('usage_history')).toHaveLength(1);
    await service.recordUsage(auth,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,'unknown');
    expect(await db.list<any>('usage_history')).toHaveLength(0);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({usageConsent:null});
    expect((await db.get<any>(`members/${auth.memberId}`))!.value.usageFeatures).toBeUndefined();
  });

  it('deletes saved history when a heartbeat carries an explicit refusal',async()=>{
    const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-12T12:00:00Z'));
    await service.register(auth);
    const report={week:'2026-W41',schema:3,appVersion:'5.8.0',supportedFeatures:['note_edited'],features:{},days:{'2026-10-12':{observedAt:'2026-10-12T10:00:00Z',observedThrough:'2026-10-12T12:00:00Z',supportedFeatures:['note_edited'],features:{}}}};
    await service.recordUsage(auth,'2026-W41',[],true,0,3,[report],'123e4567-e89b-42d3-a456-426614174000',null);
    expect(await db.list<any>('usage_history')).toHaveLength(1);
    const otherSubjectPath = 'usage_history/otherSubject_2026-W41_reporter';
    await db.commit([{ path: otherSubjectPath, value: { untouched: true }, version: null }]);
    const list = vi.spyOn(db, 'list');
    await service.heartbeat(auth,'2026-W41',[],false,0,'5.8.0',3);
    expect(list).not.toHaveBeenCalledWith('usage_history');
    expect((await db.list('usage_history')).map(row => row.path)).toEqual([otherSubjectPath]);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({usageConsent:false,usageFeatures:[]});
  });

  it('records the version without analytics consent and treats old clients as unreported', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db, () => new Date('2026-09-23T12:00:00Z'));
    await service.register(auth);
    await service.heartbeat(auth, '2026-W39', [], false, 0, '5.5.1');
    expect((await db.get<any>(`members/${auth.memberId}`))!.value.appVersion).toBe('5.5.1');
    await expect(service.heartbeat(auth, '2026-W39', [], false, 0, '<script>')).rejects.toMatchObject({ status: 400 });
    await service.heartbeat(auth, '2026-W39', [], false, 0);
    expect((await db.get<any>(`members/${auth.memberId}`))!.value.appVersion).toBeUndefined();
  });

  it('updates lastSeenAt and returns active announcements', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db, () => new Date('2026-09-23T12:00:00Z'));

    // まず会員登録
    await service.register(auth);

    // お便りを追加
    db.rows.set('announcements/test1', {
      value: {
        title: 'テスト', body: 'こんにちは', segment: 'all',
        active: true, createdAt: '2026-09-23T12:00:00Z',
        expiresAt: '2026-12-31T23:59:59Z',
      },
      version: '1',
    });

    const result = await service.heartbeat(auth);
    expect(result.lastSeenAt).toBe('2026-09-23');
    expect(result.announcements).toHaveLength(1);
    expect(result.announcements[0]).toMatchObject({
      id: 'test1', title: 'テスト', segment: 'all',
    });
  });

  it('excludes expired and inactive announcements', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db, () => new Date('2026-09-23T12:00:00Z'));
    await service.register(auth);

    db.rows.set('announcements/expired', {
      value: {
        title: '期限切れ', body: '', segment: 'all',
        active: true, createdAt: '2026-09-23T12:00:00Z',
        expiresAt: '2026-01-31T23:59:59Z', // 過去
      },
      version: '1',
    });
    db.rows.set('announcements/inactive', {
      value: {
        title: '無効', body: '', segment: 'all',
        active: false, createdAt: '2026-09-23T12:00:00Z',
        expiresAt: '2026-12-31T23:59:59Z',
      },
      version: '1',
    });

    const result = await service.heartbeat(auth);
    expect(result.announcements).toHaveLength(0);
  });

  it('returns a member-number message only to its authenticated recipient', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db, () => new Date('2026-09-23T12:00:00Z'));
    const otherAuth = { memberId: '123e4567-e89b-42d3-a456-426614174001', secretToken: 'b'.repeat(43) };
    const first = await service.register(auth);
    await service.register(otherAuth);
    db.rows.set('announcements/personal', { value: {
      title: '個別', body: '個別の本文', segment: `member:${first.generalNumber}`,
      active: true, createdAt: '2026-09-23T12:00:00Z', expiresAt: '2026-12-31T23:59:59Z',
    }, version: '1' });
    db.rows.set('announcements/newcomers', { value: {
      title: '新規向け', body: '対象外', segment: 'newcomer',
      active: true, createdAt: '2026-09-23T12:00:00Z', expiresAt: '2026-12-31T23:59:59Z',
    }, version: '1' });
    db.rows.set('announcements/unknown', { value: {
      title: '不明な宛先', body: '対象外', segment: 'not-a-segment',
      active: true, createdAt: '2026-09-23T12:00:00Z', expiresAt: '2026-12-31T23:59:59Z',
    }, version: '1' });
    expect((await service.heartbeat(auth)).announcements.map(a => a.title)).toEqual(['個別']);
    expect((await service.heartbeat(otherAuth)).announcements).toEqual([]);
  });

  it('passes valid local feature audiences and consent states to the app and rejects unknown feature names', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db, () => new Date('2026-09-23T12:00:00Z'));
    await service.register(auth);
    for (const [id, segment] of [
      ['weekly', 'feature_week_unused:iphone_send'],
      ['iphone-week', 'iphone_week_unused'],
      ['postponed', 'postponed'],
      ['not_presented', 'not_presented'],
      ['unanswered', 'unanswered'],
      ['disabled', 'disabled'],
      ['unknown', 'feature_week_unused:not_a_feature'],
    ]) {
      db.rows.set(`announcements/${id}`, { value: {
        title: id, body: 'body', segment, active: true,
        createdAt: '2026-09-23T12:00:00Z', expiresAt: '2026-12-31T23:59:59Z',
      }, version: '1' });
    }
    expect((await service.heartbeat(auth)).announcements.map(a => a.title)).toEqual(['weekly', 'iphone-week', 'postponed', 'not_presented', 'unanswered', 'disabled']);
  });
});

describe('improvement partner stars',()=>{
  it('adds one point per consented week, deduplicates retries, and keeps earned points after stopping',async()=>{
    const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-12T12:00:00Z'));
    await service.register(auth);
    const first=await service.recordUsage(auth,'2026-W41',[],true,0,3,undefined,undefined,undefined,'granted');
    expect(first).toEqual({saved:true,partnerStars:1});
    expect(await service.recordUsage(auth,'2026-W41',['note_edited'],true,15,3,undefined,undefined,undefined,'granted')).toEqual({saved:true,partnerStars:1});
    expect(await service.recordUsage(auth,'2026-W42',[],true,0,3,undefined,undefined,undefined,'granted')).toEqual({saved:true,partnerStars:2});
    await service.recordUsage(auth,'2026-W50',[],true,0,3,undefined,undefined,undefined,'granted');
    expect((await db.get<any>(`members/${auth.memberId}`))!.value.partnerStars).toBe(2);
    expect(await service.recordUsage(auth,'2026-W42',[],false,0,3,undefined,undefined,undefined,'denied')).toEqual({saved:true,partnerStars:2});
    expect((await db.get<any>(`members/${auth.memberId}`))!.value).toMatchObject({partnerStars:2,partnerLastStarWeek:'2026-W42',usageConsent:false});
  });
  it('does not add stars for unknown consent and returns an already-earned balance',async()=>{
    const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-12T12:00:00Z'));
    await service.register(auth);
    await service.recordUsage(auth,'2026-W41',[],true,0,3,undefined,undefined,undefined,'granted');
    expect(await service.recordUsage(auth,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,'unknown')).toEqual({saved:true,partnerStars:1});
    expect((await db.get<any>(`members/${auth.memberId}`))!.value.partnerStars).toBe(1);
  });
});

describe('weekly feature usage snapshot', () => {
  it('stores only permitted feature names for a member and clears them after opt out', async () => {
    const db = new MemoryDb();
    const service = new MemberService(db);
    await service.register(auth);
    await service.recordUsage(auth, '2026-W39', ['iphone_send', 'note_edited', 'iphone_send'], true, 480);
    const saved = (await db.get<any>(`members/${auth.memberId}`))!.value;
    expect(saved).toMatchObject({ usageWeek: '2026-W39', usageFeatures: ['iphone_send', 'note_edited'], usageConsent: true, usageOpenMinutes: 480 });
    await expect(service.recordUsage(auth, '2026-W39', ['unknown'], true, 480)).rejects.toMatchObject({ status: 400 });
    await expect(service.recordUsage(auth, '2026-W39', [], true, -1)).rejects.toMatchObject({ status: 400 });
    await service.recordUsage(auth, '2026-W39', ['iphone_send'], true, undefined);
    await service.recordUsage(auth, '2026-W39', [], false, 480);
    const cleared = (await db.get<any>(`members/${auth.memberId}`))!.value;
    expect(cleared).toMatchObject({ usageFeatures: [], usageConsent: false });
    expect(cleared.usageOpenMinutes).toBeUndefined();
  });
});


it('Web同期の週次記録を受け付け、未知のWeb機能名は拒否する',async()=>{
  const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-27T12:00:00Z'));
  await service.register(auth);
  await service.recordUsage(auth,'2026-W44',['web_sync'],true,0,3);
  expect((await db.get<any>(`members/${auth.memberId}`))!.value.usageFeatures).toEqual(['web_sync']);
  await expect(service.recordUsage(auth,'2026-W44',['web_unknown'],true,0,3)).rejects.toThrow();
});


it('accepts intentional-reading and Web-entry evidence but still rejects arbitrary feature names',async()=>{
  const db=new MemoryDb(),service=new MemberService(db,()=>new Date('2026-10-28T12:00:00Z'));
  await service.register(auth);
  await service.recordUsage(auth,'2026-W44',['note_read','web_guide_open'],true,0,3);
  expect((await db.get<any>(`members/${auth.memberId}`))!.value.usageFeatures).toEqual(['note_read','web_guide_open']);
  await expect(service.recordUsage(auth,'2026-W44',['note_text'],true,0,3)).rejects.toThrow();
});

describe('announcement read receipts', () => {
  it('saves the first display once, keeps the heartbeat independent, and excludes individual letters', async () => {
    const db = new MemoryDb();
    const create = async (changes: Change[]) => {
      for (const change of changes) if (!db.rows.has(change.path)) await db.commit([change]);
      return changes.map(change => change.path);
    };
    const receipts = vi.fn(create);
    const service = new MemberService(Object.assign(db, { createReceipts: receipts }), () => new Date('2026-11-28T12:00:00Z'));
    await service.register(auth);
    const id = 'f0a00000-1111-4222-8333-123456789012';
    const individual = 'f0a00000-1111-4222-8333-123456789013';
    await db.commit([id, individual].map((letter, n) => ({
      path: 'announcements/' + letter, version: null,
      value: { segment: n ? 'member:10000' : 'all', createdAt: '2026-11-28T12:00:00Z' },
    })));
    const data = { id, displayedAt: '2026-11-28T12:01:00Z' };
    const heartbeat = (reads?: unknown) => service.heartbeat(auth, undefined, undefined, undefined, undefined, '6.3.0', undefined, false, reads);
    expect((await heartbeat()).announcements).toEqual([]);
    expect(receipts).not.toHaveBeenCalled();
    expect((await heartbeat([data, { ...data, id: individual }])).acknowledgedReads).toEqual([id, individual]);
    expect((await heartbeat([{ ...data, displayedAt: '2026-11-28T12:02:00Z' }])).acknowledgedReads).toEqual([id]);
    const saved = await db.list('announcements/' + id + '/announcement_reads');
    expect(saved.map(row => row.value)).toEqual([{ generalNumber: 10000, displayedAt: '2026-11-28T12:01:00.000Z' }]);
    expect(await db.list('announcements/' + individual + '/announcement_reads')).toEqual([]);
    receipts.mockRejectedValueOnce(new Error('unavailable'));
    expect(await heartbeat([data])).toMatchObject({ lastSeenAt: '2026-11-28', announcements: [] });
    expect((await heartbeat(Array.from({ length: 21 }, () => data))).acknowledgedReads).toEqual([]);
  });
});

it('processes a 10,000-member, five-letter reporting batch without scanning members or history', async () => {
  const db = new MemoryDb();
  const base = new Date('2026-11-28T12:00:00Z');
  const memberRows = 10_000;
  const ids = Array.from({ length: 5 }, (_, i) => 'f0a00000-1111-4222-8333-12345678901' + i);
  const noScan = vi.spyOn(db, 'list');
  let receiptWrites = 0;
  let receiptBatches = 0;
  const service = new MemberService(Object.assign(db, {
    async createReceipts(changes: Change[]) {
      receiptBatches++;
      receiptWrites += changes.length;
      return changes.map(change => change.path);
    },
  }), () => base);
  for (const id of ids) await db.commit([{ path: 'announcements/' + id, version: null,
    value: { segment: 'all', createdAt: base.toISOString() } }]);
  const reads = ids.map(id => ({ id, displayedAt: base.toISOString() }));
  const members = Array.from({ length: memberRows }, (_, i) => ({
    ...auth, memberId: '123e4567-e89b-42d3-a456-' + String(i).padStart(12, '0'),
  }));
  const first = await service.register(members[0]);
  const seed = (await service.authenticate(members[0])).value;
  for (let i = 1; i < members.length; i++) {
    const member = members[i];
    await db.commit([{ path: 'members/' + member.memberId, version: null,
      value: { ...seed, memberId: member.memberId, generalNumber: first.generalNumber + i } }]);
  }
  for (let i = 0; i < members.length; i += 100) {
    const results = await Promise.all(members.slice(i, i + 100).map(member =>
      service.heartbeat(member, undefined, undefined, undefined, undefined, '6.3.0', undefined, false, reads)));
    expect(results.every(result => result.acknowledgedReads?.length === ids.length)).toBe(true);
  }
  expect(receiptBatches).toBe(memberRows);
  expect(receiptWrites).toBe(memberRows * ids.length);
  expect(noScan).not.toHaveBeenCalled();
}, 20_000);
