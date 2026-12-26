<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  Workflow,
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
        ><SunMoon :size="17" /><select v-model="theme" aria-label="Тема">
          <option value="system">Системная</option>
          <option value="light">Светлая</option>
          <option value="dark">Тёмная</option>
        </select></label
      ><button v-if="app.me" @click="logout" title="Выйти">
        <LogOut :size="16" />
      </button>
    </div>
  </header>
  <div class="shell" :class="{ standalone: !route.params.gid }">
    <aside v-if="route.params.gid" class="side">
      <small>РАБОЧЕЕ ПРОСТРАНСТВО</small>
      <h3>{{ app.config.guild?.guildName || "Сервер" }}</h3>
      <nav>
        <router-link
          v-for="[slug, label, icon] in nav"
          :key="slug"
          :to="'/guild/' + route.params.gid + '/' + slug"
          ><component :is="icon" :size="17" />{{ label }}</router-link
        >
      </nav>
    </aside>
    <main>
      <div v-if="app.error" role="alert" class="banner error">
        {{ app.error }}
        <button aria-label="Закрыть" @click="app.error = ''">×</button>
      </div>
      <div v-if="app.notice" role="status" class="banner">{{ app.notice }}</div>
      <router-view v-if="ready" :key="route.fullPath" />
      <p v-else>Загрузка…</p>
    </main>
  </div>
</template>
