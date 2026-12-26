const test = require("node:test");
const assert = require("node:assert/strict");
const { isUuid, normalizeChatTitle, normalizeMessages, normalizeMemory } = require("../lib/validation");

test("validates UUID identifiers", () => {
  assert.equal(isUuid("a5b9e4b8-67f4-4c12-9a44-3a3fbe3d8a11"), true);
  assert.equal(isUuid("../chats"), false);
  assert.equal(isUuid(null), false);
});
test("normalizes chat titles", () => {
  assert.equal(normalizeChatTitle("  Hello  "), "Hello");
  assert.equal(normalizeChatTitle(""), "New Chat");
  assert.equal(normalizeChatTitle("x".repeat(200)).length, 120);
});
test("only accepts user and assistant messages", () => {
  assert.deepEqual(normalizeMessages([
    { role: "user", text: "hello" }, { role: "system", text: "no" },
    { role: "assistant", text: "hi" }, { role: "user", text: 5 }
  ]), [{ role: "user", content: "hello" }, { role: "assistant", content: "hi" }]);
});
test("rejects oversized message batches and messages", () => {
  assert.throws(() => normalizeMessages(Array.from({length:51}, () => ({role:"user",text:"x"}))), RangeError);
  assert.throws(() => normalizeMessages([{role:"user",text:"x".repeat(50001)}]), RangeError);
});
test("caps long-term memory at 5000 characters", () => {
  assert.equal(normalizeMemory("a".repeat(6000)).length, 5000);
  assert.throws(() => normalizeMemory(null), TypeError);
});
