// ---------- Supabase REST client (no library, no build step) ----------
// Talks to the project's REST API with the publishable key from env.js.
// Every request runs as the public (anon) role, so the tables' RLS policies
// decide what is allowed: insert into feedback; insert and read chat_messages.
(() => {
  const env = window.APP_ENV || {};
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = String(env.SUPABASE_PUBLISHABLE_KEY || "");
  const configured = /^https:\/\/.+/.test(baseUrl) && key.length > 0;

  if (!configured) {
    console.warn("[supabase] Not configured: copy env.example.js to env.js and add the URL and publishable key.");
  }

  async function request(path, { method = "GET", body, prefer } = {}) {
    if (!configured) throw new Error("Supabase is not configured.");

    const headers = { apikey: key, Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (prefer) headers.Prefer = prefer;

    const res = await fetch(`${baseUrl}/rest/v1/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (!res.ok) {
      let detail = "";
      try {
        detail = (await res.json()).message || "";
      } catch {
        /* no JSON body */
      }
      const err = new Error(detail || `Supabase request failed (HTTP ${res.status}).`);
      err.status = res.status;
      throw err;
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  // Value for a PostgREST equality filter. Everything after "eq." is matched
  // literally (commas, dots and parentheses included), so it only needs URL-encoding.
  function eq(value) {
    return "eq." + encodeURIComponent(String(value));
  }

  window.supabaseRest = {
    configured,
    eq,
    // return=minimal: the insert needs no read access to the table
    insert: (table, row) => request(table, { method: "POST", body: row, prefer: "return=minimal" }),
    select: (pathAndQuery) => request(pathAndQuery),
  };
})();
