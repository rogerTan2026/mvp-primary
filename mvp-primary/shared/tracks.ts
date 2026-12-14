// 五條賽道（與 supabase/schema.sql 的 vote.valid_track 相同；順序就是顯示順序）
export const TRACKS = [
  { id: 'job', name: '求職品牌', hint: '作品集、個人品牌、履歷網站' },
  { id: 'product', name: '實用產品', hint: '解決生活或工作問題的工具' },
  { id: 'creative', name: '創意互動', hint: '遊戲、互動體驗、藝術實驗' },
  { id: 'freelance', name: '接案網站', hint: '幫店家、社團、客戶做的網站' },
  { id: 'remote', name: '海外與遠端', hint: '面向海外市場或遠端工作' },
] as const;

export type TrackId = (typeof TRACKS)[number]['id'];
/** '' ＝舊資料還沒選賽道 */
export type TrackValue = TrackId | '';

/** 每條賽道前幾名進決賽 */
export const FINALISTS_PER_TRACK = 2;

export function trackName(id: string | null | undefined): string {
  return TRACKS.find((t) => t.id === id)?.name ?? '未選賽道';
}

export function isTrack(id: unknown): id is TrackId {
  return TRACKS.some((t) => t.id === id);
}

/** 依賽道分組（只回有作品的賽道；沒選賽道的放最後） */
export function groupByTrack<T extends { track: string }>(items: T[]): { id: TrackValue; name: string; items: T[] }[] {
  const groups: { id: TrackValue; name: string; items: T[] }[] = [];
  for (const t of TRACKS) {
    const list = items.filter((x) => x.track === t.id);
    if (list.length) groups.push({ id: t.id, name: t.name, items: list });
  }
  const rest = items.filter((x) => !isTrack(x.track));
  if (rest.length) groups.push({ id: '', name: '未選賽道', items: rest });
  return groups;
}

/** 進決賽：賽道內前 2 名（同分同名次，所以可能超過 2 位；0 票不算） */
export function isFinalist(e: { track: string; votes: number; rank: number }): boolean {
  return isTrack(e.track) && e.votes > 0 && e.rank <= FINALISTS_PER_TRACK;
}
