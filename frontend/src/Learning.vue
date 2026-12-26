<script setup lang="ts">
import { tr } from "./i18n";
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Flag,
  FlaskConical,
} from "lucide-vue-next";
import { lessons, isPractice } from "./lessons";
import { useApp } from "./lib";
const route = useRoute(),
  app = useApp(),
  base = "/guild/" + route.params.gid + "/";
const active = computed(
  () => lessons.find((l) => l.key === route.params.lesson) || lessons[0],
);
const nextLesson = computed(() => lessons[lessons.findIndex(l => l.key === active.value.key) + 1]);
const progressKey =
  "builder.learn.v1:" + app.me?.userId + ":" + route.params.gid;
function readProgress(): string[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(progressKey) || "[]");
    return Array.isArray(data)
      ? lessons.filter((l) => data.includes(l.key)).map((l) => l.key)
      : [];
  } catch {
    return [];
  }
}
const done = ref(readProgress());
function toggle() {
  const key = active.value.key;
  done.value = done.value.includes(key)
    ? done.value.filter((x) => x !== key)
    : [...done.value, key];
  try {
    localStorage.setItem(progressKey, JSON.stringify(done.value));
  } catch {
    /* browser storage may be disabled */
  }
}
</script>
<template>
  <div class="academy">
    <header class="learn-hero">
      <span class="learn-eyebrow"
        ><BookOpen :size="16" /> {{ tr("МАСТЕРСКАЯ СЦЕНАРИЕВ") }}</span
      >
      <h1>{{ tr("Обучение") }}</h1>
      <p>
        {{
          tr(
            "Соберите команды, интерактивное меню и переиспользуемые сценарии. Четыре урока работают в безопасном тренажёре; урок о тикетах показывает установку на тестовый Discord-сервер.",
          )
        }}
      </p>
      <div class="learn-progress">
        <progress
          :value="done.length"
          :max="lessons.length"
          :aria-label="tr('Пройдено уроков')"
        /><span aria-live="polite"
          >{{ done.length }} {{ tr("из") }} {{ lessons.length }}
          {{ tr("пройдено") }}</span
        >
      </div>
    </header>
    <div class="course">
      <nav class="syllabus" :aria-label="tr('Уроки конструктора')">
        <p class="kicker">{{ tr("ПРОГРАММА") }}</p>
        <router-link
          v-for="l in lessons"
          :key="l.key"
          :to="base + 'learn/' + l.key"
          :class="{ current: active.key === l.key }"
          :aria-current="active.key === l.key ? 'step' : undefined"
        >
          <span class="step-no">{{ l.number }}</span>
          <span class="step-copy">
            <b>{{ tr(l.label) }}</b>
            <small>{{ tr(l.time) }}</small>
          </span>
          <span class="step-status">
            <Check
              v-if="done.includes(l.key)"
              :size="17"
              :aria-label="tr('Пройдено')"
            />
          </span>
        </router-link>
      </nav>
      <article class="card lesson" :key="active.key">
        <span class="kicker">{{ tr("УРОК") }} {{ active.number }} / {{ String(lessons.length).padStart(2, "0") }}</span>
        <h2>{{ tr(active.title) }}</h2>
        <p>{{ tr(active.intro) }}</p>
        <div class="chain" :aria-label="tr('Порядок действий')">
          <template v-for="(node, i) in active.chain" :key="node">
            <ChevronRight v-if="i" :size="16" aria-hidden="true" /><span>{{
              tr(node)
            }}</span>
          </template>
        </div>
        <ol class="directions">
          <li v-for="[title, note] in active.steps" :key="title">
            <strong>{{ tr(title) }}</strong>
            <p>{{ tr(note) }}</p>
          </li>
        </ol>
        <p class="learning-note" v-if="isPractice(active.key)">
          <FlaskConical :size="18" />{{
            tr(
              "Тренажёр не создаёт команду в Discord. Можно менять блоки и проверять ответы, не затрагивая рабочие сценарии.",
            )
          }}
        </p>
        <div class="actions">
          <router-link
            v-if="isPractice(active.key)"
            class="btn primary"
            :to="base + 'practice/' + active.key"
            >{{ tr("Открыть тренажёр") }} <ArrowRight :size="16"
          /></router-link>
          <router-link v-else class="btn primary" :to="base + 'templates'"
            >{{ tr("Перейти в шаблоны") }} <ArrowRight :size="16"
          /></router-link>
          <button :aria-pressed="done.includes(active.key)" @click="toggle">
            <Check :size="16" />{{
              tr(
                done.includes(active.key)
                  ? "Урок пройден"
                  : "Отметить как пройденный",
              )
            }}
          </button>
          <router-link
            v-if="done.includes(active.key) && nextLesson"
            :to="
              base + 'learn/' + nextLesson.key
            "
            >{{ tr("Следующий урок →") }}</router-link
          >
        </div>
      </article>
    </div>
    <details>
      <summary>
        {{ tr("Как собрать цепочку самому, без готового примера?") }}
      </summary>
      <ol>
        <li>
          {{
            tr(
              "В разделе «Сценарии» нажмите «Создать сценарий»: появится выключенная команда с двумя блоками. В настройках триггера задайте своё имя, например hello-training.",
            )
          }}
        </li>
        <li>
          {{
            tr(
              "В палитре нажмите «Пауза». Чтобы поставить её между триггером и сообщением, потяните правую точку триггера в левую точку паузы: старая связь заменится. Соедините правую точку паузы с левой точкой сообщения.",
            )
          }}
        </li>
        <li>
          {{
            tr(
              "Нажмите «Выровнять граф» и «Тестовый запуск». В трассе ожидайте TRIGGER → DELAY → SEND_MESSAGE. Тест симулирует паузу, реальное ожидание начнётся только при живом запуске.",
            )
          }}
        </li>
      </ol>
    </details>
    <section class="lesson-help">
      <h2><Flag :size="19" /> {{ tr("Как перейти от пробы к запуску") }}</h2>
      <ol>
        <li>
          {{
            tr(
              "Сохраните учебный пример как черновик. В «Сценариях» он будет выключен. Убедитесь, что имя команды не занято другим сценарием.",
            )
          }}
        </li>
        <li>
          {{
            tr(
              "На тестовом сервере откройте «Сценарии» и нажмите «Выключен» на карточке: надпись сменится на «Включён». Дождитесь регистрации команды, затем вызовите её в Discord.",
            )
          }}
        </li>
        <li>
          {{
            tr(
              "В «Журнале» раскройте запись с именем сценария. В отличие от тестового запуска, здесь видны реальные действия: success — выполнено, skipped — пропущено, error — ошибка.",
            )
          }}
        </li>
      </ol>
    </section>
    <details>
      <summary>
        {{ tr("Если команда не появилась или бот не ответил") }}
      </summary>
      <p>
        {{
          tr(
            "Проверьте выбранный сервер, статус «В сети» в «Обзоре» и переключатель «Включён». Убедитесь, что выбрали именно ваше приложение в списке команд Discord. Ранее зарегистрированные глобальные команды могут относиться к старому проекту: учебный раздел их не меняет.",
          )
        }}
      </p>
      <p>
        {{
          tr(
            "Если запись в журнале есть, раскройте трассу и проверьте проблемный блок. Для приветствия бот должен видеть канал и уметь отправлять сообщения, а его роль должна стоять выше выдаваемой.",
          )
        }}
      </p>
    </details>
  </div>
</template>
<style scoped>
.academy {
  max-width: 1120px;
  margin: 0 auto;
  overflow-wrap: anywhere;
}
.learn-hero {
  background: linear-gradient(
    112deg,
    color-mix(in srgb, var(--accent) 11%, var(--panel)),
    var(--panel)
  );
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: clamp(20px, 4vw, 36px);
  margin-bottom: 20px;
}
.learn-eyebrow,
.learn-progress,
.lesson-help h2,
.chain,
.learning-note {
  display: flex;
  align-items: center;
  gap: 8px;
}
.learn-eyebrow,
.step-no {
  color: var(--active);
  font-weight: 600;
}
.learn-eyebrow {
  font-size: 11px;
  letter-spacing: 0.1em;
}
.learn-hero h1 {
  margin: 10px 0;
}
.learn-hero p {
  max-width: 67ch;
  color: var(--muted);
}
.learn-progress {
  flex-wrap: wrap;
  font-size: 12px;
}
.learn-progress progress {
  accent-color: var(--active);
  width: min(170px, 100%);
  height: 10px;
}
.course {
  display: grid;
  grid-template-columns: minmax(150px, 240px) minmax(0, 1fr);
  align-items: start;
  gap: 20px;
}
.syllabus {
  display: grid;
  gap: 6px;
}
.syllabus > p {
  margin: 6px;
}
.syllabus a {
  color: var(--ink);
  padding: 11px;
  text-decoration: none;
  border: 1px solid transparent;
  border-radius: 9px;
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 44px;
  min-width: 0;
}
.syllabus a:hover,
.syllabus .current {
  background: var(--panel);
  border-color: var(--line);
}
.syllabus .current {
  box-shadow: inset 3px 0 var(--active);
}
.syllabus .step-copy {
  flex: 1 1 0;
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}
.syllabus .step-copy b,
.syllabus .step-copy small {
  display: block;
}
.syllabus .step-no {
  flex: 0 0 32px;
  width: 32px;
  min-width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  overflow-wrap: normal;
  word-break: normal;
  font-variant-numeric: tabular-nums;
  background: var(--hover);
  border-radius: 6px;
}
.syllabus .step-status {
  /* Reserve the same trailing column before and after completion. */
  flex: 0 0 17px;
  width: 17px;
  height: 17px;
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.syllabus .step-status svg {
  flex-shrink: 0;
}
.lesson {
  padding: clamp(16px, 3vw, 30px);
  border-radius: 12px;
}
.lesson h2 {
  margin: 7px 0 12px;
  font-size: clamp(21px, 3vw, 30px);
}
.chain {
  flex-wrap: wrap;
  margin: 15px 0;
}
.chain span {
  padding: 5px 10px;
  background: var(--hover);
  border: 1px solid var(--line);
  border-radius: 6px;
  font-weight: 600;
  font-size: 12px;
}
.directions,
.lesson-help ol {
  padding-left: 22px;
}
.directions li + li,
.lesson-help li + li {
  margin-top: 12px;
}
.directions li::marker {
  font-weight: 600;
  color: var(--active);
}
.directions p {
  margin: 3px 0;
  color: var(--muted);
}
.learning-note {
  align-items: start;
  border-left: 3px solid var(--active);
  padding: 10px;
  background: var(--hover);
  border-radius: 4px;
}
.learning-note svg,
.lesson-help svg {
  flex: none;
}
.lesson-help {
  margin: 20px 0;
  padding: 16px 18px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 12px;
}
.lesson-help ol {
  margin: 0;
}
.academy details p {
  margin: 10px 0 0;
}
@media (max-width: 850px) {
  .course {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }
  .syllabus {
    grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr));
  }
  .syllabus > p {
    grid-column: 1/-1;
  }
}
</style>
