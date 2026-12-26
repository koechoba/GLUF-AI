require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
const { isUuid, normalizeChatTitle, normalizeMessages, normalizeMemory } = require("./lib/validation");

const app = express();
const PORT = process.env.PORT || 3000;

const API_KEY = process.env.OPENROUTER_API_KEY;
const MODEL = process.env.OPENROUTER_MODEL || "openrouter/free";
const API_URL = "https://openrouter.ai/api/v1/chat/completions";

const allowedOrigins = new Set((process.env.ALLOWED_ORIGINS || "https://gluf-ai.onrender.com,http://localhost:3000,http://127.0.0.1:3000").split(",").map(value => value.trim()).filter(Boolean));
app.use(cors({
  origin(origin, callback) { return callback(null, !origin || allowedOrigins.has(origin)); },
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));

app.use(express.json({ limit: "12mb" }));
app.use(express.static(__dirname + "/public"));

const pool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
}) : null;
const authBaseUrl = process.env.NEON_AUTH_BASE_URL || "";
const authIssuer = authBaseUrl ? new URL(authBaseUrl).origin : "";
const jwksPromise = process.env.NEON_AUTH_JWKS_URL
  ? import("jose").then(({ createRemoteJWKSet }) => createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL)))
  : null;

app.get("/api/health", (req, res) => {
  res.json({
    name: "GLUF AI",
    status: "online",
    provider: "OpenRouter",
    databaseConfigured: Boolean(pool),
    authenticationConfigured: Boolean(jwksPromise && authIssuer)
  });
});

app.post("/api/chat", async (req, res) => {
  const body = req.body || {};
  const message =
    typeof body.message === "string" ? body.message.trim() : "";
  const attachment = body.attachment;

  if (!message && !attachment) {
    return res.status(400).json({
      error: "Please enter a message or attach a file."
    });
  }

  if (message.length > 4000) {
    return res.status(400).json({
      error: "Please keep your message under 4000 characters."
    });
  }

  if (!API_KEY) {
    console.error("Missing OPENROUTER_API_KEY environment variable.");

    return res.status(503).json({
      error: "GLUF AI is not configured yet. Please check the server environment settings."
    });
  }

  let effectiveMessage = message;
  let attachmentPart = null;

  if (attachment) {
    const allowedImages = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif"
    ];

    const allowedText = [
      "text/plain",
      "text/markdown",
      "text/csv",
      "application/json"
    ];

    const isImage =
      typeof attachment.type === "string" &&
      allowedImages.includes(attachment.type);

    const isPdf = attachment.type === "application/pdf";
    const isText =
      typeof attachment.type === "string" &&
      allowedText.includes(attachment.type);

    if (
      typeof attachment.name !== "string" ||
      typeof attachment.data !== "string" ||
      attachment.data.length > 10 * 1024 * 1024 ||
      !(isImage || isPdf || isText)
    ) {
      return res.status(400).json({
        error: "Unsupported file. Choose an image, PDF, TXT, MD, CSV, or JSON file under 7 MB."
      });
    }

    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(attachment.data)) {
      return res.status(400).json({
        error: "The selected file data is invalid."
      });
    }

    if (isText) {
      const fileText = Buffer
        .from(attachment.data, "base64")
        .toString("utf8");

      if (fileText.length > 500000) {
        return res.status(400).json({
          error: "That text document is too large to analyze."
        });
      }

      effectiveMessage =
        (effectiveMessage || "Please analyze this document.") +
        "\n\nDocument: " + attachment.name.slice(0, 150) +
        "\n\n" + fileText;
    } else if (isImage) {
      attachmentPart = {
        type: "image_url",
        image_url: {
          url: "data:" +
            attachment.type +
            ";base64," +
            attachment.data
        }
      };

      effectiveMessage =
        effectiveMessage || "Please describe and analyze this image.";
    } else if (isPdf) {
      attachmentPart = {
        type: "file",
        file: {
          filename: attachment.name.slice(0, 150),
          file_data: attachment.data
        }
      };

      effectiveMessage =
        effectiveMessage || "Please analyze this PDF document.";
    }
  }

  const history = Array.isArray(body.history)
    ? body.history
    : [];

  const safeHistory = history
    .filter(item =>
      item &&
      ["user", "assistant"].includes(item.role) &&
      typeof item.text === "string"
    )
    .slice(-10)
    .map(item => ({
      role: item.role,
      content: item.text.slice(0, 1000)
    }));

  const memory =
    typeof body.memory === "string"
      ? body.memory.slice(0, 5000)
      : "";

  const systemPrompt =
    "You are GLUF AI, a helpful, honest, friendly general-purpose AI assistant. " +
    "Answer the user's latest message clearly and accurately. " +
    "Use relevant conversation history and memory when provided. " +
    "If you are uncertain, say so. Do not invent facts.";

  const messages = [
    {
      role: "system",
      content: systemPrompt +
        (memory ? "\n\nRelevant remembered information:\n" + memory : "")
    },
    ...safeHistory,
    {
      role: "user",
      content: attachmentPart
        ? [
            { type: "text", text: effectiveMessage },
            attachmentPart
          ]
        : effectiveMessage
    }
  ];

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + API_KEY,
        "Content-Type": "application/json",
        "X-OpenRouter-Title": "GLUF AI"
      },
      body: JSON.stringify({
        model: MODEL,
        messages,
        temperature: 0.7,
        max_tokens: 1200
      }),
      signal: AbortSignal.timeout(60000)
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      const providerMessage =
        result.error?.message ||
        result.message ||
        "Unknown provider error";

      console.error(
        "OpenRouter request failed:",
        response.status,
        providerMessage
      );

      if (response.status === 401 || response.status === 403) {
        return res.status(502).json({
          error: "OpenRouter rejected the API key or access. Check your key and account."
        });
      }

      if (response.status === 429) {
        return res.status(502).json({
          error: "The AI provider's usage limit has been reached. Please try later or check your OpenRouter account limits."
        });
      }

      return res.status(502).json({
        error: "OpenRouter could not complete the request. Check the server logs for details."
      });
    }

    const reply = result.choices?.[0]?.message?.content;

    if (typeof reply !== "string" || !reply.trim()) {
      console.error(
        "OpenRouter returned no text:",
        JSON.stringify(result).slice(0, 1500)
      );

      return res.status(502).json({
        error: "The AI provider returned no text. Please try again."
      });
    }

    return res.json({ reply: reply.trim() });

  } catch (error) {
    console.error(
      "OpenRouter connection failed:",
      error.name,
      error.message
    );

    if (error.name === "TimeoutError" ||
        error.name === "AbortError") {
      return res.status(504).json({
        error: "The AI request timed out. Please try again."
      });
    }

    return res.status(502).json({
      error: "GLUF AI could not connect to the AI provider. Please try again."
    });
  }
});


app.get("/api/config", (req, res) => {
  res.set("Cache-Control", "no-store");
  let neonDatabaseUrl = null;
  if (authBaseUrl) {
    const databaseUrl = new URL(authBaseUrl);
    databaseUrl.hostname = databaseUrl.hostname.replace(".neonauth.", ".");
    if (databaseUrl.pathname.endsWith("/auth")) {
      databaseUrl.pathname = databaseUrl.pathname.slice(0, -"/auth".length);
    }
    neonDatabaseUrl = databaseUrl.origin + databaseUrl.pathname;
  }
  res.json({
    neonAuthUrl: process.env.NEON_AUTH_BASE_URL || null,
    neonDatabaseUrl
  });
});

function requireUser(req, res, next) {
  (async () => {
    if (!pool) return res.status(503).json({ error: "Cloud storage is not configured." });
    if (!jwksPromise || !authIssuer) return res.status(503).json({ error: "Authentication is not configured." });
    const match = (req.get("authorization") || "").match(/^Bearer\\s+(.+)$/i);
    if (!match) return res.status(401).json({ error: "Please sign in first." });
    try {
      const [{ jwtVerify }, jwks] = await Promise.all([import("jose"), jwksPromise]);
      const { payload } = await jwtVerify(match[1], jwks, { issuer: authIssuer });
      if (!isUuid(payload.sub)) return res.status(401).json({ error: "Invalid account session." });
      req.user = { id: payload.sub };
      return next();
    } catch (error) {
      console.warn("Cloud API rejected an invalid session:", error.code || error.name);
      return res.status(401).json({ error: "Your session is invalid or expired. Please sign in again." });
    }
  })().catch(next);
}

async function withUserTransaction(userId, callback) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    const result = await callback(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

function validChatId(req, res) {
  if (isUuid(req.params.chatId)) return true;
  res.status(400).json({ error: "Invalid conversation ID." });
  return false;
}

app.get("/api/cloud/chats", requireUser, async (req, res, next) => {
  try {
    const chats = await withUserTransaction(req.user.id, async db => {
      const result = await db.query(
        "SELECT id, title, created_at, updated_at FROM public.chats WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100",
        [req.user.id]
      );
      return result.rows;
    });
    res.json({ chats });
  } catch (error) { next(error); }
});

app.post("/api/cloud/chats", requireUser, async (req, res, next) => {
  try {
    const title = normalizeChatTitle(req.body?.title);
    const chat = await withUserTransaction(req.user.id, async db => {
      const result = await db.query(
        "INSERT INTO public.chats (user_id, title) VALUES ($1, $2) RETURNING id, title, created_at, updated_at",
        [req.user.id, title]
      );
      return result.rows[0];
    });
    res.status(201).json({ chat });
  } catch (error) { next(error); }
});

app.get("/api/cloud/chats/:chatId/messages", requireUser, async (req, res, next) => {
  if (!validChatId(req, res)) return;
  try {
    const messages = await withUserTransaction(req.user.id, async db => {
      const owned = await db.query("SELECT id FROM public.chats WHERE id = $1 AND user_id = $2", [req.params.chatId, req.user.id]);
      if (!owned.rowCount) return null;
      const result = await db.query(
        "SELECT role, content, created_at FROM public.messages WHERE chat_id = $1 ORDER BY created_at ASC LIMIT 2000",
        [req.params.chatId]
      );
      return result.rows.map(item => ({ role: item.role, text: item.content, created_at: item.created_at }));
    });
    if (messages === null) return res.status(404).json({ error: "Conversation not found." });
    res.json({ messages });
  } catch (error) { next(error); }
});

app.post("/api/cloud/chats/:chatId/messages", requireUser, async (req, res, next) => {
  if (!validChatId(req, res)) return;
  let messages;
  try { messages = normalizeMessages(req.body?.messages); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  if (!messages.length) return res.json({ saved: 0 });
  try {
    const saved = await withUserTransaction(req.user.id, async db => {
      const owned = await db.query("SELECT id FROM public.chats WHERE id = $1 AND user_id = $2 FOR UPDATE", [req.params.chatId, req.user.id]);
      if (!owned.rowCount) return null;
      for (const message of messages) {
        await db.query("INSERT INTO public.messages (chat_id, role, content) VALUES ($1, $2, $3)", [req.params.chatId, message.role, message.content]);
      }
      await db.query("UPDATE public.chats SET updated_at = now() WHERE id = $1 AND user_id = $2", [req.params.chatId, req.user.id]);
      return messages.length;
    });
    if (saved === null) return res.status(404).json({ error: "Conversation not found." });
    res.json({ saved });
  } catch (error) { next(error); }
});

app.delete("/api/cloud/chats/:chatId", requireUser, async (req, res, next) => {
  if (!validChatId(req, res)) return;
  try {
    const deleted = await withUserTransaction(req.user.id, async db => {
      const result = await db.query("DELETE FROM public.chats WHERE id = $1 AND user_id = $2", [req.params.chatId, req.user.id]);
      return result.rowCount > 0;
    });
    if (!deleted) return res.status(404).json({ error: "Conversation not found." });
    res.json({ deleted: true });
  } catch (error) { next(error); }
});

app.get("/api/cloud/memory", requireUser, async (req, res, next) => {
  try {
    const memory = await withUserTransaction(req.user.id, async db => {
      const result = await db.query("SELECT memory FROM public.user_memories WHERE user_id = $1", [req.user.id]);
      return result.rows[0]?.memory || "";
    });
    res.json({ memory });
  } catch (error) { next(error); }
});

app.put("/api/cloud/memory", requireUser, async (req, res, next) => {
  let memory;
  try { memory = normalizeMemory(req.body?.memory); }
  catch (error) { return res.status(400).json({ error: error.message }); }
  try {
    await withUserTransaction(req.user.id, async db => {
      await db.query(
        "INSERT INTO public.user_memories (user_id, memory, updated_at) VALUES ($1, $2, now()) ON CONFLICT (user_id) DO UPDATE SET memory = EXCLUDED.memory, updated_at = now()",
        [req.user.id, memory]
      );
    });
    res.json({ saved: true, memory });
  } catch (error) { next(error); }
});

app.use((error, req, res, next) => {
  console.error("GLUF AI request failed:", error.message);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: "The server could not complete that request." });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("GLUF AI server running on port " + PORT);
  console.log("AI provider: OpenRouter");
  console.log("Configured model: " + MODEL);
});