// 本機版的假名單（開發與彩排用；正式名單由管理員頁匯入，不進 git）。每個人的密碼都是 0101。
import type { SeedPerson } from './db.ts';

const NAMES = ['王小明', '李大華', '陳怡君', '林志豪', '張雅婷', '黃柏翰', '吳佳穎', '劉冠宇', '蔡欣妤', '楊子軒', '許書瑋', '鄭詠晴'];

const MVPS: Record<string, { title: string; url: string; selfRec?: boolean }> = {
  王小明: { title: '宿舍二手物交換', url: 'https://example.com/swap', selfRec: true },
  李大華: { title: '讀書會配對', url: 'https://example.com/study-buddy' },
  陳怡君: { title: '咖啡渣再生計畫', url: 'https://example.com/coffee', selfRec: true },
  林志豪: { title: '課表衝堂小幫手', url: 'https://example.com/timetable' },
  張雅婷: { title: '校園失物地圖', url: 'https://example.com/lost-found' },
  黃柏翰: { title: '一人份食譜', url: 'https://example.com/recipes', selfRec: true },
  吳佳穎: { title: '社團招生看板', url: 'https://example.com/clubs' },
  劉冠宇: { title: '共乘回家', url: 'https://example.com/ride' },
};

export function seedPeople(): SeedPerson[] {
  return NAMES.map((name) => ({ name, birthday: '0101', ...MVPS[name] }));
}
