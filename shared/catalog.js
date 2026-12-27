/* ==========================================================================
   StudyHub Shared Active Catalog Metadata (Single Source of Truth)
   - Shared by index.html, shared/feedback-widget.js, and shared/cloud-sync.js
   - Zero external dependencies, 100% offline-ready static script
   - Active 4 subjects & 7 on-shelf materials (subpages without this script
     keep built-in fallbacks with identical IDs, titles, and relative paths)
   ========================================================================== */
(function (global) {
  'use strict';

  const SUBJECTS = Object.freeze([
    Object.freeze({
      id: 'gaoshu',
      name: '高等数学',
      en: 'Calculus',
      note: '公式速记、级数精讲与历届期末真题'
    }),
    Object.freeze({
      id: 'clang',
      name: 'C语言',
      en: 'C Programming',
      note: '数组指针结构体微课与期末历年真题'
    }),
    Object.freeze({
      id: 'xigai',
      name: '习概',
      en: 'Xi Thought',
      note: '728 题智能排雷、红蓝押题与帽子对比'
    }),
    Object.freeze({
      id: 'academic-english',
      name: '学术英语',
      en: 'Academic English',
      note: '新时代大学生学术英语 904 词精背'
    })
  ]);

  const MATERIALS = Object.freeze([
    Object.freeze({
      id: 'gaoshu-formulas',
      subject: 'gaoshu',
      subjectId: 'gaoshu',
      subject_id: 'gaoshu',
      title: '第 1–5 章公式速记手册',
      path: 'gaoshu/formulas.html',
      href: './gaoshu/formulas.html'
    }),
    Object.freeze({
      id: 'gaoshu-series-course',
      subject: 'gaoshu',
      subjectId: 'gaoshu',
      subject_id: 'gaoshu',
      title: '5.4–5.6 幂级数与傅里叶级数系统课',
      path: 'gaoshu/series-course.html',
      href: './gaoshu/series-course.html'
    }),
    Object.freeze({
      id: 'gaoshu-past-exams',
      subject: 'gaoshu',
      subjectId: 'gaoshu',
      subject_id: 'gaoshu',
      title: '东北大学高数历届期末真题刷题库',
      path: 'gaoshu/past-exams.html',
      href: './gaoshu/past-exams.html'
    }),
    Object.freeze({
      id: 'clang-ch6-8-tutorial',
      subject: 'clang',
      subjectId: 'clang',
      subject_id: 'clang',
      title: 'C语言第 6–8 章系统学习教程',
      path: 'clang/ch6-8-tutorial.html',
      href: './clang/ch6-8-tutorial.html'
    }),
    Object.freeze({
      id: 'clang-past-exams',
      subject: 'clang',
      subjectId: 'clang',
      subject_id: 'clang',
      title: 'C语言期末历年真题汇编',
      path: 'clang/past-exams.html',
      href: './clang/past-exams.html'
    }),
    Object.freeze({
      id: 'xigai-quiz-728',
      subject: 'xigai',
      subjectId: 'xigai',
      subject_id: 'xigai',
      title: '习概 728 题离线刷题神器',
      path: 'xigai/quiz728.html',
      href: './xigai/quiz728.html'
    }),
    Object.freeze({
      id: 'academic-english-vocab',
      subject: 'academic-english',
      subjectId: 'academic-english',
      subject_id: 'academic-english',
      title: '新时代大学生学术英语 · 高效复习工作台',
      path: 'academic-english/vocab.html',
      href: './academic-english/vocab.html'
    })
  ]);

  const subjectById = new Map(SUBJECTS.map((s) => [s.id, s]));
  const materialById = new Map(MATERIALS.map((m) => [m.id, m]));

  function getSubjectById(id) {
    return subjectById.get(String(id || '')) || null;
  }

  function getSubjectName(id) {
    const s = getSubjectById(id);
    return s ? s.name : '';
  }

  function getMaterialById(id) {
    return materialById.get(String(id || '')) || null;
  }

  function getMaterialsBySubject(subjectId) {
    const sid = String(subjectId || '');
    if (!sid) return [];
    return MATERIALS.filter((m) => m.subject === sid);
  }

  function findMaterialByPath(rawPath) {
    const norm = String(rawPath || '').replace(/\\/g, '/').toLowerCase();
    if (!norm) return null;
    for (const m of MATERIALS) {
      const p = m.path.toLowerCase();
      if (norm.endsWith('/' + p) || norm === p) return m;
    }
    return null;
  }

  global.StudyHubCatalog = Object.freeze({
    version: 1,
    subjects: SUBJECTS,
    materials: MATERIALS,
    getSubjectById,
    getSubjectName,
    getMaterialById,
    getMaterialsBySubject,
    findMaterialByPath
  });
})(window);
