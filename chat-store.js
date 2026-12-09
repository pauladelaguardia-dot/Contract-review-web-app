// ---------- Chat history storage (Supabase table: chat_messages) ----------
// Saving never surfaces errors to the user: the chat must keep working even
// if Supabase is unreachable. Reads (history) do report errors to the caller.

const CHAT_HISTORY_LIMIT = 200;   // latest messages loaded per contract
const CHAT_SUMMARY_LIMIT = 100;   // contracts shown in the history list
const UNTITLED_CONTRACT = "Untitled contract";

// "Master Services Agreement.pdf" -> "Master Services Agreement"
function contractNameFromFile(file) {
  const raw = file && typeof file.name === "string" ? file.name : "";
  const name = raw.replace(/\.[^./\\]+$/, "").trim();
  return name || UNTITLED_CONTRACT;
}

// Fire-and-forget: never throws, never delays the answer on screen.
function saveChatMessage({ contractName, question, response, citation, reasoning }) {
  try {
    if (!window.supabaseRest || !supabaseRest.configured) return;
    supabaseRest
      .insert("chat_messages", {
        contract_name: contractName || UNTITLED_CONTRACT,
        question,
        response,
        citation: citation && citation.length ? citation : null,
        reasoning: reasoning ? reasoning : null,
      })
      .then(() => document.dispatchEvent(new CustomEvent("chat-history:saved", { detail: { contractName } })))
      .catch((err) => console.error("[chat history] Could not save message:", err));
  } catch (err) {
    console.error("[chat history] Could not save message:", err);
  }
}

// [{ contract_name, question_count, last_message_at }], most recent first
function fetchContractSummaries() {
  return supabaseRest.select(
    "chat_contract_summaries?select=contract_name,question_count,last_message_at" +
      `&order=last_message_at.desc&limit=${CHAT_SUMMARY_LIMIT}`
  );
}

// The contract's latest messages, oldest first
async function fetchContractMessages(contractName) {
  const rows = await supabaseRest.select(
    "chat_messages?select=id,question,response,citation,reasoning,created_at" +
      `&contract_name=${supabaseRest.eq(contractName)}` +
      `&order=created_at.desc,id.desc&limit=${CHAT_HISTORY_LIMIT}`
  );
  return (rows || []).reverse();
}

// A saved row in the same shape the chat webhook answer is rendered from
function rowToResult(row) {
  return {
    response: row.response || "",
    citation: Array.isArray(row.citation) ? row.citation.filter((c) => typeof c === "string" && c.trim()) : [],
    reasoning: row.reasoning || "",
  };
}
