<script setup lang="ts">
import { tr, displayCode, feedback, appJson } from "./i18n";
import TriggerForm from "./TriggerForm.vue";
import ComponentForm from "./ComponentForm.vue";
import MediaGallery from "./MediaGallery.vue";
import { ref, computed, onMounted, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  VueFlow,
  Handle,
  Position,
  useVueFlow,
  type Connection,
  type Node,
  type Edge,
} from "@vue-flow/core";
import { Background } from "@vue-flow/background";
import { Controls } from "@vue-flow/controls";
import { MiniMap } from "@vue-flow/minimap";
import {
  Play,
  Save,
  GitBranch,
  Plus,
  Minus,
  Maximize,
  MousePointer2,
} from "lucide-vue-next";
import "@vue-flow/core/dist/style.css";
import "@vue-flow/core/dist/theme-default.css";
import "@vue-flow/controls/dist/style.css";
import "@vue-flow/minimap/dist/style.css";
import { api, cleanFlow, useApp, type D } from "./lib";
import { exercise, isPractice, lessons } from "./lessons";
import { newBlock, defaults, labels, vars, triggerDefs } from "./blocks";
const app = useApp(),
  r = useRoute(),
  router = useRouter(),
  practice = isPractice(r.params.exercise) ? r.params.exercise : null,
  lesson = lessons.find((l) => l.key === practice),
  path = "guild/" + r.params.gid + "/",
  f = ref<D | null>(null),
  nodes = ref<any[]>([]),
  edges = ref<any[]>([]),
  selected = ref(""),
  selectedEdge = ref(""),
  trace = ref<D | null>(null),
  tracePanel = ref<HTMLElement | null>(null),
  samples = ref('{"args":{"value":"yes"}}'),
  adv = ref(""),
  trig = ref(""),
  rs = ref(""),
  targetField = ref("text"),
  varSel = ref(""),
  saving = ref(false),
  savedEmbeds = ref<D[]>([]),
  embedName = ref(""),
  mediaRevision = ref(0),
  { fitView, screenToFlowCoordinate } = useVueFlow();
const node = computed(() => nodes.value.find((n) => n.id === selected.value));
async function go(fn: () => Promise<unknown>) {
  if (saving.value) return;
  app.error = "";
  saving.value = true;
  try {
    await fn();
  } catch (e) {
    app.report(e);
  } finally {
    saving.value = false;
  }
}
onMounted(() =>
  go(async () => {
    const x = practice
      ? exercise(practice)
      : await api(path + "flows/" + r.params.fid);
    f.value = x;
    nodes.value = x.flowGraph.nodes.map((n: D) => ({
      ...n,
      type: "block",
      data: { kind: n.type, config: n.data },
    }));
    edges.value = x.flowGraph.edges.map((e: D, i: number) => ({
      ...e,
      id: e.id || "edge" + i,
      label: e.sourceHandle === "next" ? "" : e.sourceHandle,
    }));
    trig.value = JSON.stringify(x.triggerConfig, null, 2);
    rs.value = x.allowedRoleIds.join(", ");
    select(
      nodes.value.find((n) => n.data.kind !== "TRIGGER")?.id ||
        nodes.value[0].id,
    );
    if (!practice) savedEmbeds.value = await api(path + "embeds");
    await nextTick();
    await fitView();
  }),
);
function select(k: string) {
  selected.value = k;
  selectedEdge.value = "";
  targetField.value = "text";
  adv.value = JSON.stringify(node.value?.data.config || {}, null, 2);
}
function add(kind: string, pos?: { x: number; y: number }) {
  if (nodes.value.length >= 25) return app.report(Error("Предел 25 нод"));
  const n = {
    id: "n" + crypto.randomUUID().slice(0, 8),
    type: "block",
    position: pos || {
      x: 80 + nodes.value.length * 105,
      y: 100 + (nodes.value.length % 3) * 70,
    },
    data: { kind, config: newBlock(kind) },
  };
  nodes.value.push(n);
  select(n.id);
}
function drag(e: DragEvent, k: string) {
  e.dataTransfer?.setData("application/x-builder-node", k);
}
function drop(e: DragEvent) {
  const k = e.dataTransfer?.getData("application/x-builder-node");
  if (k && Object.hasOwn(defaults, k) && k !== "TRIGGER")
    add(k, screenToFlowCoordinate({ x: e.clientX, y: e.clientY }));
}
function link(c: Connection) {
  if (
    !c.source ||
    !c.target ||
    c.source === c.target ||
    c.target === nodes.value.find((n) => n.data.kind === "TRIGGER")?.id
  )
    return;
  const branch = c.sourceHandle || "next";
  edges.value = edges.value.filter(
    (e) => !(e.source === c.source && e.sourceHandle === branch),
  );
  edges.value.push({
    id: "e" + crypto.randomUUID(),
    source: c.source,
    target: c.target,
    sourceHandle: branch,
    label: branch === "next" ? "" : branch,
  });
}
function unselect() {
  if (selectedEdge.value) {
    edges.value = edges.value.filter((e) => e.id !== selectedEdge.value);
    selectedEdge.value = "";
    return;
  }
  if (!node.value || node.value.data.kind === "TRIGGER") return;
  nodes.value = nodes.value.filter((n) => n.id !== selected.value);
  edges.value = edges.value.filter(
    (e) => e.source !== selected.value && e.target !== selected.value,
  );
  selected.value = "";
}
async function align() {
  const depths: Record<string, number> = {},
    queue: [[string, number], ...[string, number][]] = [
      [nodes.value.find((n) => n.data.kind === "TRIGGER")!.id, 0],
    ];
  for (let i = 0; i < queue.length; i++) {
    const [k, d] = queue[i];
    if (Object.hasOwn(depths, k)) continue;
    depths[k] = d;
    for (const e of edges.value.filter((e) => e.source === k))
      queue.push([e.target, d + 1]);
  }
  const taken: Record<number, number> = {};
  for (const n of nodes.value) {
    const x = depths[n.id] ?? 0,
      y = taken[x] || 0;
    taken[x] = y + 1;
    n.position = { x: x * 220 + 30, y: y * 100 + 80 };
  }
  await nextTick();
  await fitView();
}
function payload() {
  if (!f.value) throw Error("Загрузка…");
  return {
    ...cleanFlow(f.value),
    triggerConfig: appJson(trig.value),
    allowedRoleIds: rs.value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    flowGraph: {
      nodes: nodes.value.map((n) => ({
        id: n.id,
        type: n.data.kind,
        data: n.data.config,
        position: n.position,
      })),
      edges: edges.value.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle || "next",
      })),
    },
  };
}
async function save() {
  if (practice) {
    const draft = await api(path + "flows", "POST", {
      ...payload(),
      enabled: false,
    });
    await router.replace("/guild/" + r.params.gid + "/flows/" + draft.id);
    app.notice = "Сохранён выключенный черновик. В Discord он не запущен.";
    return;
  }
  await api(path + "flows/" + r.params.fid, "PUT", payload());
  mediaRevision.value++;
  app.notice = "Сценарий сохранён";
}
async function test() {
  trace.value = await api(path + "dry-run", "POST", {
    flow: payload(),
    sample: appJson(samples.value),
  });
  if (practice) {
    await nextTick();
    tracePanel.value?.focus();
  }
}
function insertVar() {
  if (!node.value || !varSel.value) return;
  const k = targetField.value;
  node.value.data.config[k] =
    String(node.value.data.config[k] || "") + varSel.value;
  varSel.value = "";
}
function addButton() {
  const d = node.value!.data.config;
  d.buttons ||= [];
  if (d.buttons.length < 5)
    d.buttons.push({
      label: tr("Кнопка"),
      customId: "button" + (d.buttons.length + 1),
      style: "primary",
    });
}
</script>
<template>
  <template v-if="f"
    ><div class="row heading">
      <div>
        <p class="kicker">
          {{ tr(practice ? "УЧЕБНЫЙ ТРЕНАЖЁР" : "ВИЗУАЛЬНЫЙ РЕДАКТОР") }}
        </p>
        <h1>{{ f.name }}</h1>
      </div>
      <div class="actions">
        <button @click="go(test)" :disabled="saving">
          <Play :size="16" /> {{ tr("Тестовый запуск") }}</button
        ><button class="primary" @click="go(save)" :disabled="saving">
          <Save :size="16" />
          {{ tr(practice ? "Сохранить как черновик" : "Сохранить") }}
        </button>
      </div>
    </div>
    <section
      v-if="lesson"
      class="card sheet practice-tip"
      :aria-label="tr('Подсказки тренажёра')"
    >
      <router-link :to="'/guild/' + r.params.gid + '/learn/' + practice">{{
        tr("← Вернуться к уроку")
      }}</router-link>
      <h2>{{ tr(lesson.title) }}</h2>
      <p>
        {{
          tr(
            "Это несохранённый пример. Меняйте его свободно: выход сбрасывает изменения. В Discord ничего не отправится.",
          )
        }}
      </p>
      <details>
        <summary>{{ tr("Показать шаги урока") }}</summary>
        <ol>
          <li v-for="[title, note] in lesson.steps" :key="title">
            <strong>{{ tr(title) }}.</strong> {{ tr(note) }}
          </li>
        </ol>
      </details>
      <div v-if="practice === 'branch'" class="actions">
        <strong>{{ tr("Проверить ветку:") }}</strong><button
          v-for="v in ['yes', 'no']"
          :aria-pressed="JSON.stringify({ args: { value: v } }) === samples"
          @click="
            samples = JSON.stringify({ args: { value: v } });
            trace = null;
          "
        >
          {{ tr("Подставить") }} {{ v }}
        </button>
      </div>
    </section>
    <details>
      <summary>{{ tr("Настройки сценария и триггера") }}</summary>
      <div class="grid">
        <label>{{ tr("Название") }}<input v-model="f.name" /></label
        ><label
          >{{ tr("Тип триггера")
          }}<select
            v-model="f.triggerType"
            @change="trig = JSON.stringify(triggerDefs[f.triggerType], null, 2)"
          >
            <option v-for="(_, k) in triggerDefs" :value="k">
              {{ displayCode(String(k)) }}
            </option>
          </select></label
        ><label
          >{{ tr("Cooldown, секунд")
          }}<input
            type="number"
            v-model.number="f.cooldownSeconds"
            min="0"
            max="86400" /></label
        ><label
          >{{ tr("Роли доступа (ID, через запятую)")
          }}<input v-model="rs" /></label
        ><label>{{ tr("Описание") }}<input v-model="f.description" /></label
        ><label class="inline" v-if="!practice"
          ><input type="checkbox" v-model="f.enabled" />{{
            tr("Включён")
          }}</label
        ><label class="inline"
          ><input type="checkbox" v-model="f.ephemeralReply" />{{
            tr("Эфемерные ответы")
          }}</label
        >
      </div>
      <TriggerForm v-model="trig" :type="f.triggerType" />
      <details>
        <summary>{{ tr("Параметры триггера JSON") }}</summary>
        <textarea v-model="trig" class="mono"></textarea>
      </details>
    </details>
    <div class="editor-grid sheet">
      <aside class="card palette">
        <h2>{{ tr("Блоки") }}</h2>
        <small>{{ tr("Нажмите или перетащите") }}</small><template
          v-for="(label, k) in labels"
          ><button
            v-if="k !== 'TRIGGER'"
            draggable="true"
            @dragstart="drag($event, String(k))"
            @click="add(String(k))"
          >
            {{ tr(label) }}
          </button></template
        >
      </aside>
      <div>
        <div class="canvas" @drop.prevent="drop" @dragover.prevent>
          <VueFlow
            v-model:nodes="nodes"
            v-model:edges="edges"
            :delete-key-code="null"
            @connect="link"
            @node-click="select($event.node.id)"
            @edge-click="
              selectedEdge = $event.edge.id;
              selected = '';
            "
            fit-view-on-init
            ><template #node-block="{ data }"
              ><div class="flow-node">
                <Handle
                  v-if="data.kind !== 'TRIGGER'"
                  type="target"
                  :position="Position.Left"
                /><small>{{ data.kind }}</small
                ><strong>{{ tr(labels[data.kind]) }}</strong
                ><template v-if="data.kind === 'CONDITION'"
                  ><Handle
                    id="true"
                    type="source"
                    :position="Position.Right"
                    :style="{ top: '30%', background: '#16a34a' }" /><Handle
                    id="false"
                    type="source"
                    :position="Position.Right"
                    :style="{ top: '75%', background: '#dc2626' }" /></template
                ><Handle
                  v-else
                  id="next"
                  type="source"
                  :position="Position.Right"
                /></div></template
            ><Background /><MiniMap /><Controls>
              <template #icon-zoom-in
                ><Plus aria-hidden="true" /><span class="sr-only">{{
                  tr("Увеличить масштаб")
                }}</span></template
              >
              <template #icon-zoom-out
                ><Minus aria-hidden="true" /><span class="sr-only">{{
                  tr("Уменьшить масштаб")
                }}</span></template
              >
              <template #icon-fit-view
                ><Maximize aria-hidden="true" /><span class="sr-only">{{
                  tr("Показать весь граф")
                }}</span></template
              >
              <template #icon-lock
                ><MousePointer2 aria-hidden="true" /><span class="sr-only">{{
                  tr("Разблокировать граф")
                }}</span></template
              >
              <template #icon-unlock
                ><MousePointer2 aria-hidden="true" /><span class="sr-only">{{
                  tr("Заблокировать граф")
                }}</span></template
              >
            </Controls></VueFlow
          >
        </div>
        <div class="actions">
          <button @click="align">{{ tr("Выровнять граф") }}</button><button
            v-if="selectedEdge"
            @click="unselect"
          >
            {{ tr("Удалить связь") }}
          </button>
        </div>
        <small>{{
          tr(
            "Соедините выход блока со входом следующего. У условия зелёный выход означает «да», красный «нет».",
          )
        }}</small>
      </div>
      <section class="card inspector stack" v-if="node">
        <h2>{{ tr(labels[node.data.kind]) }}</h2>
        <template v-if="node.data.kind === 'TRIGGER'"
          ><p>{{ tr("Триггер настраивается над холстом.") }}</p></template
        ><template v-else
          ><template v-for="(v, k) in node.data.config"
            ><label v-if="k === 'mode'"
              >{{ tr("Доставка")
              }}<select v-model="node.data.config[k]">
                <option
                  :value="m"
                  v-for="m in ['reply', 'ephemeral', 'channel', 'dm']"
                >
                  {{ displayCode(String(m)) }}
                </option>
              </select></label
            ><label v-else-if="k === 'operator'"
              >{{ tr("Сравнение")
              }}<select v-model="node.data.config[k]">
                <option
                  :value="op"
                  v-for="op in [
                    'HAS_ROLE',
                    'NOT_HAS_ROLE',
                    'IN_CHANNEL',
                    'NOT_IN_CHANNEL',
                    'EQUALS',
                    'NOT_EQUALS',
                    'CONTAINS',
                    'STARTS_WITH',
                    'GREATER_THAN',
                    'LESS_THAN',
                    'GREATER_OR_EQUAL',
                    'LESS_OR_EQUAL',
                  ]"
                >
                  {{ displayCode(String(op)) }}
                </option>
              </select></label
            ><label v-else-if="typeof v === 'string'"
              >{{ displayCode(String(k))
              }}<textarea
                v-if="k === 'text'"
                :aria-label="tr('Текст сообщения')"
                v-model="node.data.config[k]"
                @focus="targetField = String(k)"
              ></textarea
              ><input
                v-else
                v-model="node.data.config[k]"
                @focus="targetField = String(k)" /></label
            ><label v-else-if="typeof v === 'number'"
              >{{ displayCode(String(k))
              }}<input
                type="number"
                v-model.number="node.data.config[k]" /></label></template
          ><label
            >{{ tr("Вставить переменную")
            }}<select v-model="varSel" @change="insertVar">
              <option value="">{{ tr("Выберите…") }}</option>
              <option v-for="v in vars">{{ v }}</option>
            </select></label
          >
          <template
            v-if="['SEND_MESSAGE', 'EDIT_MESSAGE'].includes(node.data.kind)"
            ><label
              v-if="
                node.data.config.mode === 'channel' &&
                !Object.hasOwn(node.data.config, 'channelId')
              "
              >{{ tr("Канал")
              }}<select
                @change="
                  node.data.config.channelId = (
                    $event.target as HTMLSelectElement
                  ).value
                "
              >
                <option value="">{{ tr("Текущий") }}</option>
                <option v-for="c in app.config.channels" :value="c.id">
                  {{ c.name }}
                </option>
              </select></label
            ><button
              @click="
                node.data.config.embed ||= {
                  title: '',
                  description: '',
                  color: '#5865f2',
                }
              "
            >
              {{ tr("Настроить Embed") }}</button
            ><template v-if="node.data.config.embed"
              ><label
                >{{ tr("Заголовок Embed")
                }}<input v-model="node.data.config.embed.title" /></label
              ><label
                >{{ tr("Описание Embed")
                }}<textarea
                  v-model="node.data.config.embed.description"
                /></label
              ><label
                >{{ tr("Цвет")
                }}<input
                  type="color"
                  v-model="node.data.config.embed.color" /></label
              ><label
                >{{ tr("Изображение URL")
                }}<input v-model="node.data.config.embed.image" /></label
              ><MediaGallery
                v-if="!practice"
                :key="node.id"
                :base="path"
                compact
                :revision="mediaRevision"
                v-model="node.data.config.embed.image"
              />
              ><label v-if="!practice"
                >{{ tr("Имя шаблона Embed")
                }}<input v-model="embedName" /></label
              ><button
                v-if="!practice"
                @click="
                  go(async () => {
                    await api(path + 'embeds', 'POST', {
                      name: embedName,
                      embedData: node!.data.config.embed,
                      componentsData:
                        node!.data.kind === 'SEND_MESSAGE'
                          ? node!.data.config.buttons || []
                          : [],
                    });
                    savedEmbeds = await api(path + 'embeds');
                    mediaRevision++;
                    app.notice = 'Embed сохранён';
                  })
                "
              >
                {{ tr("Сохранить шаблон Embed") }}
              </button></template
            ><label v-if="savedEmbeds.length"
              >{{ tr("Шаблон Embed")
              }}<select
                @change="
                  (e) => {
                    const a = savedEmbeds.find(
                      (x) => x.id === (e.target as HTMLSelectElement).value,
                    );
                    if (a && node) {
                      node.data.config.embed = JSON.parse(
                        JSON.stringify(a.embedData),
                      );
                      if (node.data.kind === 'SEND_MESSAGE')
                        node.data.config.buttons = JSON.parse(
                          JSON.stringify(a.componentsData),
                        );
                    }
                  }
                "
              >
                <option value="">{{ tr("Выберите…") }}</option>
                <option v-for="b in savedEmbeds" :value="b.id">
                  {{ b.name }}
                </option>
              </select></label
            >
            <button v-if="node.data.kind === 'SEND_MESSAGE'" @click="addButton">
              {{ tr("Добавить кнопку") }}
            </button>
            <div v-if="node.data.kind === 'SEND_MESSAGE'" class="stack">
              <div v-for="(b, i) in node.data.config.buttons" class="stack">
                <label
                  >{{ tr("Текст кнопки") }}<input v-model="b.label" /></label
                ><label>Custom ID<input v-model="b.customId" /></label
                ><button @click="node.data.config.buttons.splice(i, 1)">
                  {{ tr("Убрать кнопку") }}
                </button>
              </div>
            </div>
            <div class="preview">
              <small>{{ tr("ПРЕДПРОСМОТР DISCORD") }}</small>
              <p>{{ node.data.config.text }}</p>
              <strong>{{ node.data.config.embed?.title }}</strong>
              <p>{{ node.data.config.embed?.description }}</p>
              <img
                v-if="
                  node.data.config.embed?.image?.startsWith('/uploads/embeds/')
                "
                :src="node.data.config.embed.image"
                alt="Embed"
              /><span class="badge" v-for="b in node.data.config.buttons">{{
                b.label
              }}</span>
            </div></template
          >
          <ComponentForm :kind="node.data.kind" :config="node.data.config" />
          <details
            @toggle="
              (e) => {
                if ((e.target as HTMLDetailsElement).open)
                  adv = JSON.stringify(node?.data.config || {}, null, 2);
              }
            "
          >
            <summary>{{ tr("Все поля (JSON)") }}</summary>
            <textarea v-model="adv" class="mono"></textarea
            ><button
              @click="
                go(async () => {
                  node!.data.config = appJson(adv);
                })
              "
            >
              {{ tr("Применить поля") }}
            </button>
          </details>
          <button class="danger" @click="unselect">
            {{ tr("Удалить блок") }}
          </button></template
        >
      </section>
    </div>
    <details>
      <summary>{{ tr("Тестовые входные данные") }}</summary>
      <textarea v-model="samples" class="mono" />
    </details>
    <section
      v-if="trace"
      class="card"
      ref="tracePanel"
      tabindex="-1"
      aria-live="polite"
    >
      <h2>
        {{ tr("Трассировка ·") }}
        {{ displayCode(trace.status) + " (" + trace.status + ")" }}
      </h2>
      <p>{{ feedback(trace.errorMessage) }}</p>
      <div v-for="s in trace.trace">
        <code
          >{{ s.nodeId }} · {{ s.type }} · {{ displayCode(s.status) }}
          {{ s.branch || "" }}</code
        >
        <p v-if="s.preview" class="preview">{{ s.preview }}</p>
      </div>
    </section></template
  >
</template>
