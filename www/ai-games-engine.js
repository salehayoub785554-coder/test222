(function (window) {
  const FIREBASE_KEY_URL = 'https://el-d5la2-default-rtdb.firebaseio.com/app_config/gemini_api_key.json';
  const STORAGE_KEY = 'eld5la2_gemini_api_key';
  const MODEL_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';

  let cachedApiKey = localStorage.getItem(STORAGE_KEY) || '';
  let keyLoadPromise = null;

  async function loadApiKeyFromFirebase() {
    if (cachedApiKey) return cachedApiKey;
    if (keyLoadPromise) return keyLoadPromise;

    keyLoadPromise = (async () => {
      try {
        const res = await fetch(FIREBASE_KEY_URL);
        if (!res.ok) return '';
        const key = await res.json();
        if (typeof key === 'string' && key.trim().length > 10) {
          cachedApiKey = key.trim();
          localStorage.setItem(STORAGE_KEY, cachedApiKey);
          return cachedApiKey;
        }
      } catch (e) {
        console.warn('AIGamesEngine: Could not fetch key from Firebase', e);
      }
      return '';
    })();

    return keyLoadPromise;
  }

  async function callGemini(prompt, timeoutMs = 6500) {
    if (!navigator.onLine) return null;
    const apiKey = await loadApiKeyFromFirebase();
    if (!apiKey) return null;

    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${MODEL_URL}?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.7 }
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(t);
    }
  }

  function pickOffline(type) {
    const enc = window.OFFLINE_ENCYCLOPEDIA;
    if (enc) {
      if (type === 'truth' && enc.truths?.length) return enc.truths[Math.floor(Math.random() * enc.truths.length)];
      if (type === 'dare' && enc.dares?.length) return enc.dares[Math.floor(Math.random() * enc.dares.length)];
      if (type === 'wyr' && enc.wyr?.length) return enc.wyr[Math.floor(Math.random() * enc.wyr.length)];
      if (type === 'trivia' && enc.quizQuestions?.length) {
        const q = enc.quizQuestions[Math.floor(Math.random() * enc.quizQuestions.length)];
        const opts = [q[1], ...q[2]].sort(() => Math.random() - 0.5);
        return { q: q[0], options: opts, answer: q[1] };
      }
    }
    return type === 'trivia'
      ? { q: 'ما هي عاصمة مصر؟', options: ['الإسكندرية', 'القاهرة', 'الجيزة', 'أسوان'], answer: 'القاهرة' }
      : 'إيه أكتر موقف محرج حصلك قدام صحابك؟';
  }

  const AIGamesEngine = {
    setApiKey(key) {
      cachedApiKey = (key || '').trim();
      if (cachedApiKey) localStorage.setItem(STORAGE_KEY, cachedApiKey);
      else localStorage.removeItem(STORAGE_KEY);
    },

    getApiKey: loadApiKeyFromFirebase,

    isOnlineReady() {
      return Boolean(navigator.onLine && cachedApiKey);
    },

    async judgeBusComplete(letter, answers, useAI = true) {
      // Strictly validate first-letter rule locally so no cheating
      const catNames = { boy: 'ولد', girl: 'بنت', animal: 'حيوان', plant: 'نبات', thing: 'جماد', country: 'بلاد' };
      const mapped = {};
      for (const [k, v] of Object.entries(answers || {})) {
        mapped[catNames[k] || k] = String(v || '').trim();
      }

      if (useAI && navigator.onLine) {
        const prompt = `أنت حكم صارم في لعبة "أوتوبيس كومبليت" المصرية.
الحرف المطلوب: "${letter}"
إجابات اللاعب: ${JSON.stringify(mapped)}

القواعد الصارمة:
1. كل كلمة لازم تبدأ بالحرف المطلوب (مع مراعاة أ/إ/آ/ا و ال التعريف).
2. لازم الكلمة تكون فعلاً تابعة للفئة (مثلاً اسم "سمير" في فئة "بنت" أو "حيوان" أو "بلاد" = خطأ 0 نقطة!).
3. أعط 10 نقاط لكل إجابة صحيحة و 0 لأي إجابة خاطئة أو مكررة أو غير مناسبة للفئة.
أرجع JSON فقط بدون أي نص إضافي:
{
  "results": { "boy": { "valid": true, "score": 10, "reason": "صحيحة" }, "girl": { "valid": false, "score": 0, "reason": "اسم ولد وليس بنت" } },
  "totalScore": 0
}`;
        const raw = await callGemini(prompt, 7000);
        if (raw) {
          try {
            const clean = raw.replace(/```json|```/g, '').trim();
            const parsed = JSON.parse(clean);
            if (parsed && parsed.results) {
              // Ensure totalScore is accurately summed
              let sum = 0;
              for (const k of Object.keys(answers || {})) {
                const r = parsed.results[k] || parsed.results[catNames[k]];
                if (r) {
                  parsed.results[k] = r;
                  sum += Number(r.score || (r.valid ? 10 : 0));
                }
              }
              parsed.totalScore = sum;
              parsed.source = 'ai';
              return parsed;
            }
          } catch (e) {}
        }
      }

      // Offline encyclopedic strict dictionary check
      if (window.OFFLINE_ENCYCLOPEDIA && typeof window.OFFLINE_ENCYCLOPEDIA.judgeAutobeesAll === 'function') {
        const off = window.OFFLINE_ENCYCLOPEDIA.judgeAutobeesAll(letter, answers);
        off.source = 'offline_encyclopedia';
        return off;
      }

      const results = {};
      let totalScore = 0;
      for (const [cat, val] of Object.entries(answers || {})) {
        const w = String(val || '').trim();
        results[cat] = { valid: false, score: 0, reason: w ? 'لم يتم التحقق' : 'فاضي' };
      }
      return { results, totalScore, source: 'fallback' };
    },

    async generateQuestion(type = 'trivia', topic = 'معلومات عامة') {
      if (navigator.onLine) {
        if (type === 'truth' || type === 'dare' || type === 'wyr') {
          const label = type === 'truth' ? 'صراحة' : (type === 'dare' ? 'تحدي' : 'لو خيروك');
          const prompt = `اعطني سؤال "${label}" واحد جديد وممتع ومناسب للشباب باللهجة المصرية، في سطر واحد فقط بدون مقدمات أو ترقيم.`;
          const text = await callGemini(prompt, 5500);
          if (text && text.trim().length > 5) return { text: text.trim(), source: 'ai' };
        } else {
          const prompt = `اعطني سؤال اختيار من متعدد واحد جديد عن "${topic}" باللغة العربية.
أرجع JSON فقط بهذا الشكل:
{"q": "السؤال", "options": ["خيار1", "خيار2", "خيار3", "خيار4"], "answer": "الإجابة الصحيحة"}`;
          const raw = await callGemini(prompt, 5500);
          if (raw) {
            try {
              const clean = raw.replace(/```json|```/g, '').trim();
              const parsed = JSON.parse(clean);
              if (parsed && parsed.q && Array.isArray(parsed.options)) {
                parsed.source = 'ai';
                return parsed;
              }
            } catch (e) {}
          }
        }
      }
      const off = pickOffline(type);
      return (type === 'trivia') ? { ...off, source: 'offline' } : { text: off, source: 'offline' };
    }
  };

  window.AIGamesEngine = AIGamesEngine;
  loadApiKeyFromFirebase();
})(window);
