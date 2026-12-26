<script setup lang="ts">
import { tr, displayCode, feedback, appJson } from "./i18n";
import TriggerForm from "./TriggerForm.vue";
import ComponentForm from "./ComponentForm.vue";
import MediaGallery from "./MediaGallery.vue";
import { ref, computed, onMounted, nextTick, watch, onBeforeUnmount } from "vue";
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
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
import { api, cleanFlow, download, useApp, type D } from "./lib";
import {
  exercise,
  isPractice,
  lessons,
  lessonCompanions,
  practiceMainId,
} from "./lessons";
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
  callTargets = ref<D[]>([]),
  previewEntry = ref(""),
  primaryId = ref(""),
  companions = practice ? lessonCompanions(practice) : [],
  { fitView, screenToFlowCoordinate, updateNodeInternals } = useVueFlow();
const node = computed(() => nodes.value.find((n) => n.id === selected.value));
const triggerNodes = computed(() =>
  nodes.value.filter((n) => n.data.kind === "TRIGGER"),
);
const primary = computed(() => primaryId.value || triggerNodes.value[0]?.id);
const isPrimary = computed(() => node.value?.id === primary.value);
const extraTrig = computed({
  get: () =>
    JSON.stringify(node.value?.data.config.triggerConfig || {}, null, 2),
  set: (v: string) => {
    if (node.value) node.value.data.config.triggerConfig = appJson(v);
  },
});
function changeExtra() {
  const cfg = node.value.data.config;
  cfg.triggerConfig = structuredClone(triggerDefs[cfg.triggerType]);
  if (cfg.triggerType === "SLASH_COMMAND")
    cfg.triggerConfig.name = "entry-" + crypto.randomUUID().slice(0, 6);
}
function choicePorts(d: D) {
  if (d.kind !== "SEND_MESSAGE") return [];
  const c = d.config,
    ports = [
      ...(c.buttons || []).map((b: D) => ({
        id: "btn:" + b.customId,
        label: b.label,
        kind: "button",
      })),
      ...(c.select?.options || []).map((o: D) => ({
        id: "opt:" + o.value,
        label: o.label,
        kind: "select",
      })),
    ];
  return ports.length
    ? [
        { id: "next", label: tr("Далее сразу"), kind: "next" },
        ...ports,
        { id: "default", label: tr("Иначе"), kind: "default" },
      ]
    : [];
}
const linkTargets = computed(() =>
  nodes.value.filter(
    (n) => n.id !== node.value?.id && n.data.kind !== "TRIGGER",
  ),
);
function targetCaption(n: D) {
  const c = n.data.config;
  const detail =
    n.data.kind === "CALL_FLOW"
      ? callTargets.value.find((t) => t.id === c.flowId)?.name
      : c.text || c.key;
  return (
    tr(labels[n.data.kind]) +
    (detail ? " · " + String(detail).slice(0, 55) : " · " + n.id)
  );
}
function connectPort(handle: string, value: string) {
  if (!node.value) return;
  edges.value = edges.value.filter(
    (e) => !(e.source === node.value.id && e.sourceHandle === handle),
  );
  if (value)
    link({
      source: node.value.id,
      target: value,
      sourceHandle: handle,
      targetHandle: null,
    });
}
function edgeLabel(source: string, handle: string) {
  const n = nodes.value.find((n) => n.id === source);
  if (handle === "next") return "";
  return n
    ? choicePorts(n.data).find((p) => p.id === handle)?.label || handle
    : handle;
}
function triggerCaption(id: string, data: D) {
  const type =
    id === primary.value ? f.value?.triggerType : data.config.triggerType;
  let cfg = data.config.triggerConfig || {};
  if (id === primary.value) {
    try {
      cfg = appJson(trig.value);
    } catch {}
  }
  return type === "SLASH_COMMAND"
    ? "/" + (cfg.name || "…")
    : type === "CALLABLE"
      ? cfg.name || tr("Вызываемый сценарий")
      : displayCode(type || "");
}
const previewChoices = computed(() => {
  const own = triggerNodes.value.map((n) => ({
    key: n.id,
    label: triggerCaption(n.id, n.data),
  }));
  for (const n of nodes.value)
    for (const p of choicePorts(n.data).filter(
      (p) => p.kind === "button" || p.kind === "select",
    )) {
      if (
        edges.value.some(
          (e) =>
            e.source === n.id &&
            (e.sourceHandle === p.id || e.sourceHandle === "default"),
        )
      )
        own.push({
          key: n.id + ":" + p.id,
          label: tr("Выбор:") + " " + p.label,
        });
    }
  return own;
});
watch(previewChoices, (choices) => {
  if (!choices.some((e) => e.key === previewEntry.value))
    previewEntry.value = choices[0]?.key || "";
});
watch(
  () =>
    nodes.value.map((n) => [
      n.id,
      choicePorts(n.data).map((p) => p.id + ":" + p.label),
    ]),
  async () => {
    // Removing a component removes its now-invalid visual edge. Legacy raw IDs
    // remain editable in advanced controls, but a change requires reconnection.
    edges.value = edges.value
      .filter((e) => {
        const n = nodes.value.find((n) => n.id === e.source);
        return (
          !n ||
          !["btn:", "opt:", "default"].some((x) =>
            String(e.sourceHandle || "").startsWith(x),
          ) ||
          choicePorts(n.data).some((p) => p.id === e.sourceHandle)
        );
      })
      .map((e) => ({
        ...e,
        label: edgeLabel(e.source, e.sourceHandle || "next"),
      }));
    await nextTick();
    updateNodeInternals(nodes.value.map((n) => n.id));
  },
  { deep: true },
);
const targets = computed(() =>
  callTargets.value.filter(
    (t) => t.id !== f.value?.id && t.callableEntries?.length,
  ),
);
const targetEntries = computed(
  () =>
    targets.value.find((t) => t.id === node.value?.data.config.flowId)
      ?.callableEntries || [],
);
function pickTarget() {
  if (node.value)
    node.value.data.config.entryId = targetEntries.value[0]?.id || "";
}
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
    primaryId.value =
      x.flowGraph.nodes.find((n: D) => n.type === "TRIGGER")?.id || "";
    nodes.value = x.flowGraph.nodes.map((n: D) => ({
      ...n,
      type: "block",
      data: { kind: n.type, config: n.data },
    }));
    edges.value = x.flowGraph.edges.map((e: D, i: number) => ({
      ...e,
      id: e.id || "edge" + i,
      label: edgeLabel(e.source, e.sourceHandle || "next"),
    }));
    trig.value = JSON.stringify(x.triggerConfig, null, 2);
    rs.value = x.allowedRoleIds.join(", ");
    select(
      nodes.value.find((n) => n.data.kind !== "TRIGGER")?.id ||
        nodes.value[0].id,
    );
    savedState.value = signature();
    if (!practice) {
      [savedEmbeds.value, callTargets.value] = await Promise.all([
        api(path + "embeds"),
        api(path + "flows"),
      ]);
    } else
      callTargets.value = companions.map((item) => ({
        id: item.id,
        name: item.flow.name,
        enabled: true,
        callableEntries: item.flow.flowGraph.nodes
          .filter((n: D) => n.type === "TRIGGER")
          .map((n: D) => ({ id: n.id, name: item.flow.triggerConfig.name })),
      }));
    await nextTick();
    await fitView();
  }),
);
function discardRaw(): boolean {
  if (unapplied.value && !confirm(tr("Отбросить неприменённые поля JSON?"))) return false;
  unapplied.value = false;
  return true;
}
function selectEdge(k: string) {
  if (!discardRaw()) return;
  selectedEdge.value = k;
  selected.value = "";
}
function select(k: string) {
  if (k === selected.value && unapplied.value) return;
  if (!discardRaw()) return;
  selected.value = k;
  selectedEdge.value = "";
  targetField.value = "text";
  adv.value = JSON.stringify(node.value?.data.config || {}, null, 2);
}
function add(kind: string, pos?: { x: number; y: number }) {
  if (nodes.value.length >= 40) return app.report(Error("Предел 40 блоков"));
  if (kind === "TRIGGER" && triggerNodes.value.length >= 6)
    return app.report(Error("Предел 6 триггеров"));
  if (!discardRaw()) return;
  const n = {
    id: "n" + crypto.randomUUID().slice(0, 8),
    type: "block",
    position: pos || {
      x: 80 + nodes.value.length * 105,
      y: 100 + (nodes.value.length % 3) * 70,
    },
    data: {
      kind,
      config:
        kind === "TRIGGER"
          ? {
              triggerType: "SLASH_COMMAND",
              triggerConfig: {
                name: "entry-" + crypto.randomUUID().slice(0, 6),
                description: tr("Дополнительная команда"),
              },
            }
          : newBlock(kind),
    },
  };
  nodes.value.push(n);
  select(n.id);
}
function drag(e: DragEvent, k: string) {
  e.dataTransfer?.setData("application/x-builder-node", k);
}
function drop(e: DragEvent) {
  const k = e.dataTransfer?.getData("application/x-builder-node");
  if (k && Object.hasOwn(defaults, k))
    add(k, screenToFlowCoordinate({ x: e.clientX, y: e.clientY }));
}
function link(c: Connection) {
  if (
    !c.source ||
    !c.target ||
    c.source === c.target ||
    triggerNodes.value.some((n) => n.id === c.target)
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
    label: edgeLabel(c.source, branch),
  });
}
function unselect() {
  if (selectedEdge.value) {
    edges.value = edges.value.filter((e) => e.id !== selectedEdge.value);
    selectedEdge.value = "";
    return;
  }
  if (!node.value || isPrimary.value || !discardRaw()) return;
  nodes.value = nodes.value.filter((n) => n.id !== selected.value);
  edges.value = edges.value.filter(
    (e) => e.source !== selected.value && e.target !== selected.value,
  );
  selected.value = "";
}
async function align() {
  const depths: Record<string, number> = {},
    incoming: Record<string, number> = {};
  for (const n of nodes.value) {
    depths[n.id] = 0;
    incoming[n.id] = 0;
  }
  for (const e of edges.value)
    if (Object.hasOwn(incoming, e.target) && Object.hasOwn(incoming, e.source))
      incoming[e.target]++;
  const queue = nodes.value.filter((n) => !incoming[n.id]).map((n) => n.id);
  for (let i = 0; i < queue.length; i++)
    for (const e of edges.value.filter(
      (e) => e.source === queue[i] && Object.hasOwn(incoming, e.target),
    )) {
      depths[e.target] = Math.max(depths[e.target], depths[e.source] + 1);
      if (--incoming[e.target] === 0) queue.push(e.target);
    }
  const taken: Record<number, number> = {};
  for (const n of nodes.value) {
    const col = depths[n.id] || 0,
      y = taken[col] || 80;
    n.position = { x: col * 285 + 30, y };
    taken[col] =
      y +
      Math.max(
        n.dimensions?.height || 0,
        78 + 30 * choicePorts(n.data).length,
      ) +
      38;
  }
  await nextTick();
  updateNodeInternals(nodes.value.map((n) => n.id));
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
      nodes: [...nodes.value]
        .sort(
          (a, b) =>
            Number(b.id === primary.value) - Number(a.id === primary.value),
        )
        .map((n) => ({
          id: n.id,
          type: n.data.kind,
          data:
            n.id === primary.value
              ? {
                  triggerType: f.value!.triggerType,
                  triggerConfig: appJson(trig.value),
                }
              : n.data.config,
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
// Snapshot only the portable graph, never transient Vue Flow geometry/selection.
const savedState = ref<string | null>(null);
const unapplied = ref(false);
function signature(): string {
  try {
    return JSON.stringify(payload());
  } catch {
    // Invalid raw trigger JSON is still an edit and must not be discarded silently.
    return "invalid:" + trig.value;
  }
}
const dirty = computed(() => savedState.value !== null &&
  (unapplied.value || signature() !== savedState.value));
function confirmLeave() {
  return !dirty.value || confirm(tr("Есть несохранённые изменения. Выйти без сохранения?"));
}
onBeforeRouteLeave(confirmLeave);
onBeforeRouteUpdate((to, from) => to.fullPath === from.fullPath || confirmLeave());
function beforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = "";
}
watch(dirty, on => {
  if (on) window.addEventListener("beforeunload", beforeUnload);
  else window.removeEventListener("beforeunload", beforeUnload);
});
onBeforeUnmount(() => window.removeEventListener("beforeunload", beforeUnload));
async function exportSaved() {
  if (practice || dirty.value) return;
  const data = await api(path + "flows/" + r.params.fid + "/export");
  if (!dirty.value) download(data, r.params.fid + ".json");
}
async function save() {
  if (unapplied.value) throw Error("Сначала примените поля JSON.");
  const snapshot = signature();
  if (practice) {
    const draft = companions.length
      ? await api(path + "flows/bundle", "POST", {
          mainId: practiceMainId,
          flows: [
            { id: practiceMainId, flow: { ...payload(), enabled: false } },
            ...companions.map((item) => ({
              id: item.id,
              flow: { ...item.flow, enabled: false },
            })),
          ],
        })
      : await api(path + "flows", "POST", { ...payload(), enabled: false });
    savedState.value = snapshot;
    await router.replace("/guild/" + r.params.gid + "/flows/" + draft.id);
    app.notice = "Сохранён выключенный черновик. В Discord он не запущен.";
    return;
  }
  await api(path + "flows/" + r.params.fid, "PUT", payload());
  savedState.value = snapshot;
  mediaRevision.value++;
  app.notice = "Сценарий сохранён";
}
async function test() {
  trace.value = await api(path + "dry-run", "POST", {
    flow: payload(),
    sample: {
      ...appJson(samples.value),
      entry: previewEntry.value || undefined,
      ...(companions.length ? { companions } : {}),
    },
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
      customId: "b-" + crypto.randomUUID().slice(0, 8),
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
        <p v-if="dirty" class="muted" role="status">{{ tr(practice
          ? "Изменения в тренажёре не сохранены."
          : "Есть несохранённые изменения. Сохраните сценарий перед экспортом.") }}</p>
      </div>
      <div class="actions">
        <button v-if="!practice" :disabled="saving || dirty" @click="go(exportSaved)">
          {{ tr("Экспорт сохранённого JSON") }}
        </button>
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
            :disabled="k === 'TRIGGER' && triggerNodes.length >= 6"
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
            :min-zoom="0.12"
            :max-zoom="2"
            :delete-key-code="null"
            @connect="link"
            @node-click="select($event.node.id)"
            @edge-click="selectEdge($event.edge.id)"
            fit-view-on-init
            ><template #node-block="{ data, id }"
              ><div
                :class="[
                  'flow-node',
                  { 'flow-choices': choicePorts(data).length },
                ]"
              >
                <Handle
                  v-if="data.kind !== 'TRIGGER'"
                  type="target"
                  :position="Position.Left"
                />
                <small>{{ data.kind }}</small><strong>{{
                  tr(labels[data.kind])
                }}</strong>
                <span v-if="data.kind === 'TRIGGER'" class="flow-entry">{{
                  triggerCaption(id, data)
                }}</span>
                <template v-if="data.kind === 'CONDITION'">
                  <Handle
                    id="true"
                    type="source"
                    :position="Position.Right"
                    :style="{ top: '30%', background: '#16a34a' }"
                  />
                  <Handle
                    id="false"
                    type="source"
                    :position="Position.Right"
                    :style="{ top: '75%', background: '#dc2626' }"
                  />
                </template>
                <template v-else-if="choicePorts(data).length">
                  <div
                    v-for="port in choicePorts(data)"
                    :key="port.id"
                    :class="['flow-port', 'port-' + port.kind]"
                  >
                    <span>{{ port.label }}</span>
                    <Handle
                      :id="port.id"
                      type="source"
                      :position="Position.Right"
                      :style="{ top: '50%', right: '-14px' }"
                    />
                  </div>
                </template>
                <Handle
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
          ><p v-if="isPrimary">
            {{ tr("Триггер настраивается над холстом.") }}
          </p>
          <template v-else
            ><label
              >{{ tr("Тип триггера")
              }}<select
                v-model="node.data.config.triggerType"
                @change="changeExtra"
              >
                <option v-for="(_, k) in triggerDefs" :value="k">
                  {{ displayCode(String(k)) }}
                </option>
              </select></label
            >
            <TriggerForm
              v-model="extraTrig"
              :type="node.data.config.triggerType"
            />
            <button class="danger" @click="unselect">
              {{ tr("Удалить блок") }}
            </button></template
          >
        </template>
        <template v-else-if="node.data.kind === 'CALL_FLOW'">
          <p class="muted">
            {{
              tr(
                "Выберите сценарий с точкой «Вызываемый сценарий». После его выполнения цепочка продолжится.",
              )
            }}
          </p>
          <label
            >{{ tr("Целевой сценарий")
            }}<select
              :aria-label="tr('Целевой сценарий')"
              v-model="node.data.config.flowId"
              @change="pickTarget"
            >
              <option value="">{{ tr("Выберите…") }}</option>
              <option v-for="t in targets" :value="t.id">
                {{ t.name }}{{ !t.enabled ? " (" + tr("Выключен") + ")" : "" }}
              </option>
            </select></label
          >
          <label
            >{{ tr("Точка вызова")
            }}<select
              :aria-label="tr('Точка вызова')"
              v-model="node.data.config.entryId"
            >
              <option value="">{{ tr("Выберите…") }}</option>
              <option v-for="entry in targetEntries" :value="entry.id">
                {{ entry.name }}
              </option>
            </select></label
          >
          <p v-if="!targets.length" class="muted">
            {{
              tr("Сначала создайте сценарий с триггером «Вызываемый сценарий».")
            }}
          </p>
          <button
            v-if="!practice"
            @click="
              go(async () => {
                callTargets = await api(path + 'flows');
              })
            "
          >
            {{ tr("Обновить список сценариев") }}
          </button>
          <button class="danger" @click="unselect">
            {{ tr("Удалить блок") }}
          </button>
        </template>
        <template v-else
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
            <button
              v-if="node.data.kind === 'SEND_MESSAGE'"
              :disabled="(node.data.config.buttons || []).length >= 5"
              @click="addButton"
            >
              {{ tr("Добавить кнопку") }}
            </button>
            <div v-if="node.data.kind === 'SEND_MESSAGE'" class="stack">
              <div v-for="(b, i) in node.data.config.buttons" class="stack">
                <label
                  >{{ tr("Текст кнопки") }}<input v-model="b.label"
                /></label>
                <details>
                  <summary>{{ tr("Дополнительные ID") }}</summary>
                  <label>Custom ID<input v-model="b.customId" /></label>
                </details>
                ><button @click="node.data.config.buttons.splice(i, 1)">
                  {{ tr("Убрать кнопку") }}
                </button>
              </div>
            </div>
            <p v-if="choicePorts(node.data).length" class="muted">
              {{
                tr(
                  "Соедините подписанные выходы с ответами. «Далее сразу» выполняется при отправке, «Иначе» — для любого текущего пункта без своей связи. При наличии визуальной ветки все кнопки и пункты этого сообщения обрабатываются здесь.",
                )
              }}
            </p>
            <details v-if="choicePorts(node.data).length" class="branch-picker">
              <summary>{{ tr("Связи меню без перетаскивания") }}</summary>
              <label v-for="port in choicePorts(node.data)" :key="port.id"
                >{{ port.label }}
                <select
                  :aria-label="tr('Связь:') + ' ' + port.label"
                  :value="
                    edges.find(
                      (e) => e.source === node.id && e.sourceHandle === port.id,
                    )?.target || ''
                  "
                  @change="
                    connectPort(
                      port.id,
                      ($event.target as HTMLSelectElement).value,
                    )
                  "
                >
                  <option value="">{{ tr("Не соединено") }}</option>
                  <option v-for="n in linkTargets" :value="n.id">
                    {{ targetCaption(n) }}
                  </option>
                </select>
              </label>
            </details>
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
                if ((e.target as HTMLDetailsElement).open && !unapplied)
                  adv = JSON.stringify(node?.data.config || {}, null, 2);
              }
            "
          >
            <summary>{{ tr("Все поля (JSON)") }}</summary>
            <textarea v-model="adv" @input="unapplied = true" class="mono"></textarea
            ><button
              @click="
                go(async () => {
                  node!.data.config = appJson(adv);
                  unapplied = false;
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
    <section
      class="card sheet stack simulation-entry"
      v-if="previewChoices.length > 1"
    >
      <label
        >{{ tr("Что проверить")
        }}<select v-model="previewEntry" :aria-label="tr('Что проверить')">
          <option v-for="choice in previewChoices" :value="choice.key">
            {{ choice.label }}
          </option>
        </select></label
      >
      <small>{{
        tr(
          "Выбор пункта запускается как новое отдельное событие. Тест никогда не ждёт нажатия.",
        )
      }}</small>
      <div
        v-if="practice === 'buttons' || practice === 'multiflow'"
        class="actions"
      >
        <button
          v-for="choice in previewChoices"
          @click="
            previewEntry = choice.key;
            go(test);
          "
          :disabled="saving"
        >
          {{ tr("Проверить:") }} {{ choice.label }}
        </button>
      </div>
    </section>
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
        <small v-if="s.calledFlow || s.flowName" class="muted">{{
          s.calledFlow || s.flowName
        }}</small>
        <p v-if="s.preview" class="preview">{{ s.preview }}</p>
        <ul v-if="s.choices?.length" class="trace-choices">
          <li v-for="label in s.choices">{{ label }}</li>
        </ul>
      </div>
    </section></template
  >
</template>
