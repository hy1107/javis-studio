'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { readJSON } = require('../../../infrastructure/storage/json-files.cjs');
const { ID_RE: DEFAULT_ID_RE } = require('../../validation.cjs');

/** @typedef {{ s: string, t: string }} Block */

/**
 * @param {unknown} s
 * @param {number} [n]
 */
function nlmName(s, n = 80) {
  return String(s || '')
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
    .replace(/[. ]+$/, '') || '未命名';
}

/** @param {Array<{ name: string, data: string | Buffer }>} files */
function zipBuild(files) {
  /** @type {Buffer[]} */
  const parts = [];
  /** @type {Buffer[]} */
  const cen = [];
  let off = 0;
  const now = new Date();
  const dT = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dD = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = zlib.crc32(data) >>> 0;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x0800, 6);
    h.writeUInt16LE(8, 8);
    h.writeUInt16LE(dT, 10);
    h.writeUInt16LE(dD, 12);
    h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(comp.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10);
    c.writeUInt16LE(dT, 12);
    c.writeUInt16LE(dD, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(off, 42);
    parts.push(h, name, comp);
    cen.push(c, name);
    off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(cen);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(files.length, 8);
  e.writeUInt16LE(files.length, 10);
  e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}

/** @param {Block[]} blocks */
function docxBuild(blocks) {
  /** @param {unknown} v */
  const X = v => String(v ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  /** @type {Record<string, string>} */
  const ST = { h1: 'Heading1', h2: 'Heading2', h3: 'Heading3', q: 'Quote', small: 'Small', li: 'ListPara' };
  const body = blocks
    .filter(b => b && String(b.t || '').trim())
    .map(b => `<w:p>${ST[b.s] ? `<w:pPr><w:pStyle w:val="${ST[b.s]}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${b.s === 'li' ? '• ' : ''}${String(b.t).split('\n').map(X).join('</w:t></w:r><w:r><w:br/><w:t xml:space="preserve">')}</w:t></w:r></w:p>`)
    .join('');
  const XH = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  /**
   * @param {string} id
   * @param {string} name
   * @param {number} sz
   * @param {{ bold?: number, i?: number, b?: number, a?: number, lvl?: number, ind?: number, c?: string }} [o]
   */
  const sty = (id, name, sz, o = {}) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="${o.b || 0}" w:after="${o.a || 120}"/>${o.lvl != null ? `<w:outlineLvl w:val="${o.lvl}"/>` : ''}${o.ind ? `<w:ind w:left="${o.ind}"/>` : ''}</w:pPr><w:rPr>${o.bold ? '<w:b/>' : ''}${o.i ? '<w:i/>' : ''}${o.c ? `<w:color w:val="${o.c}"/>` : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  const styles = `${XH}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${sty('Heading1', 'heading 1', 36, { bold: 1, b: 120, a: 160, lvl: 0 })}${sty('Heading2', 'heading 2', 28, { bold: 1, b: 280, a: 100, lvl: 1 })}${sty('Heading3', 'heading 3', 24, { bold: 1, b: 180, a: 80, lvl: 2 })}${sty('Quote', 'Quote', 22, { ind: 360, c: '444444', a: 60 })}${sty('Small', 'Small', 18, { c: '7A7266' })}${sty('ListPara', 'List Paragraph', 22, { ind: 240, a: 60 })}</w:styles>`;
  return zipBuild([
    { name: '[Content_Types].xml', data: `${XH}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>` },
    { name: '_rels/.rels', data: `${XH}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/_rels/document.xml.rels', data: `${XH}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'word/document.xml', data: `${XH}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1200" w:right="1100" w:bottom="1200" w:left="1100" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>` },
    { name: 'word/styles.xml', data: styles },
  ]);
}

/** @param {Block[]} bl */
function blocksText(bl) {
  return bl
    .filter(b => b && String(b.t || '').trim())
    .map(b => b.s === 'h1' ? `# ${b.t}` : b.s === 'h2' ? `\n## ${b.t}` : b.s === 'h3' ? `\n### ${b.t}` : b.s === 'li' ? `- ${b.t}` : b.s === 'q' ? `> ${String(b.t).replace(/\n/g, '\n> ')}` : b.t)
    .join('\n');
}

function nlmToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** @param {Record<string, unknown>} r */
function refLine(r) {
  return [r.authors, r.year ? `(${r.year})` : '', r.title, r.venue].filter(Boolean).join('. ');
}

/** @param {Array<Record<string, unknown>> | undefined} hs */
function hlBlocks(hs) {
  /** @type {Block[]} */
  const out = [];
  for (const h of (hs || []).slice().sort((a, b) => (Number(a.page) || 0) - (Number(b.page) || 0))) {
    const pg = h.page ? `p.${h.page}` : '';
    if (h.kind === 'pn') {
      if (h.note) out.push({ s: 'li', t: `${pg} 便利貼：${h.note}` });
      continue;
    }
    if (h.kind === 'ai') {
      out.push({ s: 'li', t: `${pg} 問 AI：${h.q || h.text || ''}${h.a || h.note ? `\n回答：${h.a || h.note}` : ''}` });
      continue;
    }
    if (h.text) out.push({ s: 'q', t: `「${h.text}」${pg ? `（${pg}）` : ''}` });
    if (h.note) out.push({ s: 'p', t: `我的筆記：${h.note}` });
  }
  return out;
}

/** @type {Record<string, string>} */
const NTYPE = { data: '資料來源', process: '元件／模組', model: '模型／方法', output: '產出', decision: '決策點' };
/** @type {Record<string, string>} */
const TYL = { pdf: 'PDF', doc: '文件', slides: '簡報', paper: '論文', video: '影片', web: '網頁', image: '圖片', sheet: '表格', other: '其他' };

/**
 * @typedef {{
 *   conf: { nlmDir?: string },
 *   saveConf: () => void,
 *   defaultDownloadsDir?: () => string,
 *   booksId: string,
 *   projects: {
 *     getMeta: (pid: string) => Record<string, unknown> | null,
 *     items: (pid: string, col: 'tabs' | 'refs') => Record<string, Record<string, unknown>>,
 *     getItem: (pid: string, col: 'tabs' | 'refs', id: string) => Record<string, unknown> | null,
 *   },
 *   paperDir: (pid: string, rid: string) => string,
 *   readPaper: (pid: string, rid: string) => Record<string, unknown> | null,
 *   teachFile: () => string,
 *   ideasFile: () => string,
 *   tfileOf: (cid: string, mid: string) => string | null,
 *   readBody: (req: import('node:http').IncomingMessage) => Promise<Record<string, unknown>>,
 *   sendJSON: (res: import('node:http').ServerResponse, obj: unknown, code?: number) => void,
 *   err: (res: import('node:http').ServerResponse, code: number, msg: string) => void,
 *   chooseDirectory?: ((defaultPath: string) => Promise<{ canceled: boolean, filePaths: string[] }>) | null,
 *   openPath?: ((dir: string) => Promise<unknown>) | null,
 *   isDesktop?: boolean,
 *   ID_RE?: RegExp,
 * }} NlmHandlerDeps
 */

/**
 * @param {NlmHandlerDeps} deps
 */
function createNlmHandler(deps) {
  const {
    conf, saveConf, booksId, projects, paperDir, readPaper,
    teachFile, ideasFile, tfileOf, readBody, sendJSON, err,
    chooseDirectory = null, openPath = null, isDesktop = false,
  } = deps;
  const idRe = deps.ID_RE || DEFAULT_ID_RE;
  const downloadsDir = deps.defaultDownloadsDir || (() => os.homedir());

  const nlmRoot = () => (conf.nlmDir && fs.existsSync(conf.nlmDir))
    ? conf.nlmDir
    : path.join(downloadsDir(), 'Javis Studio NotebookLM');

  /** @param {string} pid */
  function projRefs(pid) {
    const refs = Object.values(projects.items(pid, 'refs'));
    return Object.fromEntries(refs.filter(ref => typeof ref.id === 'string').map(ref => [String(ref.id), ref]));
  }

  /** @param {string} pid @param {string[]} rids */
  function nlmProjectNotes(pid, rids) {
    const meta = projects.getMeta(pid) || {};
    const refs = projRefs(pid);
    /** @type {Block[]} */
    const bl = [
      { s: 'h1', t: `${meta.name || '專案'}：我的閱讀筆記` },
      { s: 'small', t: `Javis Studio 匯出・${nlmToday()}` },
    ];
    if (meta.topic) bl.push({ s: 'p', t: `研究主題：${meta.topic}` });
    for (const rid of rids) {
      const r = refs[rid] || {};
      const pp = readPaper(pid, rid) || {};
      const n = /** @type {{ highlights?: Array<Record<string, unknown>> }} */ (readJSON(path.join(paperDir(pid, rid), 'notes.json')) || {});
      bl.push({ s: 'h2', t: String(r.title || pp.refTitle || rid) }, { s: 'small', t: [r.authors, r.year, r.venue].filter(Boolean).join(' · ') });
      const hb = hlBlocks(n.highlights);
      bl.push(...(hb.length ? hb : [{ s: 'small', t: '（還沒有劃線或筆記）' }]));
    }
    return bl;
  }

  /** @param {string} pid */
  function nlmProjectStruct(pid) {
    const meta = projects.getMeta(pid) || {};
    const refs = projRefs(pid);
    /** @type {Record<string, Record<string, unknown>>} */
    const byKey = {};
    Object.values(refs).forEach(r => {
      if (r.key) byKey[String(r.key)] = r;
      if (r.id) byKey[String(r.id)] = r;
    });
    /** @param {string} k */
    const cite = k => {
      const r = byKey[k];
      if (!r) return k;
      const a = String(r.authors || '').split(/;|,| and /)[0].trim().split(' ').pop();
      return `${a || r.title}${r.year ? ' ' + r.year : ''}`;
    };
    /** @type {Block[]} */
    const bl = [
      { s: 'h1', t: `${meta.name || '專案'}：研究架構` },
      { s: 'small', t: `Javis Studio 匯出・${nlmToday()}` },
    ];
    if (meta.topic) bl.push({ s: 'p', t: `研究主題：${meta.topic}` });
    if (meta.journal || meta.target) bl.push({ s: 'p', t: `目標期刊：${meta.journal || meta.target}` });
    const tabs = Array.isArray(meta.tabs) ? /** @type {Array<Record<string, unknown>>} */ (meta.tabs) : [];
    for (const tb of tabs) {
      const t = projects.getItem(pid, 'tabs', String(tb.id || '')) || {};
      bl.push({ s: 'h2', t: [tb.sec, tb.name].filter(Boolean).join(' ') || '頁籤' });
      if (t.goal) bl.push({ s: 'p', t: `這一節要說明：${t.goal}` });
      const rawNodes = Array.isArray(t.nodes) ? /** @type {Array<Record<string, unknown>>} */ (t.nodes) : [];
      const ns = rawNodes.slice().sort((a, b) => (Number(a.x) || 0) - (Number(b.x) || 0) || (Number(a.y) || 0) - (Number(b.y) || 0));
      for (const n of ns) {
        bl.push({ s: 'h3', t: `【${NTYPE[String(n.type || '')] || '泡泡'}】${n.title || ''}` });
        if (n.desc) bl.push({ s: 'p', t: String(n.desc) });
        if (n.detail) bl.push({ s: 'p', t: `細節：${n.detail}` });
        if (n.formula) bl.push({ s: 'p', t: `公式：${n.formula}` });
        if (n.rationale) bl.push({ s: 'p', t: `為什麼這樣做：${n.rationale}` });
        if (Array.isArray(n.refs) && n.refs.length) bl.push({ s: 'small', t: `參考：${n.refs.map(x => cite(String(x))).join('；')}` });
      }
      if (typeof t.notes === 'string' && t.notes.trim()) bl.push({ s: 'p', t: `筆記：${t.notes}` });
    }
    const rs = Object.values(refs);
    if (rs.length) {
      bl.push({ s: 'h2', t: '參考文獻' });
      rs.sort((a, b) => String(a.authors || a.title).localeCompare(String(b.authors || b.title)))
        .forEach(r => bl.push({ s: 'li', t: refLine(r) + (r.link ? ` ${r.link}` : '') }));
    }
    return bl;
  }

  /** @param {string} rid */
  function nlmBookNotes(rid) {
    const pp = /** @type {{ meta?: { title?: string }, refTitle?: string }} */ (readPaper(booksId, rid) || {});
    const st = /** @type {{ book?: { chapters?: Array<{ id: string, title: string, start: number, end?: number }> }, summary?: Record<string, Record<string, unknown>>, cards?: Array<{ front?: string, back?: string }> }} */ (readJSON(path.join(paperDir(booksId, rid), 'study.json')) || {});
    const n = /** @type {{ highlights?: Array<Record<string, unknown>> }} */ (readJSON(path.join(paperDir(booksId, rid), 'notes.json')) || {});
    const title = (pp.meta && pp.meta.title) || pp.refTitle || '書';
    const chs = ((st.book || {}).chapters || []).slice().sort((a, b) => a.start - b.start);
    const hs = n.highlights || [];
    /** @type {Block[]} */
    const bl = [
      { s: 'h1', t: `《${title}》我的讀書筆記` },
      { s: 'small', t: `Javis Studio 匯出・${nlmToday()}` },
    ];
    /** @param {unknown} v */
    const L = v => Array.isArray(v)
      ? v.map(x => typeof x === 'string' ? x : [x.term || x.name || x.title, x.desc || x.def || x.explain || x.text].filter(Boolean).join('：')).filter(Boolean)
      : v ? [String(v)] : [];
    const used = new Set();
    for (const c of chs) {
      bl.push({ s: 'h2', t: c.title });
      const sm = (st.summary || {})[c.id];
      if (sm) {
        if (sm.overview) bl.push({ s: 'p', t: String(sm.overview) });
        for (const [k, lab] of [['concepts', '重要概念'], ['formulas', '公式'], ['pitfalls', '容易誤解']]) {
          const it = L(sm[k]);
          if (it.length) {
            bl.push({ s: 'h3', t: lab });
            it.forEach(x => bl.push({ s: 'li', t: x }));
          }
        }
      }
      const mine = hs.filter(h => Number(h.page) >= c.start && Number(h.page) <= (c.end || c.start));
      mine.forEach(h => used.add(h));
      if (mine.length) bl.push({ s: 'h3', t: '我的劃線與筆記' }, ...hlBlocks(mine));
    }
    const rest = hs.filter(h => !used.has(h));
    if (rest.length) bl.push({ s: 'h2', t: chs.length ? '其他頁的劃線與筆記' : '我的劃線與筆記' }, ...hlBlocks(rest));
    const cards = st.cards || [];
    if (cards.length) {
      bl.push({ s: 'h2', t: '概念卡' });
      cards.forEach(k => bl.push({ s: 'li', t: `${k.front}：${k.back}` }));
    }
    return { title, bl };
  }

  /** @param {string} iid */
  function nlmIdea(iid) {
    const data = /** @type {{ ideas?: Array<Record<string, unknown>> }} */ (readJSON(ideasFile()) || {});
    const x = (data.ideas || []).find(i => i.id === iid);
    if (!x) throw new Error('找不到這個點子');
    const rq = /** @type {Record<string, string>} */ (x.rq || {});
    /** @type {Block[]} */
    const bl = [
      { s: 'h1', t: `論文點子：${x.title}` },
      { s: 'small', t: `Javis Studio 匯出・${nlmToday()}` },
    ];
    if (x.desc) bl.push({ s: 'p', t: String(x.desc) });
    if (Array.isArray(x.tags) && x.tags.length) bl.push({ s: 'small', t: `標籤：${x.tags.join('、')}` });
    for (const [k, lab] of [['bg', '背景'], ['gap', '研究缺口'], ['q', '研究問題'], ['contrib', '預期貢獻']]) {
      if (rq[k]) bl.push({ s: 'h2', t: lab }, { s: 'p', t: rq[k] });
    }
    if (x.notes) bl.push({ s: 'h2', t: '筆記' }, { s: 'p', t: String(x.notes) });
    if (Array.isArray(x.clips) && x.clips.length) {
      bl.push({ s: 'h2', t: '閱讀摘錄' });
      /** @type {Array<Record<string, unknown>>} */ (x.clips).forEach(c => bl.push({ s: 'q', t: `「${c.text}」（${[c.from, c.page ? 'p.' + c.page : ''].filter(Boolean).join('，')}）` }));
    }
    if (Array.isArray(x.reading) && x.reading.length) {
      bl.push({ s: 'h2', t: '閱讀清單' });
      /** @type {Array<Record<string, unknown>>} */ (x.reading).forEach(r => bl.push({ s: 'li', t: `${refLine(r)}${r.link ? ' ' + r.link : ''}${r.why ? `\n相關原因：${r.why}` : ''}` }));
    }
    if (x.crit) bl.push({ s: 'h2', t: '對這個點子的質疑（Claude）' }, { s: 'p', t: String(x.crit) });
    return { title: String(x.title || ''), bl };
  }

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {string[]} p
   * @param {string | undefined} m
   * @returns {Promise<boolean>}
   */
  return async function handleNlm(req, res, p, m) {
    if (p[1] !== 'nlm') return false;
    if (m === 'GET' && p.length === 2) {
      sendJSON(res, { dir: nlmRoot(), custom: !!(conf.nlmDir && fs.existsSync(conf.nlmDir)), desk: isDesktop });
      return true;
    }
    if (m === 'POST' && p[2] === 'choose') {
      /** @type {Record<string, unknown>} */
      let body = {};
      try {
        const parsed = await readBody(req);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed;
      } catch { /* 沒有內容 */ }
      if (typeof body.dir === 'string' && body.dir.trim()) {
        conf.nlmDir = body.dir.trim();
        saveConf();
        sendJSON(res, { dir: nlmRoot(), custom: !!conf.nlmDir });
        return true;
      }
      if (!chooseDirectory) { err(res, 400, '只有桌面版可以選資料夾'); return true; }
      const r = await chooseDirectory(nlmRoot());
      if (!r.canceled && r.filePaths[0]) {
        conf.nlmDir = r.filePaths[0];
        saveConf();
      }
      sendJSON(res, { dir: nlmRoot(), custom: !!conf.nlmDir });
      return true;
    }
    if (m === 'POST' && p[2] === 'reset') {
      delete conf.nlmDir;
      saveConf();
      sendJSON(res, { dir: nlmRoot(), custom: false });
      return true;
    }
    if (m === 'POST' && (p[2] === 'export' || p[2] === 'text')) {
      /** @type {Record<string, unknown>} */
      let b;
      try { b = await readBody(req); } catch (e) { err(res, 400, e instanceof Error ? e.message : String(e)); return true; }
      try {
        let name = '';
        /** @type {Array<{ f: string, bl: Block[] }>} */
        const docs = [];
        /** @type {Array<{ src: string, name: string, ext?: string }>} */
        const pdfs = [];
        if (b.kind === 'project' && idRe.test(String(b.pid || ''))) {
          const pid = String(b.pid);
          const meta = projects.getMeta(pid);
          if (!meta) throw new Error('找不到這個專案');
          name = String(meta.name || '');
          const refs = projRefs(pid);
          const rawRids = Array.isArray(b.rids) ? b.rids.map(String) : [];
          const rids = rawRids.filter(r => idRe.test(r) && readPaper(pid, r));
          if (b.notes !== false) docs.push({ f: '00 我的閱讀筆記', bl: nlmProjectNotes(pid, rids) });
          if (b.struct !== false) docs.push({ f: '00 研究架構', bl: nlmProjectStruct(pid) });
          rids.forEach(r => {
            const f = path.join(paperDir(pid, r), 'original.pdf');
            if (fs.existsSync(f)) pdfs.push({ src: f, name: String((refs[r] || {}).title || (readPaper(pid, r) || {}).refTitle || r) });
          });
        } else if (b.kind === 'book' && idRe.test(String(b.rid || ''))) {
          const rid = String(b.rid);
          const x = nlmBookNotes(rid);
          name = x.title;
          if (b.notes !== false) docs.push({ f: `00 ${nlmName(x.title, 40)} 讀書筆記`, bl: x.bl });
          const f = path.join(paperDir(booksId, rid), 'original.pdf');
          if (b.pdf !== false && fs.existsSync(f)) pdfs.push({ src: f, name: x.title });
        } else if (b.kind === 'course' && idRe.test(String(b.cid || ''))) {
          const cid = String(b.cid);
          const T = /** @type {{ courses?: Array<Record<string, unknown>>, schools?: Array<Record<string, unknown>>, terms?: Array<Record<string, unknown>> }} */ (readJSON(teachFile()) || {});
          const c = (T.courses || []).find(x => x.id === cid);
          if (!c) throw new Error('找不到這門課');
          const sc = (T.schools || []).find(x => x.id === c.school) || {};
          const tm = (T.terms || []).find(x => x.id === c.term) || {};
          name = `${c.name} ${tm.name || ''}`.trim();
          /** @param {string} k */
          const useL = k => /^w\d+$/.test(k) ? `第${k.slice(1)}週` : k;
          /** @type {Block[]} */
          const bl = [
            { s: 'h1', t: `${c.name}：課程教材與參考資料` },
            { s: 'small', t: [sc.name, c.dept, tm.name, `Javis Studio 匯出・${nlmToday()}`].filter(Boolean).join('・') },
          ];
          const weeks = /** @type {Record<string, { topic?: string, mat?: string }>} */ (c.weeks || {});
          const wk = Object.entries(weeks)
            .filter(([, w]) => w && (w.topic || w.mat))
            .sort((a, z) => Number(a[0]) - Number(z[0]));
          if (wk.length) {
            bl.push({ s: 'h2', t: '每週主題' });
            wk.forEach(([n, w]) => bl.push({ s: 'li', t: `第${n}週：${w.topic || ''}${w.mat ? `（教材：${w.mat}）` : ''}` }));
          }
          const ms = (Array.isArray(c.mats) ? /** @type {Array<Record<string, unknown>>} */ (c.mats) : []).filter(Boolean);
          if (ms.length) {
            bl.push({ s: 'h2', t: '參考資料' });
            ms.forEach(mat => {
              bl.push({ s: 'h3', t: `【${TYL[String(mat.type || '')] || '資料'}】${mat.title || ''}` });
              if (mat.url) bl.push({ s: 'p', t: String(mat.url) });
              if (Array.isArray(mat.use) && mat.use.length) bl.push({ s: 'small', t: '用在：' + mat.use.map(x => useL(String(x))).join('、') });
              if (mat.note) bl.push({ s: 'p', t: String(mat.note) });
            });
          }
          docs.push({ f: '00 參考資料清單', bl });
          const wantRids = Array.isArray(b.rids) ? b.rids.map(String) : [];
          for (const mat of ms) {
            const fileObj = /** @type {{ ext?: string } | undefined} */ (mat.file);
            if (mat.kind === 'file' && wantRids.includes(String(mat.id)) && /^(pdf|docx|pptx|txt|md|csv|epub)$/.test(fileObj?.ext || '')) {
              const f = tfileOf(String(mat.cid || c.id), String(mat.id));
              if (f) pdfs.push({ src: f, name: String(mat.title || mat.id), ext: fileObj?.ext });
            }
          }
        } else if (b.kind === 'idea' && idRe.test(String(b.iid || ''))) {
          const x = nlmIdea(String(b.iid));
          name = '點子 ' + x.title;
          docs.push({ f: '00 點子規劃', bl: x.bl });
        } else {
          throw new Error('不知道要匯出什麼');
        }
        if (p[2] === 'text') {
          sendJSON(res, { text: docs.map(d => blocksText(d.bl)).join('\n\n\n') });
          return true;
        }
        const dir = path.join(nlmRoot(), nlmName(name, 60));
        fs.mkdirSync(dir, { recursive: true });
        /** @type {string[]} */
        const files = [];
        const used = new Set();
        for (const d of docs) {
          const fn = nlmName(d.f) + '.docx';
          fs.writeFileSync(path.join(dir, fn), docxBuild(d.bl));
          files.push(fn);
          used.add(fn);
        }
        for (const x of pdfs) {
          const ex = x.ext || 'pdf';
          let fn = nlmName(x.name) + '.' + ex;
          let k = 2;
          while (used.has(fn)) fn = nlmName(x.name) + ` (${k++}).${ex}`;
          used.add(fn);
          fs.copyFileSync(x.src, path.join(dir, fn));
          files.push(fn);
        }
        if (openPath && b.open !== false) openPath(dir).catch(() => {});
        sendJSON(res, { dir, files });
      } catch (e) {
        err(res, 400, (e instanceof Error ? e.message : String(e)) || '匯出失敗');
      }
      return true;
    }
    return false;
  };
}

module.exports = {
  createNlmHandler,
  nlmName,
  zipBuild,
  docxBuild,
  blocksText,
};
