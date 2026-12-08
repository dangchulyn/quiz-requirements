/* ==========================================================================
 * import.js — Nhập câu hỏi từ file JSON, CSV, XLSX, TXT, DOCX
 * --------------------------------------------------------------------------
 * Quy trình:  đọc file -> phân tích -> nhận diện câu hỏi / phương án / đáp án
 *             -> kiểm tra lỗi -> XEM TRƯỚC -> người dùng xác nhận -> lưu.
 *
 * Nguyên tắc:
 *   - Giữ nguyên nội dung câu hỏi và phương án (chỉ bỏ khoảng trắng thừa ở 2 đầu).
 *   - KHÔNG tự tạo hoặc đoán đáp án. Không rõ đáp án -> trạng thái "Cần kiểm tra".
 *   - Câu thiếu nội dung hoặc thiếu phương án -> trạng thái "Lỗi" (không được nhập).
 *
 * Các hàm phân tích (parseJSON, parseCSV, parseRows, parseLines…) không dùng DOM,
 * nên có thể kiểm thử riêng.
 * ========================================================================== */
const Importer = (() => {
  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

  // Thư viện bên ngoài chỉ tải khi cần (đọc Excel / Word)
  const LIBS = {
    xlsx: { url: 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', global: 'XLSX' },
    jszip: { url: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js', global: 'JSZip' },
  };

  /* ======================= TIỆN ÍCH CHUỖI ======================= */
  function stripAccents(s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
  }
  // "Câu hỏi" -> "cauhoi", "Đáp án A" -> "dapana"
  function normKey(s) { return stripAccents(s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  // Bỏ ký tự vô hình, chuẩn hóa xuống dòng, bỏ khoảng trắng 2 đầu (KHÔNG sửa nội dung)
  function cleanText(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[​﻿]/g, '').replace(/\r\n?/g, '\n').trim();
  }
  function sameText(a, b) { return cleanText(a).replace(/\s+/g, ' ').toLowerCase() === cleanText(b).replace(/\s+/g, ' ').toLowerCase(); }
  function unique(arr) { return [...new Set(arr)]; }
  function sameSet(a, b) { return a.length === b.length && a.every((x) => b.includes(x)); }

  /* ======================= NHẬN DIỆN TÊN CỘT / TRƯỜNG ======================= */
  const FIELD_ALIASES = {
    id: ['id', 'stt', 'sothutu', 'no', 'number'],
    chapter: ['chapter', 'chuong', 'bai', 'topic', 'chude', 'section', 'lesson', 'unit', 'phan', 'tenchuong'],
    question: ['question', 'cauhoi', 'noidung', 'noidungcauhoi', 'q', 'text', 'content', 'debai', 'title'],
    answer: ['answer', 'dapan', 'dapandung', 'correct', 'correctanswer', 'key', 'ans', 'da', 'ketqua'],
    explanation: ['explanation', 'giaithich', 'loigiai', 'explain', 'solution', 'giaithichdapan'],
    options: ['options', 'choices', 'phuongan', 'cacphuongan', 'luachon', 'answers'],
    source: ['source', 'nguon'],
  };
  const OPTION_KEY = /^(?:option|opt|phuongan|pa|luachon|choice|dapan|answer)?([a-h])$/;

  /** Trả về tên trường chuẩn ('question', 'answer'…) hoặc { option: 'A' } hoặc null */
  function fieldOf(name) {
    const k = normKey(name);
    for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
      if (aliases.includes(k)) return field;
    }
    const m = k.match(OPTION_KEY);
    if (m) return { option: m[1].toUpperCase() };
    return null;
  }

  /** Bỏ nhãn chữ cái thừa: cột A chứa "A. Nội dung" -> "Nội dung" (chỉ khi trùng đúng chữ cái) */
  function stripOwnLetter(letter, text) {
    const re = new RegExp('^\\(?' + letter + '\\s*[.):]\\s+', 'i');
    return re.test(text) ? text.replace(re, '') : text;
  }

  /* ======================= NHẬN DIỆN ĐÁP ÁN ======================= */
  /**
   * Chuyển giá trị đáp án trong file thành mảng chữ cái.
   * Chấp nhận: "B", "b", "B.", "(B)", "A, C", "A;C", "A và C", ["A","C"],
   *            hoặc ĐÚNG NGUYÊN VĂN nội dung một phương án.
   * KHÔNG đoán: số (1, 2…) vì không rõ đếm từ 0 hay 1 -> cần kiểm tra.
   */
  function parseAnswer(value, options) {
    const keys = Object.keys(options);
    if (value === null || value === undefined) return { letters: [], message: 'Không có đáp án đúng trong dữ liệu.' };
    if (Array.isArray(value)) {
      const parts = value.map((v) => parseAnswer(v, options));
      const bad = parts.find((p) => p.message);
      if (bad) return bad;
      const letters = unique(parts.flatMap((p) => p.letters));
      return letters.length ? { letters } : { letters: [], message: 'Không có đáp án đúng trong dữ liệu.' };
    }
    if (typeof value === 'number') {
      return { letters: [], message: `Đáp án là số (${value}) — không rõ đếm từ 0 hay từ 1, cần kiểm tra.` };
    }
    let s = cleanText(value);
    s = s.replace(/^(?:đáp\s*án(?:\s*đúng)?|dap\s*an(?:\s*dung)?|answer|ans|key)\s*[:：\-]?\s*/i, '');
    if (!s) return { letters: [], message: 'Không có đáp án đúng trong dữ liệu.' };

    // 1) Dạng chữ cái: mỗi phần tách bởi dấu phẩy/chấm phẩy/khoảng trắng là 1 chữ cái
    const tokens = s.replace(/\s+(?:và|and)\s+/gi, ',').split(/[\s,;/&+]+/).filter(Boolean);
    if (tokens.length && tokens.every((t) => /^[([]?[A-Ha-h][)\].:]?$/.test(t))) {
      const letters = unique(tokens.map((t) => t.match(/[A-Ha-h]/)[0].toUpperCase()));
      const missing = letters.filter((l) => !keys.includes(l));
      if (missing.length) return { letters: [], message: `Đáp án "${missing.join(', ')}" không có trong các phương án.` };
      return { letters };
    }
    // 2) Khớp nguyên văn nội dung 1 phương án
    const byText = keys.filter((k) => sameText(options[k], s));
    if (byText.length === 1) return { letters: byText };
    // 3) Câu Đúng/Sai ghi đáp án dạng True/False
    const tf = { true: 'đúng', t: 'đúng', 'đ': 'đúng', false: 'sai', f: 'sai', s: 'sai' }[s.toLowerCase()];
    if (tf) {
      const k = keys.filter((x) => sameText(options[x], tf));
      if (k.length === 1) return { letters: k };
    }
    return { letters: [], message: `Không nhận diện được đáp án "${s}".` };
  }

  /* ======================= CHUẨN HÓA PHƯƠNG ÁN ======================= */
  /** Nhận object {A:..} / {a:..} / mảng [..] / mảng [{text, correct}] -> { options, marked } */
  function normalizeOptions(value) {
    const options = {};
    const marked = [];
    if (Array.isArray(value)) {
      value.slice(0, LETTERS.length).forEach((v, i) => {
        const L = LETTERS[i];
        if (v && typeof v === 'object') {
          const text = cleanText(v.text ?? v.content ?? v.label ?? v.value ?? '');
          if (text) options[L] = stripOwnLetter(L, text);
          if (v.correct === true || v.isCorrect === true || v.is_correct === true) marked.push(L);
        } else {
          const text = cleanText(v);
          if (text) options[L] = stripOwnLetter(L, text);
        }
      });
    } else if (value && typeof value === 'object') {
      const entries = Object.entries(value);
      entries.forEach(([k, v], i) => {
        const nk = normKey(k);
        let L = null;
        const m = nk.match(OPTION_KEY);
        if (m) L = m[1].toUpperCase();
        else if (/^[1-8]$/.test(nk)) L = LETTERS[Number(nk) - 1];
        else L = LETTERS[i];
        const text = cleanText(v);
        if (L && text && options[L] === undefined) options[L] = stripOwnLetter(L, text);
      });
    }
    return { options: sortOptions(options), marked };
  }

  function sortOptions(obj) {
    const out = {};
    LETTERS.forEach((L) => { if (obj[L] !== undefined && obj[L] !== '') out[L] = obj[L]; });
    return out;
  }

  /* ======================= JSON ======================= */
  function parseJSON(text) {
    let data;
    try { data = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) {
      throw new Error('File JSON không hợp lệ: ' + e.message);
    }
    if (data && data.type === 'reqquiz-progress-backup') {
      throw new Error('Đây là file SAO LƯU TIẾN ĐỘ, không phải bộ câu hỏi. Hãy dùng mục "Khôi phục tiến độ".');
    }
    const arr = Array.isArray(data) ? data : (data && (data.questions || data.data || data.items));
    if (!Array.isArray(arr)) throw new Error('Không tìm thấy danh sách câu hỏi. File cần là một mảng [ … ] hoặc { "questions": [ … ] }.');
    return arr.map((obj, i) => fromObject(obj, `Mục ${i + 1}`));
  }

  function fromObject(obj, where) {
    const raw = { question: '', options: {}, answerRaw: undefined, marked: [], chapter: '', explanation: '', source: '', where };
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { raw.fatal = 'Không phải một đối tượng câu hỏi.'; return raw; }
    const loose = {};
    for (const [k, v] of Object.entries(obj)) {
      const f = fieldOf(k);
      if (f === 'question') raw.question = cleanText(v);
      else if (f === 'chapter') raw.chapter = cleanText(v);
      else if (f === 'answer') raw.answerRaw = v;
      else if (f === 'explanation') raw.explanation = cleanText(v);
      else if (f === 'source') raw.source = cleanText(v);
      else if (f === 'options') {
        if (typeof v === 'string' && raw.answerRaw === undefined) raw.answerRaw = v;
        else { const r = normalizeOptions(v); raw.options = r.options; raw.marked = r.marked; }
      } else if (f && f.option) {
        const text = cleanText(v);
        if (text) loose[f.option] = stripOwnLetter(f.option, text);
      }
    }
    if (!Object.keys(raw.options).length) raw.options = sortOptions(loose);
    return raw;
  }

  /* ======================= CSV ======================= */
  function parseCSV(text) {
    text = String(text).replace(/^﻿/, '');
    // Tự nhận diện dấu phân cách: , hoặc ; hoặc Tab
    const firstLine = text.split(/\r?\n/)[0] || '';
    const counts = { ',': 0, ';': 0, '\t': 0 };
    let inQ = false;
    for (const ch of firstLine) {
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch in counts) counts[ch]++;
    }
    const delim = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];

    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
        } else field += c;
      } else if (c === '"' && field === '') quoted = true;
      else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c !== '\r') field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  /* ======================= BẢNG (CSV / EXCEL) ======================= */
  function headerMap(row) {
    const map = { options: {} };
    row.forEach((cell, i) => {
      const f = fieldOf(cell || '');
      if (!f) return;
      if (typeof f === 'object') { if (map.options[f.option] === undefined) map.options[f.option] = i; }
      else if (map[f] === undefined) map[f] = i;
    });
    return map;
  }

  /** rows: mảng 2 chiều. Dòng tiêu đề phải có cột câu hỏi và ít nhất 2 cột phương án. */
  function parseRows(rows, defaultChapter) {
    rows = rows.filter((r) => Array.isArray(r) && r.some((c) => cleanText(c)));
    if (!rows.length) throw new Error('File không có dữ liệu.');
    let hIdx = -1;
    let map = null;
    for (let i = 0; i < Math.min(5, rows.length); i++) {
      const m = headerMap(rows[i]);
      if (m.question !== undefined && Object.keys(m.options).length >= 2) { hIdx = i; map = m; break; }
    }
    if (hIdx < 0) {
      throw new Error('Không nhận diện được dòng tiêu đề. Dòng đầu tiên cần có các cột: '
        + 'question (hoặc "Câu hỏi"), A, B, C, D, answer (hoặc "Đáp án"); có thể thêm chapter ("Chương") và explanation ("Giải thích").');
    }
    const get = (r, i) => (i === undefined ? '' : cleanText(r[i]));
    return rows.slice(hIdx + 1).map((r, i) => {
      const options = {};
      Object.entries(map.options).forEach(([L, col]) => {
        const text = get(r, col);
        if (text) options[L] = stripOwnLetter(L, text);
      });
      return {
        question: get(r, map.question),
        options: sortOptions(options),
        answerRaw: map.answer === undefined ? undefined : get(r, map.answer),
        marked: [],
        chapter: get(r, map.chapter) || defaultChapter || '',
        explanation: get(r, map.explanation),
        source: get(r, map.source),
        where: `Dòng ${hIdx + i + 2}`,
      };
    });
  }

  async function parseXLSX(file, notes) {
    const XLSX = await loadLib('xlsx');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const out = [];
    const errors = [];
    wb.SheetNames.forEach((name) => {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: false, blankrows: false });
      if (!rows.some((r) => r.some((c) => cleanText(c)))) return; // trang tính trống
      try {
        // Nhiều trang tính và không có cột chương -> dùng tên trang tính làm chương
        const items = parseRows(rows, wb.SheetNames.length > 1 ? name : '');
        items.forEach((it) => { it.where = `Sheet "${name}" – ${it.where}`; });
        out.push(...items);
      } catch (e) {
        errors.push(`Sheet "${name}": ${e.message}`);
      }
    });
    if (!out.length) throw new Error(errors.join(' ') || 'File Excel không có dữ liệu.');
    errors.forEach((e) => notes.push('Bỏ qua ' + e));
    return out;
  }

  /* ======================= VĂN BẢN (TXT / DOCX) ======================= */
  /*
   * Mỗi dòng: { text, mark, bold, underline }  (mark = chữ màu / tô nền trong Word)
   * Định dạng nhận diện:
   *   Chương 1: …              -> tên chương (cũng nhận "Bài 1", "Phần 1", "Chapter 1")
   *   Câu 1: Nội dung câu hỏi  -> bắt đầu câu hỏi (hoặc "1. Nội dung" nếu file không dùng chữ "Câu")
   *   A. … / B) … / *C. …      -> phương án (dấu * ở đầu, hoặc (*) / ✓ ở cuối = đáp án đúng)
   *   Đáp án: B   (hoặc A, C)  -> đáp án đúng
   *   Giải thích: …            -> lời giải
   *   Câu Đúng/Sai: các dòng "1. Phát biểu" + dòng "Đúng" hoặc "Sai" ngay sau đó
   */
  const RE_Q = /^(?:câu|cau|question|q)\s*(\d+)\s*[:.)\-–]?\s*(.*)$/i;
  const RE_NUMQ = /^(\d{1,3})\s*[.)]\s+(.+)$/;
  const RE_OPT = /^(\*?)\s*\(?([A-Ha-h])\s*[.):]\s*(.+)$/;
  const RE_ANS = /^(?:đáp\s*án(?:\s*đúng)?|dap\s*an(?:\s*dung)?|answer|ans|key|correct)\s*[:：\-]\s*(.+)$/i;
  const RE_EXP = /^(?:giải\s*thích|giai\s*thich|explanation|explain|lời\s*giải|loi\s*giai)\s*[:：\-]?\s*(.*)$/i;
  const RE_CHAP = /^(?:chương|chuong|chapter|phần|phan|bài|bai|lesson|unit)\s+([0-9]+|[IVXLC]+)\b(?:\s*[:.\-–]\s*.*)?$/i;
  const RE_STMT = /^(\d{1,2})\s*[.)]\s+(.+)$/;
  const RE_TFANS = /^(?:=>|→|->)?\s*(đúng|sai|true|false)\s*\.?$/i;
  const RE_TF_INLINE = /^(.*\S)\s*(?:=>|→|->|[-–:])\s*(đúng|sai)\s*\.?$/i;
  const RE_MARK_END = /\s*(?:\(\*\)|✓|✔|✅|\[đúng\]|\(đúng\)|\(correct\))\s*$/i;
  const SKIP_LINES = /^(?:trả\s*lời|tra\s*loi)\s*:?$/i;

  function textToLines(text) {
    return String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')
      .map((t) => ({ text: t, mark: false, bold: false, underline: false }));
  }

  function tfValue(s) { const v = s.toLowerCase(); return v === 'đúng' || v === 'true' ? 'Đúng' : 'Sai'; }

  function parseLines(lines) {
    const cleaned = lines.map((l) => ({ ...l, text: cleanText(l.text) })).filter((l) => l.text);
    const hasCau = cleaned.some((l) => RE_Q.test(l.text));
    const out = [];
    let chapter = '';
    let cur = null;
    let lineNo = 0;

    function finish() {
      if (!cur) return;
      const where = `Dòng ${cur.line}`;
      const label = cur.label;
      if (cur.statements.length && !Object.keys(cur.options).length) {
        // Câu Đúng/Sai nhiều ý -> tách mỗi ý thành 1 câu hỏi Đúng/Sai
        cur.statements.forEach((st) => {
          let answerRaw;
          let message;
          const marked = st.answers.filter((a) => a.mark);
          if (st.answers.length === 1) answerRaw = st.answers[0].value;
          else if (st.answers.length > 1 && marked.length === 1) answerRaw = marked[0].value;
          else if (st.answers.length > 1) message = 'Có nhiều dòng Đúng/Sai cho cùng một ý — không xác định được đáp án.';
          out.push({
            question: (cur.stem ? cur.stem + '\n' : '') + `${st.n}. ${st.text}`,
            options: { A: 'Đúng', B: 'Sai' },
            answerRaw: answerRaw === undefined ? undefined : (answerRaw === 'Đúng' ? 'A' : 'B'),
            marked: [],
            forcedMessage: message,
            chapter: cur.chapter,
            explanation: cur.explanation,
            source: `${label} (ý ${st.n})`,
            where: `${where} – ý ${st.n}`,
          });
        });
      } else {
        // Câu trắc nghiệm: đáp án đánh dấu bằng định dạng (màu/tô nền > in đậm > gạch chân)
        const letters = Object.keys(cur.options);
        let marked = letters.filter((L) => cur.optMarks[L] && cur.optMarks[L].explicit);
        if (!marked.length) {
          for (const feat of ['mark', 'bold', 'underline']) {
            const withFeat = letters.filter((L) => cur.optMarks[L] && cur.optMarks[L][feat]);
            if (withFeat.length && withFeat.length < letters.length) { marked = withFeat; break; }
          }
        }
        out.push({
          question: cur.stem,
          options: cur.options,
          answerRaw: cur.answerRaw,
          marked,
          chapter: cur.chapter,
          explanation: cur.explanation,
          source: label,
          where,
          extraWarnings: cur.warnings,
          noOptionsHint: cur.statements.length ? 'Câu có cả phương án A/B/C và các ý đánh số — cần kiểm tra.' : '',
        });
      }
      cur = null;
    }

    function start(num, text) {
      finish();
      cur = {
        line: lineNo, label: (chapter ? chapter + ' – ' : '') + `Câu ${num}`, chapter,
        stem: cleanText(text), options: {}, optMarks: {}, answerRaw: undefined,
        explanation: '', inExplanation: false, statements: [], warnings: [], lastOpt: null,
      };
    }

    lines.forEach((l) => { l.text = cleanText(l.text); });
    for (const l of lines) {
      lineNo++;
      const t = l.text;
      if (!t) continue;

      // Tên chương
      if (RE_CHAP.test(t) && t.length <= 120 && !t.endsWith('?')) {
        finish();
        chapter = t;
        continue;
      }
      // Bắt đầu câu hỏi mới
      let m = t.match(RE_Q);
      if (m) { start(m[1], m[2]); continue; }
      if (!hasCau && (!cur || Object.keys(cur.options).length || cur.answerRaw !== undefined)) {
        m = t.match(RE_NUMQ);
        if (m) { start(m[1], m[2]); continue; }
      }
      if (!cur) continue; // dòng tiêu đề / ghi chú trước câu đầu tiên

      if (SKIP_LINES.test(t)) continue;

      // Đáp án
      m = t.match(RE_ANS);
      if (m && !cur.statements.length) { cur.answerRaw = m[1]; cur.inExplanation = false; continue; }

      // Giải thích (các dòng sau đó cũng thuộc phần giải thích)
      m = t.match(RE_EXP);
      if (m) { cur.explanation = m[1]; cur.inExplanation = true; continue; }
      if (cur.inExplanation) { cur.explanation += (cur.explanation ? '\n' : '') + t; continue; }

      // Phương án A, B, C…
      m = t.match(RE_OPT);
      if (m && !cur.statements.length) {
        const L = m[2].toUpperCase();
        let text = m[3];
        let explicit = m[1] === '*';
        if (RE_MARK_END.test(text)) { explicit = true; text = text.replace(RE_MARK_END, ''); }
        if (cur.options[L] !== undefined) cur.warnings.push(`Phương án ${L} bị lặp lại.`);
        cur.options[L] = text;
        cur.optMarks[L] = { explicit, mark: !!l.mark, bold: !!l.bold, underline: !!l.underline };
        cur.lastOpt = L;
        continue;
      }

      // Câu Đúng/Sai: dòng "Đúng" / "Sai" là đáp án của ý ngay trước
      m = t.match(RE_TFANS);
      if (m && cur.statements.length) {
        cur.statements[cur.statements.length - 1].answers.push({ value: tfValue(m[1]), mark: !!l.mark });
        continue;
      }
      // Ý đánh số "1. …" (chỉ khi chưa có phương án)
      m = t.match(RE_STMT);
      if (m && hasCau && !Object.keys(cur.options).length) {
        let text = m[2];
        const answers = [];
        const inline = text.match(RE_TF_INLINE);
        if (inline) { text = inline[1]; answers.push({ value: tfValue(inline[2]), mark: true }); }
        cur.statements.push({ n: Number(m[1]), text, answers });
        continue;
      }

      // Dòng khác
      if (!Object.keys(cur.options).length && !cur.statements.length) {
        cur.stem += (cur.stem ? '\n' : '') + t; // phần tiếp theo của đề bài
      } else if (cur.lastOpt) {
        cur.options[cur.lastOpt] += '\n' + t;  // phương án viết trên nhiều dòng
        cur.warnings.push(`Dòng "${t.slice(0, 60)}" được ghép vào phương án ${cur.lastOpt}.`);
      } else {
        cur.warnings.push(`Bỏ qua dòng không nhận diện được: "${t.slice(0, 60)}".`);
      }
    }
    finish();
    return out;
  }

  /* ---------- Đọc .docx: lấy văn bản + định dạng (màu chữ, tô nền, đậm, gạch chân) ---------- */
  async function docxToLines(arrayBuffer) {
    const JSZip = await loadLib('jszip');
    const zip = await JSZip.loadAsync(arrayBuffer);
    const docFile = zip.file('word/document.xml');
    if (!docFile) throw new Error('File Word không hợp lệ (không có word/document.xml).');
    const xml = await docFile.async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const lines = [];

    const attr = (el, name) => (el ? el.getAttributeNS(W, name) || el.getAttribute('w:' + name) : null);
    const child = (el, name) => (el ? [...el.children].find((c) => c.localName === name) : null);
    const isOn = (el) => !!el && !['0', 'false', 'none'].includes(String(attr(el, 'val') || 'true').toLowerCase());
    const nearestP = (el) => { let e = el.parentElement; while (e && e.localName !== 'p') e = e.parentElement; return e; };
    const insideFallback = (el) => { let e = el.parentElement; while (e) { if (e.localName === 'Fallback') return true; e = e.parentElement; } return false; };

    for (const p of doc.getElementsByTagNameNS(W, 'p')) {
      if (insideFallback(p)) continue;
      let chars = []; // { ch, mark, bold, underline }
      const flush = () => {
        const text = chars.map((c) => c.ch).join('');
        const vis = chars.filter((c) => c.ch.trim() && c.ch !== '​');
        const ratio = (k) => vis.length > 0 && vis.filter((c) => c[k]).length > vis.length / 2;
        lines.push({ text, mark: ratio('mark'), bold: ratio('bold'), underline: ratio('underline') });
        chars = [];
      };
      for (const r of p.getElementsByTagNameNS(W, 'r')) {
        if (nearestP(r) !== p) continue; // bỏ run nằm trong textbox con
        const rPr = child(r, 'rPr');
        const color = String(attr(child(rPr, 'color'), 'val') || '').toLowerCase();
        const hl = String(attr(child(rPr, 'highlight'), 'val') || '').toLowerCase();
        const fill = String(attr(child(rPr, 'shd'), 'fill') || '').toLowerCase();
        const f = {
          mark: (color && !['auto', '000000'].includes(color)) || (hl && hl !== 'none') || (fill && !['auto', 'ffffff', '000000'].includes(fill)),
          bold: isOn(child(rPr, 'b')),
          underline: isOn(child(rPr, 'u')),
        };
        for (const c of r.children) {
          if (c.localName === 't') [...(c.textContent || '')].forEach((ch) => chars.push({ ch, ...f }));
          else if (c.localName === 'tab') chars.push({ ch: '\t', ...f });
          else if (c.localName === 'br' || c.localName === 'cr') flush();
        }
      }
      flush();
    }
    return lines;
  }

  /* ======================= KIỂM TRA & HOÀN THIỆN ======================= */
  /**
   * Biến dữ liệu thô thành danh sách xem trước:
   *   status: 'ok' | 'review' (cần kiểm tra đáp án) | 'error' (không nhập được)
   */
  function validate(raws) {
    const seen = new Set();
    return raws.map((raw, i) => {
      const item = {
        n: i + 1,
        where: raw.where || `Mục ${i + 1}`,
        question: raw.question || '',
        options: raw.options || {},
        answer: [],
        chapter: raw.chapter || '',
        explanation: raw.explanation || '',
        source: raw.source || '',
        status: 'ok',
        messages: [],
        duplicate: false,
        uid: '',
      };
      const nOpt = Object.keys(item.options).length;
      if (raw.fatal) { item.status = 'error'; item.messages.push(raw.fatal); return item; }
      if (!item.question) { item.status = 'error'; item.messages.push('Thiếu nội dung câu hỏi.'); }
      if (nOpt < 2) {
        item.status = 'error';
        item.messages.push(nOpt === 0
          ? 'Không tìm thấy phương án trả lời (có thể là câu tự luận / kéo thả / định dạng chưa đúng).'
          : 'Chỉ có 1 phương án — cần ít nhất 2.');
      }
      if (raw.noOptionsHint) item.messages.push(raw.noOptionsHint);
      (raw.extraWarnings || []).forEach((w) => item.messages.push(w));
      if (item.status === 'error') return item;

      // Xác định đáp án: so sánh đáp án ghi rõ ("Đáp án: B") với phương án được đánh dấu
      const marked = raw.marked || [];
      const hasRaw = raw.answerRaw !== undefined && cleanText(Array.isArray(raw.answerRaw) ? raw.answerRaw.join(',') : raw.answerRaw) !== '';
      const parsed = hasRaw ? parseAnswer(raw.answerRaw, item.options) : null;
      if (raw.forcedMessage) {
        item.status = 'review'; item.messages.push(raw.forcedMessage);
      } else if (marked.length && parsed && parsed.letters.length && !sameSet(marked, parsed.letters)) {
        item.status = 'review';
        item.messages.push(`Đáp án ghi trong file (${parsed.letters.join(', ')}) khác với phương án được đánh dấu (${marked.join(', ')}).`);
      } else if (marked.length) {
        item.answer = marked.slice().sort();
      } else if (parsed && parsed.letters.length) {
        item.answer = parsed.letters.slice().sort();
      } else {
        item.status = 'review';
        item.messages.push(parsed ? parsed.message : 'Không có đáp án đúng trong dữ liệu.');
      }

      item.uid = QBank.makeUid(item.question, item.options);
      if (seen.has(item.uid)) { item.duplicate = true; item.messages.push('Trùng với một câu khác trong file.'); }
      else if (QBank.hasUid(item.uid)) { item.duplicate = true; item.messages.push('Đã có trong bộ câu hỏi đang dùng.'); }
      seen.add(item.uid);
      return item;
    });
  }

  /* ======================= ĐỌC FILE ======================= */
  /** Đọc văn bản: thử UTF-8 trước, lỗi thì thử bảng mã Windows-1258 (tiếng Việt) */
  async function readText(file, notes) {
    const buf = await file.arrayBuffer();
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (e) {
      notes.push('File không lưu theo UTF-8, đã đọc theo bảng mã Windows-1258. Hãy kiểm tra lại dấu tiếng Việt trong bản xem trước.');
      return new TextDecoder('windows-1258').decode(buf);
    }
  }

  function loadLib(name) {
    const lib = LIBS[name];
    if (window[lib.global]) return Promise.resolve(window[lib.global]);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = lib.url;
      s.onload = () => (window[lib.global] ? resolve(window[lib.global]) : reject(new Error('Không tải được thư viện.')));
      s.onerror = () => reject(new Error('Không tải được thư viện đọc file (cần kết nối Internet). Bạn có thể lưu file thành CSV hoặc TXT rồi nhập lại.'));
      document.head.appendChild(s);
    });
  }

  async function parseFile(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const notes = [];
    let raws;
    if (ext === 'json') raws = parseJSON(await readText(file, notes));
    else if (ext === 'csv' || ext === 'tsv') raws = parseRows(parseCSV(await readText(file, notes)));
    else if (ext === 'xlsx' || ext === 'xls' || ext === 'ods') raws = await parseXLSX(file, notes);
    else if (ext === 'txt' || ext === 'md') raws = parseLines(textToLines(await readText(file, notes)));
    else if (ext === 'docx') raws = parseLines(await docxToLines(await file.arrayBuffer()));
    else if (ext === 'doc') throw new Error('File .doc (Word 97-2003) chưa được hỗ trợ. Hãy mở bằng Word, chọn Save As -> .docx rồi nhập lại.');
    else throw new Error(`Định dạng ".${ext}" chưa được hỗ trợ. Hãy dùng JSON, CSV, XLSX, TXT hoặc DOCX.`);
    if (!raws.length) throw new Error('Không tìm thấy câu hỏi nào trong file. Xem mục Hướng dẫn để biết định dạng.');
    return { fileName: file.name, format: ext.toUpperCase(), items: validate(raws), notes };
  }

  function parsePastedText(text) {
    const t = String(text).trim();
    let raws;
    if (t.startsWith('[') || t.startsWith('{')) raws = parseJSON(t);
    else raws = parseLines(textToLines(t));
    if (!raws.length) throw new Error('Không tìm thấy câu hỏi nào. Xem mục Hướng dẫn để biết định dạng.');
    return { fileName: 'Văn bản dán vào', format: t.startsWith('[') || t.startsWith('{') ? 'JSON' : 'TXT', items: validate(raws), notes: [] };
  }

  /* ==========================================================================
   * GIAO DIỆN NHẬP FILE (nằm trong trang "Dữ liệu")
   * ========================================================================== */
  let preview = null;          // kết quả phân tích đang xem trước
  let previewFilter = 'all';

  function mountImportUI(box, onDone) {
    box.innerHTML = `
      <div class="dropzone" data-imp="drop" tabindex="0">
        <div class="dz-icon">📂</div>
        <div><strong>Kéo thả file vào đây</strong> hoặc <button class="btn btn-sm" data-imp="pick">Chọn file</button></div>
        <div class="muted small">Hỗ trợ: .json, .csv, .xlsx, .txt, .docx (đáp án tô màu / in đậm trong Word)</div>
        <input type="file" hidden accept=".json,.csv,.tsv,.xlsx,.xls,.ods,.txt,.md,.docx,.doc" data-imp="file">
      </div>
      <details class="paste-box">
        <summary>Hoặc dán nội dung văn bản / JSON</summary>
        <textarea rows="8" data-imp="text" placeholder="Câu 1: Nội dung câu hỏi?&#10;A. Phương án A&#10;B. Phương án B&#10;C. Phương án C&#10;D. Phương án D&#10;Đáp án: B&#10;Giải thích: …"></textarea>
        <button class="btn" data-imp="parseText">Phân tích văn bản</button>
      </details>
      <div data-imp="preview"></div>`;

    const fileInput = box.querySelector('[data-imp="file"]');
    const drop = box.querySelector('[data-imp="drop"]');
    const handleFile = async (file) => {
      if (!file) return;
      showLoading(box, `Đang đọc "${file.name}"…`);
      try {
        preview = await parseFile(file);
        previewFilter = 'all';
        renderPreview(box, onDone);
      } catch (e) {
        preview = null;
        showError(box, e.message);
      }
      fileInput.value = '';
    };

    box.addEventListener('click', (e) => {
      const a = e.target.closest('[data-imp]');
      if (!a) return;
      const act = a.dataset.imp;
      if (act === 'pick' || act === 'drop') fileInput.click();
      else if (act === 'parseText') {
        const text = box.querySelector('[data-imp="text"]').value;
        if (!text.trim()) { UI.toast('Hãy dán nội dung trước.', 'error'); return; }
        try { preview = parsePastedText(text); previewFilter = 'all'; renderPreview(box, onDone); } catch (err) { showError(box, err.message); }
      } else if (act === 'filter') { previewFilter = a.dataset.value; renderPreview(box, onDone); }
      else if (act === 'cancel') { preview = null; box.querySelector('[data-imp="preview"]').innerHTML = ''; }
      else if (act === 'confirm') confirmImport(box, onDone);
    });
    fileInput.addEventListener('change', () => handleFile(fileInput.files[0]));
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('dragging'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('dragging'); }));
    drop.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0]));
    // Chọn đáp án thủ công cho câu "Cần kiểm tra"
    box.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-imp="setAnswer"]');
      if (!sel || !preview) return;
      const item = preview.items[Number(sel.dataset.index)];
      item.manualAnswer = sel.value ? [sel.value] : null;
    });
  }

  function showLoading(box, msg) {
    box.querySelector('[data-imp="preview"]').innerHTML = `<div class="notice">${UI.esc(msg)}</div>`;
  }
  function showError(box, msg) {
    box.querySelector('[data-imp="preview"]').innerHTML = `<div class="notice notice-error"><strong>Không nhập được file.</strong><br>${UI.esc(msg)}</div>`;
  }

  function renderPreview(box, onDone) {
    const target = box.querySelector('[data-imp="preview"]');
    if (!preview) { target.innerHTML = ''; return; }
    const items = preview.items;
    const cnt = {
      all: items.length,
      ok: items.filter((x) => x.status === 'ok').length,
      review: items.filter((x) => x.status === 'review').length,
      error: items.filter((x) => x.status === 'error').length,
      dup: items.filter((x) => x.duplicate).length,
    };
    const shown = items.filter((x) => previewFilter === 'all' || (previewFilter === 'dup' ? x.duplicate : x.status === previewFilter));
    const sets = QBank.getSets();
    const defaultName = preview.fileName.replace(/\.[^.]+$/, '');
    const statusLabel = { ok: 'Hợp lệ', review: 'Cần kiểm tra', error: 'Lỗi' };

    const rows = shown.slice(0, 300).map((it) => {
      const opts = Object.entries(it.options).map(([L, t]) =>
        `<li class="${it.answer.includes(L) ? 'is-answer' : ''}"><b>${L}.</b> ${UI.esc(t)}</li>`).join('');
      const manual = it.status === 'review' && Object.keys(it.options).length
        ? `<label class="small">Tự chọn đáp án đúng:
             <select data-imp="setAnswer" data-index="${it.n - 1}">
               <option value="">— Để trống (cần kiểm tra) —</option>
               ${Object.keys(it.options).map((L) => `<option value="${L}" ${it.manualAnswer && it.manualAnswer[0] === L ? 'selected' : ''}>${L}</option>`).join('')}
             </select></label>` : '';
      return `
        <div class="pv-item pv-${it.status}">
          <div class="pv-head">
            <span class="pill pill-${it.status}">${statusLabel[it.status]}</span>
            ${it.duplicate ? '<span class="pill pill-dup">Trùng</span>' : ''}
            <span class="muted small">${UI.esc(it.where)}${it.chapter ? ' · ' + UI.esc(it.chapter) : ''}</span>
            <span class="pv-answer">Đáp án: <b>${it.answer.length ? it.answer.join(', ') : '—'}</b></span>
          </div>
          <div class="pv-q">${UI.esc(it.question) || '<i class="muted">(trống)</i>'}</div>
          ${opts ? `<ul class="pv-opts">${opts}</ul>` : ''}
          ${it.explanation ? `<div class="pv-exp"><b>Giải thích:</b> ${UI.esc(it.explanation)}</div>` : ''}
          ${it.messages.length ? `<ul class="pv-msgs">${it.messages.map((m) => `<li>${UI.esc(m)}</li>`).join('')}</ul>` : ''}
          ${manual}
        </div>`;
    }).join('');

    const tab = (key, label, n) => `<button class="chip ${previewFilter === key ? 'active' : ''}" data-imp="filter" data-value="${key}">${label} (${n})</button>`;

    target.innerHTML = `
      <div class="preview">
        <h3>Xem trước: ${UI.esc(preview.fileName)} <span class="muted small">(${preview.format})</span></h3>
        ${preview.notes.map((n) => `<div class="notice notice-warn">${UI.esc(n)}</div>`).join('')}
        <div class="pv-summary">
          <div><b>${cnt.all}</b><span>Nhận diện</span></div>
          <div class="ok"><b>${cnt.ok}</b><span>Hợp lệ</span></div>
          <div class="review"><b>${cnt.review}</b><span>Cần kiểm tra</span></div>
          <div class="error"><b>${cnt.error}</b><span>Lỗi (bỏ qua)</span></div>
          <div><b>${cnt.dup}</b><span>Trùng lặp</span></div>
        </div>
        <div class="chips">${tab('all', 'Tất cả', cnt.all)}${tab('ok', 'Hợp lệ', cnt.ok)}${tab('review', 'Cần kiểm tra', cnt.review)}${tab('error', 'Lỗi', cnt.error)}${tab('dup', 'Trùng', cnt.dup)}</div>
        <div class="pv-list">${rows || '<p class="muted">Không có câu nào trong mục này.</p>'}
          ${shown.length > 300 ? `<p class="muted">… và ${shown.length - 300} câu khác (chỉ hiển thị 300 câu đầu).</p>` : ''}
        </div>

        <div class="import-options card-soft">
          <h4>Xác nhận nhập dữ liệu</h4>
          <label class="field">Tên bộ câu hỏi
            <input type="text" data-imp="name" value="${UI.esc(defaultName)}" maxlength="80">
          </label>
          <label class="field">Cách nhập
            <select data-imp="mode">
              <option value="new">➕ Thêm thành bộ câu hỏi mới (giữ các bộ cũ)</option>
              ${sets.map((s) => `<option value="replace:${UI.esc(s.id)}">♻️ Thay thế bộ: ${UI.esc(s.name)} (${s.questions.length} câu)</option>`).join('')}
              ${sets.length ? '<option value="replaceAll">🔁 Thay thế TẤT CẢ các bộ hiện có</option>' : ''}
            </select>
          </label>
          <label class="check"><input type="checkbox" data-imp="includeReview" checked> Nhập cả câu "Cần kiểm tra" (được đánh dấu, không dùng để chấm điểm thi)</label>
          <label class="check"><input type="checkbox" data-imp="skipDup" checked> Bỏ qua câu trùng</label>
          <p class="muted small">Câu không có chương sẽ dùng tên bộ làm chương. Tiến độ học tập hiện có <b>không bị xóa</b> khi nhập hoặc thay thế bộ câu hỏi.</p>
          <div class="btn-row">
            <button class="btn btn-primary" data-imp="confirm">Xác nhận nhập</button>
            <button class="btn" data-imp="cancel">Hủy</button>
          </div>
        </div>
      </div>`;
  }

  async function confirmImport(box, onDone) {
    if (!preview) return;
    const name = (box.querySelector('[data-imp="name"]').value || '').trim() || 'Bộ câu hỏi mới';
    const mode = box.querySelector('[data-imp="mode"]').value;
    const includeReview = box.querySelector('[data-imp="includeReview"]').checked;
    const skipDup = box.querySelector('[data-imp="skipDup"]').checked;

    // Khi thay thế, câu "trùng" với chính bộ sắp bị thay thì vẫn phải giữ lại
    const replacing = mode === 'replaceAll' || mode.startsWith('replace:');
    const chosen = [];
    const seen = new Set();
    preview.items.forEach((it) => {
      if (it.status === 'error') return;
      if (seen.has(it.uid)) return; // trùng trong chính file
      if (skipDup && it.duplicate && !replacing) return;
      const answer = it.manualAnswer || it.answer;
      if (!answer.length && !includeReview) return;
      seen.add(it.uid);
      const q = {
        id: chosen.length + 1,
        chapter: it.chapter || name,
        question: it.question,
        options: it.options,
        answer: answer.join(','),
        explanation: it.explanation,
      };
      if (it.source) q.source = it.source;
      if (!answer.length) { q.needsReview = true; q.reviewNote = it.messages.join(' ') || 'Chưa có đáp án.'; }
      chosen.push(q);
    });

    if (!chosen.length) { UI.toast('Không có câu hỏi nào để nhập.', 'error'); return; }

    let msg = `Nhập ${chosen.length} câu hỏi vào bộ "${name}"?`;
    if (mode === 'replaceAll') msg = `Thay thế TẤT CẢ các bộ hiện có bằng ${chosen.length} câu hỏi mới? (Tiến độ học tập vẫn được giữ.)`;
    else if (mode.startsWith('replace:')) msg = `Thay thế bộ đã chọn bằng ${chosen.length} câu hỏi mới? (Tiến độ học tập vẫn được giữ.)`;
    const ok = await UI.confirm({ title: 'Xác nhận nhập dữ liệu', message: msg, okText: 'Nhập dữ liệu' });
    if (!ok) return;

    let res;
    if (mode === 'new') res = QBank.addSet(name, chosen, preview.fileName);
    else if (mode === 'replaceAll') res = QBank.replaceAll(name, chosen, preview.fileName);
    else res = QBank.replaceSet(mode.slice('replace:'.length), name, chosen, preview.fileName);
    if (!res) return; // lỗi lưu đã được thông báo
    UI.toast(`Đã nhập ${chosen.length} câu hỏi.`, 'success');
    preview = null;
    if (onDone) onDone();
  }

  return {
    // phân tích (dùng cho kiểm thử)
    parseJSON, parseCSV, parseRows, parseLines, textToLines, parseAnswer, normalizeOptions, validate,
    parseFile, parsePastedText,
    // giao diện
    mountImportUI,
  };
})();
