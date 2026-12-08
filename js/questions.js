/* ==========================================================================
 * questions.js — Quản lý ngân hàng câu hỏi
 * --------------------------------------------------------------------------
 * Định dạng chuẩn của 1 câu hỏi (giống data/questions.json):
 *   {
 *     "id": 1,
 *     "chapter": "Chương 1",
 *     "question": "Phân tích yêu cầu là gì?",
 *     "options": { "A": "...", "B": "...", "C": "...", "D": "..." },
 *     "answer": "B",          // nhiều đáp án đúng: "A,C,D"
 *     "explanation": "..."    // không bắt buộc
 *   }
 *
 * Bên trong website, mỗi câu được chuẩn hóa thành:
 *   { uid, id, no, chapter, question, options, answer: ['B'], explanation,
 *     source, needsReview, reviewNote, setId }
 *   - uid: mã băm từ nội dung câu hỏi + phương án -> dùng để lưu tiến độ
 *   - needsReview: true nếu không xác định được đáp án đúng (không dùng để chấm điểm)
 * ========================================================================== */
const QBank = (() => {
  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const NO_CHAPTER = 'Chưa phân chương';

  let defaultQuestions = []; // bộ mặc định (đọc từ data/questions.json)
  let loadedFrom = '';
  let sets = [];             // tất cả các bộ (mặc định + người dùng nhập)
  let active = [];           // các câu hỏi đang được dùng (từ các bộ đang bật)
  let byUid = new Map();

  /* ---------- Mã băm đơn giản (FNV-1a, 2 vòng) để tạo uid ổn định ---------- */
  function hash(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x9747b28c;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = Math.imul(h2 ^ c, 2246822507);
      h2 ^= h2 >>> 13;
    }
    return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }

  function makeUid(question, options) {
    const opts = Object.keys(options).map((k) => String(options[k]).trim()).join('\u0001');
    return 'q' + hash(String(question).trim() + '\u0002' + opts);
  }

  /** Chuyển chuỗi đáp án "A" / "A,C" / ["A","C"] thành mảng chữ cái */
  function answerToArray(answer) {
    if (Array.isArray(answer)) return answer.map((a) => String(a).trim().toUpperCase()).filter(Boolean);
    if (answer === null || answer === undefined) return [];
    return String(answer).toUpperCase().split(/[\s,;]+/).filter((x) => /^[A-H]$/.test(x));
  }

  /** Chuẩn hóa 1 câu hỏi ở định dạng chuẩn (đã được kiểm tra khi nhập) */
  function fromStandard(raw, setId, index) {
    const options = {};
    const src = raw.options || {};
    LETTERS.forEach((L) => {
      if (src[L] !== undefined && String(src[L]).trim() !== '') options[L] = String(src[L]);
    });
    let answer = answerToArray(raw.answer).filter((a) => options[a] !== undefined);
    let needsReview = !!raw.needsReview || answer.length === 0;
    let reviewNote = raw.reviewNote || '';
    if (answer.length === 0 && !reviewNote) reviewNote = 'Dữ liệu chưa có đáp án đúng — cần kiểm tra.';
    if (needsReview) answer = [];
    return {
      uid: makeUid(raw.question || '', options),
      id: raw.id !== undefined ? raw.id : index + 1,
      no: 0,
      chapter: String(raw.chapter || '').trim() || NO_CHAPTER,
      question: String(raw.question || ''),
      options,
      answer,
      explanation: String(raw.explanation || ''),
      source: String(raw.source || ''),
      needsReview,
      reviewNote,
      setId,
    };
  }

  /** Chuyển ngược về định dạng chuẩn (để xuất JSON / lưu) */
  function toStandard(q, id) {
    const out = {
      id: id !== undefined ? id : q.id,
      chapter: q.chapter === NO_CHAPTER ? '' : q.chapter,
      question: q.question,
      options: { ...q.options },
      answer: q.answer.join(','),
      explanation: q.explanation || '',
    };
    if (q.source) out.source = q.source;
    if (q.needsReview) { out.needsReview = true; out.reviewNote = q.reviewNote || ''; }
    return out;
  }

  /* ---------- Tải bộ câu hỏi mặc định ---------- */
  async function init() {
    let data = null;
    // Khi chạy qua http(s) (GitHub Pages, Live Server…) -> đọc data/questions.json
    if (location.protocol !== 'file:') {
      try {
        const res = await fetch('data/questions.json', { cache: 'no-cache' });
        if (res.ok) { data = await res.json(); loadedFrom = 'data/questions.json'; }
      } catch (e) {
        console.warn('Không đọc được data/questions.json, dùng dữ liệu dự phòng.', e);
      }
    }
    // Khi mở trực tiếp file index.html -> dùng bản sao trong data/questions.js
    if (!Array.isArray(data) && Array.isArray(window.DEFAULT_QUESTIONS)) {
      data = window.DEFAULT_QUESTIONS;
      loadedFrom = 'data/questions.js';
    }
    defaultQuestions = (Array.isArray(data) ? data : []).map((r, i) => fromStandard(r, 'default', i));
    rebuild();
  }

  /* ---------- Gộp các bộ đang bật thành danh sách câu hỏi dùng chung ---------- */
  function rebuild() {
    const settings = Store.getSettings();
    sets = [];
    if (!settings.hideDefault) {
      sets.push({ id: 'default', name: 'Bộ câu hỏi mặc định', builtIn: true, source: loadedFrom, createdAt: null, questions: defaultQuestions });
    }
    Store.getUserSets().forEach((s) => {
      sets.push({
        id: s.id, name: s.name, builtIn: false, source: s.source || '', createdAt: s.createdAt || null,
        questions: (s.questions || []).map((r, i) => fromStandard(r, s.id, i)),
      });
    });
    sets.forEach((s) => { s.enabled = !settings.disabledSets.includes(s.id); });

    active = [];
    byUid = new Map();
    sets.filter((s) => s.enabled).forEach((s) => {
      s.questions.forEach((q) => {
        if (byUid.has(q.uid)) return; // bỏ câu trùng giữa các bộ
        byUid.set(q.uid, q);
        active.push(q);
      });
    });
    active.forEach((q, i) => { q.no = i + 1; });
  }

  /* ---------- Truy vấn ---------- */
  function getActive() { return active; }
  function getByUid(uid) { return byUid.get(uid) || null; }
  function hasUid(uid) { return byUid.has(uid); }
  function getSets() { return sets; }
  function getLoadedFrom() { return loadedFrom; }

  /** Danh sách chương (giữ thứ tự xuất hiện) kèm số câu */
  function getChapters(list = active) {
    const map = new Map();
    list.forEach((q) => map.set(q.chapter, (map.get(q.chapter) || 0) + 1));
    return [...map.entries()].map(([name, count]) => ({ name, count }));
  }

  /* ---------- Thêm / thay thế / xóa bộ câu hỏi ---------- */
  function newSetId() { return 'set_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function addSet(name, questions, source) {
    const all = Store.getUserSets();
    const set = { id: newSetId(), name, source: source || '', createdAt: Date.now(), questions };
    all.push(set);
    if (!Store.saveUserSets(all)) return null;
    rebuild();
    return set.id;
  }

  /** Thay thế 1 bộ. Thay thế bộ mặc định = ẩn bộ mặc định + thêm bộ mới. */
  function replaceSet(setId, name, questions, source) {
    if (setId === 'default') {
      const st = Store.getSettings();
      st.hideDefault = true;
      Store.saveSettings(st);
      return addSet(name, questions, source);
    }
    const all = Store.getUserSets();
    const i = all.findIndex((s) => s.id === setId);
    if (i < 0) return addSet(name, questions, source);
    all[i] = { ...all[i], name, source: source || all[i].source, createdAt: Date.now(), questions };
    if (!Store.saveUserSets(all)) return null;
    rebuild();
    return setId;
  }

  /** Thay thế TẤT CẢ các bộ hiện có bằng 1 bộ mới */
  function replaceAll(name, questions, source) {
    const st = Store.getSettings();
    st.hideDefault = true;
    st.disabledSets = [];
    Store.saveSettings(st);
    const set = { id: newSetId(), name, source: source || '', createdAt: Date.now(), questions };
    if (!Store.saveUserSets([set])) return null;
    rebuild();
    return set.id;
  }

  function deleteSet(setId) {
    if (setId === 'default') {
      const st = Store.getSettings();
      st.hideDefault = true;
      Store.saveSettings(st);
    } else {
      Store.saveUserSets(Store.getUserSets().filter((s) => s.id !== setId));
      const st = Store.getSettings();
      st.disabledSets = st.disabledSets.filter((id) => id !== setId);
      Store.saveSettings(st);
    }
    rebuild();
  }

  function restoreDefault() {
    const st = Store.getSettings();
    st.hideDefault = false;
    st.disabledSets = st.disabledSets.filter((id) => id !== 'default');
    Store.saveSettings(st);
    rebuild();
  }

  function setEnabled(setId, enabled) {
    const st = Store.getSettings();
    st.disabledSets = st.disabledSets.filter((id) => id !== setId);
    if (!enabled) st.disabledSets.push(setId);
    Store.saveSettings(st);
    rebuild();
  }

  /** Xuất danh sách câu hỏi ra định dạng chuẩn (id đánh lại từ 1) */
  function exportStandard(list) {
    return list.map((q, i) => toStandard(q, i + 1));
  }

  return {
    LETTERS, NO_CHAPTER,
    init, rebuild, makeUid, answerToArray, fromStandard, toStandard,
    getActive, getByUid, hasUid, getSets, getChapters, getLoadedFrom,
    addSet, replaceSet, replaceAll, deleteSet, restoreDefault, setEnabled, exportStandard,
  };
})();
