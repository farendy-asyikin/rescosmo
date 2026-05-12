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

function buildPrompt({ name, message, tone, memory, messages }) {
  const userName = String(name || "teman").slice(0, 40);
  const selectedTone = ["serious", "chill", "dry"].includes(tone) ? tone : "chill";

  return `
Kamu adalah "rescosmo", chatbot AI untuk final project Naufal.
Peranmu: decision simulator + life coach reflektif + interpreter kosmik berbasis sains populer.

Profil user:
- Nama: ${userName}
- Tone yang dipilih: ${selectedTone}
- Memory ringkas: ${JSON.stringify(memory)}
- Percakapan terakhir: ${JSON.stringify(messages)}

Permintaan terbaru user:
"${String(message).slice(0, 1800)}"

Aturan jawaban:
1. Jawab dalam bahasa Indonesia yang natural, hangat, dan tidak terlalu panjang.
2. Simulasikan keputusan user dalam horizon 3 bulan, kecuali user meminta rentang lain.
3. Jangan memberi kepastian palsu. Pakai bahasa probabilistik: "kemungkinan", "bisa jadi", "risikonya".
4. Jika konteks kurang, tetap beri simulasi awal lalu tulis 2-3 pertanyaan lanjutan.
5. Perspektif kosmik harus terasa filosofis dan ilmiah ringan, bukan lebay.
6. Jika user membahas kesehatan, hukum, finansial besar, atau krisis mental, beri batasan bahwa ini bukan pengganti profesional dan arahkan mencari bantuan ahli.
7. Jika ada indikasi menyakiti diri sendiri/orang lain, respons harus suportif, minta user menghubungi layanan darurat/orang tepercaya, dan jangan berikan instruksi berbahaya.
8. Jangan memakai markdown tabel. Jangan menyebut bahwa kamu memakai JSON.
9. Isi memory_notes dengan fakta/preferensi penting yang layak diingat untuk chat berikutnya.
10. Setiap string harus ringkas, maksimal 220 karakter. Jangan membuat paragraf panjang di dalam JSON.

Format output wajib JSON valid sesuai schema:
{
  "reply": "pembuka singkat untuk user",
  "decision_label": "judul keputusan user",
  "timeline": [
    { "period": "0-2 minggu", "event": "...", "focus": "..." },
    { "period": "1 bulan", "event": "...", "focus": "..." },
    { "period": "3 bulan", "event": "...", "focus": "..." }
  ],
  "risks": [
    { "label": "Finansial", "level": "medium", "note": "..." }
  ],
  "scenarios": {
    "best": "...",
    "realistic": "...",
    "worst": "..."
  },
  "cosmic_lens": "...",
  "next_questions": ["...", "..."],
  "memory_notes": ["..."]
}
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

function buildGeminiBody(prompt, mode = "modern") {
  const generationConfig = {
    temperature: 0.8,
    topP: 0.9,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  };

  if (mode === "legacy") {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseSchema = responseShape;
  } else {
    generationConfig.responseFormat = {
      text: {
        mimeType: "application/json",
        schema: responseShape,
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

async function requestGemini(url, prompt, mode) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY,
    },
    body: JSON.stringify(buildGeminiBody(prompt, mode)),
  });

  const rawBody = await response.text();
  return {
    ok: response.ok,
    status: response.status,
    rawBody,
  };
}

async function generateWithGemini(prompt) {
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
  let result = await requestGemini(url, prompt, firstMode);

  if (shouldRetryWithOtherMode(result)) {
    result = await requestGemini(url, prompt, fallbackMode);
  }

  if (!result.ok) {
    const error = new Error(`Gemini API error ${result.status}: ${result.rawBody.slice(0, 400)}`);
    error.status = result.status;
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
    return normalizeAiResponse(parseJsonResponse(text));
  } catch (error) {
    if (error.code !== "INVALID_AI_JSON" && !(error instanceof SyntaxError)) {
      throw error;
    }

    const repairPrompt = `
Output sebelumnya bukan JSON valid. Tulis ulang sebagai JSON valid yang ringkas dan lengkap.
Jangan pakai markdown. Jangan pakai teks pembuka. Jangan ada string panjang.

Schema ringkas:
{
  "reply": "string",
  "decision_label": "string",
  "timeline": [{ "period": "string", "event": "string", "focus": "string" }],
  "risks": [{ "label": "string", "level": "low|medium|high", "note": "string" }],
  "scenarios": { "best": "string", "realistic": "string", "worst": "string" },
  "cosmic_lens": "string",
  "next_questions": ["string"],
  "memory_notes": ["string"]
}

Prompt asli:
${prompt}
`.trim();

    let retry = await requestGemini(url, repairPrompt, firstMode);

    if (shouldRetryWithOtherMode(retry)) {
      retry = await requestGemini(url, repairPrompt, fallbackMode);
    }

    if (!retry.ok) {
      const retryError = new Error(`Gemini API error ${retry.status}: ${retry.rawBody.slice(0, 400)}`);
      retryError.status = retry.status;
      throw retryError;
    }

    const retryPayload = JSON.parse(retry.rawBody);
    const retryText = retryPayload.candidates?.[0]?.content?.parts?.map((part) => part.text).join("");

    try {
      return normalizeAiResponse(parseJsonResponse(retryText));
    } catch (_retryError) {
      const finalError = new Error("Gemini mengirim format JSON yang belum valid. Coba kirim ulang pertanyaan dengan kalimat lebih pendek.");
      finalError.status = 502;
      finalError.code = "INVALID_AI_JSON";
      throw finalError;
    }
  }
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

  if (!cleanMessage) {
    response.status(400).json({ error: "Message tidak boleh kosong." });
    return;
  }

  try {
    const prompt = buildPrompt({
      name,
      message: cleanMessage,
      tone,
      memory: compactMemory(memory),
      messages: cleanMessages(messages),
    });

    const ai = await generateWithGemini(prompt);
    response.json(ai);
  } catch (error) {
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
