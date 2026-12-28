const { chromium } = require("playwright"),
  assert = require("assert"),
  vm = require("vm"),
  fs = require("fs");
(async () => {
  const env = {
    ContentService: {
      createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }),
      MimeType: {},
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperties: () => ({
          API_TOKEN: "mock",
          GEMINI_API_KEY: "x",
          OPENAI_API_KEY: "x",
          FAST_GEMINI_MODEL: "gem",
          OPENAI_MODEL: "gpt",
        }),
      }),
    },
    Utilities: { getUuid: () => crypto.randomUUID() },
    legacyDoPost: () => ({ legacy: true }),
    UrlFetchApp: {
      fetch: (url, opt) => {
        const body = JSON.parse(opt.payload);
        env.last = body;
        return {
          getResponseCode: () => 200,
          getContentText: () =>
            JSON.stringify(
              body.input
                ? {
                    status: "completed",
                    output: [
                      {
                        type: "message",
                        content: [{ type: "output_text", text: "GPT replies" }],
                      },
                    ],
                  }
                : {
                    candidates: [
                      {
                        content: {
                          parts: [
                            { thought: true, text: "hidden" },
                            { text: "Gem replies" },
                          ],
                        },
                      },
                    ],
                  },
            ),
        };
      },
    },
  };
  vm.runInNewContext(fs.readFileSync("gas/FastChat.gs", "utf8"), env);
  const post = (q) => env.doPost({ postData: { contents: JSON.stringify(q) } });
  assert(post({ action: "syncLogs" }).legacy);
  assert(!post({ action: "fastChatV1", token: "bad" }).ok);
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
    assert(env.last.contents[0].parts[0].text.includes("Memory"));
    assert(!calls.some((c) => c.action === "syncLogs"));
    await p.waitForTimeout(1550);
    assert.equal(await p.evaluate(() => ContextDB.getPendingCount()), 2);
    fail = false;
    await ask("openai", "GPT replies");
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
