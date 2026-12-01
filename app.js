const STORAGE_KEY = "c2-ejercicio-v1";
const SVG_NS = "http://www.w3.org/2000/svg";
const $ = (selector) => document.querySelector(selector);

const state = {
  data: null,
  queue: [],
  current: null,
  step: 0,
  resolved: 0,
  total: 0,
  active: false,
  paused: false,
  realHold: false,
  reviewPending: false,
  pendingAnswer: null,
  attempts: 0,
  injected: false,
  suspended: null,
  local: {
    checks: {},
    assignments: {},
    reports: [],
    handovers: [],
    reviews: [],
    timeline: [],
  },
};

function toast(message) {
  const element = $("#toast");
  element.textContent = message;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    element.textContent = "";
  }, 4200);
}

function loadLocalData() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    for (const key of Object.keys(state.local)) {
      if (stored[key] && typeof stored[key] === "object") state.local[key] = stored[key];
    }
  } catch (error) {
    console.error("No se pudieron leer los datos locales.", error);
    toast("No se pudieron recuperar los datos guardados en este navegador.");
  }
}

function saveLocalData() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.local));
  } catch (error) {
    console.error("No se pudieron guardar los datos locales.", error);
    toast("No se pudieron guardar los cambios. Comprueba el espacio disponible del navegador.");
  }
}

async function initialize() {
  loadLocalData();
  try {
    const response = await fetch("./data/ejercicio.json?v=4");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data = await response.json();
  } catch (error) {
    console.error("No se pudo cargar el contenido didáctico.", error);
    $("#status").textContent = "ERROR DE CARGA";
    toast("No se pudieron cargar los casos y checklists. Comprueba la conexión o vuelve a cargar la página.");
    return;
  }

  bindNavigation();
  bindExerciseControls();
  bindForms();
  bindChecklistEvents();
  bindRoleEvents();
  renderCaseSelector();
  renderChecklists();
  renderRoles();
  renderHandoverFields();
  renderReviewFields();
  renderTimeline();
  renderHandovers();
  renderReviews();
  updateProgress();
  updateStatus();
  updateClock();
  setInterval(updateClock, 1000);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js?v=4", { updateViaCache: "none" }).catch((error) => {
      console.error("No se pudo registrar el modo sin conexión.", error);
      toast("El modo sin conexión no está disponible en este momento.");
    });
  }
}

function bindNavigation() {
  document.querySelectorAll(".nav-tab").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".nav-tab").forEach((tab) => tab.classList.remove("active"));
      document.querySelectorAll(".app-view").forEach((view) => view.classList.remove("active"));
      button.classList.add("active");
      $(`#view-${button.dataset.view}`).classList.add("active");
    });
  });
}

function bindExerciseControls() {
  $("#start-practice").addEventListener("click", startPractice);
  $("#inject-case").addEventListener("click", injectCase);
  $("#pause-button").addEventListener("click", togglePause);
  $("#real-button").addEventListener("click", declareRealIncident);
  $("#close-real-dialog").addEventListener("click", () => $("#real-dialog").close());
  $("#confirm-resume").addEventListener("click", confirmRealResume);
  $("#export-data").addEventListener("click", exportLocalData);
  $("#download-log").addEventListener("click", exportLocalData);
}

function bindForms() {
  $("#report-form").addEventListener("submit", saveReport);
  $("#handover-form").addEventListener("submit", saveHandover);
  $("#aar-form").addEventListener("submit", saveReview);
}

function bindChecklistEvents() {
  $("#checklist-groups").addEventListener("change", (event) => {
    const item = event.target.closest("[data-check-id]");
    if (!item) return;
    const id = item.dataset.checkId;
    const check = state.local.checks[id] || { status: "P", responsable: "", evidencia: "" };
    if (event.target.name === "estado" && event.target.value === "V") {
      const responsible = item.querySelector('[name="responsable"]').value.trim();
      const evidence = item.querySelector('[name="evidencia"]').value.trim();
      if (!responsible || !evidence) {
        event.target.value = "P";
        check.status = "P";
        state.local.checks[id] = check;
        saveLocalData();
        toast("Para marcar V, indica responsable y evidencia comprobable.");
        renderChecklistSummary();
        return;
      }
    }
    if (event.target.name === "estado") check.status = event.target.value;
    if (event.target.name === "responsable") check.responsable = event.target.value;
    if (event.target.name === "evidencia") check.evidencia = event.target.value;
    if (check.status === "V" && (!check.responsable.trim() || !check.evidencia.trim())) {
      check.status = "P";
      item.querySelector('[name="estado"]').value = "P";
      toast("El elemento vuelve a P porque falta responsable o evidencia.");
    }
    state.local.checks[id] = check;
    saveLocalData();
    renderChecklistSummary();
  });
}

function bindRoleEvents() {
  $("#role-grid").addEventListener("change", (event) => {
    if (event.target.name !== "asignado") return;
    state.local.assignments[event.target.dataset.roleId] = event.target.value;
    saveLocalData();
  });
}

function shuffle(values) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function startPractice() {
  if (state.realHold || state.paused) {
    toast("Reanuda el ejercicio antes de iniciar otra práctica.");
    return;
  }
  if (state.current && !window.confirm("Se sustituirá la práctica activa. ¿Continuar?")) return;
  state.queue = shuffle(state.data.casos).slice(0, 5);
  state.resolved = 0;
  state.total = state.queue.length;
  state.current = state.queue.shift() || null;
  state.step = 0;
  state.active = true;
  state.reviewPending = false;
  state.pendingAnswer = null;
  state.attempts = 0;
  state.injected = false;
  state.suspended = null;
  recordTimeline("Práctica aleatoria iniciada", "Selección local de casos SOP; no es una MEL/MIL ni una secuencia oficial.");
  renderOperation();
  toast("Práctica local iniciada. EXCON conserva el control de los injects oficiales.");
}

function injectCase() {
  if (state.paused || state.realHold) {
    toast("No se puede inyectar un caso mientras el ejercicio está en pausa.");
    return;
  }
  if (state.injected) {
    toast("Resuelve el inject actual antes de introducir otro.");
    return;
  }
  const selected = state.data.casos.find((item) => item.codigo === $("#case-select").value);
  if (!selected) {
    toast("Selecciona un caso válido.");
    return;
  }
  if (state.current) {
    state.suspended = {
      current: state.current,
      step: state.step,
      queue: state.queue,
      active: state.active,
    };
  } else {
    state.total = 1;
    state.resolved = 0;
  }
  state.current = selected;
  state.step = 0;
  state.injected = true;
  state.active = true;
  state.reviewPending = false;
  state.pendingAnswer = null;
  state.attempts = 0;
  recordTimeline("Inject manual EXCON", `${selected.codigo} · ${selected.sop}`);
  renderOperation();
  toast("Caso cargado manualmente. El estado anterior queda conservado.");
}

function togglePause() {
  if (state.realHold) {
    toast("La incidencia REAL mantiene la pausa hasta confirmación expresa de reanudación.");
    return;
  }
  state.paused = !state.paused;
  recordTimeline(state.paused ? "PAUSA EJERCICIO" : "REANUDAR EJERCICIO", "El estado y los registros de la práctica se conservan.");
  renderOperation();
}

function declareRealIncident() {
  state.paused = true;
  state.realHold = true;
  state.reviewPending = false;
  recordTimeline("REAL REAL REAL", "La simulación se ha pausado. La aplicación no realiza llamadas ni avisos externos.");
  renderOperation();
  const dialog = $("#real-dialog");
  if (!dialog.open) dialog.showModal();
}

function confirmRealResume() {
  state.realHold = false;
  state.paused = false;
  recordTimeline("Reanudación autorizada", "Confirmación local del usuario; reanudar solo tras autorización expresa de la dirección.");
  $("#real-dialog").close();
  renderOperation();
}

function submitAnswer() {
  if (!state.current || state.paused || state.reviewPending || state.pendingAnswer) return;
  const answer = $("#answer-text").value.trim();
  if (!answer) {
    toast("Escribe tu respuesta antes de enviarla a validación.");
    return;
  }
  state.pendingAnswer = answer;
  renderOperation();
}

function evaluateAnswer(aligned) {
  if (!state.current || !state.pendingAnswer || state.paused) return;
  const step = state.current.pasos[state.step];
  if (aligned) {
    recordTimeline("Respuesta validada por observador", `${state.current.codigo} · ${step.titulo}.`);
    state.step += 1;
    state.attempts = 0;
    state.pendingAnswer = null;
    if (state.step >= state.current.pasos.length) completeCase();
    else renderOperation();
    return;
  }
  state.paused = true;
  state.reviewPending = true;
  recordTimeline("Respuesta para revisar", `${state.current.codigo} · ${step.titulo}. La sesión se pausa para análisis y feedback de EXCON.`);
  renderOperation();
}

function completeCase() {
  recordTimeline("Caso didáctico completado", `${state.current.codigo} · ${state.current.titulo}.`);
  if (state.injected && state.suspended) {
    state.current = state.suspended.current;
    state.step = state.suspended.step;
    state.queue = state.suspended.queue;
    state.active = state.suspended.active;
    state.suspended = null;
    state.injected = false;
  } else {
    state.resolved += 1;
    state.current = state.queue.shift() || null;
    state.step = 0;
    if (!state.current) state.active = false;
    state.injected = false;
  }
  state.reviewPending = false;
  state.pendingAnswer = null;
  state.attempts = 0;
  renderOperation();
  if (!state.current && state.total) toast("Práctica completada. Revisa bitácora, checklists y AAR.");
}

function renderOperation() {
  renderCurrentCase();
  renderDecision();
  renderMarker();
  updateProgress();
  updateStatus();
  $("#pause-button").textContent = state.paused ? "REANUDAR EJERCICIO" : "PAUSA EJERCICIO";
  $("#pause-button").disabled = state.realHold;
  $("#start-practice").disabled = state.paused || state.realHold;
  $("#inject-case").disabled = state.paused || state.realHold;
  $("#real-button").setAttribute("aria-pressed", String(state.realHold));
}

function renderCurrentCase() {
  const host = $("#incident-info");
  host.replaceChildren();
  if (!state.current) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const symbol = document.createElement("span");
    symbol.className = "state-symbol";
    symbol.setAttribute("aria-hidden", "true");
    symbol.textContent = state.total && !state.active ? "✓" : "+";
    const title = document.createElement("strong");
    title.textContent = state.total && !state.active ? "Práctica completada" : "Sin caso activo";
    const description = document.createElement("span");
    description.textContent = state.total && !state.active
      ? `${state.resolved} casos resueltos. Revisa los registros y la AAR.`
      : "Inicia una práctica o selecciona un caso desde EXCON.";
    empty.append(symbol, title, description);
    host.append(empty);
    return;
  }

  const code = document.createElement("div");
  code.className = "incident-code";
  code.textContent = `${state.current.codigo} · ${state.current.categoria.toUpperCase()}`;
  const title = document.createElement("h2");
  title.className = "incident-title";
  title.textContent = state.current.titulo;
  const meta = document.createElement("div");
  meta.className = "incident-meta";
  meta.textContent = `${state.current.sop} · PASO ${state.step + 1} / ${state.current.pasos.length}`;
  const description = document.createElement("p");
  description.className = "incident-description";
  description.textContent = state.current.descripcion;
  const step = state.current.pasos[state.step];
  const card = document.createElement("div");
  card.className = "step-card";
  const stepTitle = document.createElement("h3");
  stepTitle.className = "step-title";
  stepTitle.textContent = step.titulo;
  const text = document.createElement("p");
  text.className = "step-text";
  text.textContent = step.texto;
  card.append(stepTitle, text);
  host.append(code, title, meta, description, card);
}

function renderDecision() {
  const host = $("#decision");
  const review = $("#review-panel");
  host.replaceChildren();
  review.replaceChildren();
  review.classList.add("hidden");
  if (!state.current) return;
  const step = state.current.pasos[state.step];
  const heading = document.createElement("div");
  heading.className = "decision-heading";
  heading.textContent = state.paused
    ? state.realHold ? "INCIDENCIA REAL · SIMULACIÓN DETENIDA" : "EJERCICIO EN PAUSA"
    : "DECISIÓN DEL PUESTO";
  host.append(heading);

  if (state.reviewPending) {
    review.classList.remove("hidden");
    appendEvaluationDetails(review, step, true);
    const retry = document.createElement("button");
    retry.className = "button button-outline";
    retry.type = "button";
    retry.textContent = "ANALIZAR Y REINTENTAR PASO";
    retry.disabled = state.paused || state.realHold;
    retry.addEventListener("click", () => {
      state.reviewPending = false;
      state.pendingAnswer = null;
      renderOperation();
    });
    review.append(retry);
    return;
  }

  if (state.pendingAnswer) {
    review.classList.remove("hidden");
    appendEvaluationDetails(review, step, false);
    const controls = document.createElement("div");
    controls.className = "dialog-actions";
    const aligned = document.createElement("button");
    aligned.className = "button button-primary";
    aligned.type = "button";
    aligned.textContent = "EXCON · ALINEADA, CONTINUAR";
    aligned.disabled = state.paused || state.realHold;
    aligned.addEventListener("click", () => evaluateAnswer(true));
    const needsReview = document.createElement("button");
    needsReview.className = "button button-danger";
    needsReview.type = "button";
    needsReview.textContent = "EXCON · NO ALINEADA, PAUSAR";
    needsReview.disabled = state.paused || state.realHold;
    needsReview.addEventListener("click", () => evaluateAnswer(false));
    controls.append(aligned, needsReview);
    review.append(controls);
    return;
  }

  const form = document.createElement("form");
  form.className = "answer-form";
  const label = document.createElement("label");
  label.htmlFor = "answer-text";
  label.textContent = "Describe con tus palabras qué harías y qué comprobarías";
  const answer = document.createElement("textarea");
  answer.id = "answer-text";
  answer.rows = 4;
  answer.maxLength = 1500;
  answer.required = true;
  answer.placeholder = "Escribe la actuación, a quién informarías y cómo verificarías el resultado…";
  answer.disabled = state.paused || state.realHold;
  const send = document.createElement("button");
  send.className = "button button-primary";
  send.type = "submit";
  send.textContent = "ENVIAR RESPUESTA A EXCON";
  send.disabled = state.paused || state.realHold;
  form.append(label, answer, send);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submitAnswer();
  });
  host.append(form);
}

function appendEvaluationDetails(host, step, pausedForReview) {
  const title = document.createElement("strong");
  title.textContent = pausedForReview ? "Respuesta no alineada · análisis antes de reintentar" : "Validación por EXCON / observador";
  const submitted = document.createElement("p");
  submitted.textContent = `Respuesta del participante: ${state.pendingAnswer || "Sin respuesta guardada"}`;
  const criteria = document.createElement("p");
  criteria.textContent = `Criterio del SOP: ${step.opciones[step.correcta]}`;
  const explanation = document.createElement("p");
  explanation.textContent = step.explicacion;
  host.append(title, submitted, criteria, explanation);
}

function renderMarker() {
  const layer = $("#marker-layer");
  layer.replaceChildren();
  $("#map-case-label").textContent = state.current ? `${state.current.codigo} · UBICACIÓN DIDÁCTICA` : "SIN INJECT";
  if (!state.current) return;

  const [horizontal, vertical] = state.current.posicion || [50, 50];
  const x = 95 + Math.max(0, Math.min(100, horizontal)) * 8.1;
  const y = 105 + Math.max(0, Math.min(100, vertical)) * 4.15;
  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("class", "event-marker");
  const pulse = document.createElementNS(SVG_NS, "circle");
  pulse.setAttribute("class", "marker-pulse");
  pulse.setAttribute("cx", String(x));
  pulse.setAttribute("cy", String(y));
  pulse.setAttribute("r", "18");
  pulse.setAttribute("fill", "none");
  pulse.setAttribute("stroke", "#db625e");
  pulse.setAttribute("stroke-width", "3");
  const marker = document.createElementNS(SVG_NS, "circle");
  marker.setAttribute("cx", String(x));
  marker.setAttribute("cy", String(y));
  marker.setAttribute("r", "12");
  marker.setAttribute("fill", "#db625e");
  marker.setAttribute("stroke", "#ffe4df");
  marker.setAttribute("stroke-width", "3");
  const label = document.createElementNS(SVG_NS, "text");
  label.setAttribute("x", String(x));
  label.setAttribute("y", String(y - 20));
  label.setAttribute("text-anchor", "middle");
  label.setAttribute("fill", "#ffe3df");
  label.setAttribute("font-size", "13");
  label.setAttribute("font-family", "Consolas, monospace");
  label.textContent = state.current.codigo;
  group.append(pulse, marker, label);
  layer.append(group);
}

function renderCaseSelector() {
  const select = $("#case-select");
  state.data.casos.forEach((incident) => {
    const option = document.createElement("option");
    option.value = incident.codigo;
    option.textContent = `${incident.codigo} · ${incident.titulo}`;
    select.append(option);
  });
}

function updateProgress() {
  $("#progress-value").textContent = `${state.resolved} / ${state.total}`;
}

function updateStatus() {
  const status = $("#status");
  status.classList.toggle("paused", state.paused && !state.realHold);
  status.classList.toggle("real", state.realHold);
  if (state.realHold) status.textContent = "REAL // ACTIVIDAD PAUSADA";
  else if (state.paused) status.textContent = "PAUSA EJERCICIO";
  else if (state.current) status.textContent = `ACTIVO · ${state.current.codigo}`;
  else if (state.total && !state.active) status.textContent = "PRÁCTICA COMPLETADA";
  else status.textContent = "PREPARACIÓN";
}

function updateClock() {
  $("#clock").textContent = new Date().toLocaleTimeString("es-ES", { hour12: false });
}

function makeRecordCard(title, metadata, entries) {
  const card = document.createElement("article");
  card.className = "record-card";
  const heading = document.createElement("h3");
  heading.textContent = title;
  const meta = document.createElement("p");
  meta.className = "record-meta";
  meta.textContent = metadata;
  card.append(heading, meta);
  Object.entries(entries).forEach(([key, value]) => {
    if (value === "" || value === null || value === undefined) return;
    const line = document.createElement("p");
    const label = document.createElement("strong");
    label.textContent = `${key}: `;
    line.append(label, document.createTextNode(String(value)));
    card.append(line);
  });
  return card;
}

function recordTimeline(title, detail) {
  state.local.timeline.unshift({
    id: window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    fecha: new Date().toLocaleString("es-ES"),
    title,
    detail,
  });
  saveLocalData();
  renderTimeline();
}

function renderTimeline() {
  const host = $("#log-list");
  host.replaceChildren();
  const entries = [
    ...state.local.reports.map((item) => ({ kind: "Parte", ...item })),
    ...state.local.timeline.map((item) => ({ kind: "Registro", ...item })),
  ].sort((a, b) => String(b.id).localeCompare(String(a.id)));
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "record-empty";
    empty.textContent = "Sin partes ni eventos registrados en este navegador.";
    host.append(empty);
    return;
  }
  entries.forEach((item) => {
    host.append(makeRecordCard(item.title || item.numero || item.kind, `${item.kind} · ${item.fecha}`, item));
  });
}

function renderChecklists() {
  const host = $("#checklist-groups");
  host.replaceChildren();
  state.data.checklists.forEach((group) => {
    const section = document.createElement("section");
    section.className = "checklist-group";
    const heading = document.createElement("h2");
    const count = document.createElement("span");
    count.className = "checklist-count";
    count.dataset.groupCount = group.id;
    heading.textContent = group.titulo;
    heading.append(count);
    section.append(heading);
    group.items.forEach((item, index) => {
      const id = `${group.id}-${index}`;
      const saved = state.local.checks[id] || { status: "P", responsable: "", evidencia: "" };
      const row = document.createElement("div");
      row.className = "checklist-item";
      row.dataset.checkId = id;
      const title = document.createElement("div");
      title.className = "checklist-item-title";
      title.textContent = item.texto;
      const fields = document.createElement("div");
      fields.className = "checklist-item-fields";
      const status = document.createElement("select");
      status.name = "estado";
      status.setAttribute("aria-label", `Estado: ${item.texto}`);
      [["V", "V · Verificado"], ["P", "P · Pendiente"], ["NA", "NA · No aplicable"]].forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        status.append(option);
      });
      status.value = saved.status || "P";
      const responsible = document.createElement("input");
      responsible.name = "responsable";
      const suggestedRole = state.data.roles.find((role) => role.id === item.rol);
      responsible.placeholder = suggestedRole ? `Asignar · ${suggestedRole.nombre}` : "Responsable";
      responsible.setAttribute("aria-label", `Responsable: ${item.texto}`);
      responsible.value = saved.responsable || "";
      const evidence = document.createElement("input");
      evidence.name = "evidencia";
      evidence.placeholder = "Evidencia / pendiente";
      evidence.setAttribute("aria-label", `Evidencia o pendiente: ${item.texto}`);
      evidence.value = saved.evidencia || "";
      fields.append(status, responsible, evidence);
      row.append(title, fields);
      section.append(row);
    });
    host.append(section);
  });
  renderChecklistSummary();
}

function renderChecklistSummary() {
  state.data.checklists.forEach((group) => {
    const count = group.items.reduce((total, item, index) => {
      const entry = state.local.checks[`${group.id}-${index}`];
      return total + (entry && entry.status === "V" ? 1 : 0);
    }, 0);
    const total = group.items.length;
    const element = document.querySelector(`[data-group-count="${group.id}"]`);
    if (element) element.textContent = `${count}/${total} V`;
  });
}

function renderRoles() {
  const host = $("#role-grid");
  host.replaceChildren();
  state.data.roles.forEach((role) => {
    const card = document.createElement("article");
    card.className = "role-card";
    const title = document.createElement("h2");
    title.textContent = role.nombre;
    const area = document.createElement("p");
    area.textContent = role.area;
    const label = document.createElement("label");
    label.textContent = "Persona asignada (solo sesión local)";
    const input = document.createElement("input");
    input.name = "asignado";
    input.dataset.roleId = role.id;
    input.autocomplete = "off";
    input.value = state.local.assignments[role.id] || "";
    label.append(input);
    card.append(title, area, label);
    host.append(card);
  });
}

function renderHandoverFields() {
  const host = $("#handover-fields");
  state.data.campos_relevo.forEach((field, index) => {
    const label = document.createElement("label");
    label.textContent = field;
    const input = document.createElement(index > 4 ? "textarea" : "input");
    input.name = `campo-${index}`;
    input.required = true;
    if (input.tagName === "TEXTAREA") input.rows = 2;
    label.append(input);
    host.append(label);
  });
}

function renderReviewFields() {
  const host = $("#aar-fields");
  state.data.preguntas_aar.forEach((question, index) => {
    const label = document.createElement("label");
    label.className = "span-2";
    label.textContent = question;
    const input = document.createElement("textarea");
    input.name = `respuesta-${index}`;
    input.rows = 3;
    input.required = true;
    label.append(input);
    host.append(label);
  });
}

function saveReport(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  if (!/\b(EJERCICIO|REAL)\b/i.test(values.numero)) {
    toast("Indica EJERCICIO o REAL en el carácter del parte.");
    return;
  }
  if (values.estado === "Cerrado" && !values.resultado.trim()) {
    toast("Para cerrar un parte, registra el resultado comprobado.");
    return;
  }
  const record = {
    id: `${Date.now()}`,
    fecha: new Date().toLocaleString("es-ES"),
    title: `Parte ${values.numero}`,
    ...values,
  };
  state.local.reports.unshift(record);
  saveLocalData();
  recordTimeline("Parte registrado", `${values.numero} · ${values.estado}`);
  form.reset();
  renderTimeline();
  toast("Parte guardado solo en este navegador.");
}

function saveHandover(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const record = {
    id: `${Date.now()}`,
    fecha: new Date().toLocaleString("es-ES"),
    title: "Relevo de turno",
    ...values,
  };
  state.local.handovers.unshift(record);
  saveLocalData();
  recordTimeline("Relevo registrado", "Entrega guardada localmente.");
  form.reset();
  renderHandovers();
  toast("Relevo registrado.");
}

function renderHandovers() {
  renderRecordCollection("#handover-list", state.local.handovers, "Todavía no hay relevos registrados.");
}

function saveReview(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const record = {
    id: `${Date.now()}`,
    fecha: new Date().toLocaleString("es-ES"),
    title: "Revisión AAR",
    ...values,
  };
  state.local.reviews.unshift(record);
  saveLocalData();
  recordTimeline("Revisión AAR guardada", values.responsable);
  form.reset();
  renderReviews();
  toast("Revisión guardada solo en este navegador.");
}

function renderReviews() {
  renderRecordCollection("#aar-list", state.local.reviews, "Todavía no hay revisiones guardadas.");
}

function renderRecordCollection(selector, records, emptyMessage) {
  const host = $(selector);
  host.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("p");
    empty.className = "record-empty";
    empty.textContent = emptyMessage;
    host.append(empty);
    return;
  }
  records.forEach((item) => host.append(makeRecordCard(item.title, item.fecha, item)));
}

function exportLocalData() {
  const payload = {
    exportado: new Date().toISOString(),
    nota: "Datos locales del simulador docente. No contiene mapas, contactos ni secuencias oficiales.",
    ...state.local,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "registro-ejercicio-local.json";
  link.click();
  URL.revokeObjectURL(url);
}

initialize();
