window.GLUF_CLOUD = { ready: true };

async function glufCloudRequest(path, options = {}) {
  const client = window.GLUF_AUTH_CLIENT;
  if (!client) throw new Error("Account service is not ready.");
  const { data, error } = await client.getSession();
  if (error) throw error;
  const token = data?.session?.access_token;
  if (!token) throw new Error("Please sign in first.");
  const response = await fetch(path, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      Authorization: "Bearer " + token,
      ...(options.headers || {})
    }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Cloud request failed.");
  return result;
}

window.GLUF_CLOUD.listChats = async function () {
  const result = await glufCloudRequest("/api/cloud/chats");
  return result.chats || [];
};
window.GLUF_CLOUD.createChat = async function (title) {
  const result = await glufCloudRequest("/api/cloud/chats", {
    method: "POST", body: JSON.stringify({ title: title || "New Chat" })
  });
  return result.chat;
};
window.GLUF_CLOUD.saveMessages = async function (chatId, messages) {
  return glufCloudRequest("/api/cloud/chats/" + encodeURIComponent(chatId) + "/messages", {
    method: "POST", body: JSON.stringify({ messages })
  });
};
window.GLUF_CLOUD.openChat = async function (chatId) {
  const result = await glufCloudRequest("/api/cloud/chats/" + encodeURIComponent(chatId) + "/messages");
  return result.messages || [];
};
window.GLUF_CLOUD.deleteChat = async function (chatId) {
  return glufCloudRequest("/api/cloud/chats/" + encodeURIComponent(chatId), { method: "DELETE" });
};
window.GLUF_CLOUD.getMemory = async function () {
  const result = await glufCloudRequest("/api/cloud/memory");
  return result.memory || "";
};
window.GLUF_CLOUD.saveMemory = async function (memory) {
  return glufCloudRequest("/api/cloud/memory", {
    method: "PUT", body: JSON.stringify({ memory })
  });
};
