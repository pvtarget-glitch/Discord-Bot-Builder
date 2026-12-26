"use strict";
const { chromium } = require("playwright"),
  a = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  fx = require("./fixture.cjs");
(async () => {
  if (!process.env.BUILDER_BROWSER_TEST)
    throw Error("Use an isolated fixture server (see CONTRIBUTING.md)");
  const origin = process.env.APP_ORIGIN,
    code = fs
      .readFileSync(
        path.join(process.env.STATE_DIR || "state", "setup-code"),
        "utf8",
      )
      .trim(),
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      headless: true,
      args: ["--no-sandbox"],
    });
  try {
    const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      }),
      p = await ctx.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(12000);
    await ctx.route("**/*", (route) => {
      if (new URL(route.request().url()).origin !== origin) {
        errors.push("unexpected external request");
        return route.abort();
      }
      return route.continue();
    });
    await p.goto(origin);
    const switchLanguage = async (target) => {
      await p
        .locator("select[aria-label]")
        .filter({ has: p.locator('option[lang="en"]') })
        .selectOption(target);
      a.equal(await p.locator("html").getAttribute("lang"), target);
    };
    await switchLanguage("en");
    await p.reload();
    await p.getByRole("heading", { name: "Connect your bot" }).waitFor();
    await p.getByLabel("Setup code").fill("invalid");
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByRole("alert").waitFor();
    a.match(await p.getByRole("alert").innerText(), /Access denied/);
    await switchLanguage("ru");
    a.match(await p.getByRole("alert").innerText(), /Нет доступа/);
    await switchLanguage("en");
    await p.getByLabel("Setup code").fill(code);
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByLabel("Bot Token").fill("local-only-bot");
    await p.getByRole("button", { name: "Verify token" }).click();
    await p.getByLabel("Client Secret").fill("fixture-client");
    await p.getByLabel("Owner's Discord user ID").fill(fx.owner);
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByText("Ticket system", { exact: true }).click();
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByRole("button", { name: "Launch bot" }).click();
    await p.getByRole("link", { name: "Sign in with Discord" }).waitFor();
    await p.route(origin + "/api/auth/login", async (route) => {
      const response = await route.fetch({ maxRedirects: 0 });
      const location = new URL(response.headers().location);
      a.equal(location.hostname, "discord.com");
      const state = location.searchParams.get("state");
      a.ok(state);
      await route.fulfill({
        response,
        status: 302,
        headers: {
          ...response.headers(),
          location:
            origin +
            "/api/auth/callback?code=test&state=" +
            encodeURIComponent(state),
        },
        body: "",
      });
    });
    await p.getByRole("link", { name: "Sign in with Discord" }).click();
    await p
      .getByRole("link", { name: /Design Lab/ })
      .click()
      .catch(async (e) => {
        console.error(
          "Page:",
          new URL(p.url()).pathname,
          (await p.locator("body").innerText()).slice(0, 600),
          errors,
        );
        throw e;
      });
    await p.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    a.equal(await p.getByLabel("Bot response language").inputValue(), "ru");
    await switchLanguage("ru");
    // Exercise the first-time path without silently installing or activating anything.
    const writes = [],
      record = (req) => {
        if (req.method() !== "GET" && req.url().startsWith(origin + "/api/"))
          writes.push(new URL(req.url()).pathname);
      };
    p.on("request", record);
    const list = async (name) => {
      const res = await p.request.get(
        origin + "/api/guild/" + fx.guild + "/" + name,
      );
      a.equal(res.status(), 200);
      return res.json();
    };
    const before = await list("flows");
    await p.getByRole("link", { name: "Начать обучение" }).click();
    await p.getByRole("heading", { name: "Обучение", exact: true }).waitFor();
    for (const width of [1440, 375])
      for (const theme of ["light", "dark"]) {
        await p.setViewportSize({ width, height: width === 375 ? 812 : 900 });
        await p.getByLabel("Тема", { exact: true }).selectOption(theme);
        for (const [label, title] of [
          ["Первая команда", "Поздоровайтесь по имени"],
          ["Условие и две ветки", "Спросите, кто придёт"],
          ["Готовый шаблон", "Откройте первый тикет"],
        ]) {
          await p
            .getByRole("navigation", { name: "Уроки конструктора" })
            .getByRole("link", { name: new RegExp(label) })
            .click();
          await p.getByRole("heading", { name: title }).waitFor();
          a.equal(await p.locator("html").getAttribute("data-theme"), theme);
          a.ok(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            "lesson overflow " + width + " " + label,
          );
        }
      }
    await p.getByRole("link", { name: "Перейти в шаблоны" }).click();
    await p.getByRole("heading", { name: "Галерея шаблонов" }).waitFor();
    await p.getByRole("link", { name: "Обучение", exact: true }).click();
    await p.getByRole("button", { name: "Отметить как пройденный" }).click();
    await p.reload();
    await p.getByRole("button", { name: "Урок пройден" }).waitFor();
    await p.getByRole("link", { name: "Открыть тренажёр" }).click();
    await p
      .getByLabel("Текст сообщения", { exact: true })
      .fill("Рады видеть, {{user.username}}!");
    await p.getByRole("button", { name: "Настроить Embed" }).click();
    a.equal(await p.locator("input[type=file]").count(), 0);
    a.equal(
      await p.getByRole("button", { name: "Сохранить шаблон Embed" }).count(),
      0,
    );
    await p.getByRole("button", { name: "Тестовый запуск" }).click();
    await p.getByText("Рады видеть, Sample!", { exact: true }).waitFor();
    await p.getByRole("link", { name: "Вернуться к уроку" }).click();
    await p
      .getByRole("navigation", { name: "Уроки конструктора" })
      .getByRole("link", { name: /Условие и две ветки/ })
      .click();
    await p.getByRole("link", { name: "Открыть тренажёр" }).click();
    for (const [value, result, branch] of [
      ["yes", "До встречи, Sample!", "true"],
      ["no", "В другой раз, Sample.", "false"],
    ]) {
      await p.getByRole("button", { name: "Подставить " + value }).click();
      await p.getByRole("button", { name: "Тестовый запуск" }).click();
      const trace = p.locator("section").filter({
        has: p.getByRole("heading", { name: /Трассировка.*success/ }),
      });
      await trace.getByText(result, { exact: true }).waitFor();
      await trace.getByText(new RegExp("CONDITION.*" + branch)).waitFor();
      a.equal(await trace.locator("code").count(), 3);
    }
    a.deepEqual(await list("flows"), before);
    a.equal((await list("logs")).length, 0);
    a.equal(writes.length, 3);
    a.ok(writes.every((x) => x.endsWith("/dry-run")));
    await p.getByRole("button", { name: "Сохранить как черновик" }).click();
    await p.waitForURL(/\/flows\/[0-9a-f-]+$/);
    const after = await list("flows"),
      draft = after.find((f) => f.name === "Практика: встреча");
    a.equal(after.length, before.length + 1);
    a.equal(draft.enabled, false);
    a.equal(Number(draft.executionCount), 0);
    a.equal(writes.length, 4);
    a.ok(writes[3].endsWith("/flows"));
    p.off("request", record);
    await p.setViewportSize({ width: 1440, height: 900 });
    console.log(
      "PASS academy: 3 lessons × 2 widths × 2 themes; 3 real dry-runs incl. true/false; preview did not write flows/logs, explicit save created 1 disabled draft",
    );
    await p.getByRole("link", { name: "Сценарии", exact: true }).click();
    await p.getByRole("button", { name: "Создать сценарий" }).click();
    await p
      .getByLabel("Текст сообщения", { exact: true })
      .fill("Привет {{user.username}} ✨");
    await p.getByRole("button", { name: "Настроить Embed" }).click();
    await p.getByLabel("Заголовок Embed").fill("Карточка");
    await p.getByRole("button", { name: "Добавить кнопку" }).click();
    await p.getByRole("button", { name: "Пауза", exact: true }).click();
    await p.getByRole("button", { name: "Выровнять граф" }).click();
    const source = p.locator(
      '.vue-flow__node[data-id="hello"] .vue-flow__handle.source',
    );
    const target = p
      .locator(".vue-flow__node")
      .filter({ hasText: "DELAY" })
      .locator(".vue-flow__handle.target");
    await source.waitFor();
    await target.waitFor();
    await p.waitForTimeout(500);
    const x = await source.boundingBox(),
      y = await target.boundingBox();
    a.ok(x && y);
    await p.mouse.move(x.x + x.width / 2, x.y + x.height / 2);
    await p.mouse.down();
    await p.mouse.move(y.x + y.width / 2, y.y + y.height / 2, { steps: 20 });
    await p.mouse.up();
    await p.waitForFunction(
      () => document.querySelectorAll(".vue-flow__edge").length === 2,
    );
    await p.getByRole("button", { name: "Сохранить", exact: true }).click();
    await p.getByText("Сценарий сохранён", { exact: true }).waitFor();
    await p.reload();
    await p.getByRole("button", { name: "Тестовый запуск" }).click();
    await p.getByText("Привет Sample ✨", { exact: true }).waitFor();
    await p
      .locator("section.card")
      .filter({ hasText: "Трассировка" })
      .getByText(/DELAY/)
      .waitFor();
    const dims = [
      { width: 1440, height: 900 },
      { width: 375, height: 812 },
    ];
    for (const d of dims) {
      await p.setViewportSize(d);
      for (const t of ["dark", "light"]) {
        await p.getByLabel("Тема", { exact: true }).selectOption(t);
        a.equal(await p.locator("html").getAttribute("data-theme"), t);
        a.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          "layout " + d.width,
        );
        await p.getByRole("button", { name: "Тестовый запуск" }).click();
        await p.getByText("Привет Sample ✨", { exact: true }).waitFor();
      }
    }
    for (const section of ["Шаблоны", "Переменные", "Журнал", "Обзор"]) {
      await p.getByRole("link", { name: section, exact: true }).click();
      await p.getByRole("heading", { level: 1 }).waitFor();
      a.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "overflow " + section,
      );
    }
    // Navigate all guild areas using the real menu. UI locale changes never PATCH guild settings.
    const en = require("../frontend/src/locales/en.json");
    const mutations = [];
    const monitor = (req) => {
      if (req.method() !== "GET") mutations.push(new URL(req.url()).pathname);
    };
    p.on("request", monitor);
    for (const lang of ["en", "ru"]) {
      await switchLanguage(lang);
      const t = (ru) => (lang === "en" ? en[ru] : ru);
      for (const width of [1440, 375])
        for (const theme of ["light", "dark"]) {
          await p.setViewportSize({ width, height: width === 375 ? 812 : 900 });
          await p.getByLabel(t("Тема"), { exact: true }).selectOption(theme);
          for (const [menu, title] of [
            ["Обзор", "Обзор"],
            ["Сценарии", "Сценарии"],
            ["Шаблоны", "Галерея шаблонов"],
            ["Переменные", "Переменные"],
            ["Журнал", "Журнал выполнения"],
            ["Обучение", "Обучение"],
          ]) {
            await p.getByRole("link", { name: t(menu), exact: true }).click();
            await p
              .getByRole("heading", { name: t(title), level: 1, exact: true })
              .waitFor();
            a.ok(
              await p.evaluate(
                () => document.documentElement.scrollWidth <= innerWidth,
              ),
              "overflow " + lang + width + menu,
            );
            if (menu === "Обзор")
              a.equal(
                await p.getByLabel(t("Язык ответов бота")).inputValue(),
                "ru",
              );
          }
          for (const [label, title] of [
            ["Первая команда", "Поздоровайтесь по имени"],
            ["Условие и две ветки", "Спросите, кто придёт"],
            ["Готовый шаблон", "Откройте первый тикет"],
          ]) {
            await p
              .getByRole("navigation", { name: t("Уроки конструктора") })
              .getByRole("link", { name: new RegExp(t(label)) })
              .click();
            await p.getByRole("heading", { name: t(title) }).waitFor();
          }
        }
    }
    a.deepEqual(mutations, []);
    p.off("request", monitor);
    await switchLanguage("en");
    await p.reload();
    await p.getByRole("heading", { name: "Open your first ticket" }).waitFor();
    await p
      .getByRole("navigation", { name: en["Уроки конструктора"] })
      .getByRole("link", { name: /Conditions and branches/ })
      .click();
    await p.getByRole("link", { name: en["Открыть тренажёр"] }).click();
    await p.getByRole("button", { name: en["Тестовый запуск"] }).click();
    await p.getByText("See you there, Sample!", { exact: true }).waitFor();
    await p.getByRole("link", { name: en["← Вернуться к уроку"] }).click();
    await p
      .getByRole("navigation", { name: en["Уроки конструктора"] })
      .getByRole("link", { name: /First command/ })
      .click();
    await p.getByRole("link", { name: en["Открыть тренажёр"] }).click();
    const custom = "Meet Мир 👋 {{user.username}}";
    await p.getByLabel("Message text", { exact: true }).fill(custom);
    await switchLanguage("ru");
    a.equal(
      await p.getByLabel("Текст сообщения", { exact: true }).inputValue(),
      custom,
    );
    await switchLanguage("en");
    await p.getByRole("button", { name: en["Тестовый запуск"] }).click();
    await p.getByText("Meet Мир 👋 Sample", { exact: true }).waitFor();
    console.log(
      "PASS locales: pre-login persisted, setup in English, localized failure in both languages; 6 areas and 3 lessons × 2 locales × 2 widths × 2 themes; English practice; unchanged user data and guild language",
    );
    a.deepEqual(errors, []);
    console.log(
      "PASS browser: setup, OAuth fixture, create/edit/save/reload/dry-run, five workspace screens, 2 widths × 2 themes; zero pageerror",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
