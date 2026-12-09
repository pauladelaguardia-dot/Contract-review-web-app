// ---------- Configuration ----------
// URLs come from window.APP_CONFIG, defined in config.js (see config.example.js).
// Ingestion: the PDF is sent once, right after upload, as multipart/form-data
// with the field "data". Chat: each question is sent on its own with the
// field "message". The backend keeps one contract at a time, so no IDs are sent.
const APP_CONFIG = window.APP_CONFIG || {};

// A placeholder ("YOUR_…") or missing value counts as not set
function configUrl(name) {
  const value = String(APP_CONFIG[name] || "").trim();
  if (/^https?:\/\//i.test(value)) return value;
  console.error(`[config] ${name} is missing in config.js (see config.example.js).`);
  return "";
}

const INGEST_WEBHOOK_URL = configUrl("INGEST_WEBHOOK_URL");
const CHAT_WEBHOOK_URL = configUrl("CHAT_WEBHOOK_URL");

const NOT_IN_CONTRACT = "This information is not mentioned in the contract.";

// ---------- State ----------
let contractReady = false; // true once ingestion has succeeded
let ingesting = false;     // an upload is being indexed
let busy = false;          // a chat question is waiting for an answer
let currentFile = null;    // the contract shown in the viewer
let ingestFailed = false;  // the last upload could not be indexed
let currentContractName = null; // chat history key: file name without extension

// ---------- Elements ----------
const $ = (id) => document.getElementById(id);

const app = $("app");
const fileInput = $("file-input");
const railUploadBtn = $("rail-upload");
const replaceBtn = $("replace-btn");
const chooseBtn = $("choose-btn");
const bannerUploadBtn = $("banner-upload-btn");
const dropZone = $("drop-zone");
const dropHelp = $("drop-help");
const docEmpty = $("doc-empty");
const docHeader = $("doc-header");
const docName = $("doc-name");
const docMeta = $("doc-meta");
const docStatus = $("doc-status");
const openTab = $("open-tab");
const progress = $("progress");
const uploadBanner = $("upload-banner");
const uploadBannerText = $("upload-banner-text");
const canvas = $("canvas");
const pdfFrame = $("pdf-frame");
const contextChip = $("context-chip");

const thread = $("thread");
const threadEmpty = $("thread-empty");
const emptyTitle = $("empty-title");
const emptyText = $("empty-text");
const suggestions = $("suggestions");
const suggestionBtns = suggestions.querySelectorAll(".suggestion");
const messages = $("messages");
const jumpBtn = $("jump-btn");
const chatForm = $("chat-form");
const chatInput = $("chat-input");
const sendBtn = $("send-btn");

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS = {
  assistant: ["M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z", "M8 14l2.5 2.5L16 11"],
  chevron: ["M9 6l6 6-6 6"],
  copy: ["M9 9h10v10H9z", "M5 15V5h10"],
  check: ["M5 12l5 5 9-10"],
  alert: ["M12 8v5", "M12 16h.01", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z"],
  history: ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5", "M12 7v5l3 2"],
};

let currentPdfUrl = null;

// ---------- Small helpers ----------
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text; // textContent avoids injecting HTML
  return node;
}

function icon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  ICONS[name].forEach((d) => {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  });
  return svg;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// fetch throws a TypeError for network and CORS failures
function describeError(err, name) {
  return err instanceof TypeError
    ? `Couldn't reach the ${name} webhook. Check the URL, your connection, and that the webhook allows requests from this page (CORS).`
    : err.message;
}

// ---------- Upload ----------
function showUploadError(msg) {
  uploadBannerText.textContent = msg;
  uploadBanner.hidden = false;
}

function clearUploadError() {
  uploadBanner.hidden = true;
}

function openFilePicker() {
  if (!ingesting) fileInput.click();
}

function loadFile(file) {
  if (!file || ingesting) return;
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isPdf) {
    showUploadError("Please upload a PDF file.");
    return;
  }
  clearUploadError();
  currentFile = file;

  if (currentPdfUrl) URL.revokeObjectURL(currentPdfUrl);
  currentPdfUrl = URL.createObjectURL(file);

  pdfFrame.src = currentPdfUrl;
  openTab.href = currentPdfUrl;
  docName.textContent = file.name;
  docName.title = file.name;
  docMeta.textContent = `PDF · ${formatSize(file.size)}`;
  contextChip.textContent = file.name;
  contextChip.title = file.name;

  // A different contract starts its own conversation; its saved chat is loaded below
  const name = contractNameFromFile(file);
  if (name !== currentContractName) messages.replaceChildren();
  currentContractName = name;

  ingestContract(file);
  loadCurrentHistory(name);
}

[railUploadBtn, replaceBtn, bannerUploadBtn].forEach((btn) =>
  btn.addEventListener("click", openFilePicker)
);
chooseBtn.addEventListener("click", (e) => {
  e.stopPropagation(); // the drop zone would open the picker a second time
  openFilePicker();
});
dropZone.addEventListener("click", openFilePicker);

fileInput.addEventListener("change", () => {
  loadFile(fileInput.files[0]);
  fileInput.value = ""; // allow re-selecting the same file
});

["dragenter", "dragover"].forEach((evt) =>
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.add("is-dragover");
    dropHelp.textContent = "Drop to upload";
  })
);
["dragleave", "drop"].forEach((evt) =>
  dropZone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropZone.classList.remove("is-dragover");
    dropHelp.textContent = "Drag a PDF here or browse";
  })
);
dropZone.addEventListener("drop", (e) => {
  const files = e.dataTransfer.files;
  if (files.length > 1) {
    showUploadError("Please drop a single PDF file.");
    return;
  }
  loadFile(files[0]);
});

// Stop the browser from opening a PDF dropped anywhere else on the page
["dragover", "drop"].forEach((evt) =>
  window.addEventListener(evt, (e) => e.preventDefault())
);

// ---------- Ingestion webhook ----------
// Do not change: contract with the n8n ingestion workflow (field "data").
async function ingestContract(file) {
  contractReady = false; // the backend clears its store on every upload
  ingesting = true;
  ingestFailed = false;
  render();

  try {
    if (!INGEST_WEBHOOK_URL) {
      throw new Error("Indexing failed: the ingestion webhook URL isn't set in config.js.");
    }
    const body = new FormData();
    body.append("data", file, file.name);
    const res = await fetch(INGEST_WEBHOOK_URL, { method: "POST", body });
    if (!res.ok) {
      throw new Error(`Indexing failed: the ingestion webhook returned an error (HTTP ${res.status}).`);
    }
    contractReady = true;
    if (messages.children.length) addThreadNote(`Contract indexed: ${file.name}`);
  } catch (err) {
    ingestFailed = true;
    showUploadError(describeError(err, "ingestion") + " Please upload the contract again.");
  } finally {
    ingesting = false;
    render();
    if (contractReady) chatInput.focus();
  }
}

// ---------- Chat webhook ----------
// Checks the webhook's JSON and returns { response, citation, reasoning }.
function normalizeResult(data) {
  // Some workflow tools wrap the object in a one-item array
  if (Array.isArray(data) && data.length === 1) data = data[0];
  if (!data || typeof data !== "object" || typeof data.response !== "string") {
    throw new Error("The webhook returned an unexpected response format.");
  }
  const citation = Array.isArray(data.citation)
    ? data.citation.filter((c) => typeof c === "string" && c.trim())
    : [];
  const reasoning = typeof data.reasoning === "string" ? data.reasoning : "";
  const response = data.response.trim() || NOT_IN_CONTRACT;
  return { response, citation, reasoning };
}

// Do not change: contract with the n8n chat workflow (field "message").
async function askWebhook(message) {
  if (!CHAT_WEBHOOK_URL) {
    throw new Error("The chat webhook URL isn't set in config.js.");
  }
  const body = new FormData();
  body.append("message", message);

  const res = await fetch(CHAT_WEBHOOK_URL, { method: "POST", body });
  if (!res.ok) {
    throw new Error(`The webhook returned an error (HTTP ${res.status}).`);
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error("The webhook response was not valid JSON.");
  }
  return normalizeResult(data);
}

// ---------- Rendering: document and shell ----------
function setBadge(node, variant, text) {
  node.className = `badge badge--${variant}`;
  node.textContent = text;
}

function render() {
  const hasDoc = !!currentFile && !ingestFailed;

  docEmpty.hidden = hasDoc;
  docHeader.hidden = !hasDoc;
  canvas.hidden = !hasDoc;
  progress.hidden = !ingesting;
  contextChip.hidden = !hasDoc;

  if (ingesting) setBadge(docStatus, "info", "Indexing contract…");
  else if (contractReady) setBadge(docStatus, "success", "Indexed");

  [railUploadBtn, replaceBtn, chooseBtn, bannerUploadBtn].forEach((b) => (b.disabled = ingesting));

  updateChatState();
  renderThreadEmpty();
}

// ---------- Rendering: assistant ----------
// The chat stays disabled until a contract has been indexed, and while a
// question or an upload is in flight.
function updateChatState() {
  const locked = !contractReady || ingesting;
  chatInput.disabled = locked;
  chatInput.placeholder = !locked
    ? "Type a question about the contract…"
    : ingesting
      ? "Indexing contract…"
      : "Upload a contract to start asking questions";
  sendBtn.disabled = locked || busy || !chatInput.value.trim();
  sendBtn.classList.toggle("is-loading", busy);
  suggestionBtns.forEach((b) => (b.disabled = locked || busy));
}

function renderThreadEmpty() {
  const hasTurns = messages.children.length > 0;
  threadEmpty.hidden = hasTurns;
  if (hasTurns) return;

  if (ingesting) {
    emptyTitle.textContent = "Indexing contract…";
    emptyText.textContent = "You can ask questions as soon as the contract is ready.";
  } else if (contractReady) {
    emptyTitle.textContent = "Ask about this contract";
    emptyText.textContent = "Answers come from the uploaded contract, with the clauses they rely on when available.";
  } else {
    emptyTitle.textContent = "No contract yet";
    emptyText.textContent = "Upload a PDF contract to start asking questions about it.";
  }
  suggestions.hidden = !(contractReady && !ingesting);
}

// Auto-scroll to the newest message unless the reader has scrolled up.
let stickToBottom = true;

function nearBottom() {
  return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48;
}

function scrollToLatest(force) {
  if (force || stickToBottom) {
    thread.scrollTop = thread.scrollHeight;
    stickToBottom = true;
    jumpBtn.hidden = true;
  } else {
    jumpBtn.hidden = false;
  }
}

thread.addEventListener("scroll", () => {
  stickToBottom = nearBottom();
  if (stickToBottom) jumpBtn.hidden = true;
});
jumpBtn.addEventListener("click", () => scrollToLatest(true));

function addThreadNote(text) {
  messages.appendChild(el("p", "thread-note", text));
  scrollToLatest(false);
}

// One question + answer pair. Shared by the live chat and chat history.
function buildTurn(text) {
  const turn = el("div", "turn");
  const question = el("div", "question", text);
  const answer = el("div", "answer");
  turn.append(question, answer);
  return { turn, answer };
}

function createTurn(text) {
  const { turn, answer } = buildTurn(text);
  messages.appendChild(turn);
  renderThreadEmpty();
  scrollToLatest(true);
  return answer;
}

// A saved turn from Supabase, rendered exactly like a live answer
function buildSavedTurn(row) {
  const { turn, answer } = buildTurn(row.question);
  renderAnswer(answer, rowToResult(row), false);
  return turn;
}

// ---------- Saved chat for the contract being reviewed ----------
// Loads the contract's earlier questions from Supabase so they survive a reload.
let historyLoadId = 0;

async function loadCurrentHistory(name) {
  const loadId = ++historyLoadId;
  if (!window.supabaseRest || !supabaseRest.configured) return;

  const status = el("p", "thread-note", "Loading earlier messages…");
  messages.prepend(status);
  renderThreadEmpty();

  try {
    const rows = await fetchContractMessages(name);
    if (loadId !== historyLoadId) return; // a different contract was loaded meanwhile
    if (!rows.length) {
      status.remove();
      renderThreadEmpty();
      return;
    }
    const earlier = document.createDocumentFragment();
    earlier.appendChild(
      el("p", "thread-note", rows.length === 1 ? "1 earlier question from chat history" : `${rows.length} earlier questions from chat history`)
    );
    rows.forEach((row) => earlier.appendChild(buildSavedTurn(row)));
    status.replaceWith(earlier);
    renderThreadEmpty();
    scrollToLatest(true);
  } catch (err) {
    if (loadId !== historyLoadId) return;
    console.error("[chat history] Could not load earlier messages:", err);
    const failed = el("div", "inline-error");
    failed.append(el("span", null, "Couldn't load earlier messages."));
    const retry = el("button", "btn-secondary btn-sm", "Retry");
    retry.type = "button";
    retry.addEventListener("click", () => {
      failed.remove();
      loadCurrentHistory(name);
    });
    failed.appendChild(retry);
    status.replaceWith(failed);
  }
}

function answerShell(answerEl, modifier) {
  answerEl.className = "answer" + (modifier ? ` answer--${modifier}` : "");
  answerEl.textContent = "";
  answerEl.removeAttribute("aria-busy");
  const mark = el("span", "answer__mark");
  mark.appendChild(icon("assistant"));
  const body = el("div", "answer__body");
  answerEl.append(mark, body);
  return body;
}

function renderLoading(answerEl) {
  const body = answerShell(answerEl, "loading");
  answerEl.setAttribute("aria-busy", "true");
  body.appendChild(el("p", "answer__status", "Reviewing the contract…"));
  for (let i = 0; i < 3; i++) body.appendChild(el("span", "skeleton-line"));
  scrollToLatest(false);
}

function renderSources(citations) {
  const section = el("section", "sources");
  section.appendChild(el("p", "overline", `Sources (${citations.length})`));
  const list = el("ol", "sources__list");

  citations.forEach((text, i) => {
    const item = el("li", "source");
    const row = el("button", "source__row");
    row.type = "button";
    const expanded = citations.length <= 2;
    row.setAttribute("aria-expanded", String(expanded));

    row.append(
      el("span", "source__index", String(i + 1)),
      el("span", "source__title", text.split("\n")[0])
    );
    row.appendChild(icon("chevron")).classList.add("source__chevron");

    const excerpt = el("blockquote", "source__excerpt", text);
    excerpt.hidden = !expanded;

    row.addEventListener("click", () => {
      const open = row.getAttribute("aria-expanded") === "true";
      row.setAttribute("aria-expanded", String(!open));
      excerpt.hidden = open;
    });

    item.append(row, excerpt);
    list.appendChild(item);
  });

  section.appendChild(list);
  return section;
}

function renderReasoning(text) {
  const details = el("details", "reasoning");
  const summary = el("summary", "reasoning__summary");
  summary.appendChild(icon("chevron")).classList.add("reasoning__chevron");
  summary.appendChild(el("span", null, "Model reasoning"));
  details.append(summary, el("p", "reasoning__text", text));
  return details;
}

function renderCopyButton(text) {
  const btn = el("button", "btn-icon btn-icon--sm answer__copy");
  btn.type = "button";
  btn.setAttribute("aria-label", "Copy answer");
  btn.dataset.tooltip = "Copy answer";
  btn.appendChild(icon("copy"));
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      btn.replaceChildren(icon("check"));
      btn.dataset.tooltip = "Copied";
      setTimeout(() => {
        btn.replaceChildren(icon("copy"));
        btn.dataset.tooltip = "Copy answer";
      }, 1500);
    } catch {
      btn.dataset.tooltip = "Copy not available";
    }
  });
  return btn;
}

// Answer → sources → reasoning, each block only when the response has it.
function renderAnswer(answerEl, { response, citation, reasoning }, scroll = true) {
  const body = answerShell(answerEl);

  const text = el("div", "answer__text");
  response.split(/\n{2,}/).forEach((para) => text.appendChild(el("p", null, para)));
  body.appendChild(text);

  if (citation.length) body.appendChild(renderSources(citation));
  if (reasoning) body.appendChild(renderReasoning(reasoning));

  const actions = el("div", "answer__actions");
  actions.appendChild(renderCopyButton(response));
  body.appendChild(actions);

  if (scroll) scrollToLatest(false);
}

function renderError(answerEl, message, onRetry) {
  const body = answerShell(answerEl, "error");
  const block = el("div", "error-block");
  block.setAttribute("role", "alert");
  const head = el("div", "error-block__head");
  head.append(icon("alert"), el("p", "error-block__text", message));
  const retry = el("button", "btn-secondary btn-sm btn-danger", "Retry");
  retry.type = "button";
  retry.addEventListener("click", onRetry);
  block.append(head, retry);
  body.appendChild(block);
  scrollToLatest(false);
}

// ---------- Sending ----------
function setBusy(value) {
  busy = value;
  updateChatState();
}

async function runTurn(answerEl, text, contractName) {
  renderLoading(answerEl);
  setBusy(true);
  try {
    const result = await askWebhook(text);
    renderAnswer(answerEl, result);
    // Saved after the answer is on screen; failures are only logged
    saveChatMessage({ contractName, question: text, ...result });
  } catch (err) {
    // Retry re-sends the same question through the same request
    renderError(answerEl, describeError(err, "chat"), () => {
      if (!busy && !ingesting && contractReady) runTurn(answerEl, text, contractName);
    });
  } finally {
    setBusy(false);
    if (!chatInput.disabled) chatInput.focus();
  }
}

async function send(text) {
  text = text.trim();
  if (!text || busy || ingesting || !contractReady) return false;
  const answerEl = createTurn(text);
  await runTurn(answerEl, text, currentContractName || UNTITLED_CONTRACT);
  return true;
}

// ---------- Composer ----------
function autoResize() {
  chatInput.style.height = "auto";
  chatInput.style.height = chatInput.scrollHeight + "px";
}

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (busy || ingesting || !contractReady) return;
  const text = chatInput.value;
  if (!text.trim()) return;
  chatInput.value = "";
  autoResize();
  send(text);
});

// Enter sends, Shift+Enter adds a new line
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});
chatInput.addEventListener("input", () => {
  autoResize();
  updateChatState();
});

// Suggested questions go through the same path as typed ones
suggestionBtns.forEach((btn) =>
  btn.addEventListener("click", () => send(btn.textContent))
);

// ---------- Mobile view switch (Document / Assistant) ----------
const tabs = { document: $("tab-document"), assistant: $("tab-assistant") };

function showView(view) {
  app.dataset.view = view;
  Object.entries(tabs).forEach(([name, tab]) =>
    tab.setAttribute("aria-selected", String(name === view))
  );
}
Object.entries(tabs).forEach(([name, tab]) =>
  tab.addEventListener("click", () => showView(name))
);

render();
