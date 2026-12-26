<script setup lang="ts">
import { tr, language, displayCode, feedback, appJson } from "./i18n";
import { computed, ref, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { CirclePlus, Layers, Activity, BookOpen } from "lucide-vue-next";
import MediaGallery from "./MediaGallery.vue";
import { api, blank, cleanFlow, download, useApp, type D } from "./lib";
const app = useApp(),
  route = useRoute(),
  router = useRouter(),
  g = String(route.params.gid),
  sec = String(route.params.section),
  base = "guild/" + g + "/",
  rows = ref<D[]>([]),
  filter = ref(""),
  q = ref(""),
  p = ref(1),
  map = ref<D>({}),
  picked = ref<D | null>(null),
  varform = ref<D>({ key: "", scope: "guild", targetId: g, value: '""' }),
  settings = ref<D>({}),
  sys = ref(""),
  busy = ref(false),
  file = ref<HTMLInputElement | null>(null);
const labels: D = {
  overview: "Обзор",
  flows: "Сценарии",
  templates: "Галерея шаблонов",
  variables: "Переменные",
  logs: "Журнал выполнения",
};
const filtered = computed(() =>
  rows.value.filter(
    (x) => sec !== "flows" || !filter.value || x.category === filter.value,
  ),
);
async function safe(fn: () => Promise<any>) {
  if (busy.value) return;
  busy.value = true;
  app.error = "";
  try {
    await fn();
  } catch (e) {
    app.report(e);
  } finally {
    busy.value = false;
  }
}
async function load() {
  if (sec === "overview") {
    await app.guild(g);
    settings.value = {
      language: app.config.guild.language,
      logChannelId: app.config.guild.logChannelId || "",
      editorRoleIds: [...app.config.guild.editorRoleIds],
    };
  } else {
    rows.value = await api(
      base +
        sec +
        (sec === "logs"
          ? "?status=" + filter.value + "&page=" + p.value
          : sec === "variables"
            ? "?q=" + encodeURIComponent(q.value) + "&page=" + p.value
            : ""),
    );
  }
}
onMounted(() => safe(load));
async function create(v: D) {
  const f = await api(base + "flows", "POST", v);
  await router.push("/guild/" + g + "/flows/" + f.id);
}
async function action(op: string, f: D) {
  await safe(async () => {
    if (op === "edit") return router.push("/guild/" + g + "/flows/" + f.id);
    const path = base + "flows/" + f.id;
    if (op === "delete") {
      const usedBy = rows.value
        .filter((row) => row.calls?.includes(f.id))
        .map((row) => row.name);
      if (usedBy.length) {
        alert(
          tr("Сценарий вызывается из:") +
            "\n" +
            usedBy.join("\n") +
            "\n" +
            tr("Сначала удалите блоки вызова."),
        );
        return;
      }
      if (!confirm(tr("Удалить сценарий") + " «" + f.name + "»?")) return;
      await api(path, "DELETE");
    } else if (op === "duplicate") await api(path + "/duplicate", "POST");
    else if (op === "export")
      download(await api(path + "/export"), f.id + ".json");
    else if (op === "toggle") {
      const full = cleanFlow(await api(path));
      await api(path, "PUT", { ...full, enabled: !f.enabled });
    }
    await load();
  });
}
async function imp(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  await safe(async () => {
    if (f.size > 150000) throw Error("Файл слишком большой");
    const v = appJson(await f.text());
    await create({ ...v, enabled: false });
  });
  if (file.value) file.value.value = "";
}
const mapLabel: D = {
  categoryId: "Категория каналов",
  moderatorRole: "Роль модератора",
  roleId: "Выдаваемая роль",
  channelId: "Канал приветствий",
};
function options(k: string) {
  return k.includes("ole")
    ? app.config.roles
    : app.config.channels.filter((c: D) =>
        k === "categoryId" ? c.type === 4 : c.type === 0,
      );
}
</script>
<template>
  <div class="heading">
    <p class="kicker">{{ tr("ПАНЕЛЬ СЕРВЕРА") }}</p>
    <h1>{{ tr(labels[sec]) }}</h1>
  </div>
  <template v-if="sec === 'overview'"
    ><div class="grid">
      <div class="card">
        <small>{{ tr("Бот") }}</small>
        <h2>{{ tr(app.config.online ? "В сети" : "Не в сети") }}</h2>
        <span class="muted">{{ app.config.ping ?? "—" }} {{ tr("мс") }}</span>
      </div>
      <div class="card">
        <small>{{ tr("Активных сценариев") }}</small>
        <h2>{{ app.config.activeFlows ?? 0 }}</h2>
      </div>
      <div class="card">
        <small>{{ tr("Выполнений за 24 часа") }}</small>
        <h2>{{ app.config.executions24h ?? 0 }}</h2>
      </div>
    </div>
    <section class="card row sheet">
      <div>
        <p class="kicker">{{ tr("С ЧЕГО НАЧАТЬ") }}</p>
        <h2>{{ tr("Соберите первую команду") }}</h2>
        <p>
          {{
            tr(
              "Попробуйте блоки и проверьте ответ в тренажёре без отправки сообщений в Discord.",
            )
          }}
        </p>
      </div>
      <router-link class="btn" :to="'/guild/' + g + '/learn'"
        ><BookOpen :size="17" /> {{ tr("Начать обучение") }}</router-link
      >
    </section>
    <form
      class="card stack"
      v-if="settings.language"
      @submit.prevent="
        safe(async () => {
          await api(base.slice(0, -1), 'PATCH', settings);
          await load();
          app.notice = 'Настройки сохранены';
        })
      "
    >
      <h2>{{ tr("Настройки сервера") }}</h2>
      <p class="muted">
        {{
          tr(
            "Новые шаблоны и системные ответы используют этот язык. Существующие тексты не изменятся.",
          )
        }}
      </p>
      <label
        >{{ tr("Язык ответов бота")
        }}<select v-model="settings.language">
          <option value="ru">{{ tr("Русский") }}</option>
          <option value="en">English</option>
        </select></label
      ><label
        >{{ tr("Канал логов")
        }}<select v-model="settings.logChannelId">
          <option value="">{{ tr("Не выбран") }}</option>
          <option v-for="c in app.config.channels" :value="c.id">
            {{ c.name }}
          </option>
        </select></label
      ><label
        >{{ tr("Роли редакторов")
        }}<select multiple v-model="settings.editorRoleIds">
          <option v-for="v in app.config.roles" :value="v.id">
            {{ v.name }}
          </option>
        </select></label
      ><button class="primary" :disabled="app.config.role === 'editor' || busy">
        {{ tr("Сохранить настройки") }}
      </button>
    </form></template
  >
  <template v-if="sec === 'flows'"
    ><div class="actions">
      <button
        class="primary"
        :disabled="busy"
        @click="safe(() => create(blank()))"
      >
        <CirclePlus :size="16" /> {{ tr("Создать сценарий") }}</button
      ><button :disabled="busy" @click="file?.click()">
        {{ tr("Импорт JSON") }}</button
      ><select
        v-model="filter"
        style="width: auto"
        :aria-label="tr('Категория')"
      >
        <option value="">{{ tr("Все типы") }}</option>
        <option
          v-for="[v, s] in [
            ['command', 'Команды'],
            ['event', 'События'],
            ['component', 'Кнопки и формы'],
            ['schedule', 'Расписание'],
            ['callable', 'Вызываемые'],
          ]"
          :value="v"
        >
          {{ tr(displayCode(s)) }}
        </option>
      </select>
    </div>
    <div class="stack">
      <article v-for="f in filtered" :key="f.id" class="card row">
        <div>
          <span class="badge"
            >{{ displayCode(f.category) }} {{ tr("· запусков") }}
            {{ f.executionCount }} · {{ tr("Входов:") }}
            {{ f.entryCount ?? 1 }}</span
          >
          <h2>{{ f.name }}</h2>
          <small>{{ f.description }}</small>
        </div>
        <div class="actions">
          <button @click="action('toggle', f)">
            {{ tr(f.enabled ? "Включён" : "Выключен") }}</button><button
            @click="action('edit', f)"
          >
            {{ tr("Редактировать") }}</button
          ><button @click="action('duplicate', f)">
            {{ tr("Дублировать") }}</button
          ><button @click="action('export', f)">{{ tr("Экспорт") }}</button
          ><button class="danger" @click="action('delete', f)">
            {{ tr("Удалить") }}
          </button>
        </div>
      </article>
    </div>
    <p v-if="!filtered.length" class="empty">
      {{
        tr("Сценариев ещё нет. Создайте первый или выберите готовый шаблон.")
      }}
    </p></template
  >
  <template v-if="sec === 'templates'"
    ><button :disabled="busy" @click="file?.click()">{{ tr("Импорт из JSON") }}</button>
    <div class="grid">
      <article v-for="t in rows" class="card">
        <Layers class="accent" />
        <p class="badge" v-if="app.me?.presets?.includes(t.id)">
          {{ tr("Выбран при установке") }}
        </p>
        <h2>{{ tr(t.name) }}</h2>
        <button
          @click="
            picked = t;
            map = {};
          "
        >
          {{ tr("Настроить шаблон") }}
        </button>
      </article>
    </div>
    <form
      v-if="picked"
      class="card stack"
      @submit.prevent="
        safe(async () => {
          const v = await api(base + 'templates/' + picked!.id, 'POST', map);
          app.notice = 'Установлено сценариев: ' + v.count;
          picked = null;
        })
      "
    >
      <h2>{{ tr(picked.name) }}</h2>
      <label v-for="k in picked.fields"
        >{{ tr(mapLabel[k])
        }}<select required v-model="map[k]">
          <option disabled value="">{{ tr("Выберите…") }}</option>
          <option v-for="v in options(k)" :value="v.id">{{ v.name }}</option>
        </select></label
      ><button class="primary">{{ tr("Установить сценарии") }}</button>
    </form>
    <MediaGallery :base="base"
  /></template>
  <input
    v-if="sec === 'flows' || sec === 'templates'"
    ref="file"
    :disabled="busy"
    type="file"
    accept=".json,application/json"
    hidden
    @change="imp"
  />
  <template v-if="sec === 'variables'"
    ><form
      class="actions"
      @submit.prevent="
        p = 1;
        safe(load);
      "
    >
      <input
        v-model="q"
        :placeholder="tr('Поиск по ключу')"
        :aria-label="tr('Поиск по ключу')"
      /><button>{{ tr("Найти") }}</button>
    </form>
    <div class="tablewrap">
      <table>
        <thead>
          <tr>
            <th>{{ tr("Ключ") }}</th>
            <th>{{ tr("Область") }}</th>
            <th>{{ tr("Значение") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="v in rows">
            <td>
              <button
                @click="
                  varform = {
                    key: v.key,
                    scope: v.scope,
                    targetId: v.targetId,
                    value: JSON.stringify(v.value),
                  }
                "
              >
                {{ v.key }}
              </button>
            </td>
            <td>{{ displayCode(v.scope) }}</td>
            <td>
              <code>{{ JSON.stringify(v.value) }}</code>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <form
      class="card stack sheet"
      @submit.prevent="
        safe(async () => {
          await api(base + 'variables', 'PUT', {
            ...varform,
            targetId: varform.scope === 'guild' ? g : varform.targetId,
            value: appJson(varform.value),
          });
          app.notice = 'Переменная сохранена';
          await load();
        })
      "
    >
      <h2>{{ tr("Редактор переменной") }}</h2>
      <label>{{ tr("Ключ") }}<input required v-model="varform.key" /></label
      ><label
        >{{ tr("Область")
        }}<select v-model="varform.scope">
          <option value="guild">{{ tr("Сервер") }}</option>
          <option value="user">{{ tr("Участник") }}</option>
        </select></label
      ><label v-if="varform.scope === 'user'"
        >Discord User ID<input required v-model="varform.targetId" /></label
      ><label
        >{{ tr("Значение JSON")
        }}<textarea class="mono" v-model="varform.value"></textarea></label
      ><button class="primary">{{ tr("Сохранить переменную") }}</button>
    </form></template
  >
  <template v-if="sec === 'logs'"
    ><label
      >{{ tr("Статус")
      }}<select
        v-model="filter"
        @change="
          p = 1;
          safe(load);
        "
      >
        <option value="">{{ tr("Все") }}</option>
        <option :value="s" v-for="s in ['success', 'error', 'skipped']">
          {{ tr(displayCode(s)) }}
        </option>
      </select></label
    >
    <details v-for="v in rows" :key="v.id">
      <summary>
        {{ v.flowName }} · {{ displayCode(v.status) }} · {{ v.durationMs }}
        {{ tr("мс") }} ·
        {{ new Date(v.createdAt).toLocaleString(language) }}
      </summary>
      <p>{{ feedback(v.errorMessage) }}</p>
      <pre>{{ JSON.stringify(v.trace, null, 2) }}</pre>
    </details>
    <p v-if="!rows.length" class="empty">
      {{
        tr(
          "Здесь появятся реальные выполнения бота. Тестовые запуски не записываются.",
        )
      }}
    </p>
    <details v-if="app.me?.owner">
      <summary>{{ tr("Системный журнал") }}</summary>
      <button
        @click="
          safe(async () => {
            sys = (await api('system/log')).text;
          })
        "
      >
        {{ tr("Прочитать последние записи") }}
      </button>
      <pre>{{ sys }}</pre>
    </details></template
  >
  <div class="actions" v-if="sec === 'variables' || sec === 'logs'">
    <button
      :disabled="p <= 1 || busy"
      @click="
        p--;
        safe(load);
      "
    >
      {{ tr("Назад") }}</button><span>{{ tr("Страница") }} {{ p }}</span
    ><button
      :disabled="rows.length < 50 || busy"
      @click="
        p++;
        safe(load);
      "
    >
      {{ tr("Дальше") }}
    </button>
  </div>
</template>
