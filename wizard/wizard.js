// セットアップウィザードの画面ロジック（依存なし）
const TOKEN = document.querySelector('meta[name="wizard-token"]').content;
const $ = (id) => document.getElementById(id);

const state = {
  catalog: null,
  presetId: null,
  /** プリセットに足す機能（モジュール id） */
  extraModules: new Set(),
  inputs: {},
  /** 秘密値。画面のメモリにだけ持ち、準備のときにサーバーへ渡す（サーバーもディスクに書かない） */
  secrets: {},
  workerName: "",
  /** 公開済みの店舗を更新しているか（秘密値は空欄なら今の値のまま） */
  updating: false,
  /** 更新のとき、すでに有効だった機能。その入力は初期値にしか使われないので、変えられないようにする */
  lockedModules: new Set(),
  /** 公開済みの店舗を更新するときの管理画面リンク（メモリにだけ持つ） */
  adminLink: "",
};

async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "X-Wizard-Token": TOKEN, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function show(step) {
  for (const s of document.querySelectorAll("[data-panel]")) s.hidden = s.dataset.panel !== step;
  for (const li of document.querySelectorAll("[data-step]")) {
    if (li.dataset.step === step) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") node.textContent = v;
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children);
  return node;
}

const preset = () => state.catalog.presets.find((p) => p.id === state.presetId);
/** プリセットに含まれず、追加できる機能 */
const optionalModules = () => {
  const inPreset = new Set(preset().modules.map((m) => m.id));
  return state.catalog.modules.filter((m) => !m.required && !inPreset.has(m.id));
};
const enabledModules = () => [...preset().modules, ...optionalModules().filter((m) => state.extraModules.has(m.id))];
const allInputs = () => enabledModules().flatMap((m) => m.inputs);
const allSecrets = () => enabledModules().flatMap((m) => m.secrets);

// datetime-local（この PC の時刻）⇔ UTC の 'YYYY-MM-DD HH:MM:SS'
function localToUtc(value) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "invalid" : d.toISOString().slice(0, 19).replace("T", " ");
}
function displayInput(input, value) {
  if (!value) return "（なし）";
  if (input.type === "datetime") return new Date(`${value.replace(" ", "T")}Z`).toLocaleString("ja-JP");
  return value;
}

// 1. やりたいこと
function renderPresets() {
  const box = $("presets");
  box.replaceChildren(
    ...state.catalog.presets.map((p) =>
      el(
        "label",
        { class: "preset" },
        el("input", { type: "radio", name: "preset", value: p.id, checked: p.id === state.presetId }),
        el("strong", { text: p.label }),
        el("p", { class: "help", text: p.description }),
        el("ul", {}, ...p.modules.map((m) => el("li", { text: m.label }))),
      ),
    ),
  );
  box.onchange = (e) => {
    state.presetId = e.target.value;
    state.extraModules.clear();
  };
}

// 2. 入力
function inputField(input, error, locked = false) {
  const id = `in-${input.key}`;
  if (input.type === "select") {
    const select = el(
      "select",
      { id, name: input.key, disabled: locked },
      ...(input.options ?? []).map((o) => el("option", { value: o.value, text: o.label })),
    );
    select.value = state.inputs[input.key] ?? input.defaultValue ?? input.options?.[0]?.value ?? "";
    return el(
      "div",
      { class: "field" },
      el("label", { for: id }, input.label, input.required ? el("span", { class: "required", text: "必須" }) : ""),
      select,
      input.help ? el("p", { class: "help", text: input.help }) : "",
      el("p", { class: "error", text: error ?? "" }),
    );
  }
  const type = { datetime: "datetime-local", number: "number", email: "email" }[input.type] ?? "text";
  const field = el("input", {
    id,
    type,
    name: input.key,
    required: input.required,
    min: input.type === "number" ? "1" : undefined,
    inputmode: input.type === "number" ? "numeric" : undefined,
    disabled: locked,
  });
  // まだ入力していない項目は、既定値を入れておく（例：品名「お申込みの品」）
  if (state.inputs[input.key] === undefined && input.defaultValue !== undefined && input.type !== "datetime") {
    field.value = input.defaultValue;
  }
  if (state.inputs[input.key] !== undefined) {
    const v = state.inputs[input.key];
    // 保存されている締切は UTC の 'YYYY-MM-DD HH:MM:SS'。この PC の時刻の datetime-local に戻す
    if (input.type === "datetime" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)) {
      const d = new Date(`${v.replace(" ", "T")}Z`);
      const pad = (n) => String(n).padStart(2, "0");
      field.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } else field.value = v;
  }
  return el(
    "div",
    { class: "field" },
    el("label", { for: id }, input.label, input.required ? el("span", { class: "required", text: "必須" }) : ""),
    field,
    locked
      ? el("p", { class: "help", text: "公開後の変更は、管理画面からできるようにする予定です（いまはここでは変えられません）。" })
      : input.help
        ? el("p", { class: "help", text: input.help })
        : "",
    el("p", { class: "error", text: error ?? "" }),
  );
}

function secretField(secret, error) {
  const id = `sec-${secret.key}`;
  const field = el("input", {
    id,
    type: secret.secret ? "password" : "text",
    autocomplete: "off",
    spellcheck: "false",
    required: secret.required,
  });
  if (state.secrets[secret.key]) field.value = state.secrets[secret.key];
  if (state.updating) field.placeholder = "変えない場合は空欄のまま";
  return el(
    "div",
    { class: "field" },
    el("label", { for: id }, secret.label, secret.required ? el("span", { class: "required", text: "必須" }) : ""),
    field,
    secret.help ? el("p", { class: "help", text: secret.help }) : "",
    el("p", { class: "error", text: error ?? "" }),
  );
}

/** この PC にある公開済みの店舗。選ぶと前回の内容を読み込んで更新に進む */
async function renderInstances() {
  const { data } = await api("/api/instances");
  const list = (data.instances ?? []).filter((i) => i.deployedUrl);
  const box = $("instances");
  if (list.length === 0) return box.replaceChildren();
  box.replaceChildren(
    el("h2", { text: "公開済みの申込フォームを更新する" }),
    el("p", { class: "help", text: "機能を足したり、新しい版にしたりするときはこちら。申込のデータはそのまま残ります。" }),
    ...list.map((inst) => {
      const button = el("button", { type: "button" }, `${inst.inputs.campaignName ?? inst.workerName}（${inst.deployedUrl}）`);
      button.onclick = () => enterUpdate(inst);
      return el("div", { class: "actions" }, button);
    }),
    el("h2", { text: "新しく作る" }),
  );
}

/** 公開済みの店舗の更新に入る（前回の内容を読み込む） */
function enterUpdate(inst) {
  state.updating = true;
  state.presetId = inst.presetId;
  state.extraModules = new Set(inst.extraModules);
  state.inputs = { ...inst.inputs };
  state.workerName = inst.workerName;
  const preset = state.catalog.presets.find((p) => p.id === inst.presetId);
  state.lockedModules = new Set([...(preset?.modules ?? []).map((m) => m.id), ...inst.extraModules]);
  renderInputs();
  show("inputs");
}

function renderInputs(fieldErrors = {}) {
  $("inputs-form").replaceChildren(
    ...enabledModules().flatMap((m) => m.inputs.map((i) => inputField(i, fieldErrors[i.key], state.lockedModules.has(m.id)))),
    ...allSecrets().map((s) => secretField(s, fieldErrors[s.key])),
  );
  const options = optionalModules();
  const extras = $("extras");
  extras.replaceChildren();
  if (options.length > 0) {
    extras.append(
      el("h2", { text: "追加できる機能" }),
      ...options.map((m) =>
        el(
          "label",
          { class: "preset" },
          el("input", { type: "checkbox", value: m.id, checked: state.extraModules.has(m.id) }),
          el("strong", { text: m.label }),
          el("p", { class: "help", text: m.description }),
        ),
      ),
    );
    extras.onchange = (e) => {
      collectInputs();
      if (e.target.checked) state.extraModules.add(e.target.value);
      else state.extraModules.delete(e.target.value);
      renderInputs();
    };
  }
  $("worker-name").value = state.workerName;
}

function collectInputs() {
  const errors = {};
  for (const input of allInputs()) {
    const node = $(`in-${input.key}`);
    if (!node) continue;
    const value = node.value.trim();
    state.inputs[input.key] = value;
    if (input.required && !value) errors[input.key] = `${input.label}を入力してください`;
    if (input.type === "number" && value && !/^[1-9]\d*$/.test(value)) errors[input.key] = `${input.label}は1以上の整数で入力してください`;
    if (input.type === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) errors[input.key] = `${input.label}の形式が正しくありません`;
  }
  for (const secret of allSecrets()) {
    const node = $(`sec-${secret.key}`);
    if (!node) continue;
    const value = node.value.trim();
    state.secrets[secret.key] = value;
    if (secret.required && !value && !state.updating) errors[secret.key] = `${secret.label}を入力してください`;
  }
  state.workerName = $("worker-name").value.trim();
  const nameOk = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(state.workerName);
  $("worker-name-error").textContent = nameOk ? "" : "英小文字・数字・ハイフンで入力してください";
  if (!nameOk) document.querySelector("details").open = true;
  return { errors, ok: Object.keys(errors).length === 0 && nameOk };
}

function apiInputs() {
  const out = {};
  for (const input of allInputs()) {
    const v = state.inputs[input.key] ?? "";
    out[input.key] = input.type === "datetime" ? localToUtc(v) : v;
  }
  return out;
}

function apiSecrets() {
  const out = {};
  for (const s of allSecrets()) if (state.secrets[s.key]) out[s.key] = state.secrets[s.key];
  return out;
}

// 3. 確認
function renderSummary() {
  const inputs = apiInputs();
  $("summary").replaceChildren(
    el("dt", { text: "使い方" }),
    el("dd", { text: preset().label }),
    el("dt", { text: "含まれる機能" }),
    el("dd", { text: enabledModules().map((m) => m.label).join("、") }),
    ...allInputs().flatMap((i) => [el("dt", { text: i.label }), el("dd", { text: displayInput(i, inputs[i.key]) })]),
    ...allSecrets().flatMap((s) => [el("dt", { text: s.label }), el("dd", { text: state.secrets[s.key] ? "入力済み" : "（なし）" })]),
    el("dt", { text: "公開アドレスの名前" }),
    el("dd", { text: state.workerName }),
  );
}

// 4. 公開
let lastLineAt = 0;
let deploying = false;

function appendLog(line) {
  const log = $("log");
  log.textContent += `${line}\n`;
  log.scrollTop = log.scrollHeight;
  lastLineAt = Date.now();
  $("input-box").hidden = true;
}

// 出力が止まったまま処理が続いていたら、確認を求められている可能性がある
setInterval(() => {
  if (deploying && lastLineAt && Date.now() - lastLineAt > 5000) {
    $("input-box").hidden = false;
    $("log-details").open = true;
  }
}, 1000);

async function sendInput(payload) {
  await api("/api/deploy/input", payload);
  lastLineAt = Date.now();
  $("input-box").hidden = true;
}

function showAdminLink(url) {
  $("admin-link").href = url;
  $("admin-link").textContent = url;
  $("admin-box").hidden = false;
}

function watchDeploy() {
  const source = new EventSource(`/api/deploy/events?token=${encodeURIComponent(TOKEN)}`);
  source.onmessage = (e) => {
    const ev = JSON.parse(e.data);
    if (ev.type === "line") appendLog(ev.line);
    if (ev.type === "login") {
      $("login-link").href = ev.url;
      $("login-box").hidden = false;
    }
    if (ev.type === "app") {
      $("app-link").href = ev.url;
      $("app-link").textContent = ev.url;
    }
    if (ev.type === "admin") showAdminLink(ev.url);
    if (ev.type === "done") {
      source.close();
      deploying = false;
      $("input-box").hidden = true;
      $("deploy").disabled = false;
      $("deploy").textContent = "もう一度公開する";
      $("login-box").hidden = true;
      if (ev.state === "succeeded" && ev.appUrl) $("done-box").hidden = false;
      else {
        $("fail-box").hidden = false;
        $("log-details").open = true;
      }
    }
  };
}

async function main() {
  const { data } = await api("/api/catalog");
  state.catalog = data;
  state.presetId = data.presets[0].id;
  state.workerName = data.suggestedWorkerName;
  renderPresets();
  await renderInstances();
  show("preset");

  $("to-inputs").onclick = () => {
    renderInputs();
    show("inputs");
  };
  $("back-to-preset").onclick = () => {
    collectInputs();
    show("preset");
  };
  $("to-confirm").onclick = () => {
    const { errors, ok } = collectInputs();
    if (!ok) return renderInputs(errors);
    renderSummary();
    $("compose-error").textContent = "";
    show("confirm");
  };
  $("back-to-inputs").onclick = () => {
    renderInputs();
    show("inputs");
  };
  $("compose").onclick = async () => {
    const button = $("compose");
    button.disabled = true;
    button.textContent = "準備しています…";
    const { data: result } = await api("/api/compose", {
      presetId: state.presetId,
      extraModules: [...state.extraModules],
      inputs: apiInputs(),
      secrets: apiSecrets(),
      workerName: state.workerName,
    });
    button.disabled = false;
    button.textContent = "準備する";
    if (!result.ok) {
      if (result.fieldErrors) {
        renderInputs(result.fieldErrors);
        return show("inputs");
      }
      $("compose-error").textContent = result.error ?? "準備に失敗しました";
      return;
    }
    $("log").textContent = result.log;
    $("update-link-box").hidden = !state.updating;
    $("update-link").value = state.adminLink;
    show("deploy");
  };
  $("deploy").onclick = async () => {
    $("deploy").disabled = true;
    $("deploy").textContent = "公開しています…";
    for (const id of ["done-box", "fail-box", "admin-box"]) $(id).hidden = true;
    if (state.updating) state.adminLink = $("update-link").value.trim();
    const { status, data: result } = await api("/api/deploy", { workerName: state.workerName, adminLink: state.adminLink });
    if (result.needAdminLink) $("update-link-box").hidden = false;
    if (status !== 202) {
      $("deploy").disabled = false;
      $("deploy").textContent = "公開する";
      appendLog(result.error ?? "公開を始められませんでした");
      $("fail-box").hidden = false;
      return;
    }
    deploying = true;
    lastLineAt = Date.now();
    watchDeploy();
  };
  for (const b of document.querySelectorAll("#input-box [data-key]")) b.onclick = () => sendInput({ key: b.dataset.key });
  $("input-send").onclick = () => {
    sendInput({ text: $("input-text").value });
    $("input-text").value = "";
  };
  $("restore").onclick = async () => {
    $("restore-error").textContent = "";
    $("restore").disabled = true;
    $("restore").textContent = "取り戻しています…";
    const { status, data: result } = await api("/api/restore", { adminLink: $("restore-link").value });
    $("restore").disabled = false;
    $("restore").textContent = "取り戻す";
    if (status !== 200) {
      $("restore-error").textContent = result.error ?? "取り戻せませんでした";
      return;
    }
    state.adminLink = result.adminLink;
    $("restore-link").value = "";
    enterUpdate({ ...result.instance, extraModules: result.instance.extraModules ?? [] });
  };
  $("admin-copy").onclick = () => navigator.clipboard.writeText($("admin-link").href);
  $("admin-regenerate").onclick = async () => {
    const { status, data: result } = await api("/api/admin-link", { workerName: state.workerName });
    if (status === 200) showAdminLink(result.url);
    else appendLog(result.error ?? "作り直せませんでした");
  };
}

main();
