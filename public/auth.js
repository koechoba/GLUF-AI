import { createAuthClient, SupabaseAuthAdapter } from "https://esm.sh/@neon/auth@0.9.0?bundle";

(async function initializeGlufAuth() {
  const box = document.createElement("div");
  box.id = "gluf-auth";
  box.style.cssText = "padding:8px 0;text-align:left;background:transparent;color:white";
  box.innerHTML = `
    <span id="gluf-auth-status">Connecting to account service...</span>
    <div>
      <button id="gluf-signin" type="button">Sign In</button>
      <button id="gluf-register" type="button">Create Account</button>
      <button id="gluf-signout" type="button" hidden>Sign Out</button>
    </div>
    <form id="gluf-auth-form" hidden style="padding:12px 0">
      <input id="gluf-email" type="email" autocomplete="email" placeholder="Email address" required>
      <input id="gluf-password" type="password" autocomplete="current-password" placeholder="Password (at least 8 characters)" minlength="8" required>
      <button id="gluf-submit" type="submit">Continue</button>
      <button id="gluf-cancel" type="button">Cancel</button>
      <p id="gluf-auth-message" role="status"></p>
    </form>
  `;
  const slot = document.getElementById("gluf-account-slot");
  if (!slot) return console.error("GLUF AI: Account section not found.");
  slot.appendChild(box);

  const form = box.querySelector("#gluf-auth-form");
  const status = box.querySelector("#gluf-auth-status");
  const message = box.querySelector("#gluf-auth-message");
  const signInButton = box.querySelector("#gluf-signin");
  const registerButton = box.querySelector("#gluf-register");
  const signOutButton = box.querySelector("#gluf-signout");
  const submitButton = box.querySelector("#gluf-submit");
  let mode = "login";
  let client;

  function publishSession(session) {
    const userId = session?.user?.id || null;
    const oldUserId = localStorage.getItem("gluf_ai_cloud_owner");
    if (userId && oldUserId && oldUserId !== userId) {
      localStorage.removeItem("gluf_ai_cloud_chat_id");
    }
    if (userId) localStorage.setItem("gluf_ai_cloud_owner", userId);
    status.textContent = session?.user?.email ? "Signed in: " + session.user.email : "Not signed in";
    signInButton.hidden = Boolean(session?.user);
    registerButton.hidden = Boolean(session?.user);
    signOutButton.hidden = !session?.user;
    window.dispatchEvent(new CustomEvent("gluf:auth-changed", {
      detail: { signedIn: Boolean(session?.user), userId }
    }));
  }

  async function readSession() {
    const result = await client.getSession();
    if (result.error) throw result.error;
    return result.data?.session || null;
  }

  function showForm(nextMode) {
    mode = nextMode;
    form.hidden = false;
    message.textContent = "";
    box.querySelector("#gluf-password").autocomplete = mode === "login" ? "current-password" : "new-password";
    submitButton.textContent = mode === "login" ? "Sign In" : "Create Account";
  }

  signInButton.addEventListener("click", () => showForm("login"));
  registerButton.addEventListener("click", () => showForm("register"));
  box.querySelector("#gluf-cancel").addEventListener("click", () => { form.hidden = true; });

  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    try {
      const result = await client.signOut();
      if (result.error) throw result.error;
      publishSession(null);
      message.textContent = "";
    } catch (error) {
      message.textContent = error.message || "Could not sign out.";
    } finally {
      signOutButton.disabled = false;
    }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    submitButton.disabled = true;
    message.textContent = "Please wait...";
    try {
      const email = box.querySelector("#gluf-email").value.trim();
      const password = box.querySelector("#gluf-password").value;
      const result = mode === "register"
        ? await client.signUp({ email, password })
        : await client.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      const session = result.data?.session || await readSession();
      if (mode === "register" && !session) {
        message.textContent = "Account created. Check your email for the verification code.";
      } else {
        message.textContent = "Success!";
        form.hidden = true;
        publishSession(session);
      }
    } catch (error) {
      message.textContent = error.message || "Authentication failed. Please try again.";
    } finally {
      submitButton.disabled = false;
    }
  });

  try {
    const response = await fetch("/api/config", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Could not load GLUF AI configuration.");
    const config = await response.json();
    if (!config.neonAuthUrl) throw new Error("Neon authentication is not configured on this service.");
    client = createAuthClient(config.neonAuthUrl, { adapter: SupabaseAuthAdapter() });
    window.GLUF_AUTH_CLIENT = client;
    publishSession(await readSession());
  } catch (error) {
    status.textContent = "Account service unavailable";
    message.textContent = error.message || "Could not connect to the account service.";
    console.error("GLUF AI authentication initialization failed:", error);
  }
})();
