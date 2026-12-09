// Copy this file to config.js and fill in your values. config.js is not committed.
// The app runs as a plain local file with no build step, so it can't read a
// .env file: index.html loads config.js before the other scripts instead.
//
// Use ONLY the Supabase publishable (anon) key here. Never put a service-role
// or secret key in frontend code: anyone can read this file in the browser.
window.APP_CONFIG = {
  // Supabase (Project Settings → API)
  SUPABASE_URL: "YOUR_SUPABASE_URL",
  SUPABASE_ANON_KEY: "YOUR_SUPABASE_ANON_KEY",

  // n8n webhooks (Webhook node → Production URL)
  INGEST_WEBHOOK_URL: "YOUR_INGEST_WEBHOOK_URL",
  CHAT_WEBHOOK_URL: "YOUR_CHAT_WEBHOOK_URL",
};
