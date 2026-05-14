const STORAGE_KEY = "rescosmo:v1";
const LEGACY_STORAGE_KEY = "cosmic-life-simulator:v1";

const initialState = {
  name: "",
  tone: "chill",
  messages: [],
  memory: {
    summary: "",
    notes: [],
    decisions: [],
  },
};

let state = loadState();
let isSending = false;

const screens = {
  welcome: document.querySelector("#welcomeScreen"),
  name: document.querySelector("#nameScreen"),
  chat: document.querySelector("#chatScreen"),
};

const startButton = document.querySelector("#startButton");
const backToWelcome = document.querySelector("#backToWelcome");
const nameForm = document.querySelector("#nameForm");
const nameInput = document.querySelector("#nameInput");
const displayName = document.querySelector("#displayName");
const chatForm = document.querySelector("#chatForm");
const messageInput = document.querySelector("#messageInput");
const messagesEl = document.querySelector("#messages");
const suggestionsEl = document.querySelector("#suggestions");
const memoryText = document.querySelector("#memoryText");
const historyButton = document.querySelector("#historyButton");
const historyPanel = document.querySelector("#historyPanel");
const closeHistoryButton = document.querySelector("#closeHistoryButton");
const historySummary = document.querySelector("#historySummary");
const historyList = document.querySelector("#historyList");
const resetButton = document.querySelector("#resetButton");
const logoutButton = document.querySelector("#logoutButton");
const exportButton = document.querySelector("#exportButton");
const statusTime = document.querySelector("#statusTime");
const toneButtons = [...document.querySelectorAll(".tone-button")];

function loadState() {
  try {
    const savedState = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    const saved = savedState ? JSON.parse(savedState) : {};
    return {
      ...initialState,
      ...saved,
      memory: {
        ...initialState.memory,
        ...(saved?.memory || {}),
      },
      messages: Array.isArray(saved?.messages) ? saved.messages : [],
    };
  } catch (_error) {
    return { ...initialState };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  localStorage.removeItem(LEGACY_STORAGE_KEY);
}

function clearSavedState() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(LEGACY_STORAGE_KEY);
}

function showScreen(name) {
  Object.values(screens).forEach((screen) => screen.classList.remove("active"));
  screens[name].classList.add("active");

  if (name === "name") {
    setTimeout(() => nameInput.focus(), 80);
  }

  if (name === "chat") {
    messageInput.focus();
  }
}

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function updateStatusTime() {
  const now = new Date();
  const parts = [now.getHours(), now.getMinutes(), now.getSeconds()].map((part) =>
    String(part).padStart(2, "0"),
  );
  statusTime.textContent = parts.join(":");
}

function render() {
  displayName.textContent = state.name || "teman";
  nameInput.value = state.name || "";
  renderToneButtons();
  renderMemoryCounter();
  renderHistory();
  renderMessages();
}

function renderMemoryCounter() {
  const notesCount = state.memory.notes.length;
  const chatCount = state.messages.filter((message) => message.role === "user").length;
  const chatLabel = `${chatCount} chat`;
  const memoryLabel = notesCount ? `${notesCount} catatan` : "memori kosong";

  memoryText.textContent = `Riwayat: ${chatLabel} | Memori: ${memoryLabel}`;
}

function renderToneButtons() {
  toneButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.tone === state.tone);
  });
}

function getBotPayload(message) {
  const variants = message.variants || message.data?.tone_variants;
  return variants?.[state.tone] || message.data || { reply: message.text || "" };
}

function getHistoryItems() {
  return state.messages
    .map((message, index) => ({ message, index }))
    .filter((item) => item.message.role === "user")
    .map((item) => {
      const nextBot = state.messages.slice(item.index + 1).find((message) => message.role === "bot");
      const botPayload = nextBot ? getBotPayload(nextBot) : null;

      return {
        index: item.index,
        title: shortPreview(item.message.text, 68),
        meta: botPayload?.decision_label || "Menunggu respons rescosmo",
      };
    })
    .reverse();
}

function shortPreview(text, max = 80) {
  const cleanText = String(text || "").replace(/\s+/g, " ").trim();
  return cleanText.length > max ? `${cleanText.slice(0, max - 3)}...` : cleanText;
}

function renderHistory() {
  const items = getHistoryItems();
  const notesCount = state.memory.notes.length;
  historySummary.textContent = items.length
    ? `${items.length} chat tersimpan di browser ini. Memori aktif: ${notesCount} catatan.`
    : "Belum ada riwayat chat. Mulai kirim satu keputusan dulu.";
  historyList.replaceChildren();

  if (!items.length) {
    const empty = createElement("p", "history-empty", "Riwayat akan muncul setelah kamu mengirim chat.");
    historyList.appendChild(empty);
    return;
  }

  items.forEach((item) => {
    const button = createElement("button", "history-item");
    button.type = "button";
    button.dataset.messageIndex = String(item.index);
    button.appendChild(createElement("strong", "", item.title));
    button.appendChild(createElement("span", "", item.meta));
    historyList.appendChild(button);
  });
}

function openHistoryPanel() {
  renderHistory();
  historyPanel.classList.add("active");
  historyPanel.setAttribute("aria-hidden", "false");
  historyButton.setAttribute("aria-expanded", "true");
}

function closeHistoryPanel() {
  historyPanel.classList.remove("active");
  historyPanel.setAttribute("aria-hidden", "true");
  historyButton.setAttribute("aria-expanded", "false");
}

function scrollToMessage(index) {
  closeHistoryPanel();
  const target = messagesEl.querySelector(`[data-message-index="${index}"]`);
  target?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderMessages({ preserveScroll = false } = {}) {
  const previousScrollTop = messagesEl.scrollTop;
  messagesEl.replaceChildren();

  if (!state.messages.length) {
    const empty = createBotMessage({
      reply:
        "Ceritakan satu keputusan yang sedang kamu pertimbangkan. Aku akan bantu simulasikan timeline, risiko, skenario, dan sudut pandang kosmiknya.",
      decision_label: "Mulai dari satu keputusan",
      timeline: [],
      risks: [],
      scenarios: null,
      cosmic_lens:
        "Kita tidak sedang mencari jawaban mutlak. Kita sedang membuat peta kecil agar pilihanmu tidak terasa seperti kabut.",
      next_questions: [],
      memory_notes: [],
    });
    messagesEl.appendChild(empty);
    return;
  }

  state.messages.forEach((message, index) => {
    if (message.role === "user") {
      const article = createElement("article", "message user", message.text);
      article.dataset.messageIndex = String(index);
      messagesEl.appendChild(article);
      return;
    }

    const article = createBotMessage(getBotPayload(message), message.text);
    article.dataset.messageIndex = String(index);
    messagesEl.appendChild(article);
  });

  messagesEl.scrollTop = preserveScroll ? previousScrollTop : messagesEl.scrollHeight;
}

function createBotMessage(data, fallbackText = "") {
  const article = createElement("article", "message bot");
  const payload = data || { reply: fallbackText };

  article.appendChild(createElement("p", "", payload.reply || fallbackText));

  if (payload.decision_label) {
    article.appendChild(createElement("div", "message-title", payload.decision_label));
  }

  if (Array.isArray(payload.timeline) && payload.timeline.length) {
    article.appendChild(createElement("div", "message-title", "Simulasi 3 bulan"));
    const timeline = createElement("div", "timeline");
    payload.timeline.forEach((item) => {
      const card = createElement("div", "mini-card");
      card.appendChild(createElement("strong", "", item.period || "Timeline"));
      card.appendChild(createElement("p", "", item.event || ""));
      if (item.focus) card.appendChild(createElement("p", "", `Fokus: ${item.focus}`));
      timeline.appendChild(card);
    });
    article.appendChild(timeline);
  }

  if (Array.isArray(payload.risks) && payload.risks.length) {
    article.appendChild(createElement("div", "message-title", "Risiko"));
    const list = createElement("div", "risk-list");
    payload.risks.forEach((risk) => {
      const card = createElement("div", "mini-card");
      const title = createElement("strong", "", risk.label || "Risiko");
      const badge = createElement("span", `risk-level ${risk.level || "medium"}`, risk.level || "medium");
      title.appendChild(badge);
      card.appendChild(title);
      card.appendChild(createElement("p", "", risk.note || ""));
      list.appendChild(card);
    });
    article.appendChild(list);
  }

  if (payload.scenarios) {
    article.appendChild(createElement("div", "message-title", "Skenario"));
    const grid = createElement("div", "scenario-grid");
    [
      ["Best case", payload.scenarios.best],
      ["Realistic", payload.scenarios.realistic],
      ["Worst case", payload.scenarios.worst],
    ].forEach(([label, text]) => {
      if (!text) return;
      const card = createElement("div", "mini-card");
      card.appendChild(createElement("strong", "", label));
      card.appendChild(createElement("p", "", text));
      grid.appendChild(card);
    });
    article.appendChild(grid);
  }

  if (payload.cosmic_lens) {
    article.appendChild(createElement("div", "message-title", "Perspektif kosmik"));
    const cosmic = createElement("div", "cosmic-card");
    cosmic.appendChild(createElement("p", "", payload.cosmic_lens));
    article.appendChild(cosmic);
  }

  if (Array.isArray(payload.next_questions) && payload.next_questions.length) {
    article.appendChild(createElement("div", "message-title", "Pertanyaan lanjut"));
    const list = createElement("div", "question-list");
    payload.next_questions.forEach((question) => {
      list.appendChild(createElement("p", "", `• ${question}`));
    });
    article.appendChild(list);
  }

  return article;
}

function addLoadingMessage() {
  const loading = createElement("article", "message bot loading", "Menyusun simulasi keputusan...");
  loading.dataset.loading = "true";
  messagesEl.appendChild(loading);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function removeLoadingMessage() {
  messagesEl.querySelector('[data-loading="true"]')?.remove();
}

function remember(aiData, userText) {
  if (aiData.decision_label) {
    state.memory.decisions = uniqueTail([...state.memory.decisions, aiData.decision_label], 8);
  }

  const incomingNotes = Array.isArray(aiData.memory_notes) ? aiData.memory_notes : [];
  state.memory.notes = uniqueTail([...state.memory.notes, ...incomingNotes], 14);

  const lastUserTopics = state.messages
    .filter((message) => message.role === "user")
    .slice(-3)
    .map((message) => message.text)
    .join(" | ");

  state.memory.summary = `Nama user ${state.name}. Topik terbaru: ${lastUserTopics || userText}`.slice(0, 500);
}

function uniqueTail(items, max) {
  const normalized = items
    .map((item) => String(item || "").trim())
    .filter(Boolean);

  return [...new Set(normalized)].slice(-max);
}

async function sendMessage(text) {
  if (isSending) return;

  const cleanText = text.trim();
  if (!cleanText) return;

  isSending = true;
  suggestionsEl.style.display = "none";

  state.messages.push({ role: "user", text: cleanText });
  saveState();
  render();
  addLoadingMessage();
  messageInput.value = "";

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: state.name,
        tone: state.tone,
        message: cleanText,
        memory: state.memory,
        messages: state.messages.slice(-10),
      }),
    });

    const payload = await response.json();

    if (!response.ok) {
      const requestError = new Error(payload.message || "Gagal menghubungi AI.");
      requestError.code = payload.error || "AI_REQUEST_FAILED";
      throw requestError;
    }

    const selectedPayload = payload.tone_variants?.[state.tone] || payload;

    state.messages.push({
      role: "bot",
      text: selectedPayload.reply,
      data: selectedPayload,
      variants: payload.tone_variants || null,
    });
    remember(selectedPayload, cleanText);
  } catch (error) {
    const isMissingKey = error.code === "MISSING_GEMINI_API_KEY";
    state.messages.push({
      role: "bot",
      text: error.message,
      data: {
        reply: error.message,
        decision_label: isMissingKey ? "Konfigurasi dibutuhkan" : "Respons belum stabil",
        timeline: [],
        risks: [],
        scenarios: null,
        cosmic_lens: isMissingKey
          ? "Kalau ini muncul saat development, isi GEMINI_API_KEY di file .env lalu restart server."
          : "Backend sudah menerima pesanmu, tetapi format balasan AI belum valid. Coba kirim ulang dengan kalimat lebih pendek.",
        next_questions: [],
        memory_notes: [],
      },
    });
  } finally {
    removeLoadingMessage();
    isSending = false;
    saveState();
    render();
  }
}

function exportMarkdown() {
  const lines = [`# rescosmo - ${state.name || "User"}`, ""];

  state.messages.forEach((message) => {
    if (message.role === "user") {
      lines.push(`## ${state.name || "User"}`, message.text, "");
      return;
    }

    const data = getBotPayload(message);
    lines.push("## rescosmo", data.reply || message.text || "");

    if (data.timeline?.length) {
      lines.push("", "### Simulasi");
      data.timeline.forEach((item) => {
        lines.push(`- ${item.period}: ${item.event} Fokus: ${item.focus}`);
      });
    }

    if (data.cosmic_lens) {
      lines.push("", "### Perspektif kosmik", data.cosmic_lens);
    }

    lines.push("");
  });

  const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `rescosmo-${Date.now()}.md`;
  link.click();
  URL.revokeObjectURL(url);
}

startButton.addEventListener("click", () => {
  showScreen(state.name ? "chat" : "name");
});

backToWelcome.addEventListener("click", () => {
  showScreen("welcome");
});

nameForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const cleanName = nameInput.value.trim();
  if (!cleanName) return;

  state.name = cleanName;
  saveState();
  render();
  showScreen("chat");
});

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  sendMessage(messageInput.value);
});

suggestionsEl.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  sendMessage(button.textContent);
});

historyButton.addEventListener("click", () => {
  if (historyPanel.classList.contains("active")) {
    closeHistoryPanel();
    return;
  }

  openHistoryPanel();
});

closeHistoryButton.addEventListener("click", closeHistoryPanel);

historyPanel.addEventListener("click", (event) => {
  if (event.target === historyPanel) {
    closeHistoryPanel();
  }
});

historyList.addEventListener("click", (event) => {
  const button = event.target.closest(".history-item");
  if (!button) return;
  scrollToMessage(button.dataset.messageIndex);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && historyPanel.classList.contains("active")) {
    closeHistoryPanel();
  }
});

toneButtons.forEach((button) => {
  button.addEventListener("click", () => {
    if (state.tone === button.dataset.tone) return;

    state.tone = button.dataset.tone;
    saveState();
    renderToneButtons();
    renderHistory();
    renderMessages({ preserveScroll: true });
  });
});

resetButton.addEventListener("click", () => {
  const keepName = state.name;
  state = {
    ...initialState,
    name: keepName,
    memory: { ...initialState.memory },
    messages: [],
  };
  saveState();
  suggestionsEl.style.display = "";
  closeHistoryPanel();
  render();
});

logoutButton.addEventListener("click", () => {
  clearSavedState();
  state = {
    ...initialState,
    memory: { ...initialState.memory },
    messages: [],
  };
  messageInput.value = "";
  suggestionsEl.style.display = "";
  closeHistoryPanel();
  render();
  showScreen("name");
});

exportButton.addEventListener("click", exportMarkdown);

updateStatusTime();
setInterval(updateStatusTime, 1000);

if (state.name) {
  showScreen("chat");
}

render();
