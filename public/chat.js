(() => {
  if (document.getElementById("sfk-chat") || document.querySelector('link[href="/chat.css"]')) return;
  if (/^\/(oauth\/|beta\/connect-ai(\/|$))/.test(location.pathname)) return;
  const started = Date.now();
  let answers = null;
  const session = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "";
  const logged = new Set();

  const root = document.createElement("div");
  root.id = "sfk-chat";
  root.innerHTML = `<button class="sfk-chat-toggle" type="button" aria-expanded="false" aria-controls="sfk-chat-panel" aria-label="Questions? Chat with us" title="Questions? Chat with us">Chat</button>`;

  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "/chat.css";
  css.addEventListener("load", () => document.body.append(root), { once: true });
  document.head.append(css);

  const toggle = root.querySelector(".sfk-chat-toggle");
  let panel = null;
  let form = null;
  let message = null;
  let status = null;
  let suggestions = null;
  let sent = null;
  let announce = null;

  function buildPanel() {
    panel = document.createElement("section");
    panel.className = "sfk-chat-panel";
    panel.id = "sfk-chat-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-labelledby", "sfk-chat-title");
    panel.hidden = true;
    panel.innerHTML = `
      <div class="sfk-chat-head">
        <h2 id="sfk-chat-title">Ask us anything</h2>
        <button class="sfk-chat-close" type="button" aria-label="Close chat">\u00d7</button>
      </div>
      <form novalidate>
        <div class="sfk-chat-thread">
          <label for="sfk-chat-message">Your question</label>
          <textarea id="sfk-chat-message" name="message" rows="3" maxlength="4000" required></textarea>
          <p class="sfk-chat-field-error" id="sfk-chat-message-error" role="alert" hidden></p>
          <div class="sfk-chat-answers" aria-live="polite"></div>
        </div>
        <div class="sfk-chat-composer">
          <label for="sfk-chat-email">Your email, for our reply</label>
          <input id="sfk-chat-email" name="email" type="email" autocomplete="email" required />
          <p class="sfk-chat-field-error" id="sfk-chat-email-error" role="alert" hidden></p>
          <input class="sfk-chat-trap" name="company" tabindex="-1" autocomplete="off" aria-hidden="true" />
          <p class="sfk-chat-status" role="status"></p>
          <button class="sfk-chat-send" type="submit">Send</button>
          <p class="sfk-chat-note">A person reads every message and replies by email.</p>
        </div>
      </form>
      <div class="sfk-chat-sent" hidden>
        <h3 id="sfk-chat-sent-title" tabindex="-1">Message sent</h3>
        <p class="sfk-chat-sent-reply"></p>
        <div class="sfk-chat-sent-actions">
          <button class="sfk-chat-again" type="button">Send another</button>
          <button class="sfk-chat-done" type="button">Close</button>
        </div>
      </div>
      <p class="sfk-chat-announce" role="status"></p>`;
    root.append(panel);
    form = panel.querySelector("form");
    import("/quoted-fields.js").catch(() => {});
    message = form.elements.message;
    status = panel.querySelector(".sfk-chat-status");
    suggestions = panel.querySelector(".sfk-chat-answers");
    sent = panel.querySelector(".sfk-chat-sent");
    announce = panel.querySelector(".sfk-chat-announce");
    panel.querySelector(".sfk-chat-close").addEventListener("click", () => setOpen(false));
    panel.querySelector(".sfk-chat-done").addEventListener("click", () => setOpen(false));
    panel.querySelector(".sfk-chat-again").addEventListener("click", () => {
      showForm();
      message.focus();
    });
    panel.addEventListener("keydown", trapTab);
    message.addEventListener("input", showAnswers);
    form.addEventListener("input", (event) => fieldError(event.target, ""));
    form.addEventListener("submit", submit);
    if (location.pathname.startsWith("/beta"))
      fetch("/api/beta/session", { credentials: "same-origin" })
        .then((response) => (response.ok ? response.json() : null))
        .then((session) => {
          const address = session?.userEmail || session?.ownerEmail;
          if (!address) return;
          const field = form.elements.email;
          form.dataset.signedIn = "";
          field.hidden = field.labels[0].hidden = true;
          form.querySelector(".sfk-chat-note").textContent = `A person reads every message and replies to ${address}.`;
        })
        .catch(() => {});
  }

  let opener = null;
  const covering = window.matchMedia("(max-width: 560px)");
  const shut = new Set();

  function setModal() {
    const modal = Boolean(panel && !panel.hidden && covering.matches);
    if (modal) panel.setAttribute("aria-modal", "true");
    else panel?.removeAttribute("aria-modal");
    root.toggleAttribute("data-modal", modal);
    document.documentElement.toggleAttribute("data-chat-modal", modal);
    for (const node of document.body.children) {
      if (!modal || node === root || node.inert) continue;
      node.inert = true;
      shut.add(node);
    }
    if (modal) return;
    for (const node of shut) node.inert = false;
    shut.clear();
  }

  function tabStops() {
    return [...panel.querySelectorAll("a[href], button, input, textarea, select")].filter(
      (node) => node.tabIndex >= 0 && !node.disabled && node.getClientRects().length
    );
  }

  function trapTab(event) {
    if (event.key !== "Tab" || panel.getAttribute("aria-modal") !== "true") return;
    const stops = tabStops();
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    if (stops.length && document.activeElement !== edge && panel.contains(document.activeElement)) return;
    event.preventDefault();
    (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
  }

  covering.addEventListener?.("change", () => {
    if (panel) setModal();
  });

  function setOpen(open) {
    if (!panel) buildPanel();
    if (open && panel.hidden && document.activeElement !== document.body) opener = document.activeElement;
    toggle.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    setModal();
    if (open) {
      message.focus();
      loadAnswers();
      return;
    }
    showForm();
    const back = opener && opener.isConnected && opener.getClientRects().length ? opener : toggle;
    opener = null;
    back.focus();
  }

  function showForm() {
    if (!sent || sent.hidden) return;
    sent.hidden = true;
    form.hidden = false;
    announce.textContent = "";
  }

  function showSent(replyTo) {
    const reply = sent.querySelector(".sfk-chat-sent-reply");
    const promise = panel.querySelector(".sfk-chat-note").textContent;
    if (replyTo) {
      const address = document.createElement("strong");
      address.textContent = replyTo;
      reply.replaceChildren("We\u2019ll reply to ", address, `. ${promise}`);
    } else reply.textContent = promise;
    form.hidden = true;
    sent.hidden = false;
    announce.textContent = `Message sent. ${reply.textContent}`;
    sent.querySelector("h3").focus();
  }

  async function loadAnswers() {
    if (answers) return;
    answers = [];
    try {
      const response = await fetch("/api/support/answers");
      if (response.ok) {
        const payload = await response.json();
        answers = payload.answers || [];
        if (payload.replyPromise) panel.querySelector(".sfk-chat-note").textContent = payload.replyPromise;
      }
    } catch {}
    showAnswers();
  }

  function match(query) {
    const text = ` ${query.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")} `;
    return answers
      .map((entry) => ({
        entry,
        score: entry.keywords.filter((word) => text.includes(` ${word} `) || text.includes(` ${word}s `)).length
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .map((item) => item.entry);
  }

  function logShown(entries) {
    const fresh = entries.map((entry) => entry.id).filter((id) => id && !logged.has(id));
    if (!session || !fresh.length) return;
    fresh.forEach((id) => logged.add(id));
    fetch("/api/support/answers/shown", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ session, ids: fresh }),
      keepalive: true
    }).catch(() => {});
  }

  function showAnswers() {
    const shown = match(message.value);
    logShown(shown);
    suggestions.replaceChildren(
      ...shown.map((entry) => {
        const item = document.createElement("div");
        item.className = "sfk-chat-answer";
        const title = document.createElement("strong");
        title.textContent = entry.question;
        const body = document.createElement("p");
        body.textContent = `${entry.answer} `;
        const more = document.createElement("a");
        more.href = entry.link;
        more.textContent = "Read more";
        body.append(more);
        item.append(title, body);
        return item;
      })
    );
  }

  toggle.addEventListener("click", () => setOpen(!panel || panel.hidden));
  root.addEventListener("click", (event) => {
    if (event.target === root && root.hasAttribute("data-modal")) setOpen(false);
  });
  for (const link of document.querySelectorAll("[data-chat-open]")) link.setAttribute("aria-haspopup", "dialog");
  document.addEventListener("click", (event) => {
    if (!event.target.closest?.("[data-chat-open]")) return;
    event.preventDefault();
    setOpen(true);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && panel && !panel.hidden) setOpen(false);
  });

  function fieldError(field, text) {
    const box = field && document.getElementById(`${field.id}-error`);
    if (!box) return;
    box.textContent = text;
    box.hidden = !text;
    if (text) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", box.id);
    } else {
      field.removeAttribute("aria-invalid");
      field.removeAttribute("aria-describedby");
    }
  }

  function showError(text) {
    status.replaceChildren(
      ...text.split(/([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/).map((part, index) => {
        if (index % 2 === 0) return part;
        const link = document.createElement("a");
        link.href = `mailto:${part}`;
        link.textContent = part;
        return link;
      })
    );
  }

  async function submit(event) {
    event.preventDefault();
    const email = form.elements.email;
    const problem = !message.value.trim()
      ? [message, "Write your question first."]
      : !("signedIn" in form.dataset) && (!email.checkValidity() || !email.value)
        ? [email, email.value ? "Enter a full email address." : "Enter your email so we can reply."]
        : null;
    fieldError(message, "");
    fieldError(email, "");
    if (problem) {
      status.textContent = "";
      fieldError(...problem);
      problem[0].focus();
      return;
    }
    const send = form.querySelector(".sfk-chat-send");
    if (send.getAttribute("aria-disabled") === "true") return;
    send.setAttribute("aria-disabled", "true");
    const sentText = message.value;
    status.classList.remove("is-error");
    status.textContent = "Sending\u2026";
    try {
      const response = await fetch("/api/support/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: form.elements.email.value,
          message: sentText,
          company: form.elements.company.value,
          pagePath: location.pathname,
          chatSession: session,
          timeToSubmitMs: Date.now() - started
        })
      });
      const payload = await response.json().catch(() => ({}));
      const refused = { email: "signedIn" in form.dataset ? null : email, message }[payload.field];
      if (!response.ok && refused) {
        status.textContent = "";
        fieldError(refused, refused === email && email.value ? "Enter a full email address." : payload.error);
        refused.focus();
        return;
      }
      if (!response.ok) throw new Error(payload.error || "That didn\u2019t send. Email support@seofixkit.com instead.");
      if (message.value.startsWith(sentText)) message.value = message.value.slice(sentText.length).trimStart();
      suggestions.replaceChildren();
      status.textContent = "";
      showSent(payload.replyTo);
    } catch (error) {
      status.classList.add("is-error");
      showError(error.message || "That didn\u2019t send. Email support@seofixkit.com instead.");
    } finally {
      send.removeAttribute("aria-disabled");
    }
  }
})();
