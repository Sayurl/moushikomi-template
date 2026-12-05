// セットアップウィザードの画面ロジック（依存なし）
const TOKEN = document.querySelector('meta[name="wizard-token"]').content;
const $ = (id) => document.getElementById(id);

const state = { catalog: null, presetId: null, inputs: {}, workerName: "" };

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
const allInputs = () => preset().modules.flatMap((m) => m.inputs);

// datetime-local（この PC の時刻）⇔ UTC の 'YYYY-MM-DD HH:MM:SS'
function localToUtc(value) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "invalid" : d.toISOString().slice(0, 19).replace("T", " ");
}
function displayInput(input, value) {
  if (!value) return "（なし）";
  if (input.type === "datetime") return new Date(`${value.replace(" ", "T")}Z`).toLocaleString("ja-JP");
  if (input.type === "number") return `${value}`;
  return value;
}

// 1. プリセット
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
  box.addEventListener("change", (e) => {
    state.presetId = e.target.value;
  });
}

// 2. 入力
function renderInputs(fieldErrors = {}) {
  const form = $("inputs-form");
  form.replaceChildren(
    ...allInputs().map((input) => {
      const id = `in-${input.key}`;
      const type = input.type === "datetime" ? "datetime-local" : input.type === "number" ? "number" : "text";
      const field = el("input", {
        id,
        type,
        name: input.key,
        required: input.required,
        min: input.type === "number" ? "1" : undefined,
        inputmode: input.type === "number" ? "numeric" : undefined,
      });
      const saved = state.inputs[input.key];
      if (saved !== undefined) field.value = saved;
      else if (input.defaultValue && input.type === "text") field.value = "";
      return el(
        "div",
        { class: "field" },
        el("label", { for: id }, input.label, input.required ? el("span", { class: "required", text: "必須" }) : ""),
        field,
        input.help ? el("p", { class: "help", text: input.help }) : "",
        el("p", { class: "error", text: fieldErrors[input.key] ?? "" }),
      );
    }),
  );
  $("worker-name").value = state.workerName;
}

function collectInputs() {
  const raw = {};
  const errors = {};
  for (const input of allInputs()) {
    const value = $(`in-${input.key}`).value.trim();
    raw[input.key] = value;
    if (input.required && !value) errors[input.key] = `${input.label}を入力してください`;
    if (input.type === "number" && value && !/^[1-9]\d*$/.test(value)) errors[input.key] = `${input.label}は1以上の整数で入力してください`;
  }
  state.inputs = raw;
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

// 3. 確認
function renderSummary() {
  const dl = $("summary");
  const inputs = apiInputs();
  dl.replaceChildren(
    el("dt", { text: "使い方" }),
    el("dd", { text: preset().label }),
    el("dt", { text: "含まれる機能" }),
    el("dd", { text: preset().modules.map((m) => m.label).join("、") }),
    ...allInputs().flatMap((i) => [el("dt", { text: i.label }), el("dd", { text: displayInput(i, inputs[i.key]) })]),
    el("dt", { text: "公開アドレスの名前" }),
    el("dd", { text: state.workerName }),
  );
}

// 4. 公開
function appendLog(line) {
  const log = $("log");
  log.textContent += `${line}\n`;
  log.scrollTop = log.scrollHeight;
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
      $("admin-link").href = `${ev.url}/admin`;
      $("admin-link").textContent = `${ev.url}/admin`;
    }
    if (ev.type === "done") {
      source.close();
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
    const { data: result } = await api("/api/compose", { presetId: state.presetId, inputs: apiInputs(), workerName: state.workerName });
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
    show("deploy");
  };
  $("deploy").onclick = async () => {
    $("deploy").disabled = true;
    $("deploy").textContent = "公開しています…";
    $("done-box").hidden = true;
    $("fail-box").hidden = true;
    const { status, data: result } = await api("/api/deploy", { workerName: state.workerName });
    if (status !== 202) {
      $("deploy").disabled = false;
      $("deploy").textContent = "公開する";
      appendLog(result.error ?? "公開を始められませんでした");
      $("fail-box").hidden = false;
      return;
    }
    watchDeploy();
  };
}

main();
