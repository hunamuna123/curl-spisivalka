<script setup lang="ts">
interface FileRec {
  name: string;
  filename: string;
  uploader: string;
  group: string;
  ip: string;
  size: number;
  type: string;
  createdAt: number;
  url: string;
  cmd: string;
}

const files = ref<FileRec[]>([]);
const base = ref("");
const dragging = ref(false);
const uploading = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);
const copied = ref<string | null>(null);
const error = ref("");

const uploader = ref("");
const group = ref("");
const name = ref("");
const pending = ref<File | null>(null);

const NAME_RE = /^[A-Za-z0-9_-]{1,40}$/;
const nameOk = computed(() => NAME_RE.test(name.value));
const canUpload = computed(() => nameOk.value && !!pending.value && !uploading.value);

const host = computed(() => (base.value || "hunadev.ru").replace(/^https?:\/\//, ""));

async function load() {
  const r = await fetch("/api/files");
  const d = await r.json();
  files.value = d.files;
  base.value = d.base;
}

function pick(list: FileList | File[] | null) {
  if (list && list.length) pending.value = list[0];
}
function onPick(e: Event) {
  const t = e.target as HTMLInputElement;
  pick(t.files);
  t.value = "";
}
function onDrop(e: DragEvent) {
  dragging.value = false;
  pick(e.dataTransfer?.files ?? null);
}

async function upload() {
  if (!canUpload.value || !pending.value) return;
  uploading.value = true;
  error.value = "";
  const fd = new FormData();
  fd.append("name", name.value.trim());
  fd.append("uploader", uploader.value);
  fd.append("group", group.value);
  fd.append("file", pending.value);
  try {
    const r = await fetch("/api/upload", { method: "POST", body: fd });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      error.value = d.error || "Не удалось загрузить";
      return;
    }
    name.value = "";
    pending.value = null;
    await load();
  } finally {
    uploading.value = false;
  }
}

async function del(n: string) {
  await fetch(`/api/files/${encodeURIComponent(n)}`, { method: "DELETE" });
  await load();
}

async function patch(n: string, body: Record<string, string>) {
  const r = await fetch(`/api/files/${encodeURIComponent(n)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    alert(d.error || "Не удалось изменить");
    return;
  }
  await load();
}
function renameLink(f: FileRec) {
  const v = prompt(`Название (ссылка) — латиница/цифры/-/_ :`, f.name);
  if (v == null) return;
  const next = v.trim();
  if (!next || next === f.name) return;
  if (!NAME_RE.test(next)) return alert("Только латиница, цифры, дефис и _ (1–40 символов)");
  patch(f.name, { name: next });
}
function regroup(f: FileRec) {
  const v = prompt("Группа (пусто = без группы):", f.group);
  if (v != null) patch(f.name, { group: v.trim() });
}

async function copy(text: string, key: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  copied.value = key;
  setTimeout(() => (copied.value = null), 1200);
}

function fmtSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
function fmtDate(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const grouped = computed(() => {
  const map: Record<string, FileRec[]> = {};
  for (const f of files.value) {
    const g = f.group || "без группы";
    (map[g] ||= []).push(f);
  }
  return Object.keys(map)
    .sort()
    .map((g) => ({ group: g, items: map[g] }));
});

onMounted(() => {
  uploader.value = localStorage.getItem("uploader") || "";
  group.value = localStorage.getItem("group") || "";
  load();
});
watch(uploader, (v) => localStorage.setItem("uploader", v));
watch(group, (v) => localStorage.setItem("group", v));
</script>

<template>
  <div class="wrap">
    <header>
      <h1>hunadev <span>cdn</span></h1>
      <p>Загрузи файл, дай ему название — получишь ссылку <code>{{ host }}/название</code>. Скачать: <code>curl -OJ {{ host }}/название</code></p>
    </header>

    <div class="fields">
      <label>
        <span>Кто я</span>
        <input v-model="uploader" placeholder="напр. mark" />
      </label>
      <label>
        <span>Группа загрузки</span>
        <input v-model="group" placeholder="напр. exam-1" />
      </label>
    </div>

    <div class="upload">
      <label class="namefield">
        <span>Название (ссылка)</span>
        <div class="nameinput" :class="{ bad: name && !nameOk }">
          <code class="prefix">{{ host }}/</code>
          <input v-model="name" placeholder="exam-1" autocomplete="off" spellcheck="false" @keyup.enter="upload" />
        </div>
        <small v-if="name && !nameOk" class="hint bad">Только латиница, цифры, дефис и _ (1–40 символов)</small>
      </label>

      <div
        class="drop"
        :class="{ over: dragging, busy: uploading }"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="onDrop"
        @click="fileInput?.click()"
      >
        <input ref="fileInput" type="file" hidden @change="onPick" />
        <span v-if="pending">📦 {{ pending.name }} <small>({{ fmtSize(pending.size) }})</small></span>
        <span v-else>Перетащи файл сюда или нажми, чтобы выбрать</span>
      </div>

      <button class="go" :disabled="!canUpload" @click="upload">
        {{ uploading ? "Загрузка…" : "Создать ссылку" }}
      </button>
      <p v-if="error" class="hint bad">{{ error }}</p>
    </div>

    <div v-if="files.length" class="groups">
      <section v-for="grp in grouped" :key="grp.group">
        <h2>{{ grp.group }} <small>({{ grp.items.length }})</small></h2>
        <div class="list">
          <div v-for="f in grp.items" :key="f.name" class="row">
            <div class="meta">
              <div class="name" :title="'ссылка: ' + f.name + '\\nфайл: ' + f.filename" @click="renameLink(f)">{{ f.name }}</div>
              <div class="sub">
                {{ f.filename }} · {{ fmtSize(f.size) }} · {{ fmtDate(f.createdAt) }}
                <template v-if="f.uploader || f.ip"> · {{ f.uploader || f.ip }}</template>
              </div>
            </div>
            <div class="cmd" @click="copy(f.cmd, 'c-' + f.name)">
              <code>{{ f.cmd }}</code>
              <button>{{ copied === "c-" + f.name ? "✓" : "copy" }}</button>
            </div>
            <div class="actions">
              <button title="изменить ссылку" @click="renameLink(f)">🔗</button>
              <button title="сменить группу" @click="regroup(f)">⊞</button>
              <a :href="f.url" target="_blank" rel="noopener" title="скачать">↓</a>
              <button class="del" title="удалить" @click="del(f.name)">✕</button>
            </div>
          </div>
        </div>
      </section>
    </div>
    <p v-else class="empty">Пока пусто.</p>
  </div>
</template>

<style>
* { box-sizing: border-box; }
body {
  margin: 0;
  background: #0e0f13;
  color: #e7e9ee;
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
}
.wrap { max-width: 820px; margin: 0 auto; padding: 40px 20px 80px; }
header h1 { margin: 0; font-size: 30px; font-weight: 700; }
header h1 span { color: #6aa6ff; }
header p { color: #9aa0ac; margin: 6px 0 22px; }
code { font-family: ui-monospace, "SF Mono", Menlo, monospace; color: #8fd19e; }
.fields { display: flex; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
.fields label { display: flex; flex-direction: column; gap: 5px; flex: 1; min-width: 180px; }
.fields span { color: #9aa0ac; font-size: 12px; }
.fields input {
  background: #161821;
  border: 1px solid #23262f;
  border-radius: 9px;
  padding: 9px 11px;
  color: #e7e9ee;
  font-size: 14px;
}
.fields input:focus { outline: none; border-color: #6aa6ff; }

.upload {
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: #12141b;
  border: 1px solid #1e212b;
  border-radius: 16px;
  padding: 16px;
}
.namefield { display: flex; flex-direction: column; gap: 6px; }
.namefield > span { color: #9aa0ac; font-size: 12px; }
.nameinput {
  display: flex;
  align-items: center;
  background: #161821;
  border: 1px solid #23262f;
  border-radius: 9px;
  padding: 0 11px;
  overflow: hidden;
}
.nameinput:focus-within { border-color: #6aa6ff; }
.nameinput.bad { border-color: #5a2a2e; }
.nameinput .prefix { color: #767c8a; white-space: nowrap; font-size: 14px; }
.nameinput input {
  flex: 1;
  background: transparent;
  border: 0;
  outline: none;
  color: #e7e9ee;
  font-size: 14px;
  padding: 10px 4px;
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
}
.hint { font-size: 12px; color: #9aa0ac; }
.hint.bad, small.bad { color: #ff9aa0; }

.drop {
  border: 1.5px dashed #353945;
  border-radius: 14px;
  padding: 34px 20px;
  text-align: center;
  color: #9aa0ac;
  cursor: pointer;
  transition: 0.15s;
  user-select: none;
}
.drop:hover { border-color: #4a5060; }
.drop.over { border-color: #6aa6ff; background: #141a26; color: #cdd3df; }
.drop.busy { opacity: 0.6; pointer-events: none; }

.go {
  background: #2b6fff;
  color: #fff;
  border: 0;
  border-radius: 10px;
  padding: 12px 16px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition: 0.15s;
}
.go:hover:not(:disabled) { background: #3b7bff; }
.go:disabled { background: #20242e; color: #5c616d; cursor: not-allowed; }

.groups { margin-top: 26px; display: flex; flex-direction: column; gap: 22px; }
section h2 { font-size: 14px; color: #9aa0ac; margin: 0 0 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
section h2 small { color: #5c616d; font-weight: 400; }
.list { display: flex; flex-direction: column; gap: 10px; }
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  background: #161821;
  border: 1px solid #23262f;
  border-radius: 12px;
  padding: 12px 14px;
}
.meta { width: 200px; min-width: 130px; flex-shrink: 0; }
.name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; font-family: ui-monospace, "SF Mono", Menlo, monospace; }
.name:hover { color: #6aa6ff; }
.sub { color: #767c8a; font-size: 12px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cmd {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  background: #0e0f13;
  border: 1px solid #23262f;
  border-radius: 9px;
  padding: 7px 10px;
  cursor: pointer;
  overflow: hidden;
}
.cmd code { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cmd button {
  margin-left: auto;
  background: #23262f;
  color: #cdd3df;
  border: 0;
  border-radius: 6px;
  padding: 4px 9px;
  font-size: 12px;
  cursor: pointer;
}
.actions { display: flex; gap: 6px; flex-shrink: 0; }
.actions a, .actions button {
  width: 30px;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  text-decoration: none;
  border: 1px solid #23262f;
  background: #1b1e27;
  color: #cdd3df;
  cursor: pointer;
  font-size: 14px;
}
.actions a:hover, .actions button:hover { border-color: #4a5060; }
.del:hover { background: #3a1d20 !important; color: #ff9aa0; border-color: #5a2a2e !important; }
.empty { color: #767c8a; text-align: center; margin-top: 40px; }
</style>
