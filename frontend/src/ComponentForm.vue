<script setup lang="ts">
import { tr } from "./i18n";
import type { D } from "./lib";
const p = defineProps<{ kind: string; config: D }>();
function addSelect() {
  p.config.select = {
    customId: "choose-" + crypto.randomUUID().slice(0, 8),
    placeholder: tr("Выберите…"),
    options: [
      { label: tr("Первый"), value: "o-" + crypto.randomUUID().slice(0, 8) },
    ],
  };
}
function addOption() {
  p.config.select.options.push({
    label: tr("Новый"),
    value: "o-" + crypto.randomUUID().slice(0, 8),
  });
}
function addField() {
  const n = p.config.fields.length + 1;
  p.config.fields.push({
    id: "answer" + n,
    label: tr("Ответ") + " " + n,
    style: "short",
    required: true,
  });
}
</script>
<template>
  <section class="stack" v-if="kind === 'SHOW_MODAL'">
    <strong>{{ tr("Поля формы") }}</strong>
    <div v-for="(field, i) in config.fields" class="stack">
      <label>{{ tr("ID поля") }}<input v-model="field.id" /></label
      ><label>{{ tr("Подпись") }}<input v-model="field.label" /></label
      ><label
        >{{ tr("Вид")
        }}<select v-model="field.style">
          <option value="short">{{ tr("Строка") }}</option>
          <option value="paragraph">{{ tr("Абзац") }}</option>
        </select></label
      ><label class="inline"
        ><input type="checkbox" v-model="field.required" />{{
          tr("Обязательное")
        }}</label
      ><button
        v-if="config.fields.length > 1"
        @click="config.fields.splice(i, 1)"
      >
        {{ tr("Убрать поле") }}
      </button>
    </div>
    <button :disabled="config.fields.length >= 5" @click="addField">
      {{ tr("Добавить поле") }}
    </button>
  </section>
  <section class="stack" v-if="kind === 'SEND_MESSAGE'">
    <button v-if="!config.select" @click="addSelect">
      {{ tr("Добавить меню выбора") }}</button><template v-else
      ><details>
        <summary>{{ tr("Дополнительные ID") }}</summary>
        <p class="muted">
          {{
            tr(
              "ID меняйте только для старых ручных обработчиков. Изменение ID отсоединяет визуальные ветки.",
            )
          }}
        </p>
        <label
          >{{ tr("Custom ID меню") }}<input v-model="config.select.customId"
        /></label>
      </details>
      <label
        >{{ tr("Подсказка меню") }}<input v-model="config.select.placeholder"
      /></label>
      <div class="stack" v-for="(o, i) in config.select.options">
        <label>{{ tr("Подпись пункта") }}<input v-model="o.label" /></label>
        <details>
          <summary>{{ tr("Дополнительные ID") }}</summary>
          <label>{{ tr("Значение пункта") }}<input v-model="o.value" /></label>
        </details>
        <button
          v-if="config.select.options.length > 1"
          @click="config.select.options.splice(i, 1)"
        >
          {{ tr("Убрать пункт") }}
        </button>
      </div>
      <button :disabled="config.select.options.length >= 25" @click="addOption">
        {{ tr("Добавить пункт") }}</button><button
        @click="delete config.select"
      >
        {{ tr("Удалить меню") }}
      </button></template
    >
  </section>
</template>
