<script setup lang="ts">
import type { D } from "./lib";
const p = defineProps<{ kind: string; config: D }>();
function addSelect() {
  p.config.select = {
    customId: "choose",
    placeholder: "Выберите…",
    options: [{ label: "Первый", value: "one" }],
  };
}
function addField() {
  const n = p.config.fields.length + 1;
  p.config.fields.push({
    id: "answer" + n,
    label: "Ответ " + n,
    style: "short",
    required: true,
  });
}
</script>
<template>
  <section class="stack" v-if="kind === 'SHOW_MODAL'">
    <strong>Поля формы</strong>
    <div v-for="(field, i) in config.fields" class="stack">
      <label>ID поля<input v-model="field.id" /></label
      ><label>Подпись<input v-model="field.label" /></label
      ><label
        >Вид<select v-model="field.style">
          <option value="short">Строка</option>
          <option value="paragraph">Абзац</option>
        </select></label
      ><label class="inline"
        ><input type="checkbox" v-model="field.required" />Обязательное</label
      ><button
        v-if="config.fields.length > 1"
        @click="config.fields.splice(i, 1)"
      >
        Убрать поле
      </button>
    </div>
    <button :disabled="config.fields.length >= 5" @click="addField">
      Добавить поле
    </button>
  </section>
  <section class="stack" v-if="kind === 'SEND_MESSAGE'">
    <button v-if="!config.select" @click="addSelect">
      Добавить меню выбора</button
    ><template v-else
      ><label>Custom ID меню<input v-model="config.select.customId" /></label
      ><label
        >Подсказка меню<input v-model="config.select.placeholder"
      /></label>
      <div class="stack" v-for="(o, i) in config.select.options">
        <label>Подпись пункта<input v-model="o.label" /></label
        ><label>Значение пункта<input v-model="o.value" /></label
        ><button
          v-if="config.select.options.length > 1"
          @click="config.select.options.splice(i, 1)"
        >
          Убрать пункт
        </button>
      </div>
      <button
        :disabled="config.select.options.length >= 25"
        @click="
          config.select.options.push({
            label: 'Новый',
            value: 'new' + config.select.options.length,
          })
        "
      >
        Добавить пункт</button
      ><button @click="delete config.select">Удалить меню</button></template
    >
  </section>
</template>
