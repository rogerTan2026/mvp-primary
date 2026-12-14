import { describe, expect, it } from 'vitest';
import { isBeforeVoting, votingStartShort, votingStartText } from '../shared/format.ts';
import { parseRoster, phoneCode } from '../shared/roster.ts';
import type { Schedule } from '../shared/types.ts';
import { cleanUrl } from '../shared/url.ts';
import { shuffledBy } from '../src/ui/common.tsx';
import { countdownItems } from '../src/ui/countdown.tsx';

describe('手機 → 後四碼', () => {
  it.each([
    ['0912-345-678', '5678'],
    ['0912345678', '5678'],
    ['912345678', '5678'],
    ['+886 912 345 678', '5678'],
    ['(02) 2345-6789', '6789'],
    ['5678', '5678'],
    ['０９１２３４５６７８', '5678'],
    ['0012', '0012'],
    ['', ''],
  ])('%s → %s', (input, out) => expect(phoneCode(input)).toBe(out));
  it.each(['123', 'abc', '0912-ABC', '09/12'])('%s 看不懂', (input) => expect(phoneCode(input)).toBeNull());
});

describe('名單 CSV', () => {
  it('有標題列：依標題找欄位；Google 試算表貼上（Tab）也可以', () => {
    const r = parseRoster('學號\t姓名\t手機\nA1\t王小明\t0912-345-678\nA2\t李大華\t0921\n');
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { name: '王小明', birthday: '5678' },
      { name: '李大華', birthday: '0921' },
    ]);
  });
  it('沒有標題列：第 1 欄姓名、第 2 欄手機；重複與看不懂的號碼列出來', () => {
    const r = parseRoster('王小明,0912345678\n王小明,0912345678\n李大華,12\n陳怡君,\n');
    expect(r.rows).toEqual([
      { name: '王小明', birthday: '5678' },
      { name: '陳怡君', birthday: '' },
    ]);
    expect(r.errors).toHaveLength(2);
  });
});

describe('網址', () => {
  it('補 https://、拒絕其他協定', () => {
    expect(cleanUrl(' my-app.vercel.app/x ')).toBe('https://my-app.vercel.app/x');
    expect(cleanUrl('http://example.com')).toBe('http://example.com');
    expect(cleanUrl('example.com:3000/a')).toBe('https://example.com:3000/a');
    expect(cleanUrl('javascript:alert(1)')).toBeNull();
    expect(cleanUrl('a b.com')).toBeNull();
    expect(cleanUrl('https://nodot')).toBeNull();
  });
});

describe('選票順序', () => {
  it('每個人的順序固定但彼此不同', () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ id: i + 1 }));
    const a1 = shuffledBy(items, 3).map((x) => x.id);
    expect(shuffledBy(items, 3).map((x) => x.id)).toEqual(a1);
    expect(shuffledBy(items, 4).map((x) => x.id)).not.toEqual(a1);
    expect([...a1].sort((x, y) => x - y)).toEqual(items.map((x) => x.id));
  });
});

describe('倒數計時', () => {
  const base = {
    uploadMode: 'auto', uploadFrom: 1, uploadUntil: null, uploadPhase: 'open',
    votingMode: 'auto', votingFrom: 2_000, votingUntil: 3_000, votingPhase: 'before',
  } as const;
  const pub = (sc: object) => ({ schedule: { ...base, ...sc } }) as unknown as Parameters<typeof countdownItems>[0];
  it('上傳期間：投票開始倒數；上傳沒設截止就不倒數上傳', () => {
    expect(countdownItems(pub({})).map((i) => i.key)).toEqual(['vote-start']);
  });
  it('上傳有截止時也倒數上傳', () => {
    expect(countdownItems(pub({ uploadUntil: 1_500 })).map((i) => i.key)).toEqual(['upload-end', 'vote-start']);
  });
  it('投票期間：投票截止倒數；手動開放沒有截止，不倒數', () => {
    expect(countdownItems(pub({ votingPhase: 'open' })).map((i) => i.key)).toEqual(['vote-end']);
    expect(countdownItems(pub({ votingPhase: 'open', votingMode: 'open' }))).toEqual([]);
    expect(countdownItems(pub({ votingPhase: 'closed' }))).toEqual([]);
  });
});

describe('投票開始前', () => {
  const base: Schedule = {
    uploadMode: 'auto',
    uploadFrom: null,
    uploadUntil: null,
    uploadPhase: 'open',
    votingMode: 'auto',
    votingFrom: Date.UTC(2026, 11, 20, 16, 0), // 台灣 12/21（一）00:00
    votingUntil: null,
    votingPhase: 'before',
  };
  it('依時間表還沒到 → 開票前；開始後、截止後都不是', () => {
    expect(isBeforeVoting(base, 0)).toBe(true);
    expect(isBeforeVoting({ ...base, votingPhase: 'open' }, 0)).toBe(false);
    expect(isBeforeVoting({ ...base, votingPhase: 'closed' }, 0)).toBe(false);
  });
  it('老師手動關著：一票都沒投算開票前，投過就是已截止', () => {
    const closed: Schedule = { ...base, votingMode: 'closed', votingPhase: 'closed' };
    expect(isBeforeVoting(closed, 0)).toBe(true);
    expect(isBeforeVoting(closed, 5)).toBe(false);
  });
  it('開始的日子：依時間表才有；整點只寫日期', () => {
    expect(votingStartText(base)).toBe('12/21（一）');
    expect(votingStartShort(base)).toBe('12/21');
    expect(votingStartText({ ...base, votingFrom: Date.UTC(2026, 11, 21, 1, 10) })).toBe('12/21（一） 09:10');
    expect(votingStartText({ ...base, votingMode: 'closed' })).toBeNull();
    expect(votingStartShort({ ...base, votingFrom: null })).toBeNull();
  });
});
