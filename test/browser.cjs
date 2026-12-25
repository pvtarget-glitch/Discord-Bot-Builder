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
    await p.goto(origin);
    await p.getByLabel("Код установки").fill(code);
    await p.getByRole("button", { name: "Продолжить" }).click();
    await p.getByLabel("Bot Token").fill("local-only-bot");
    await p.getByRole("button", { name: "Проверить токен" }).click();
    await p.getByLabel("Client Secret").fill("fixture-client");
    await p.getByLabel("Discord User ID владельца").fill(fx.owner);
    await p.getByRole("button", { name: "Продолжить" }).click();
    await p.getByText("Система тикетов", { exact: true }).click();
    await p.getByRole("button", { name: "Продолжить" }).click();
    await p.getByRole("button", { name: "Запустить бота" }).click();
    await p.getByRole("link", { name: "Войти через Discord" }).waitFor();
    await p.route("https://discord.com/oauth2/authorize?**", async (r) => {
      const state = new URL(r.request().url()).searchParams.get("state");
      await r.fulfill({
        status: 302,
        headers: {
          location: origin + "/api/auth/callback?code=test&state=" + state,
        },
      });
    });
    await p.getByRole("link", { name: "Войти через Discord" }).click();
    await p.getByRole("link", { name: /Design Lab/ }).click();
    await p.getByRole("link", { name: "Сценарии", exact: true }).click();
    await p.getByRole("button", { name: "Создать сценарий" }).click();
    await p
      .getByLabel("Текст сообщения", { exact: true })
      .fill("Привет {{user.username}} ✨");
    await p.getByRole("button", { name: "Настроить Embed" }).click();
    await p.getByLabel("Заголовок Embed").fill("Карточка");
    await p.getByRole("button", { name: "Добавить кнопку" }).click();
    await p.getByRole("button", { name: "Сохранить", exact: true }).click();
    await p.getByText("Сценарий сохранён", { exact: true }).waitFor();
    await p.reload();
    await p.getByRole("button", { name: "Тестовый запуск" }).click();
    await p.getByText("Привет Sample ✨", { exact: true }).waitFor();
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
