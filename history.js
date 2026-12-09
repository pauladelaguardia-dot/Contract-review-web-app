// ---------- Chat history panel ----------
// Lives in the assistant pane: History opens a list of contracts (from the
// chat_contract_summaries view), and choosing one shows its saved
// conversation, rendered with the same components as the live chat.
// Unlike saving, this view shows load errors, with a Retry.
(() => {
  const byId = (id) => document.getElementById(id);

  const pane = byId("pane-assistant");
  const chatView = byId("chat-view");
  const historyView = byId("history-view");
  const historyBody = byId("history-body");
  const historyFootnote = byId("history-footnote");
  const openBtn = byId("history-open");
  const backBtn = byId("history-back");
  const title = byId("assistant-title");

  const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  let mode = "chat"; // "chat" | "list" | "conversation"
  let requestId = 0; // ignores answers to requests the user has moved away from

  function formatWhen(iso) {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "" : when.format(date);
  }

  function setMode(next, heading, backLabel) {
    mode = next;
    const inHistory = next !== "chat";
    pane.classList.toggle("is-history", inHistory);
    chatView.hidden = inHistory;
    historyView.hidden = !inHistory;
    openBtn.hidden = inHistory;
    backBtn.hidden = !inHistory;
    if (backLabel) {
      backBtn.setAttribute("aria-label", backLabel);
      backBtn.dataset.tooltip = backLabel;
    }
    title.textContent = heading;
    title.title = inHistory ? heading : "";
    historyFootnote.hidden = true;
  }

  function showChat() {
    requestId++;
    setMode("chat", "Assistant");
    historyBody.replaceChildren();
    openBtn.focus();
  }

  // ---------- States ----------
  function renderLoading(rows) {
    const list = el("div", "history-loading");
    list.setAttribute("aria-busy", "true");
    list.appendChild(el("p", "sr-only", "Loading chat history…"));
    for (let i = 0; i < rows; i++) {
      const card = el("div", "history-skeleton");
      card.append(el("span", "skeleton-line"), el("span", "skeleton-line"));
      list.appendChild(card);
    }
    historyBody.replaceChildren(list);
  }

  function renderEmpty(heading, text) {
    const empty = el("div", "thread-empty");
    const iconTile = el("span", "thread-empty__icon");
    iconTile.setAttribute("aria-hidden", "true");
    iconTile.appendChild(icon("history"));
    empty.append(iconTile, el("p", "thread-empty__title", heading), el("p", "thread-empty__text", text));
    historyBody.replaceChildren(empty);
  }

  function renderLoadError(message, onRetry) {
    const block = el("div", "error-block");
    block.setAttribute("role", "alert");
    const head = el("div", "error-block__head");
    head.append(icon("alert"), el("p", "error-block__text", message));
    const retry = el("button", "btn-secondary btn-sm btn-danger", "Retry");
    retry.type = "button";
    retry.addEventListener("click", onRetry);
    block.append(head, retry);
    historyBody.replaceChildren(block);
  }

  // ---------- Contract list ----------
  async function openList() {
    const id = ++requestId;
    setMode("list", "Chat history", "Back to chat");
    renderLoading(4);
    try {
      const rows = await fetchContractSummaries();
      if (id !== requestId) return;
      renderList(rows || []);
    } catch (err) {
      if (id !== requestId) return;
      console.error("[chat history] Could not load the list:", err);
      renderLoadError("Couldn't load chat history. Check your connection and try again.", openList);
    }
  }

  function renderList(rows) {
    if (!rows.length) {
      renderEmpty("No chat history yet", "Questions you ask about a contract are saved here, grouped by contract.");
      return;
    }
    const list = el("ul", "history-list");
    rows.forEach((row) => {
      const item = el("li");
      const btn = el("button", "history-item");
      btn.type = "button";

      const main = el("span", "history-item__main");
      const name = el("span", "history-item__name", row.contract_name);
      name.title = row.contract_name;
      const count = row.question_count === 1 ? "1 question" : `${row.question_count} questions`;
      main.append(name, el("span", "history-item__meta", `${count} · ${formatWhen(row.last_message_at)}`));
      btn.appendChild(main);

      if (row.contract_name === currentContractName) {
        btn.appendChild(el("span", "badge badge--info", "Current"));
      }
      btn.appendChild(icon("chevron")).classList.add("history-item__chevron");
      btn.addEventListener("click", () => openConversation(row.contract_name));

      item.appendChild(btn);
      list.appendChild(item);
    });
    historyBody.replaceChildren(list);
    historyBody.scrollTop = 0;
  }

  // ---------- One contract's conversation ----------
  async function openConversation(contractName) {
    const id = ++requestId;
    setMode("conversation", contractName, "Back to chat history");
    renderLoading(2);
    try {
      const rows = await fetchContractMessages(contractName);
      if (id !== requestId) return;
      if (!rows.length) {
        renderEmpty("No saved messages", "Nothing has been saved for this contract yet.");
        return;
      }
      const thread = el("div", "messages history-thread");
      rows.forEach((row) => thread.appendChild(buildSavedTurn(row)));
      historyBody.replaceChildren(thread);
      historyBody.scrollTop = historyBody.scrollHeight;

      historyFootnote.textContent =
        contractName === currentContractName
          ? "This is the contract you're reviewing. Go back to the chat to keep asking."
          : "Saved conversation. Upload this contract again to continue it.";
      historyFootnote.hidden = false;
    } catch (err) {
      if (id !== requestId) return;
      console.error("[chat history] Could not load the conversation:", err);
      renderLoadError("Couldn't load this conversation. Check your connection and try again.", () =>
        openConversation(contractName)
      );
    }
  }

  // ---------- Wiring ----------
  openBtn.addEventListener("click", openList);
  backBtn.addEventListener("click", () => (mode === "conversation" ? openList() : showChat()));

  // A message saved while the list is open shows up without a manual refresh
  document.addEventListener("chat-history:saved", () => {
    if (mode === "list") openList();
  });
})();
