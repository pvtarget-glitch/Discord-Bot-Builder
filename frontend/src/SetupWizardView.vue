<script setup lang="ts">
import { tr } from "./i18n";
import { ref } from "vue";
import { Check, ChevronRight, ShieldCheck } from "lucide-vue-next";
import { api, useApp } from "./lib";
const app = useApp(),
  step = ref(0),
  code = ref(""),
  token = ref(""),
  secret = ref(""),
  owner = ref(""),
  info = ref<any>({}),
  bot = ref<any>(null),
  presets = ref<string[]>([]),
  busy = ref(false),
  stages = ["Диагностика", "Бот", "Доступ", "Шаблоны", "Запуск"];
async function copyUri() {
  try {
    await navigator.clipboard.writeText(info.value.redirectUri);
    app.notice = "URI скопирован";
  } catch {
    app.notice = "Скопируйте URI из поля выше";
  }
}
async function next() {
  busy.value = true;
  app.error = "";
  try {
    const hdr = { "X-Setup-Code": code.value.trim() };
    if (step.value === 0) {
      info.value = await api("setup/check", "GET", undefined, hdr);
      owner.value = info.value.owner;
    } else if (step.value === 1) {
      bot.value = await api(
        "setup/verify-token",
        "POST",
        { token: token.value.trim() },
        hdr,
      );
      if (!bot.value.membersIntent || !bot.value.messageIntent)
        throw Error(
          "Включите Server Members Intent и Message Content Intent и повторите проверку.",
        );
    } else if (step.value === 2) {
      if (
        !/^[1-9]\d{15,19}$/.test(owner.value) ||
        (!secret.value && !info.value.secretConfigured)
      )
        throw Error("Нужны Client Secret и Discord User ID владельца.");
    } else if (step.value === 4) {
      await api(
        "setup/complete",
        "POST",
        {
          token: token.value.trim(),
          secret: secret.value.trim(),
          owner: owner.value,
          presets: presets.value,
        },
        hdr,
      );
      token.value = secret.value = code.value = "";
      location.assign("/");
      return;
    }
    step.value++;
  } catch (e) {
    app.report(e);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section class="wizard">
    <p class="kicker">{{ tr("ПЕРВЫЙ ЗАПУСК") }}</p>
    <h1>{{ tr("Подключите своего бота") }}</h1>
    <p class="muted">
      {{ tr("Пять шагов от пустого сервера до первого сценария.") }}
    </p>
    <ol class="steps">
      <li
        v-for="(s, i) in stages"
        :key="s"
        :class="{ active: i === step, done: i < step }"
      >
        <b>{{ step > i ? "✓" : i + 1 }}</b>{{ tr(s) }}
      </li>
    </ol>
    <form class="card stack" @submit.prevent="next">
      <template v-if="step === 0"
        ><ShieldCheck class="accent" />
        <h2>{{ tr("Проверка системы") }}</h2>
        <p>
          {{
            tr(
              "Введите одноразовый код с вашего сервера. Он защищает незавершённую установку от посторонних.",
            )
          }}
        </p>
        <code>docker compose exec bot cat /app/state/setup-code</code
        ><label
          >{{ tr("Код установки")
          }}<input
            v-model="code"
            type="password"
            autocomplete="off"
            required /></label></template
      ><template v-if="step === 1"
        ><p class="badge">
          PostgreSQL ✓ · Redis {{ tr(info.redis ? "✓" : "(резервный режим)") }}
          {{ tr("· Ключ и каталоги ✓") }}
        </p>
        <h2>{{ tr("Токен и привилегированные intents") }}</h2>
        <p>
          {{ tr("В") }}
          <a
            href="https://discord.com/developers/applications"
            target="_blank"
            rel="noopener"
            >Discord Developer Portal</a
          >
          {{
            tr(
              "откройте приложение → Bot. Включите Server Members Intent и Message Content Intent. Скопируйте Bot Token.",
            )
          }}
        </p>
        <label
          >Bot Token<input
            v-model="token"
            type="password"
            autocomplete="new-password"
            :placeholder="info.tokenConfigured ? tr('Уже задан в .env') : ''"
            :required="!info.tokenConfigured" /></label></template
      ><template v-if="step === 2"
        ><div class="badge">
          <Check :size="14" /> {{ tr("Подключён бот:") }} {{ bot.username }}
        </div>
        <h2>{{ tr("Вход администратора") }}</h2>
        <label
          >Client Secret<input
            v-model="secret"
            type="password"
            autocomplete="new-password"
            :required="!info.secretConfigured"
            :placeholder="
              info.secretConfigured ? tr('Задан в .env') : ''
            " /></label
        ><label
          >{{ tr("Discord User ID владельца")
          }}<input
            v-model.trim="owner"
            required
            pattern="[1-9][0-9]{15,19}" /></label
        ><label>Redirect URI<input :value="info.redirectUri" readonly /></label
        ><button type="button" @click="copyUri">
          {{ tr("Скопировать URI") }}</button
        ><small>{{
          tr("Добавьте этот адрес в OAuth2 → Redirects.")
        }}</small></template
      ><template v-if="step === 3"
        ><h2>{{ tr("Первый набор сценариев") }}</h2>
        <a class="btn" :href="bot.invite" rel="noopener" target="_blank">{{
          tr("Пригласить бота на сервер ↗")
        }}</a>
        <p>
          {{
            tr(
              "Выберите наборы. На странице шаблонов свяжите их с реальными каналами и ролями.",
            )
          }}
        </p>
        <label
          class="inline"
          v-for="[v, s] in [
            ['welcome', 'Приветствие и автороль'],
            ['tickets', 'Система тикетов'],
            ['roles', 'Меню ролей'],
            ['warns', 'Модерация'],
          ]"
          ><input type="checkbox" v-model="presets" :value="v" />{{
            tr(s)
          }}</label
        ></template
      ><template v-if="step === 4"
        ><h2>{{ tr("Готово к запуску") }}</h2>
        <p>
          {{ tr("Бот:") }} <strong>{{ bot.username }}</strong>{{
            tr(". Владелец:")
          }}
          <code>{{ owner }}</code>.
        </p>
        <p>
          {{
            tr(
              "После запуска мастер заблокируется. Авторизация в панели будет доступна через Discord.",
            )
          }}
        </p></template
      >
      <div class="actions">
        <button type="button" v-if="step > 0" @click="step--">
          {{ tr("Назад") }}</button><button class="primary" :disabled="busy">
          {{
            tr(
              busy
                ? "Проверяем…"
                : step === 4
                  ? "Запустить бота"
                  : step === 1
                    ? "Проверить токен"
                    : "Продолжить",
            )
          }}
          <ChevronRight :size="16" />
        </button>
      </div>
    </form>
  </section>
</template>
