/**
 * 教學行程計算（與 web/index.html 的 weekItems／tRange／courseProg 相同規則），
 * 給 Claude 接口用：算出某一週有哪些課、第幾週、是否停課。
 * 日期一律用「本機時區的 YYYY-MM-DD」。
 */

export interface TeachWeek {
  topic?: string; mat?: string; hw?: string; note?: string;
  st?: string; type?: string;
  slides?: Array<{ t?: string; u?: string }>;
  [key: string]: unknown;
}
export interface TeachSession extends TeachWeek {
  id: string; date?: string; start?: string; end?: string; room?: string;
}
export interface TeachCourse {
  id: string; name?: string; term?: string; school?: string; dept?: string;
  kind?: string; day?: number | string; start?: string; end?: string; room?: string;
  first?: string; nweeks?: number | string; slot?: string; students?: number | string;
  weeks?: Record<string, TeachWeek>;
  sessions?: TeachSession[];
  [key: string]: unknown;
}
export interface TeachTerm {
  id: string; name?: string; start?: string; weeks?: number | string;
  ss?: Record<string, string>; off?: Record<string, string>;
  [key: string]: unknown;
}
export interface TeachSchool { id: string; name?: string; color?: string; [key: string]: unknown }
export interface TeachEvent {
  id: string; kind?: string; title?: string; date?: string; start?: string; end?: string;
  mode?: string; place?: string; link?: string; org?: string; note?: string;
  [key: string]: unknown;
}
export interface TeachingData {
  schools: TeachSchool[]; terms: TeachTerm[]; courses: TeachCourse[]; events: TeachEvent[];
  [key: string]: unknown;
}

export const WEEK_STATUS: Record<string, string> = { todo: '未準備', ready: '已準備', done: '已上課' };
export const WEEK_TYPE: Record<string, string> = { '': '上課', off: '停課', mid: '期中考', final: '期末考', other: '其他' };
export const EVENT_KIND: Record<string, string> = { talk: '演講', meet: '會議', other: '其他' };
const DOW = ['一', '二', '三', '四', '五', '六', '日'];

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;

export function parseDate(s: unknown): Date {
  const [y, m, d] = String(s || '').split('-').map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}
export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
export function mondayOf(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return addDays(x, -((x.getDay() + 6) % 7));
}
export function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function today(): Date {
  const n = new Date();
  n.setHours(0, 0, 0, 0);
  return n;
}
export const weekdayName = (d: Date) => '週' + DOW[(d.getDay() + 6) % 7];

export function normalizeTeaching(raw: unknown): TeachingData {
  const t = (raw && typeof raw === 'object' ? raw : {}) as Partial<TeachingData>;
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const data: TeachingData = {
    ...t,
    schools: arr<TeachSchool>(t.schools),
    terms: arr<TeachTerm>(t.terms),
    courses: arr<TeachCourse>(t.courses),
    events: arr<TeachEvent>(t.events),
  };
  // 舊格式：停課週用週次數字當 key，換成該週星期一的日期（和畫面相同）
  for (const term of data.terms) {
    const off = term.off || {};
    if (term.start && Object.keys(off).some(k => /^\d+$/.test(k))) {
      const n: Record<string, string> = {};
      for (const [k, v] of Object.entries(off)) n[/^\d+$/.test(k) ? iso(addDays(termMonday(term), (+k - 1) * 7)) : k] = v;
      term.off = n;
    }
  }
  return data;
}

const termMonday = (t: TeachTerm) => mondayOf(parseDate(t.start));
const courseStart = (t: TeachTerm, c: TeachCourse) =>
  (c.school && t.ss && t.ss[c.school]) || c.first || t.start || iso(today());
const courseWeeks = (t: TeachTerm, c: TeachCourse) => +(c.nweeks || 0) || +(t.weeks || 0) || 17;
export const courseMonday = (t: TeachTerm, c: TeachCourse) => mondayOf(parseDate(courseStart(t, c)));
const weekNo = (m0: Date, d: Date) => Math.round((+mondayOf(d) - +m0) / 864e5 / 7) + 1;
export const courseDate = (t: TeachTerm, c: TeachCourse, w: number) => addDays(courseMonday(t, c), (w - 1) * 7 + ((+(c.day || 1)) - 1));
const offAt = (t: TeachTerm, d: Date) => (t.off || {})[iso(mondayOf(d))];

function hasContent(x: TeachWeek | undefined): boolean {
  return !!x && !!(x.topic || x.mat || x.hw || x.note || (x.slides || []).length);
}
export function maxWeeks(t: TeachTerm, c: TeachCourse): number {
  return Math.max(courseWeeks(t, c), ...Object.keys(c.weeks || {}).map(Number).filter(n => hasContent((c.weeks || {})[n])), 0);
}

export function termRange(data: TeachingData, t: TeachTerm): [Date, Date] {
  let a: Date | null = null;
  let b: Date | null = null;
  const ext = (x: Date, y: Date) => { if (!a || x < a) a = x; if (!b || y > b) b = y; };
  if (t.start) ext(termMonday(t), addDays(termMonday(t), (+(t.weeks || 0) || 17) * 7 - 1));
  for (const c of data.courses.filter(c => c.term === t.id)) {
    if (c.kind === 'adhoc') {
      for (const s of c.sessions || []) if (s.date) { const d = parseDate(s.date); ext(mondayOf(d), d); }
    } else {
      const m = courseMonday(t, c);
      ext(m, addDays(m, maxWeeks(t, c) * 7 - 1));
    }
  }
  if (!a || !b) { const m = mondayOf(today()); return [m, addDays(m, 6)]; }
  return [a, b];
}

export function currentTerm(data: TeachingData, at = today()): TeachTerm | null {
  const hit = data.terms.find(t => { const [a, b] = termRange(data, t); return at >= a && at <= b; });
  if (hit) return hit;
  const sorted = [...data.terms].sort((x, y) => +termRange(data, y)[0] - +termRange(data, x)[0]);
  return sorted[0] || null;
}

export interface ScheduleItem {
  type: 'class' | 'event';
  date: string;
  weekday: string;
  start: string;
  end: string;
  title: string;
  where: string;
  /** class */
  courseId?: string; termId?: string; school?: string; week?: number; sessionId?: string;
  topic?: string; weekType?: string; status?: string; cancelled?: string;
  homework?: string; materials?: string; note?: string;
  /** event */
  eventId?: string; kind?: string; org?: string; mode?: string; link?: string;
}

export function weekSchedule(data: TeachingData, anyDay: Date): { from: string; to: string; items: ScheduleItem[] } {
  const a = mondayOf(anyDay);
  const b = addDays(a, 6);
  const school = (id?: string) => data.schools.find(s => s.id === id)?.name || '';
  const items: ScheduleItem[] = [];
  for (const t of data.terms) {
    for (const c of data.courses.filter(c => c.term === t.id)) {
      if (c.kind === 'adhoc') {
        for (const s of c.sessions || []) {
          if (!s.date) continue;
          const d = parseDate(s.date);
          if (d < a || d > b) continue;
          const off = offAt(t, d);
          items.push({
            type: 'class', date: iso(d), weekday: weekdayName(d),
            start: s.start || c.start || '', end: s.end || c.end || '',
            title: c.name || '', where: s.room || c.room || '',
            courseId: c.id, termId: t.id, school: school(c.school), sessionId: s.id,
            topic: s.topic || '', weekType: WEEK_TYPE[s.type || ''] || '上課',
            status: WEEK_STATUS[s.st || 'todo'] || '未準備',
            ...(off ? { cancelled: off } : {}),
            homework: s.hw || '', materials: s.mat || '', note: s.note || '',
          });
        }
      } else {
        const w = weekNo(courseMonday(t, c), a);
        if (!c.day || w < 1 || w > maxWeeks(t, c)) continue;
        const d = courseDate(t, c, w);
        const s = (c.weeks || {})[w] || {};
        const off = s.type === 'off' ? (s.topic || '停課') : offAt(t, d);
        items.push({
          type: 'class', date: iso(d), weekday: weekdayName(d),
          start: c.start || '', end: c.end || '', title: c.name || '', where: c.room || '',
          courseId: c.id, termId: t.id, school: school(c.school), week: w,
          topic: s.topic || '', weekType: WEEK_TYPE[s.type || ''] || '上課',
          status: WEEK_STATUS[s.st || 'todo'] || '未準備',
          ...(off ? { cancelled: off } : {}),
          homework: s.hw || '', materials: s.mat || '', note: s.note || '',
        });
      }
    }
  }
  for (const e of data.events) {
    if (!e.date) continue;
    const d = parseDate(e.date);
    if (d < a || d > b) continue;
    items.push({
      type: 'event', date: iso(d), weekday: weekdayName(d), start: e.start || '', end: e.end || '',
      title: e.title || '', where: e.mode === 'online' ? '線上' : (e.place || ''),
      eventId: e.id, kind: EVENT_KIND[e.kind || ''] || '行程', org: e.org || '', mode: e.mode === 'online' ? '線上' : '實體',
      link: e.link || '', note: e.note || '',
    });
  }
  items.sort((x, y) => x.date.localeCompare(y.date) || x.start.localeCompare(y.start));
  return { from: iso(a), to: iso(b), items };
}

/** 一門課每週（或每次）的安排，含日期與是否停課 */
export function coursePlan(data: TeachingData, c: TeachCourse) {
  const t = data.terms.find(t => t.id === c.term);
  if (!t) return [];
  if (c.kind === 'adhoc') {
    return [...(c.sessions || [])]
      .sort((x, y) => String(x.date || '9').localeCompare(String(y.date || '9')))
      .map((s, i) => ({
        n: i + 1, sessionId: s.id, date: s.date || '', start: s.start || c.start || '', end: s.end || c.end || '',
        topic: s.topic || '', weekType: WEEK_TYPE[s.type || ''] || '上課', status: WEEK_STATUS[s.st || 'todo'] || '未準備',
        cancelled: s.date ? offAt(t, parseDate(s.date)) || '' : '',
        homework: s.hw || '', materials: s.mat || '', note: s.note || '',
        slides: (s.slides || []).map(x => ({ title: x.t || '', url: x.u || '' })),
      }));
  }
  const out = [];
  for (let w = 1; w <= maxWeeks(t, c); w++) {
    const d = courseDate(t, c, w);
    const s = (c.weeks || {})[w] || {};
    out.push({
      week: w, date: iso(d), topic: s.topic || '', weekType: WEEK_TYPE[s.type || ''] || '上課',
      status: WEEK_STATUS[s.st || 'todo'] || '未準備',
      cancelled: s.type === 'off' ? (s.topic || '停課') : offAt(t, d) || '',
      homework: s.hw || '', materials: s.mat || '', note: s.note || '',
      slides: (s.slides || []).map(x => ({ title: x.t || '', url: x.u || '' })),
    });
  }
  return out;
}

export function courseWhen(c: TeachCourse): string {
  if (c.kind === 'adhoc') return '不定期支援';
  return `每週${DOW[(+(c.day || 1)) - 1] || ''}${c.start ? ` ${c.start}${c.end ? '–' + c.end : ''}` : ''}`;
}

/** 這週各校是第幾週 */
export function schoolWeeks(data: TeachingData, anyDay: Date): Array<{ term: string; school: string; week: number | null; startsOn: string }> {
  const a = mondayOf(anyDay);
  const out: Array<{ term: string; school: string; week: number | null; startsOn: string }> = [];
  for (const t of data.terms) {
    const [ra, rb] = termRange(data, t);
    if (a < mondayOf(ra) || a > rb) continue;
    const seen = new Set<string>();
    for (const c of data.courses.filter(c => c.term === t.id && c.kind !== 'adhoc')) {
      const sid = c.school || '';
      if (seen.has(sid)) continue;
      seen.add(sid);
      const m0 = courseMonday(t, c);
      const w = weekNo(m0, a);
      out.push({ term: t.name || '', school: data.schools.find(s => s.id === sid)?.name || '', week: w >= 1 ? w : null, startsOn: iso(m0) });
    }
  }
  return out;
}
