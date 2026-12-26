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
    // Real owner UI → authenticated PATCH → persisted guild settings.
    const guildApi=origin+"/api/guild/"+fx.guild;
    const roleCheck=(id,page=p)=>page.locator('input[data-editor-role-id="'+id+'"]');
    const chosen=()=>p.locator(".editor-role-count");
    const roleSearch=p.getByLabel("Search roles",{exact:true});
    const saved=async()=> {
      const res=await p.request.get(guildApi);a.equal(res.status(),200);
      return (await res.json()).guild.editorRoleIds;
    };
    const expectIds=async(ids)=>a.deepEqual([...(await saved())].sort(),[...ids].sort());
    const patch=ids=>p.request.patch(guildApi,{headers:{origin},data:{language:"ru",editorRoleIds:ids,logChannelId:""}});
    const saveRoles=async()=> {
      const response=p.waitForResponse(r=>r.url()===guildApi&&r.request().method()==="PATCH");
      await p.getByRole("button",{name:"Save settings",exact:true}).click();
      a.equal((await response).status(),200);
      await p.getByRole("button",{name:"Save settings",exact:true}).waitFor();
      await p.waitForFunction(()=>!document.querySelector(".editor-role-picker input").closest("form").querySelector("button.primary").disabled);
    };
    const originalRoles=[fx.role,fx.managedRole,fx.missingRole,fx.guild];
    await roleCheck(fx.role).waitFor();
    await expectIds(originalRoles);
    for(const id of originalRoles) a.ok(await roleCheck(id).isChecked());
    a.match(await chosen().innerText(),/4\s*\/\s*50/);
    await roleSearch.fill("moderators");
    a.equal(await roleCheck(fx.role).count(),0);
    await roleCheck(fx.role2).check();
    a.match(await chosen().innerText(),/5\s*\/\s*50/);
    await roleSearch.fill(fx.role);
    a.ok(await roleCheck(fx.role).isChecked());
    a.equal(await roleCheck(fx.role2).count(),0);
    await roleSearch.fill("NO SUCH ROLE");
    await p.getByText("No matching roles",{exact:true}).waitFor();
    await roleSearch.clear();
    a.ok(await roleCheck(fx.role2).isChecked());
    a.ok(await roleCheck(fx.role).isChecked());
    const roleGeometry=async()=>{
      const issues=await p.locator(".editor-role-items").evaluate(list=>{
        const err=[];
        if(document.documentElement.scrollWidth>innerWidth)err.push("page overflow");
        if(list.scrollWidth>list.clientWidth+1)err.push("role list overflow");
        if(list.scrollHeight<=list.clientHeight)err.push("long role list should scroll");
        for(const row of list.querySelectorAll(".editor-role-option")){
          const cell=row.querySelector("input").getBoundingClientRect(), r=row.getBoundingClientRect(),copy=row.querySelector(".editor-role-copy");
          if(Math.abs(cell.width-18)>1||Math.abs(cell.height-18)>1)err.push("checkbox geometry");
          if(cell.right>=copy.getBoundingClientRect().left||copy.getBoundingClientRect().right>r.right+1||copy.scrollWidth>copy.clientWidth+1)err.push("role copy overflow/overlap");
        }
        return err;
      });
      a.deepEqual(issues,[]);
    };
    for(const lang of ["ru","en"]){
      await switchLanguage(lang);
      for(const width of [320,375,1440]){
        await p.setViewportSize({width,height:width===1440?900:812});
        for(const theme of ["light","dark"]){
          await p.getByLabel(lang==="en"?"Theme":"Тема",{exact:true}).selectOption(theme);
          await roleGeometry();
          a.ok(await roleCheck(fx.role).isChecked());
          a.ok(await roleCheck(fx.role2).isChecked());
        }
      }
    }
    await saveRoles();await p.reload();
    await roleCheck(fx.role2).waitFor();
    await expectIds([...originalRoles,fx.role2]);
    for(const id of [...originalRoles,fx.role2]) a.ok(await roleCheck(id).isChecked());
    // Separate OAuth identity, same real API and real guild authorization.
    const editorCtx=await browser.newContext({viewport:{width:375,height:812}});
    const ep=await editorCtx.newPage();
    ep.setDefaultTimeout(12000);
    ep.on("pageerror",e=>errors.push(e.message));
    await editorCtx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await ep.route(origin+"/api/auth/login",async route=>{
      const response=await route.fetch({maxRedirects:0});
      const location=new URL(response.headers().location);
      await route.fulfill({response,status:302,headers:{...response.headers(),location:origin+"/api/auth/callback?code=editor&state="+encodeURIComponent(location.searchParams.get("state"))},body:""});
    });
    try {
      await ep.goto(origin);
      await ep.locator("select[aria-label]").filter({has:ep.locator('option[lang="en"]')}).selectOption("en");
      await ep.getByRole("link",{name:"Sign in with Discord"}).click();
      await ep.getByRole("link",{name:/Design Lab/}).click();
      await roleCheck(fx.role,ep).waitFor();
      a.ok(await ep.getByLabel("Bot response language").isDisabled());
      a.ok(await ep.getByLabel("Log channel").isDisabled());
      a.ok(await ep.getByRole("button",{name:"Save settings",exact:true}).isDisabled());
      for(const input of await ep.locator(".editor-role-items input[type=checkbox]").all()) a.ok(await input.isDisabled());
      const forbidden=await ep.request.patch(guildApi,{headers:{origin},data:{language:"en",editorRoleIds:[],logChannelId:""}});
      a.equal(forbidden.status(),403);
      await expectIds([...originalRoles,fx.role2]);
      // Remove every saved role, including legacy role IDs, by ordinary checkbox clicks.
      for(const id of [...originalRoles,fx.role2]) await roleCheck(id).uncheck();
      a.ok(await roleCheck(fx.managedRole).isDisabled());
      a.match(await chosen().innerText(),/0\s*\/\s*50/);
      await saveRoles();await p.reload();
      await roleCheck(fx.role).waitFor();
      await expectIds([]);
      a.equal(await roleCheck(fx.missingRole).count(),0);
      a.equal(await roleCheck(fx.guild).count(),0);
      a.ok(await roleCheck(fx.managedRole).isDisabled());
      a.equal((await ep.request.get(guildApi)).status(),403,"same editor JWT revoked after removal");
    } finally {await editorCtx.close();}
    for(const invalid of [[fx.managedRole],[fx.guild],[fx.foreignRole],[fx.missingRole],[fx.role,fx.role],fx.extraRoles.slice(0,51)]){
      a.equal((await patch(invalid)).status(),400);
      await expectIds([]);
    }
    // Server and UI enforce 50 with no select-all; only unchecking unlocks another role.
    a.equal((await patch(fx.extraRoles.slice(0,50))).status(),200);
    await p.reload();await roleCheck(fx.role).waitFor();
    a.match(await chosen().innerText(),/50\s*\/\s*50/);
    a.ok(await roleCheck(fx.role).isDisabled());
    await roleCheck(fx.extraRoles[0]).uncheck();
    a.ok(!(await roleCheck(fx.role).isDisabled()));
    await roleCheck(fx.role).check();
    a.match(await chosen().innerText(),/50\s*\/\s*50/);
    await saveRoles();
    await expectIds([...fx.extraRoles.slice(1,50),fx.role]);
    a.equal((await patch([])).status(),200);
    await p.reload();await roleCheck(fx.role).waitFor();
    await expectIds([]);
    await p.setViewportSize({width:1440,height:900});
    console.log("PASS editor role checkboxes: search by name/ID, save/reload, legacy retained then removed, zero selection, 50 limit, managed/everyone/foreign IDs refused, actual editor read-only/revoked; 320/375/1440 RU/EN both themes");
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
    // Check layout using real Chromium rectangles rather than just CSS declarations.
    const auditSyllabus = async (completed) => {
      const result = await p.locator(".syllabus").evaluate(nav => {
        const rect = el => {
          const r = el.getBoundingClientRect();
          return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};
        };
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          active: nav.querySelectorAll('a[aria-current="step"]').length,
          rows: [...nav.querySelectorAll("a")].map(row => {
            const number = row.querySelector(".step-no"),
              copy = row.querySelector(".step-copy"),
              status = row.querySelector(".step-status"),
              icon = status.querySelector("svg"),
              range = document.createRange();
            range.selectNodeContents(number);
            const nr=rect(number), cr=rect(copy), sr=rect(status), rr=rect(row),
              ns=getComputedStyle(number), cs=getComputedStyle(copy), rs=getComputedStyle(row);
            return {
              number:number.textContent.trim(), checked:!!icon, numberRect:nr,
              copyRect:cr,statusRect:sr, iconRect:icon?rect(icon):null,
              rowRect:rr, lines:range.getClientRects().length,
              numberWrap:ns.whiteSpace, shrink:ns.flexShrink,
              copyAlign:cs.textAlign, copyGrow:cs.flexGrow,
              copyMin:cs.minWidth, copyOverflow:copy.scrollWidth > copy.clientWidth + 1,
              rightInset:Number.parseFloat(rs.paddingRight)+Number.parseFloat(rs.borderRightWidth)
            };
          })
        };
      });
      const approx = (x,y) => Math.abs(x-y) <= 1;
      a.equal(result.overflow,false,"syllabus caused horizontal page overflow");
      a.equal(result.active,1,"exactly one active lesson");
      a.deepEqual(result.rows.map(row=>row.number),["01","02","03","04","05"]);
      a.equal(result.rows.filter(row=>row.checked).length,completed);
      for(const row of result.rows){
        const {numberRect:n,copyRect:c,statusRect:s,rowRect:r,iconRect:i}=row;
        a.ok(approx(n.width,32)&&approx(n.height,32),"fixed square badge: "+JSON.stringify(row));
        a.equal(row.lines,1,"lesson number split into multiple lines");
        a.equal(row.numberWrap,"nowrap");
        a.equal(row.shrink,"0");
        a.equal(row.copyAlign,"left");
        a.equal(row.copyGrow,"1");
        a.equal(row.copyMin,"0px");
        a.equal(row.copyOverflow,false,"lesson copy overflow");
        a.ok(n.right<=c.left+1&&c.right<=s.left+1,"lesson cells overlap");
        a.ok(approx(s.width,17)&&approx(r.right-s.right,row.rightInset),"trailing icon column misplaced: "+JSON.stringify(row));
        a.ok(approx(n.top+n.height/2,r.top+r.height/2)&&approx(s.top+s.height/2,r.top+r.height/2),"misaligned badge/status");
        if(i) a.ok(approx(i.right,s.right)&&approx(i.width,17),"completion glyph moved from its reserved column");
      }
    };
    for (const width of [1440, 375])
      for (const theme of ["light", "dark"]) {
        await p.setViewportSize({ width, height: width === 375 ? 812 : 900 });
        await p.getByLabel("Тема", { exact: true }).selectOption(theme);
        for (const [label, title] of [
          ["Первая команда", "Поздоровайтесь по имени"],
          ["Условие и две ветки", "Спросите, кто придёт"],
          ["Меню и кнопки с ветками", "Соберите интерактивное меню"],
          ["Триггеры и вызовы сценариев", "Переиспользуйте общую логику"],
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
          await auditSyllabus(0);
        }
      }
    await p.getByRole("link", { name: "Перейти в шаблоны" }).click();
    await p.getByRole("heading", { name: "Галерея шаблонов" }).waitFor();
    await p.getByRole("link", { name: "Обучение", exact: true }).click();
    await p.getByRole("button", { name: "Отметить как пройденный" }).click();
    await p.reload();
    await p.getByRole("button", { name: "Урок пройден" }).waitFor();
    // Follow the actual next-lesson control, not the sidebar links.
    for(const [index,key] of ["hello","branch","buttons","multiflow","tickets"].entries()) {
      await p.locator(".lesson .kicker").waitFor();
      a.match(await p.locator(".lesson .kicker").innerText(), new RegExp(String(index+1).padStart(2,"0")+" / 05"));
      const incomplete=p.getByRole("button",{name:"Отметить как пройденный"});
      if(await incomplete.count()) await incomplete.click();
      await auditSyllabus(index+1);
      const next=p.getByRole("link",{name:"Следующий урок →"});
      if(index===4) a.equal(await next.count(),0);
      else {
        await next.click();
        await p.waitForURL(new RegExp("/learn/"+["hello","branch","buttons","multiflow","tickets"][index+1]+"$"));
      }
    }
    await p.getByRole("link",{name:"Обучение",exact:true}).click();
    console.log("PASS complete academy path 01/05 → 05/05");
    for (const locale of ["en","ru"]) {
      await switchLanguage(locale);
      for (const width of [320,1440,375]) {
        await p.setViewportSize({width,height:width>=1000?900:812});
        for (const theme of ["light","dark"]) {
          await p.getByLabel(locale==="en"?"Theme":"Тема",{exact:true}).selectOption(theme);
          await auditSyllabus(5);
        }
      }
    }
    console.log("PASS syllabus geometry: 32px single-line badges, left-aligned text, fixed right-edge checks; 320/375/1440, RU/EN, both themes, completed and incomplete states");
    const practiceMedia = [];
    const mediaMonitor = (req) => {
      if (/\/images(?:\?|\/|$)/.test(req.url())) practiceMedia.push(req.url());
    };
    p.on("request", mediaMonitor);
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
    p.once("dialog", d => d.accept()); // explicitly discard this exercise/edit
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
    a.deepEqual(
      practiceMedia,
      [],
      "Practice must not list, upload or delete real images",
    );
    p.off("request", mediaMonitor);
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
      "PASS academy: 5 lessons × 2 widths × 2 themes; 3 real dry-runs incl. true/false; preview did not write flows/logs, explicit save created 1 disabled draft",
    );
    await p.getByRole("link", { name: "Сценарии", exact: true }).click();
    await p.getByRole("button", { name: "Создать сценарий" }).click();
    await p
      .getByLabel("Текст сообщения", { exact: true })
      .fill("Привет {{user.username}} ✨")
      .catch(async (e) => {
        console.error(
          "Create flow screen:",
          p.url(),
          (await p.locator("body").innerText()).slice(0, 2000),
          errors,
        );
        throw e;
      });
    await p.getByRole("button", { name: "Настроить Embed" }).click();
    await p.getByLabel("Заголовок Embed").fill("Карточка");
    await p.getByRole("button", { name: "Добавить кнопку" }).click();
    a.equal(await p.locator(".inspector").evaluate(el=>{
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      let count=0,n;while(n=walker.nextNode())if(n.textContent.trim()===">")count++;
      return count;
    }),0,"Unexpected stray text in editor");
    await p.getByRole("button", { name: "Пауза", exact: true }).click();
    await p.getByRole("button", { name: "Выровнять граф" }).click();
    const source = p.locator(
      '.vue-flow__node[data-id="hello"] .vue-flow__handle.source[data-handleid="next"]',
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
            ["Меню и кнопки с ветками", "Соберите интерактивное меню"],
            ["Триггеры и вызовы сценариев", "Переиспользуйте общую логику"],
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
      "PASS locales: pre-login persisted, setup in English, localized failure in both languages; 6 areas and 5 lessons × 2 locales × 2 widths × 2 themes; English practice; unchanged user data and guild language",
    );
    // Actual catalog upload + selection in the production editor, in both languages and sizes.
    const mediaFixture = await require("sharp")({
      create: { width: 64, height: 48, channels: 3, background: "#2872d9" },
    })
      .png()
      .toBuffer();
    const mediaUpload = async (gallery, expected) => {
      await gallery.locator("input[type=file]").setInputFiles({
        name: "fixture.png",
        mimeType: "image/png",
        buffer: mediaFixture,
      });
      await p.waitForFunction(
        (n) => document.querySelectorAll(".media-tile").length === n,
        expected,
      );
      await gallery
        .locator(".media-tile")
        .first()
        .locator("img")
        .scrollIntoViewIfNeeded();
      await p.waitForFunction(() =>
        [...document.querySelectorAll(".media-tile img")].some(
          (im) => im.complete && im.naturalWidth === 64,
        ),
      );
    };
    const catalog = () => p.locator(".media-catalog"),
      compact = () => p.locator(".media-compact");
    const showEmbed = async (kind = "SEND_MESSAGE") => {
      const node = p
        .locator(".vue-flow__node")
        .filter({ hasText: kind })
        .first();
      await node.scrollIntoViewIfNeeded();
      await node.click();
      const settings = p.getByRole("button", { name: en["Настроить Embed"] });
      await settings.click();
      await compact().waitFor();
    };
    p.once("dialog", d => d.accept()); // explicitly discard this exercise/edit
    // Finish the final lesson without changing real media.
    await p.getByRole("link", { name: en["Шаблоны"], exact: true }).click();
    await catalog().waitFor();
    await catalog()
      .getByText(en["Изображений пока нет. Загрузите первое."], { exact: true })
      .waitFor();
    await mediaUpload(catalog(), 1);
    // Ensure an actual clipboard write on a secure loopback origin.
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin,
    });
    const usedUrl = await catalog().locator(".media-url").first().inputValue();
    await catalog().getByRole("button", { name: en["Копировать URL"] }).click();
    await p.getByText(en["URL скопирован"], { exact: true }).waitFor();
    a.equal(await p.evaluate(() => navigator.clipboard.readText()), usedUrl);
    await p.getByRole("link", { name: en["Сценарии"], exact: true }).click();
    await p.getByRole("button", { name: en["Создать сценарий"] }).click();
    await showEmbed();
    await compact().locator(".media-pick").first().click();
    a.equal(
      await compact()
        .locator(".media-pick")
        .first()
        .getAttribute("aria-pressed"),
      "true",
    );
    const selectedUrl = new URL(usedUrl).pathname;
    a.equal(
      await p.getByLabel(en["Изображение URL"], { exact: true }).inputValue(),
      selectedUrl,
    );
    const editorUrl = p.url();
    await p.getByRole("button", { name: en["Сохранить"], exact: true }).click();
    await p.getByText(en["Сценарий сохранён"], { exact: true }).waitFor();
    await compact().getByText(en["Используется"], { exact: true }).waitFor();
    for (const lang of ["en", "ru"]) {
      const t = (ru) => (lang === "en" ? en[ru] : ru);
      await switchLanguage(lang);
      for (const width of [1440, 375])
        for (const theme of ["light", "dark"]) {
          await p.setViewportSize({ width, height: width === 375 ? 812 : 900 });
          await p.getByLabel(t("Тема"), { exact: true }).selectOption(theme);
          await compact()
            .getByRole("heading", { name: t("Загруженные изображения") })
            .waitFor();
          await compact()
            .getByText(t("Используется"), { exact: true })
            .waitFor();
          a.equal(
            await compact()
              .locator(".media-pick")
              .first()
              .getAttribute("aria-pressed"),
            "true",
          );
          a.ok(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            "editor media overflow " + lang + width + theme,
          );
          await p
            .getByRole("link", { name: t("Шаблоны"), exact: true })
            .click();
          await catalog()
            .getByRole("heading", { name: t("Медиа-каталог сервера") })
            .waitFor();
          await catalog()
            .getByText(t("Используется"), { exact: true })
            .waitFor();
          a.ok(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            "catalog media overflow " + lang + width + theme,
          );
          await p.goto(editorUrl);
          await compact().locator(".media-tile").waitFor();
        }
    }
    await switchLanguage("en");
    await p.setViewportSize({ width: 375, height: 812 });
    await mediaUpload(compact(), 2); // upload selects the new, unused entry
    const picked = compact().locator(".media-pick[aria-pressed=true]");
    await picked.waitFor();
    a.equal(
      await compact()
        .locator(".media-tile.selected")
        .getByText("Unused", { exact: true })
        .count(),
      1,
    );
    // Delete selected image from compact gallery; selection must be cleared.
    p.once("dialog", (d) => d.accept());
    await compact().locator(".media-tile.selected .media-delete").click();
    await p.waitForFunction(
      () => document.querySelectorAll(".media-tile").length === 1,
    );
    a.equal(
      await p.getByLabel(en["Изображение URL"], { exact: true }).inputValue(),
      "",
    );
    await compact().locator(".media-pick").first().click();
    let usedWarning = "";
    p.once("dialog", (d) => {
      usedWarning = d.message();
      return d.dismiss();
    });
    await compact().locator(".media-delete").first().click();
    a.match(usedWarning, /Deleting will break the image/);
    a.match(usedWarning, /New flow/);
    a.equal(await compact().locator(".media-tile").count(), 1);
    // EDIT_MESSAGE exposes the same gallery, but no unsupported message components.
    await p
      .getByRole("button", { name: en["Изменить сообщение"], exact: true })
      .click();
    await p
      .getByRole("button", { name: en["Настроить Embed"], exact: true })
      .click();
    await compact().locator(".media-pick").first().click();
    a.equal(
      await p.getByLabel(en["Изображение URL"], { exact: true }).inputValue(),
      selectedUrl,
    );
    a.equal(
      await p
        .getByRole("button", { name: en["Добавить кнопку"], exact: true })
        .count(),
      0,
    );
    p.once("dialog", d => d.accept()); // explicitly discard this exercise/edit
    // Restore the saved flow, use bulk cleanup on the catalog, and confirm deletion of a used file.
    await p.getByRole("link", { name: en["Шаблоны"], exact: true }).click();
    await catalog().getByText("In use", { exact: true }).waitFor();
    await mediaUpload(catalog(), 2);
    p.once("dialog", (d) => d.accept());
    await catalog()
      .getByRole("button", { name: /Delete unused/ })
      .click();
    await p.waitForFunction(
      () => document.querySelectorAll(".media-tile").length === 1,
    );
    a.equal(await catalog().getByText("In use", { exact: true }).count(), 1);
    p.once("dialog", (d) => d.accept());
    await catalog()
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await catalog()
      .getByText(en["Изображений пока нет. Загрузите первое."], { exact: true })
      .waitFor();
    console.log(
      "PASS media UI: real upload / copy / reuse / mark used / select / delete and clear / cancel used confirmation / EDIT_MESSAGE / cleanup; RU+EN × widths × themes; practice no image requests",
    );
    // Advanced practice: verify both event paths and that the browser uses the actual editor.
    const actionRequests = [];
    const watchAdvanced = (req) => {
      if (req.url().startsWith(origin + "/api/") && req.method() !== "GET")
        actionRequests.push(new URL(req.url()).pathname);
    };
    p.on("request", watchAdvanced);
    const lesson = async (label) => {
      await p.getByRole("link", { name: en["Обучение"], exact: true }).click();
      await p
        .getByRole("navigation", { name: en["Уроки конструктора"] })
        .getByRole("link", { name: new RegExp(label) })
        .click();
      await p.getByRole("link", { name: en["Открыть тренажёр"] }).click();
    };
    const assertion = async (title, text) => {
      await p
        .getByRole("button", { name: "Test: " + title, exact: true })
        .click();
      await p.getByText(text, { exact: true }).waitFor();
    };
    const startFlows = await list("flows");
    await p.setViewportSize({ width: 1440, height: 900 });
    await lesson("Menus and button branches");
    await p.locator(".vue-flow__node[data-id=menu]").waitFor();
    a.equal(
      await p
        .locator(".vue-flow__node[data-id=menu] .vue-flow__handle.source")
        .count(),
      7,
    );
    for (const [title, text] of [
      ["/menu", "Choose an action:"],
      ["Choice: Info", "Bot information"],
      ["Choice: Ping", "Pong!"],
      ["Choice: First", "First option selected"],
      ["Choice: Second", "Second option selected"],
      ["Choice: Third", "Third option selected"],
    ])
      await assertion(title, text);
    await p.getByRole("button", { name: "Add option", exact: true }).click();
    await p
      .getByLabel("Option label", { exact: true })
      .last()
      .fill("Fourth option");
    await p
      .getByRole("button", { name: "Fit graph to view", exact: true })
      .click();
    await p
      .getByRole("button", { name: en["Выровнять граф"], exact: true })
      .click();
    const source4 = p.locator(
        '.vue-flow__node[data-id="menu"] .vue-flow__handle.source[data-handleid^="opt:o-"]',
      ),
      target4 = p.locator(
        '.vue-flow__node[data-id="two"] .vue-flow__handle.target',
      );
    await p
      .locator(".canvas")
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
    await p.waitForTimeout(600); // allow fitView and node-internals geometry to settle
    await source4.waitFor();
    await target4.waitFor();
    const from4 = await source4.boundingBox(),
      to4 = await target4.boundingBox();
    a.ok(from4 && to4);
    await p.mouse.move(from4.x + from4.width / 2, from4.y + from4.height / 2);
    await p.mouse.down();
    await p.mouse.move(to4.x + to4.width / 2, to4.y + to4.height / 2, {
      steps: 20,
    });
    await p.mouse.up();
    await p
      .waitForFunction(
        () => document.querySelectorAll(".vue-flow__edge").length === 7,
      )
      .catch(async (e) => {
        console.error("Choice drag geometry", {
          from4,
          to4,
          edgeCount: await p.locator(".vue-flow__edge").count(),
          source: await source4.evaluate((el) => el.outerHTML),
          canvas: await p.locator(".canvas").boundingBox(),
          hit: await p.evaluate(
            ({ from4, to4 }) =>
              [from4, to4].map((b) =>
                document
                  .elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
                  ?.outerHTML?.slice(0, 200),
              ),
            { from4, to4 },
          ),
        });
        throw e;
      });
    await assertion("Choice: Fourth option", "Second option selected");
    await p.locator('.vue-flow__node[data-id="menu"]').click();
    await p.getByText("Menu links without dragging", { exact: true }).click();
    await p
      .getByLabel("Connect: Fourth option", { exact: true })
      .selectOption("one");
    await assertion("Choice: Fourth option", "First option selected");

    for (const lang of ["en", "ru"]) {
      await switchLanguage(lang);
      for (const width of [1440, 375])
        for (const theme of ["light", "dark"]) {
          await p.setViewportSize({ width, height: width === 375 ? 812 : 900 });
          await p
            .getByLabel(lang === "en" ? "Theme" : "Тема", { exact: true })
            .selectOption(theme);
          a.ok(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            "advanced menu overflow " + lang + width + theme,
          );
          a.equal(
            await p
              .locator(".vue-flow__node[data-id=menu] .vue-flow__handle.source")
              .count(),
            8,
          );
        }
    }
    await switchLanguage("en");
    a.deepEqual(await list("flows"), startFlows);
    a.ok(actionRequests.every((path) => path.endsWith("/dry-run")));
    await p.getByRole("button", { name: "Save as draft", exact: true }).click();
    await p.waitForURL(/\/flows\/[0-9a-f-]+$/);
    const savedMenu = (await list("flows")).find(
      (f) => f.name === "Practice: interactive menu",
    );
    a.ok(savedMenu && !savedMenu.enabled);
    const savedMenuDetail = await (
      await p.request.get(
        origin + "/api/guild/" + fx.guild + "/flows/" + savedMenu.id,
      )
    ).json();
    a.equal(
      savedMenuDetail.executionPlan.entrypoints.filter((e) => e.sourceNodeId)
        .length,
      6,
    );
    actionRequests.length = 0;
    await p.setViewportSize({ width: 1440, height: 900 });
    await lesson("Triggers and flow calls");
    await p.locator('.vue-flow__node[data-id="callFirst"]').waitFor();
    await assertion("/reuse", "First entry: counter 1");
    await assertion("/reuse-again", "Second entry: counter 1");
    const callsBefore = await list("flows");
    // Edit the secondary trigger and choose a reusable entry from the actual dropdown.
    await p.locator(".vue-flow__node[data-id=again]").click();
    await p
      .locator(".inspector")
      .getByLabel("Command name", { exact: true })
      .fill("reuse-again2");
    await assertion("/reuse-again2", "Second entry: counter 1");
    await p.locator(".vue-flow__node[data-id=callAgain]").click();
    a.ok(
      (
        await p.locator(".inspector").getByLabel("Target flow").inputValue()
      ).startsWith("f0000000"),
    );
    a.equal(
      await p
        .locator(".inspector")
        .getByLabel("Callable entry", { exact: true })
        .inputValue(),
      "countEntry",
    );
    for (const lang of ["en", "ru"]) {
      await switchLanguage(lang);
      for (const width of [1440, 375])
        for (const theme of ["light", "dark"]) {
          await p.setViewportSize({ width, height: width === 375 ? 812 : 900 });
          await p
            .getByLabel(lang === "en" ? "Theme" : "Тема", { exact: true })
            .selectOption(theme);
          a.ok(
            await p.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            "advanced call overflow " + lang + width + theme,
          );
          a.equal(await p.locator(".vue-flow__node").count(), 6);
        }
    }
    await switchLanguage("en");
    a.deepEqual(await list("flows"), callsBefore);
    a.ok(actionRequests.every((path) => path.endsWith("/dry-run")));
    await p.getByRole("button", { name: "Save as draft", exact: true }).click();
    await p.waitForURL(/\/flows\/[0-9a-f-]+$/);
    const both = (await list("flows")).filter((f) =>
      ["Practice: two entries", "Practice: shared counter"].includes(f.name),
    );
    a.equal(both.length, 2);
    a.ok(both.every((f) => !f.enabled));
    a.equal(both.find((f) => f.name === "Practice: two entries").entryCount, 2);
    a.deepEqual(both.find((f) => f.name === "Practice: two entries").calls, [
      both.find((f) => f.name === "Practice: shared counter").id,
      both.find((f) => f.name === "Practice: shared counter").id,
    ]);
    await p
      .locator(".palette")
      .getByRole("button", { name: "Trigger", exact: true })
      .click();
    a.equal(
      await p.locator(".vue-flow__node").filter({ hasText: "TRIGGER" }).count(),
      3,
    );
    await p
      .locator(".inspector")
      .getByRole("button", { name: en["Удалить блок"], exact: true })
      .click();
    a.equal(
      await p.locator(".vue-flow__node").filter({ hasText: "TRIGGER" }).count(),
      2,
    );
    p.off("request", watchAdvanced);
    console.log(
      "PASS advanced UI: 5 bilingual lessons, real option-port drag, 2 buttons/3 options/default and added option, multi-entry selection/edit, call picker, all previews isolated, bundle saved disabled; both modes of editor at 375/1440, light/dark, RU/EN",
    );
    const guildRoot = "/guild/" + fx.guild;
    const flowPage = (id) => origin + guildRoot + "/flows/" + id;
    const back = (label = "Back to servers") => p.getByRole("link", { name: label, exact: true });
    // The global workspace link really reaches the picker at every supported size/theme/locale.
    for (const lang of ["en", "ru"]) {
      await switchLanguage(lang);
      for (const w of [375, 1440]) for (const theme of ["dark", "light"]) {
        await p.setViewportSize({ width: w, height: w === 375 ? 812 : 900 });
        await p.getByLabel(lang === "ru" ? "Тема" : "Theme", { exact: true }).selectOption(theme);
        await back(lang === "ru" ? "К серверам" : "Back to servers").click();
        await p.waitForURL(u => u.pathname === "/");
        await p.getByRole("link", { name: /Design Lab/ }).click();
        await p.waitForURL(/\/overview$/);
      }
    }
    await switchLanguage("en");
    async function readDownload(action) {
      const file = p.waitForEvent("download");
      await action();
      const d = await file;
      const stream = await d.createReadStream();
      const parts = [];
      for await (const part of stream) parts.push(part);
      return Buffer.concat(parts);
    }
    const exportFromEditor = () => p.getByRole("button", { name: "Export saved JSON", exact: true });
    const importBytes = async (buffer, fromTemplates = false) => {
      // Use the visible button just as an operator does; never dispatch a
      // change to a hidden field while the workspace is still loading.
      await p.getByRole("link", { name: en[fromTemplates ? "Шаблоны" : "Сценарии"], exact: true }).click();
      const chooser = p.waitForEvent("filechooser");
      await p.getByRole("button", {name: en[fromTemplates ? "Импорт из JSON" : "Импорт JSON"], exact:true}).click();
      const response = p.waitForResponse(r => r.url().endsWith("/guild/" + fx.guild + "/flows") && r.request().method() === "POST");
      await (await chooser).setFiles({ name: "flow.json", mimeType: "application/json", buffer });
      const res = await response;
      a.ok(res.ok(),await res.text());
      await p.waitForURL(/\/flows\/[0-9a-f-]+$/);
      await p.locator(".vue-flow__node").first().waitFor();
    };
    // These flows were created using the actual editor above. Round trip their files,
    // not in-memory copies: real download → file input → new disabled record → editor.
    const apiPath = origin + "/api/guild/" + fx.guild + "/flows/";
    const caller = both.find(f => f.name === "Practice: two entries");
    const callee = both.find(f => f.name === "Practice: shared counter");
    // Only the disposable fixture's callable needs to be enabled for a real
    // dry-run to resolve it. Imported copies always stay disabled.
    const calleeFile = await (await p.request.get(apiPath + callee.id + "/export")).json();
    const enableCallee = async (enabled) => {
      const res = await p.request.put(apiPath + callee.id, {headers:{origin}, data: {...calleeFile,enabled}});
      a.ok(res.ok(),await res.text());
    };
    for (const [source, cases] of [
      [savedMenu, [
        ["/menu", "Choose an action:"], ["Choice: Info", "Bot information"],
        ["Choice: Ping", "Pong!"], ["Choice: First", "First option selected"],
        ["Choice: Second", "Second option selected"], ["Choice: Third", "Third option selected"],
        ["Choice: Fourth option", "First option selected"],
      ]],
      [draft, []],
      [caller, [["/reuse", "First entry: counter 1"], ["/reuse-again2", "Second entry: counter 1"]]],
    ]) {
      if (source.id === caller.id) await enableCallee(true);
      await p.goto(flowPage(source.id));
      const data = await readDownload(() => exportFromEditor().click()), orig = JSON.parse(data);
      await importBytes(data, source.id === draft.id);
      const newId = p.url().split("/").pop();
      a.notEqual(newId, source.id);
      const imported = await (await p.request.get(apiPath + newId)).json();
      a.equal(imported.enabled, false);
      a.deepEqual(imported.flowGraph, orig.flowGraph);
      a.deepEqual(imported.triggerConfig, orig.triggerConfig);
      a.equal(await p.locator(".vue-flow__node").count(), orig.flowGraph.nodes.length);
      a.equal(await p.locator(".vue-flow__edge").count(), orig.flowGraph.edges.length);
      const choices = p.locator(".simulation-entry select");
      const labels = await choices.locator("option").allTextContents();
      console.log("Imported fixture:", source.name, "nodes", orig.flowGraph.nodes.length, "edges", orig.flowGraph.edges.length, "test entries", labels);
      for (const [title, expected] of cases) {
        a.ok(labels.map(label => label.trim()).includes(title), "Imported entry missing: " + title);
        await p.getByRole("combobox", {name:en["Что проверить"],exact:true}).selectOption({label:title});
        await p.getByRole("button", {name:en["Тестовый запуск"],exact:true}).click();
        await p.locator("section[aria-live]").getByText(expected,{exact:true}).waitFor();
      }
      if (source.id === draft.id) {
        await p.getByText(en["Тестовые входные данные"], {exact:true}).click();
        for (const [v, branch] of [["yes", "true"], ["no", "false"]]) {
          await p.locator("details").filter({has: p.getByText(en["Тестовые входные данные"], {exact:true})}).locator("textarea").fill(JSON.stringify({args:{value:v}}));
          await p.getByRole("button", {name:en["Тестовый запуск"],exact:true}).click();
          await p.getByText(new RegExp("CONDITION.*"+branch)).waitFor();
        }
      }
      if (source.id === savedMenu.id) {
        await p.locator(".vue-flow__node[data-id=one]").click();
        await p.getByLabel("Message text", {exact:true}).fill("new answer not yet saved");
        a.ok(await exportFromEditor().isDisabled());
        let noticed = "";
        p.once("dialog", d => { noticed = d.message(); return d.dismiss(); });
        await back().click();
        a.match(noticed, /unsaved changes/i);
        a.ok(p.url().endsWith(newId));
        a.equal(await p.getByLabel("Message text", {exact:true}).inputValue(), "new answer not yet saved");
        a.deepEqual((await (await p.request.get(apiPath + newId)).json()).flowGraph, orig.flowGraph);
        await p.getByRole("button", {name:"Save",exact:true}).click();
        const latest = JSON.parse(await readDownload(() => exportFromEditor().click()));
        a.equal(latest.flowGraph.nodes.find(n=>n.id==="one").data.text, "new answer not yet saved");
        a.deepEqual(latest.flowGraph.edges, orig.flowGraph.edges);
        await p.getByLabel("Message text",{exact:true}).fill("discard me");
        p.once("dialog", d=> d.accept());
        await back().click();
        await p.waitForURL(u => u.pathname === "/");
        await p.getByRole("link",{name:/Design Lab/}).click();
      }
    }
    await enableCallee(false);
    console.log("PASS real JSON downloads & re-import: messages/conditions, button & menu handles/default, two triggers and local CALL_FLOW target preserved; drafts separate/disabled; dirty guard, confirmed discard, saved export and server picker");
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
