<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { ImagePlus, RefreshCw, Copy, X, Trash2 } from "lucide-vue-next";
import { api, useApp } from "./lib";
import { tr, language, feedback } from "./i18n";
type ImageEntry = {
  name: string;
  url: string;
  size: number;
  createdAt: number;
  inUse: boolean;
  usedIn: string[];
};
const props = defineProps<{
  base: string;
  compact?: boolean;
  modelValue?: string;
  revision?: number;
}>();
const emit = defineEmits<{ (e: "update:modelValue", v: string): void }>();
const app = useApp(),
  items = ref<ImageEntry[]>([]),
  busy = ref(false),
  loaded = ref(false),
  error = ref(""),
  file = ref<HTMLInputElement | null>(null);
let active = true,
  request = 0,
  refreshPending = false;
onUnmounted(() => {
  active = false;
  request++;
});
const total = computed(() => items.value.reduce((sum, v) => sum + v.size, 0));
const unused = computed(() => items.value.filter((v) => !v.inUse).length);
function size(n: number) {
  const unit = n >= 1024 * 1024 ? 1024 * 1024 : 1024;
  return (
    new Intl.NumberFormat(language.value, { maximumFractionDigits: 2 }).format(
      n / unit,
    ) +
    " " +
    tr(unit === 1024 ? "КБ" : "МБ")
  );
}
function absolute(image: ImageEntry) {
  return new URL(image.url, location.origin).href;
}
function used(image: ImageEntry) {
  return image.inUse
    ? tr("Используется в:") + " " + image.usedIn.join(", ")
    : tr("Не используется");
}
function selected(image: ImageEntry) {
  if (!props.modelValue) return false;
  try {
    const u = new URL(props.modelValue, location.origin);
    return (
      u.origin === location.origin &&
      decodeURIComponent(u.pathname) === image.url
    );
  } catch {
    return false;
  }
}
async function load() {
  const q = ++request;
  try {
    const rows = await api(props.base + "images");
    if (active && q === request) {
      items.value = rows;
      loaded.value = true;
    }
  } catch (e) {
    if (active && q === request) throw e;
  }
}
async function work(fn: () => Promise<void>) {
  if (busy.value || !active) return;
  busy.value = true;
  error.value = "";
  try {
    await fn();
  } catch (e) {
    if (active) error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = false;
    if (active && refreshPending) {
      refreshPending = false;
      void work(load);
    }
  }
}
onMounted(() => work(load));
watch(
  () => props.revision,
  () => {
    if (busy.value) refreshPending = true;
    else void work(load);
  },
);
async function upload(e: Event) {
  const input = e.target as HTMLInputElement,
    f = input.files?.[0];
  input.value = "";
  if (!f) return;
  await work(async () => {
    const fd = new FormData();
    fd.set("file", f);
    const result = await api(props.base + "images", "POST", fd);
    if (active && props.compact) emit("update:modelValue", result.url);
    await load();
  });
}
async function remove(image: ImageEntry) {
  if (
    !confirm(
      image.inUse
        ? tr("Изображение используется в:") +
            "\n" +
            image.usedIn.join("\n") +
            "\n\n" +
            tr(
              "Удаление приведёт к отсутствию картинки в этих сценариях или шаблонах. Продолжить?",
            )
        : tr("Удалить изображение с сервера?"),
    )
  )
    return;
  await work(async () => {
    try {
      await api(
        props.base +
          "images/" +
          encodeURIComponent(image.name) +
          (image.inUse ? "" : "?unusedOnly=true"),
        "DELETE",
      );
      if (active && selected(image)) emit("update:modelValue", "");
    } catch (e) {
      await load();
      throw e;
    }
    await load();
  });
}
async function cleanup() {
  if (
    !unused.value ||
    !confirm(
      tr(
        "Удалить все неиспользуемые изображения? Несохранённые черновики и динамические ссылки не учитываются.",
      ),
    )
  )
    return;
  await work(async () => {
    const result = await api(props.base + "images", "DELETE");
    await load();
    app.notice = "Удалено файлов: " + result.deleted;
  });
}
async function copy(image: ImageEntry) {
  await work(async () => {
    const url = absolute(image);
    try {
      await navigator.clipboard.writeText(url);
      app.notice = "URL скопирован";
    } catch {
      throw Error(
        "Не удалось скопировать URL. Выделите ссылку в карточке вручную.",
      );
    }
  });
}
</script>
<template>
  <section
    :class="[
      'media-gallery',
      compact ? 'media-compact' : 'card sheet media-catalog',
    ]"
  >
    <div class="media-heading">
      <div>
        <h2>
          {{
            tr(compact ? "Загруженные изображения" : "Медиа-каталог сервера")
          }}
        </h2>
        <p v-if="!compact" class="muted">
          {{ tr("Файлов:") }} {{ items.length }} · {{ size(total) }}
        </p>
      </div>
      <button
        type="button"
        class="media-refresh"
        :aria-label="tr('Обновить изображения')"
        :title="tr('Обновить изображения')"
        :disabled="busy"
        @click="work(load)"
      >
        <RefreshCw :size="16" aria-hidden="true" />
      </button>
    </div>
    <div class="actions media-actions">
      <button type="button" :disabled="busy" @click="file?.click()">
        <ImagePlus :size="16" aria-hidden="true" />{{
          tr("Загрузить изображение")
        }}
      </button>
      <input
        ref="file"
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        :aria-label="tr('Файл изображения')"
        @change="upload"
      />
      <button
        v-if="!compact"
        type="button"
        :disabled="busy || !unused"
        @click="cleanup"
      >
        <Trash2 :size="16" aria-hidden="true" />{{
          tr("Удалить неиспользуемые")
        }}
        ({{ unused }})
      </button>
    </div>
    <p v-if="error" class="media-error" role="alert">{{ feedback(error) }}</p>
    <p v-if="!loaded && !error" class="muted">{{ tr("Загрузка…") }}</p>
    <p v-if="loaded && !items.length" class="media-empty muted">
      {{ tr("Изображений пока нет. Загрузите первое.") }}
    </p>
    <div class="media-grid" :aria-busy="busy">
      <article
        v-for="image in items"
        :key="image.name"
        :class="['media-tile', { selected: compact && selected(image) }]"
      >
        <button
          v-if="compact"
          class="media-pick"
          type="button"
          :aria-label="tr('Выбрать изображение') + ' ' + image.name"
          :aria-pressed="selected(image)"
          :disabled="busy"
          @click="emit('update:modelValue', image.url)"
        >
          <img
            :src="image.url"
            :alt="tr('Изображение Embed')"
            loading="lazy"
            decoding="async"
          />
        </button>
        <img
          v-else
          class="media-thumb"
          :src="image.url"
          :alt="tr('Изображение Embed')"
          loading="lazy"
          decoding="async"
        />
        <div class="media-details">
          <div class="media-meta">
            <span
              class="badge"
              :class="image.inUse ? 'media-used' : ''"
              :title="used(image)"
              >{{ tr(image.inUse ? "Используется" : "Не используется") }}</span
            >
            <small v-if="!compact">{{ size(image.size) }}</small>
          </div>
          <p v-if="!compact && image.inUse" class="media-usage">
            {{ used(image) }}
          </p>
          <input
            v-if="!compact"
            readonly
            class="mono media-url"
            :value="absolute(image)"
            :aria-label="tr('Изображение URL')"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <div class="actions media-card-actions" v-if="!compact">
            <button type="button" :disabled="busy" @click="copy(image)">
              <Copy :size="14" aria-hidden="true" />{{ tr("Копировать URL") }}
            </button>
            <button
              type="button"
              class="danger"
              :disabled="busy"
              @click="remove(image)"
            >
              {{ tr("Удалить") }}
            </button>
          </div>
        </div>
        <button
          v-if="compact"
          type="button"
          class="media-delete"
          :disabled="busy"
          :aria-label="tr('Удалить изображение') + ' ' + image.name"
          :title="tr('Удалить изображение')"
          @click="remove(image)"
        >
          <X :size="14" aria-hidden="true" />
        </button>
      </article>
    </div>
  </section>
</template>
