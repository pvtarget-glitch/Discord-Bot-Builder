<script setup lang="ts">
import { tr, displayCode } from "./i18n";
import { computed } from "vue";
import { useApp, type D } from "./lib";
const p = defineProps<{ modelValue: string; type: string }>(),
  emit = defineEmits<{ (e: "update:modelValue", value: string): void }>(),
  app = useApp(),
  cfg = computed(() => {
    try {
      return JSON.parse(p.modelValue);
    } catch {
      return null;
    }
  });
function edit(k: string, v: any) {
  emit("update:modelValue", JSON.stringify({ ...cfg.value, [k]: v }, null, 2));
}
function opt(i: number, k: string, v: any) {
  const rows = structuredClone(cfg.value.options || []);
  rows[i][k] = v;
  edit("options", rows);
}
function value(e: Event) {
  return (e.target as HTMLInputElement).value;
}
</script>
<template>
  <section class="stack" v-if="cfg">
    <template v-if="type === 'SLASH_COMMAND'"
      ><div class="grid">
        <label
          >{{ tr("Имя команды")
          }}<input
            :value="cfg.name"
            @input="edit('name', value($event))"
            placeholder="hello" /></label
        ><label
          >{{ tr("Описание команды")
          }}<input
            :value="cfg.description"
            @input="edit('description', value($event))"
        /></label>
      </div>
      <div class="card stack" v-for="(o, i) in cfg.options">
        <div class="row">
          <strong>{{ tr("Опция") }} {{ Number(i) + 1 }}</strong
          ><button
            @click="
              edit(
                'options',
                cfg.options.filter((_: D, k: number) => k !== i),
              )
            "
          >
            {{ tr("Убрать опцию") }}
          </button>
        </div>
        <label
          >{{ tr("Имя опции")
          }}<input
            :value="o.name"
            @input="opt(Number(i), 'name', value($event))" /></label
        ><label
          >{{ tr("Подсказка")
          }}<input
            :value="o.description"
            @input="opt(Number(i), 'description', value($event))" /></label
        ><label
          >{{ tr("Тип")
          }}<select
            :value="o.type"
            @change="opt(Number(i), 'type', value($event))"
          >
            <option
              :value="s"
              v-for="s in [
                'STRING',
                'INTEGER',
                'NUMBER',
                'BOOLEAN',
                'USER',
                'ROLE',
                'CHANNEL',
              ]"
            >
              {{ displayCode(s) }}
            </option>
          </select></label
        ><label class="inline"
          ><input
            type="checkbox"
            :checked="o.required"
            @change="
              opt(
                Number(i),
                'required',
                ($event.target as HTMLInputElement).checked,
              )
            "
          />{{ tr("Обязательная") }}</label
        >
      </div>
      <button
        @click="
          edit('options', [
            ...(cfg.options || []),
            {
              name: 'option' + ((cfg.options || []).length + 1),
              description: tr('Аргумент команды'),
              type: 'STRING',
              required: false,
            },
          ])
        "
      >
        {{ tr("Добавить опцию команды") }}
      </button></template
    ><template
      v-if="type === 'EVENT_MESSAGE_CREATE' || type === 'CRON_SCHEDULE'"
      ><label
        >{{ tr("Канал")
        }}<select
          :value="cfg.channelId"
          @change="edit('channelId', value($event))"
        >
          <option value="">{{ tr("Не указан") }}</option>
          <option v-for="c in app.config.channels" :value="c.id">
            {{ c.name }}
          </option>
        </select></label
      ><label v-if="type === 'EVENT_MESSAGE_CREATE'"
        >{{ tr("Искомое слово")
        }}<input
          :value="cfg.word"
          @input="edit('word', value($event))" /></label
      ><label v-else
        >{{ tr("Расписание UTC (5 полей cron)")
        }}<input
          :value="cfg.cron"
          @input="edit('cron', value($event))"
          placeholder="0 9 * * *" /></label></template
    ><label v-if="type === 'CALLABLE'"
      >{{ tr("Имя точки вызова")
      }}<input
        :value="cfg.name"
        @input="edit('name', value($event))"
      /><small>{{
        tr("Запускается только блоком вызова другого сценария.")
      }}</small></label
    ><label v-if="type.startsWith('COMPONENT_')"
      >{{ tr("Custom ID компонента")
      }}<input :value="cfg.customId" @input="edit('customId', value($event))"
    /></label>
  </section>
</template>
