<script setup lang="ts">
import { tr, language, feedback } from "./i18n";
import { ref, watch, onMounted, onUnmounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  Workflow,
  ArrowLeft,
  SunMoon,
  LayoutGrid,
  BookOpen,
  Blocks,
  Database,
  ScrollText,
  LogOut,
} from "lucide-vue-next";
import { api, ApiError, useApp } from "./lib";
const app = useApp(),
  route = useRoute(),
  router = useRouter(),
  ready = ref(false),
  theme = ref(localStorage.getItem("builder.theme") || "system"),
  mq = matchMedia("(prefers-color-scheme: dark)");
function apply() {
  document.documentElement.dataset.theme =
    theme.value === "system" ? (mq.matches ? "dark" : "light") : theme.value;
  localStorage.setItem("builder.theme", theme.value);
}
watch(theme, apply);
mq.addEventListener("change", apply);
onUnmounted(() => mq.removeEventListener("change", apply));
async function init() {
  try {
    const status = await api("status");
    if (!status.setupCompleted) {
      if (route.path != "/setup") await router.replace("/setup");
    } else {
      try {
        await app.load();
        if (route.params.gid) await app.guild(String(route.params.gid));
        if (route.path === "/setup") await router.replace("/");
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 401) throw e;
        await router.replace("/");
      }
    }
  } catch (e) {
    app.report(e);
  } finally {
    ready.value = true;
  }
}
onMounted(async () => {
  await router.isReady();
  await init();
});
watch(
  () => route.params.gid,
  async (g) => {
    if (g && app.me)
      try {
        await app.guild(String(g));
      } catch (e) {
        app.report(e);
      }
  },
);
watch(
  () => route.fullPath,
  () => {
    app.error = "";
    app.notice = "";
  },
);
const nav = [
  ["overview", "Обзор", LayoutGrid],
  ["learn", "Обучение", BookOpen],
  ["flows", "Сценарии", Workflow],
  ["templates", "Шаблоны", Blocks],
  ["variables", "Переменные", Database],
  ["logs", "Журнал", ScrollText],
] as const;
async function logout() {
  // Honor the editor leave guard before invalidating the session.
  if (route.params.gid && (await router.push("/"))) return;
  await api("auth/logout", "POST");
  location.assign("/");
}
</script>
<template>
  <header class="top">
    <router-link to="/" class="brand"
      ><span class="logo"><Workflow :size="21" /></span>Discord Bot
      Builder</router-link
    >
    <div class="top-tools">
      <label class="inline"
        ><select
          v-model="language"
          :aria-label="tr('Язык интерфейса')"
          :title="
            tr(
              'Язык интерфейса не меняет язык бота и текст сохранённых сообщений.',
            )
          "
        >
          <option value="ru" lang="ru">Русский</option>
          <option value="en" lang="en">English</option>
        </select></label
      >
      <label class="inline"
        ><SunMoon :size="17" /><select v-model="theme" :aria-label="tr('Тема')">
          <option value="system">{{ tr("Системная") }}</option>
          <option value="light">{{ tr("Светлая") }}</option>
          <option value="dark">{{ tr("Тёмная") }}</option>
        </select></label
      ><button v-if="app.me" @click="logout" :title="tr('Выйти')">
        <LogOut :size="16" />
      </button>
    </div>
  </header>
  <div class="shell" :class="{ standalone: !route.params.gid }">
    <aside v-if="route.params.gid" class="side">
      <router-link to="/" class="btn back-to-servers">
        <ArrowLeft :size="16" aria-hidden="true" />{{ tr("К серверам") }}
      </router-link>
      <small>{{ tr("РАБОЧЕЕ ПРОСТРАНСТВО") }}</small>
      <h3>{{ app.config.guild?.guildName || tr("Сервер") }}</h3>
      <nav>
        <router-link
          v-for="[slug, label, icon] in nav"
          :key="slug"
          :to="'/guild/' + route.params.gid + '/' + slug"
          ><component :is="icon" :size="17" />{{ tr(label) }}</router-link
        >
      </nav>
    </aside>
    <main>
      <div v-if="app.error" role="alert" class="banner error">
        {{ feedback(app.error) }}
        <button :aria-label="tr('Закрыть')" @click="app.error = ''">×</button>
      </div>
      <div v-if="app.notice" role="status" class="banner">
        {{ feedback(app.notice) }}
      </div>
      <router-view v-if="ready" :key="route.fullPath" />
      <p v-else>{{ tr("Загрузка…") }}</p>
    </main>
  </div>
</template>
