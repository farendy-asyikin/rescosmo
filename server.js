const path = require("path");
const express = require("express");
const cors = require("cors");
require("dotenv").config({ quiet: true });

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
const MAX_OUTPUT_TOKENS = Number(process.env.GEMINI_MAX_OUTPUT_TOKENS || 4096);

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const responseShape = {
  type: "object",
  properties: {
    reply: { type: "string" },
    decision_label: { type: "string" },
    timeline: {
      type: "array",
      items: {
        type: "object",
        properties: {
          period: { type: "string" },
          event: { type: "string" },
          focus: { type: "string" },
        },
        required: ["period", "event", "focus"],
      },
    },
    risks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          level: { type: "string", enum: ["low", "medium", "high"] },
          note: { type: "string" },
        },
        required: ["label", "level", "note"],
      },
    },
    scenarios: {
      type: "object",
      properties: {
        best: { type: "string" },
        realistic: { type: "string" },
        worst: { type: "string" },
      },
      required: ["best", "realistic", "worst"],
    },
    cosmic_lens: { type: "string" },
    next_questions: {
      type: "array",
      items: { type: "string" },
    },
    memory_notes: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: [
    "reply",
    "decision_label",
    "timeline",
    "risks",
    "scenarios",
    "cosmic_lens",
    "next_questions",
    "memory_notes",
  ],
};

function cleanMessages(messages = []) {
  if (!Array.isArray(messages)) return [];

  return messages
    .slice(-10)
    .map((item) => ({
      role: item.role === "bot" ? "assistant" : "user",
      text: String(item.text || item.reply || "").slice(0, 1200),
    }))
    .filter((item) => item.text);
}

function compactMemory(memory = {}) {
  const notes = Array.isArray(memory.notes) ? memory.notes : [];
  const decisions = Array.isArray(memory.decisions) ? memory.decisions : [];

  return {
    summary: String(memory.summary || "").slice(0, 1200),
    notes: notes.slice(-12).map((note) => String(note).slice(0, 180)),
    decisions: decisions.slice(-8).map((decision) => String(decision).slice(0, 180)),
  };
}

const toneProfiles = {
  serious: {
    label: "Serius",
    instruction:
      "Use calm, structured Indonesian. Avoid slang, jokes, and casual greetings. Start with phrases like \"Secara realistis,\" or \"Intinya,\". Focus on consequences, priorities, trade-offs, and concrete next steps.",
  },
  chill: {
    label: "Santai",
    instruction:
      "Use warm conversational Indonesian, like a friend thinking things through. Casual phrases such as \"oke\", \"gini\", \"pelan-pelan\", or \"nggak harus langsung sempurna\" are allowed. Stay supportive and clear.",
  },
  dry: {
    label: "Sarkas tipis",
    instruction:
      "Use helpful Indonesian with one or two subtle dry jokes. Tease the situation or habit, never the user. Example flavor: \"karena hidup memang suka menambahkan DLC masalah\". Keep the advice clear.",
  },
};
const toneKeys = Object.keys(toneProfiles);
const toneVariantsShape = {
  type: "object",
  properties: Object.fromEntries(toneKeys.map((tone) => [tone, responseShape])),
  required: toneKeys,
};
const singleResponseSchemaHint = `{
  "reply": "string",
  "decision_label": "string",
  "timeline": [{ "period": "string", "event": "string", "focus": "string" }],
  "risks": [{ "label": "string", "level": "low|medium|high", "note": "string" }],
  "scenarios": { "best": "string", "realistic": "string", "worst": "string" },
  "cosmic_lens": "string",
  "next_questions": ["string"],
  "memory_notes": ["string"]
}`;
const toneVariantsSchemaHint = `{
  "serious": ${singleResponseSchemaHint},
  "chill": ${singleResponseSchemaHint},
  "dry": ${singleResponseSchemaHint}
}`;
const sharedResponseRules = `
Response rules:
1. Always answer in natural, warm, concise Indonesian.
2. Simulate the user's decision over a 3-month horizon unless the user asks for another range.
3. Avoid false certainty. Use Indonesian probabilistic phrasing such as "kemungkinan", "bisa jadi", and "risikonya".
4. If context is limited, still provide an initial simulation, then ask 2-3 follow-up questions.
5. Keep the cosmic perspective philosophical and lightly science-informed, not exaggerated.
6. For health, legal, major financial, or mental-crisis topics, state that this is not a professional substitute and recommend qualified help.
7. If there is any self-harm or harm-to-others signal, be supportive, ask the user to contact emergency services or a trusted person, and never provide harmful instructions.
8. Do not use markdown tables. Do not tell the user about JSON.
9. Fill memory_notes with important facts or preferences worth remembering for the next chat.
10. Keep every string concise, max 220 characters. Avoid long paragraphs in any string.
`.trim();
const toneVariantRules = `
11. Output must contain exactly 3 top-level keys: serious, chill, dry.
12. Each key must contain a complete response: reply, decision_label, timeline, risks, scenarios, cosmic_lens, next_questions, memory_notes.
13. Differentiate word choice clearly across tones: serious = formal analytical, chill = casual friendly, dry = subtle dry humor.
`.trim();

function normalizeTone(tone) {
  return toneKeys.includes(tone) ? tone : "chill";
}

function buildToneVariantsPrompt({ name, message, memory, messages }) {
  const userName = String(name || "teman").slice(0, 40);
  const toneInstructions = toneKeys
    .map((tone) => `- ${toneProfiles[tone].label} (${tone}): ${toneProfiles[tone].instruction}`)
    .join("\n");

  return `
You are "rescosmo", an Indonesian-first AI decision simulator built as a portfolio project.
Role: decision simulator, reflective life coach, and science-informed cosmic perspective interpreter.

User context:
- Name: ${userName}
- Compact memory: ${JSON.stringify(memory)}
- Recent conversation: ${JSON.stringify(messages)}

Latest user request:
"${String(message).slice(0, 1800)}"

Create three complete response variants for these tones:
${toneInstructions}

${sharedResponseRules}
${toneVariantRules}

Required output format: return valid JSON matching this schema:
${toneVariantsSchemaHint}
`.trim();
}

function parseJsonResponse(text) {
  const trimmed = String(text || "").trim();
  const withoutFence = trimmed
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  try {
    return JSON.parse(withoutFence);
  } catch (error) {
    const firstBrace = withoutFence.indexOf("{");
    const lastBrace = withoutFence.lastIndexOf("}");

    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(withoutFence.slice(firstBrace, lastBrace + 1));
      } catch (_sliceError) {
        error.code = "INVALID_AI_JSON";
        throw error;
      }
    }

    error.code = "INVALID_AI_JSON";
    throw error;
  }
}

function normalizeAiResponse(data) {
  return {
    reply: String(data.reply || "Aku menangkap keputusanmu. Ini simulasi awalnya."),
    decision_label: String(data.decision_label || "Keputusan hidup"),
    timeline: Array.isArray(data.timeline) ? data.timeline.slice(0, 4) : [],
    risks: Array.isArray(data.risks) ? data.risks.slice(0, 5) : [],
    scenarios: {
      best: String(data.scenarios?.best || "Ada peluang hasil positif jika persiapanmu matang."),
      realistic: String(data.scenarios?.realistic || "Kemungkinan besar hasilnya campuran antara peluang dan tekanan adaptasi."),
      worst: String(data.scenarios?.worst || "Risiko utama muncul jika keputusan dibuat tanpa rencana cadangan."),
    },
    cosmic_lens: String(data.cosmic_lens || "Dalam skala besar, ini satu titik kecil; dalam hidupmu, ini bisa jadi arah baru yang penting."),
    next_questions: Array.isArray(data.next_questions) ? data.next_questions.slice(0, 3) : [],
    memory_notes: Array.isArray(data.memory_notes) ? data.memory_notes.slice(0, 5) : [],
  };
}

function normalizeToneVariants(data) {
  const source = data?.tone_variants || data || {};

  return Object.fromEntries(
    toneKeys.map((tone) => [tone, normalizeAiResponse(source[tone] || {})]),
  );
}

function shortText(text, max = 70) {
  const cleanText = String(text || "").replace(/\s+/g, " ").trim();
  return cleanText.length > max ? `${cleanText.slice(0, max - 3)}...` : cleanText;
}

function createLocalFallbackResponse(tone, message) {
  const topic = shortText(message, 54) || "keputusan ini";
  const copy = {
    serious: {
      reply: "Secara realistis, kuota AI sedang habis. Ini simulasi lokal sementara: pakai sebagai peta awal, bukan jawaban final.",
      best: "Kamu dapat arah lebih jelas, menyusun rencana, dan risiko utama mulai terukur.",
      realistic: "Kemungkinan hasilnya campuran: ada progres, tapi tetap butuh validasi data dan rencana cadangan.",
      worst: "Keputusan dipaksa terlalu cepat, lalu energi, uang, atau waktu terkuras tanpa strategi yang jelas.",
      cosmic: "Dalam skala besar ini titik kecil; dalam hidupmu, titik kecil tetap bisa mengubah lintasan jika diberi arah.",
      questions: ["Apa risiko paling mahal dari pilihan ini?", "Apa batas aman sebelum kamu harus mundur?"],
    },
    chill: {
      reply: "Oke, kuota AI lagi mentok, jadi aku pakai simulasi lokal dulu. Gini: kita bikin peta kasarnya biar nggak blank total.",
      best: "Kamu nemu ritme yang enak, langkah berikutnya makin jelas, dan keputusan ini terasa lebih ringan dijalani.",
      realistic: "Bisa jadi tetap ada drama kecil, tapi masih bisa diatur kalau kamu punya prioritas dan batas aman.",
      worst: "Kamu keburu gas, lalu sadar persiapannya kurang. Capeknya dobel, bonus mikir tengah malam.",
      cosmic: "Kadang orbit hidup memang geser sedikit dulu sebelum kelihatan arahnya. Pelan-pelan tetap gerak.",
      questions: ["Apa yang paling bikin kamu ragu sekarang?", "Apa satu langkah kecil yang bisa kamu coba minggu ini?"],
    },
    dry: {
      reply: "Kuota AI habis, tentu saja pas lagi dibutuhkan. Jadi ini versi lokal dulu: tidak seajaib AI, tapi masih lebih baik daripada nebak pakai panik.",
      best: "Kamu mengambil langkah waras, risiko ketahuan dari awal, dan semesta tidak perlu ikut lembur memperbaiki keputusan impulsif.",
      realistic: "Ada peluang jalan, ada juga kerepotan standar hidup. Paket lengkap, karena rupanya hidup belum punya mode easy.",
      worst: "Kamu lompat tanpa cek pijakan, lalu kaget saat gravitasi menjalankan tugasnya dengan sangat profesional.",
      cosmic: "Di kosmos, ledakan besar bisa membentuk bintang. Di kalender kamu, ledakan kecil tetap butuh rencana bersih-bersih.",
      questions: ["Bagian mana yang paling mungkin meledak duluan?", "Apa rencana cadangan yang tidak cuma 'lihat nanti'?"],
    },
  }[tone];

  return {
    reply: copy.reply,
    decision_label: `Simulasi awal: ${topic}`,
    timeline: [
      {
        period: "0-2 minggu",
        event: "Kumpulkan fakta, batas aman, dan opsi alternatif sebelum bergerak.",
        focus: "Data dan batas risiko",
      },
      {
        period: "1 bulan",
        event: "Uji langkah kecil dan lihat dampaknya ke waktu, energi, uang, dan relasi.",
        focus: "Eksperimen terkendali",
      },
      {
        period: "3 bulan",
        event: "Evaluasi hasil nyata, lalu lanjutkan, ubah strategi, atau hentikan.",
        focus: "Keputusan berbasis bukti",
      },
    ],
    risks: [
      {
        label: "Konteks kurang",
        level: "medium",
        note: "Simulasi lokal belum membaca nuansa sedalam AI. Validasi lagi saat kuota tersedia.",
      },
      {
        label: "Rencana cadangan",
        level: "medium",
        note: "Risiko naik kalau pilihan dibuat tanpa batas rugi, deadline evaluasi, dan opsi mundur.",
      },
    ],
    scenarios: {
      best: copy.best,
      realistic: copy.realistic,
      worst: copy.worst,
    },
    cosmic_lens: copy.cosmic,
    next_questions: copy.questions,
    memory_notes: [`User mempertimbangkan: ${topic}`],
  };
}

function createLocalToneVariants(message) {
  return Object.fromEntries(
    toneKeys.map((tone) => [tone, createLocalFallbackResponse(tone, message)]),
  );
}

function buildGeminiBody(prompt, mode = "modern", schema = responseShape) {
  const generationConfig = {
    temperature: 0.8,
    topP: 0.9,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  };

  if (mode === "legacy") {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseSchema = schema;
  } else {
    generationConfig.responseFormat = {
      text: {
        mimeType: "application/json",
        schema,
      },
    };
  }

  return {
    contents: [
      {
        role: "user",
        parts: [{ text: prompt }],
      },
    ],
    generationConfig,
  };
}

function shouldUseModernFirst() {
  return /^gemini-3/i.test(GEMINI_MODEL);
}

function shouldRetryWithOtherMode(result) {
  return (
    !result.ok &&
    result.status === 400 &&
    /responseFormat|responseMimeType|responseSchema|mimeType|schema|generationConfig/i.test(result.rawBody)
  );
}

async function requestGemini(url, prompt, mode, schema = responseShape) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY,
    },
    body: JSON.stringify(buildGeminiBody(prompt, mode, schema)),
  });

  const rawBody = await response.text();
  return {
    ok: response.ok,
    status: response.status,
    rawBody,
  };
}

async function generateWithGemini(prompt, schema = responseShape, normalize = normalizeAiResponse, schemaHint = singleResponseSchemaHint) {
  if (!GEMINI_API_KEY) {
    const error = new Error("GEMINI_API_KEY belum diatur di file .env.");
    error.status = 503;
    error.code = "MISSING_GEMINI_API_KEY";
    throw error;
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL,
  )}:generateContent`;

  const firstMode = shouldUseModernFirst() ? "modern" : "legacy";
  const fallbackMode = firstMode === "modern" ? "legacy" : "modern";
  let result = await requestGemini(url, prompt, firstMode, schema);

  if (shouldRetryWithOtherMode(result)) {
    result = await requestGemini(url, prompt, fallbackMode, schema);
  }

  if (!result.ok) {
    const error = new Error(`Gemini API error ${result.status}: ${result.rawBody.slice(0, 400)}`);
    error.status = result.status;
    if (result.status === 429) {
      error.code = "GEMINI_QUOTA_EXCEEDED";
    }
    throw error;
  }

  const payload = JSON.parse(result.rawBody);
  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text).join("");

  if (!text) {
    const error = new Error("Gemini tidak mengirim teks respons.");
    error.status = 502;
    throw error;
  }

  try {
    return normalize(parseJsonResponse(text));
  } catch (error) {
    if (error.code !== "INVALID_AI_JSON" && !(error instanceof SyntaxError)) {
      throw error;
    }

    const repairPrompt = `
Previous output was not valid JSON. Rewrite it as concise, complete valid JSON.
Do not use markdown. Do not include intro text. Do not create long strings.

Compact schema:
${schemaHint}

Original prompt:
${prompt}
`.trim();

    let retry = await requestGemini(url, repairPrompt, firstMode, schema);

    if (shouldRetryWithOtherMode(retry)) {
      retry = await requestGemini(url, repairPrompt, fallbackMode, schema);
    }

    if (!retry.ok) {
      const retryError = new Error(`Gemini API error ${retry.status}: ${retry.rawBody.slice(0, 400)}`);
      retryError.status = retry.status;
      throw retryError;
    }

    const retryPayload = JSON.parse(retry.rawBody);
    const retryText = retryPayload.candidates?.[0]?.content?.parts?.map((part) => part.text).join("");

    try {
      return normalize(parseJsonResponse(retryText));
    } catch (_retryError) {
      const finalError = new Error("Gemini mengirim format JSON yang belum valid. Coba kirim ulang pertanyaan dengan kalimat lebih pendek.");
      finalError.status = 502;
      finalError.code = "INVALID_AI_JSON";
      throw finalError;
    }
  }
}

async function generateToneVariants({ name, message, memory, messages }) {
  const prompt = buildToneVariantsPrompt({ name, message, memory, messages });
  return generateWithGemini(prompt, toneVariantsShape, normalizeToneVariants, toneVariantsSchemaHint);
}

app.get("/api/health", (_request, response) => {
  response.json({
    ok: true,
    model: GEMINI_MODEL,
    hasGeminiKey: Boolean(GEMINI_API_KEY),
  });
});

app.post("/api/chat", async (request, response) => {
  const { name, message, tone, memory, messages } = request.body || {};
  const cleanMessage = String(message || "").trim();
  const selectedTone = normalizeTone(tone);

  if (!cleanMessage) {
    response.status(400).json({ error: "Pesan tidak boleh kosong." });
    return;
  }

  try {
    const promptContext = {
      name,
      message: cleanMessage,
      memory: compactMemory(memory),
      messages: cleanMessages(messages),
    };

    const toneVariants = await generateToneVariants(promptContext);
    const selectedReply = toneVariants[selectedTone];

    response.json({
      ...selectedReply,
      tone: selectedTone,
      tone_variants: toneVariants,
    });
  } catch (error) {
    if (error.code === "GEMINI_QUOTA_EXCEEDED") {
      console.warn("Gemini quota exceeded. Using local fallback response.");
      const toneVariants = createLocalToneVariants(cleanMessage);
      const selectedReply = toneVariants[selectedTone];

      response.json({
        ...selectedReply,
        tone: selectedTone,
        tone_variants: toneVariants,
        source: "local_fallback",
        warning: "Kuota Gemini habis, jadi jawaban dibuat dengan fallback lokal sementara.",
      });
      return;
    }

    if (error.code === "MISSING_GEMINI_API_KEY" || error.code === "INVALID_AI_JSON") {
      console.warn(error.message);
    } else {
      console.error(error);
    }
    response.status(error.status || 500).json({
      error: error.code || "AI_REQUEST_FAILED",
      message: error.message || "Gagal memproses chat.",
    });
  }
});

app.listen(PORT, () => {
  console.log(`rescosmo running at http://localhost:${PORT}`);
});
