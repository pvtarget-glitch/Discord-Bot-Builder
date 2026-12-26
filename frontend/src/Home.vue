<script setup lang="ts">
import { tr } from "./i18n";
import { useApp } from "./lib";
import { ArrowRight, Bot } from "lucide-vue-next";
const app = useApp();
</script>
<template>
  <div class="hero">
    <p class="kicker">SELF-HOSTED · DISCORD</p>
    <h1>{{ tr(app.me ? "Ваши серверы" : "Рабочее пространство бота") }}</h1>
    <p class="muted">
      {{
        tr(
          app.me
            ? "Выберите сервер, чтобы настроить команды и сценарии."
            : "Войдите через Discord. Настройки и токен бота остаются на вашем сервере.",
        )
      }}
    </p>
    <a v-if="!app.me" class="btn primary" href="/api/auth/login"
      >{{ tr("Войти через Discord") }} <ArrowRight :size="17" /></a
    ><template v-else
      ><div class="grid">
        <router-link
          class="card tile"
          v-for="g in app.guilds"
          :key="g.id"
          :to="'/guild/' + g.id + '/overview'"
          ><Bot />
          <h2>{{ g.name }}</h2>
          <span>{{ tr("Открыть") }} <ArrowRight :size="14" /></span
        ></router-link>
      </div>
      <p v-if="!app.guilds.length" class="empty">
        {{
          tr(
            "Доступных серверов пока нет. Пригласите бота и обновите страницу после подключения.",
          )
        }}
      </p>
      <a
        v-if="app.me.owner"
        class="btn"
        :href="app.me.invite"
        rel="noopener"
        target="_blank"
        >{{ tr("Пригласить бота") }}</a
      ></template
    >
  </div>
</template>
