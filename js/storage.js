/* ==========================================================================
 * storage.js — Lưu và đọc dữ liệu bằng LocalStorage
 * --------------------------------------------------------------------------
 * Website lưu 4 nhóm dữ liệu TÁCH BIỆT nhau:
 *   1. KEYS.sets     : các bộ câu hỏi do người dùng nhập từ file
 *   2. KEYS.settings : bật/tắt bộ câu hỏi, ẩn bộ mặc định
 *   3. KEYS.progress : TIẾN ĐỘ học tập (đúng/sai, đánh dấu, flashcard, điểm thi)
 *   4. KEYS.exam     : bài thi thử đang làm dở / vừa nộp
 *
 * Tiến độ được gắn với "uid" của câu hỏi (tính từ nội dung câu hỏi + phương án),
 * nên nhập thêm / thay thế / xóa bộ câu hỏi KHÔNG làm mất tiến độ cũ.
 * ========================================================================== */
const Store = (() => {
  const KEYS = {
    progress: 'reqquiz_progress_v1',
    sets: 'reqquiz_sets_v1',
    settings: 'reqquiz_settings_v1',
    exam: 'reqquiz_exam_v1',
  };
  const BACKUP_TYPE = 'reqquiz-progress-backup';
  const MAX_EXAMS = 50; // chỉ giữ 50 bài thi gần nhất

  /* ---------- Đọc / ghi an toàn (trình duyệt có thể chặn LocalStorage) ---------- */
  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      console.warn('Không đọc được LocalStorage:', key, e);
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.error('Không ghi được LocalStorage:', key, e);
      if (window.UI) UI.toast('Không lưu được dữ liệu (bộ nhớ trình duyệt đầy hoặc bị chặn).', 'error');
      return false;
    }
  }

  function remove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* bỏ qua */ }
  }

  /* ======================= TIẾN ĐỘ HỌC TẬP ======================= */
  function emptyProgress() {
    return { version: 1, questions: {}, exams: [], positions: {} };
  }

  function normalizeProgress(p) {
    if (!p || typeof p !== 'object') return emptyProgress();
    return {
      version: 1,
      questions: p.questions && typeof p.questions === 'object' ? p.questions : {},
      exams: Array.isArray(p.exams) ? p.exams : [],
      positions: p.positions && typeof p.positions === 'object' ? p.positions : {},
    };
  }

  let progress = normalizeProgress(read(KEYS.progress, null));

  function saveProgress() { return write(KEYS.progress, progress); }

  // Bản ghi tiến độ của 1 câu hỏi
  function emptyRecord() {
    return {
      attempts: 0,    // số lần trả lời
      correct: 0,     // số lần đúng
      wrong: 0,       // số lần sai
      last: null,     // kết quả lần gần nhất: 'correct' | 'wrong'
      lastAt: 0,
      marked: false,  // đánh dấu cần ôn lại
      inWrong: false, // đang nằm trong danh sách câu sai
      wrongAt: 0,
      flash: null,    // flashcard: 'remembered' | 'forgot'
    };
  }

  function getRecord(uid) {
    return progress.questions[uid] || emptyRecord();
  }

  function ensureRecord(uid) {
    if (!progress.questions[uid]) progress.questions[uid] = emptyRecord();
    return progress.questions[uid];
  }

  /** Ghi nhận một lần trả lời. Trả lời SAI -> thêm vào danh sách câu sai,
   *  trả lời ĐÚNG -> xóa khỏi danh sách câu sai. */
  function recordAnswer(uid, isCorrect) {
    const r = ensureRecord(uid);
    r.attempts++;
    r.lastAt = Date.now();
    if (isCorrect) {
      r.correct++;
      r.last = 'correct';
      r.inWrong = false;
    } else {
      r.wrong++;
      r.last = 'wrong';
      r.inWrong = true;
      r.wrongAt = Date.now();
    }
    saveProgress();
  }

  function toggleMark(uid) {
    const r = ensureRecord(uid);
    r.marked = !r.marked;
    saveProgress();
    return r.marked;
  }

  function setFlash(uid, remembered) {
    const r = ensureRecord(uid);
    r.flash = remembered ? 'remembered' : 'forgot';
    saveProgress();
  }

  function removeFromWrong(uid) {
    if (progress.questions[uid]) {
      progress.questions[uid].inWrong = false;
      saveProgress();
    }
  }

  function clearWrong(uids) {
    uids.forEach((uid) => { if (progress.questions[uid]) progress.questions[uid].inWrong = false; });
    saveProgress();
  }

  function clearMarks(uids) {
    uids.forEach((uid) => { if (progress.questions[uid]) progress.questions[uid].marked = false; });
    saveProgress();
  }

  /** "Đã học" = đã trả lời ít nhất 1 lần hoặc đã đánh dấu "Đã nhớ" trong flashcard */
  function isLearned(uid) {
    const r = progress.questions[uid];
    return !!r && (r.attempts > 0 || r.flash === 'remembered');
  }

  /* ---------- Lịch sử thi ---------- */
  function addExam(result) {
    progress.exams.unshift(result);
    progress.exams = progress.exams.slice(0, MAX_EXAMS);
    saveProgress();
  }
  function getExams() { return progress.exams; }

  /* ---------- Vị trí đang học dở (để "Tiếp tục") ---------- */
  function setPosition(key, index) { progress.positions[key] = index; saveProgress(); }
  function getPosition(key) { return progress.positions[key] || 0; }

  /* ---------- Sao lưu / khôi phục / xóa tiến độ ---------- */
  function exportProgress() {
    return { type: BACKUP_TYPE, version: 1, exportedAt: new Date().toISOString(), progress };
  }

  function importProgress(obj) {
    if (!obj || obj.type !== BACKUP_TYPE || !obj.progress || typeof obj.progress.questions !== 'object') {
      throw new Error('File không phải bản sao lưu tiến độ hợp lệ của website này.');
    }
    progress = normalizeProgress(obj.progress);
    saveProgress();
  }

  function resetProgress() {
    progress = emptyProgress();
    saveProgress();
    clearExam();
  }

  /* ======================= BỘ CÂU HỎI NGƯỜI DÙNG NHẬP ======================= */
  function getUserSets() {
    const sets = read(KEYS.sets, []);
    return Array.isArray(sets) ? sets : [];
  }
  function saveUserSets(sets) { return write(KEYS.sets, sets); }

  function getSettings() {
    const s = read(KEYS.settings, {}) || {};
    return {
      hideDefault: !!s.hideDefault,
      disabledSets: Array.isArray(s.disabledSets) ? s.disabledSets : [],
    };
  }
  function saveSettings(s) { return write(KEYS.settings, s); }

  /* ======================= BÀI THI ĐANG LÀM ======================= */
  function saveExam(state) { return write(KEYS.exam, state); }
  function loadExam() { return read(KEYS.exam, null); }
  function clearExam() { remove(KEYS.exam); }

  return {
    getRecord, recordAnswer, toggleMark, setFlash, removeFromWrong, clearWrong, clearMarks, isLearned,
    addExam, getExams, setPosition, getPosition,
    exportProgress, importProgress, resetProgress,
    getUserSets, saveUserSets, getSettings, saveSettings,
    saveExam, loadExam, clearExam,
  };
})();
