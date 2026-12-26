const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function isUuid(value) { return typeof value === "string" && UUID_RE.test(value); }
function normalizeChatTitle(value) {
  if (typeof value !== "string") return "New Chat";
  return value.trim().slice(0, 120) || "New Chat";
}
function normalizeMessages(value) {
  if (!Array.isArray(value)) throw new TypeError("Messages must be an array.");
  if (value.length > 50) throw new RangeError("A maximum of 50 messages can be saved at once.");
  return value.filter(item => item && ["user", "assistant"].includes(item.role) && typeof item.text === "string")
    .map(item => {
      if (item.text.length > 50000) throw new RangeError("A message is too large to save.");
      return { role: item.role, content: item.text };
    });
}
function normalizeMemory(value) {
  if (typeof value !== "string") throw new TypeError("Memory must be text.");
  return value.slice(-5000);
}
module.exports = { isUuid, normalizeChatTitle, normalizeMessages, normalizeMemory };
