const { chromium } = require("playwright"),
  assert = require("assert"),
  vm = require("vm"),
  fs = require("fs");
(async () => {
  const env = {
    DEFAULTS: { TIMEZONE: "Asia/Tokyo" },
    SYSTEM_BASE_PROMPT: "base",
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: () => "2026-12-29 05:00",
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => ({ OPENAI_API_KEY: "x", OPENAI_MODEL: "gpt" })[k],
      }),
    },
    positiveIntOr_: (v, d) => v || d,
    trimContextText_: (text, n) => ({
      text: text.slice(0, n),
      truncated: text.length > n,
    }),
    sanitizeModelName_: (v) => v || "",
    normalizeGeminiContents_: (messages, t) =>
      messages
        .concat([{ role: "user", text: t }])
        .map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    callGemini_: (cfg, opts) => {
      env.last = opts;
      return { model: opts.model, text: "Gem replies" };
    },
    UrlFetchApp: {
      fetch: (url, opt) => {
        env.last = JSON.parse(opt.payload);
        return {
          getResponseCode: () => 200,
          getContentText: () =>
            JSON.stringify({
              status: "completed",
              output: [
                {
                  type: "message",
                  content: [{ type: "output_text", text: "GPT replies" }],
                },
              ],
            }),
        };
      },
    },
  };
  vm.runInNewContext(fs.readFileSync("gas/FastChat.gs", "utf8"), env);
  const post = (q) =>
    env.handleFastChat_(
      { geminiApiKey: "x", chatModel: "default", maxContextChars: 30000 },
      q,
    );
  const req = {
    provider: "gemini",
    userMessage: { text: "question" },
    messages: [],
    useContext: true,
    contextText: "abcdef",
    maxContextChars: 3,
    modelOverride: "override",
  };
  assert(post(req).contextTruncated);
  assert.equal(env.last.model, "override");
  assert(!post({ ...req, provider: "unknown" }).ok);
  assert(!post({ ...req, messages: [{ role: "system", text: "x" }] }).ok);
  assert(!post({ ...req, provider: "openai", userMessage: null }).ok);
  const b = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    const p = await b.newPage({
      viewport: { width: 360, height: 800 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: "block",
    });
    p.setDefaultTimeout(4500);
    p.on("pageerror", console.error);
    p.on("dialog", (d) => d.accept());
    await p.addInitScript(() =>
      localStorage.setItem(
        "ctx_chat_settings_v1",
        JSON.stringify({
          gasUrl: "http://127.0.0.1:8744/mock",
          apiToken: "mock",
        }),
      ),
    );
    let calls = [],
      fail = true;
    await p.route("**/mock", async (r) => {
      const q = r.request().postDataJSON();
      calls.push(q);
      let json = { ok: true };
      if (q.action === "getContext") json.text = "Memory";
      if (q.action === "fastChatV1") json = post(q);
      if (q.action === "chat")
        json.assistantMessage = { text: "legacy answer" };
      if (q.action === "syncLogs")
        json = fail
          ? { ok: false, error: "offline" }
          : { ok: true, acceptedIds: q.logs.map((m) => m.id) };
      await r.fulfill({ json });
    });
    await p.route("http://127.0.0.1:8744/**", (r) => {
      const path = new URL(r.request().url()).pathname;
      if (path === "/mock") return r.fallback();
      return r.fulfill({
        path: "docs" + (path === "/" ? "/index.html" : path),
      });
    });
    await p.goto("http://127.0.0.1:8744/");
    const ask = async (v, t) => {
      await p.selectOption("#engine", v);
      await p.fill("#composerInput", "Hello " + v);
      await p.click("#btnSend");
      await p.getByText(t, { exact: true }).first().waitFor();
    };
    await ask("gemini", "Gem replies");
    assert.equal(env.last.model, "default");
    assert(env.last.systemText.includes("base"));
    assert(env.last.systemText.includes("JST"));
    assert(env.last.contents[0].parts[0].text.includes("Memory"));
    assert(!calls.some((c) => c.action === "syncLogs"));
    await p.waitForTimeout(1550);
    assert.equal(await p.evaluate(() => ContextDB.getPendingCount()), 2);
    fail = false;
    await ask("openai", "GPT replies");
    assert.strictEqual(env.last.store, false);
    assert(env.last.instructions.includes("JST"));
    assert.strictEqual(
      calls.find((c) => c.action === "syncLogs").includePendingCount,
      false,
    );
    assert.equal(env.last.input[1].content, "Gem replies");
    assert.equal(env.last.input[1].role, "assistant");
    assert.equal(calls.filter((c) => c.action === "getContext").length, 1);
    await p.waitForTimeout(1600);
    assert.equal(await p.evaluate(() => ContextDB.getPendingCount()), 0);
    await p.click("#btnToggleContext");
    await ask("legacy", "legacy answer");
    assert.strictEqual(calls.at(-1).persistLog, false);
    await p.selectOption("#engine", "gemini");
    await p.fill("#composerInput", "No context");
    await p.click("#btnSend");
    await p.waitForFunction(
      () => document.querySelectorAll(".msg-row.model").length === 4,
    );
    assert.equal(env.last.contents.at(-1).parts[0].text, "No context");
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    console.log(
      calls.map((q) => q.action),
      "PASS",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
