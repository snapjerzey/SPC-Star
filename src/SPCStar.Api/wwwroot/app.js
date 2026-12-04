const state = {
  user: null,
  snapshot: null,
  contexts: [],
  selectedPlans: [],
  jobNotes: [],
  trendCharacteristic: "",
  trendChartType: "Individuals",
  activeLock: null,
  users: [],
  roles: [],
  editingSetup: null,
  selectedUserName: "",
  selectedResourceId: "",
  machineProductGroupFilter: "",
  currentShift: "1st Half Days",
  setupSection: "Inspection",
  historyView: "Ledger",
  qualityResult: null,
  qualityRequest: 0,
  qualityVariable: "",
  qualityQuery: null,
  qualityFailureRequest: 0,
  historyFilters: {
    partNum: "",
    jobNum: ""
  },
  phaseGateHistoryCache: new Map(),
  completedMachineCounterBaselines: new Map(),
  inspectionDrafts: new Map(),
  inspectionDraftSaveTimer: null,
  inspectionInputUiTimer: null,
  preserveInspectionEntriesUntil: 0,
  inspectionSubmitting: false,
  pendingLockClearPromise: null,
  pendingLockClearAlertId: "",
  pendingClearLock: null,
  suppressedClearedLockIds: new Set(),
  manualFailureDialog: false,
  materialIssueBlocked: false,
  device: {
    serialPort: null,
    serialReader: null,
    serialReading: false,
    buffer: "",
    pending: Promise.resolve()
  }
};

const $ = (id) => document.getElementById(id);
const INSPECTION_PHASES = ["Startup", "Setup", "In Process", "Coil Change", "Spool", "End of Spool"];
const MAX_LOT_NUMBER_LENGTH = 20;
const MAX_MEASUREMENT_DECIMAL_PLACES = 5;
const SESSION_STORAGE_KEY = "spc-star-session";
const WORK_CONTEXT_STORAGE_KEY = "spc-star-work-context";
const INSPECTION_DRAFT_STORAGE_KEY = "spc-star-inspection-drafts";
const PENDING_COMPLETIONS_STORAGE_KEY = "spc-star-pending-completions";

async function sessionFetch(path, options = {}) {
  const user = state.user;
  const isAuthRequest = String(path).startsWith("/auth/");
  if (user && state.sessionInvalid && !isAuthRequest) throw new Error("Sign in again to continue. Your unsaved entries have been kept.");
  const response = await fetch(path, options);
  if (user && !isAuthRequest && state.user?.sessionToken === user.sessionToken && [401, 403].includes(response.status)) {
    let invalid = response.status === 401;
    if (!invalid) {
      // A permission denial must not be mistaken for an expired login.
      try {
        const check = await fetch(`/auth/me?userName=${encodeURIComponent(user.userName)}`, {
          cache: "no-store", headers: { "X-SPCStar-User": user.userName, "X-SPCStar-Session": user.sessionToken }
        });
        invalid = check.status === 401;
      } catch { /* A network outage does not invalidate a session. */ }
    }
    if (invalid && state.user?.sessionToken === user.sessionToken) requestSessionSignIn();
  }
  return response;
}

function requestSessionSignIn() {
  if (!state.user || state.sessionInvalid) return;
  state.sessionInvalid = true;
  try {
    clearSavedSession();
    saveCurrentWorkContext();
    saveInspectionDrafts();
  } catch { /* Keep the current form in place even if browser storage is unavailable. */ }
  $("sessionSignInUser").value = state.user.userName;
  $("sessionSignInPassword").value = "";
  $("sessionSignInMessage").textContent = "";
  $("sessionSignInDialog").showModal();
  $("sessionSignInPassword").focus();
}

async function renewSession(event) {
  event.preventDefault();
  const button = $("sessionSignInForm").querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const response = await fetch("/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userName: state.user.userName, password: $("sessionSignInPassword").value })
    });
    if (!response.ok) throw new Error(response.status === 401 ? "Incorrect password. Your entries are still here. Try again." : "Unable to sign in. Try again.");
    const user = await response.json();
    state.user = user;
    state.sessionInvalid = false;
    saveRefreshSession();
    setStatus($("userBadge"), `${user.userName} (${formatRoleList(user.roles)}) / ${state.currentShift}`, "ok");
    configureSetupAccess();
    if (state.activePanel === "inspect" && !hasPermission("CanEnterInspections")) showPanel("data");
    else if (state.activePanel !== "inspect" && !setupSectionAccess(state.setupSection)) showPanel("inspect");
    $("sessionSignInPassword").value = "";
    $("sessionSignInDialog").close();
  } catch (error) {
    $("sessionSignInMessage").textContent = readableError(error);
    $("sessionSignInMessage").className = "message error";
  } finally {
    button.disabled = false;
  }
}

async function api(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const response = await sessionFetch(path, {
    ...options,
    headers: { ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(state.user ? {
        "X-SPCStar-User": state.user.userName,
        "X-SPCStar-Session": state.user.sessionToken,
        ...(path.startsWith("/setup/") && state.setupSaving && state.setupChangeGroup ? { "X-SPCStar-Change-Group":state.setupChangeGroup } : {})
      } : {}), ...(options.headers || {}) }
  });
  if (!response.ok) {
    const text = await response.text();
    const error = new Error(text || `${response.status} ${response.statusText}`);
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) {
    return null;
  }
  return response.json();
}

function initializePasswordCapsLockWarnings() {
  const warnings = new WeakMap();
  let nextId = 0;
  const update = event => {
    const input = event.target;
    if (!input?.matches?.('input[type="password"]')) return;
    let warning = warnings.get(input);
    if (!warning) {
      warning = document.createElement("small");
      warning.id = `caps-lock-warning-${++nextId}`;
      warning.className = "caps-lock-warning";
      warning.textContent = "Caps Lock is on";
      warning.hidden = true;
      warning.setAttribute("role", "status");
      input.insertAdjacentElement("afterend", warning);
      const describedBy = input.getAttribute("aria-describedby");
      input.setAttribute("aria-describedby", [describedBy, warning.id].filter(Boolean).join(" "));
      warnings.set(input, warning);
    }
    warning.hidden = event.type === "focusout" || !event.getModifierState?.("CapsLock");
  };
  for (const event of ["focusin", "focusout", "keydown", "keyup"]) {
    document.addEventListener(event, update);
  }
  window.addEventListener("blur", () => {
    document.querySelectorAll(".caps-lock-warning").forEach(warning => { warning.hidden = true; });
  });
}

function setStatus(element, text, kind = "neutral") {
  element.textContent = text;
  element.className = `status-pill ${kind}`;
}

async function loadApplicationVersion() {
  let label = "Version unavailable";
  try {
    const health = await api("/health", { cache: "no-store" });
    if (health.version) label = `Version ${health.version}`;
  } catch { /* Do not block sign-in when the server is unavailable. */ }
  document.querySelectorAll("[data-app-version]").forEach(element => { element.textContent = label; });
}

function inspectionSets() {
  const map = new Map();
  state.snapshot.inspectionPlans.forEach((plan) => {
    const part = findPart(plan.partNum);
    const key = `${plan.partNum}|${plan.processCode}|${plan.operationSeq}|${plan.inspectionPhase || "In Process"}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        partNum: plan.partNum,
        partDescription: plan.partDescription,
        productGroup: plan.productGroup || "General",
        blankCode: part?.blankCode || "",
        holeSize: part?.holeSize || "",
        processCode: plan.processCode,
        processDescription: plan.processDescription,
        operationSeq: plan.operationSeq,
        inspectionPhase: plan.inspectionPhase || "In Process",
        plans: []
      });
    }
    map.get(key).plans.push(plan);
  });
  return [...map.values()];
}

function setupInspectionSets() {
  const map = new Map();
  state.snapshot.inspectionPlans.forEach((plan) => {
    const part = findPart(plan.partNum);
    const key = `${plan.partNum}|${plan.processCode}|${plan.operationSeq}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        partNum: plan.partNum,
        partDescription: plan.partDescription,
        productGroup: plan.productGroup || "General",
        blankCode: part?.blankCode || "",
        holeSize: part?.holeSize || "",
        processCode: plan.processCode,
        processDescription: plan.processDescription,
        operationSeq: plan.operationSeq,
        plans: []
      });
    }
    map.get(key).plans.push(plan);
  });
  return [...map.values()];
}

function findPart(partNum) {
  return (state.snapshot?.parts || []).find((part) => part.partNum.toLowerCase() === String(partNum || "").toLowerCase()) || null;
}

function selectedInspectionSet() {
  const partNum = $("partNum").value.trim();
  const operationKey = $("operationCode").value;
  const phase = $("inspectionPhase").value;
  if (!phase) return null;
  const activeSet = inspectionSets().find((set) =>
    set.partNum.toLowerCase() === partNum.toLowerCase() &&
    operationKeyFor(set) === operationKey &&
    normalizeInspectionPhase(set.inspectionPhase) === normalizeInspectionPhase(phase)) || null;
  const partPlans = (state.snapshot?.inspectionPlans || [])
    .filter((plan) =>
      plan.partNum.toLowerCase() === partNum.toLowerCase() &&
      operationKeyFor(plan) === operationKey);
  if (!partPlans.length) {
    return null;
  }

  const base = activeSet || inspectionSets().find((set) =>
    set.partNum.toLowerCase() === partNum.toLowerCase() &&
    operationKeyFor(set) === operationKey);
  return {
    ...base,
    inspectionPhase: phase,
    activePhase: phase,
    plans: displayPlansForPhase(partPlans, phase)
  };
}

function operationKeyFor(item) {
  return `${item.processCode}|${item.operationSeq}`;
}

function operationLabelFor(item) {
  const description = item.processDescription && item.processDescription !== item.processCode
    ? ` - ${item.processDescription}`
    : "";
  return `${item.processCode}${description}`;
}

function operationsForPart(partNum) {
  const operations = new Map();
  (state.snapshot?.inspectionPlans || [])
    .filter((plan) => plan.partNum.toLowerCase() === partNum.toLowerCase())
    .forEach((plan) => {
      const key = operationKeyFor(plan);
      if (!operations.has(key)) {
        operations.set(key, plan);
      }
    });
  return [...operations.values()]
    .sort((a, b) => a.processCode.localeCompare(b.processCode) || (a.operationSeq ?? 0) - (b.operationSeq ?? 0));
}

function refreshOperationChoices({ preserve = true } = {}) {
  const select = $("operationCode");
  const previous = preserve ? select.value : "";
  const partNum = $("partNum").value.trim();
  const operations = partNum ? operationsForPart(partNum) : [];
  fillSelect(select, [{ processCode: "", operationSeq: "", processDescription: "Select operation" }, ...operations],
    (operation) => operation.processCode ? operationKeyFor(operation) : "",
    (operation) => operation.processCode ? operationLabelFor(operation) : operation.processDescription);
  if (operations.some((operation) => operationKeyFor(operation) === previous)) {
    select.value = previous;
  } else if (operations.length === 1) {
    select.value = operationKeyFor(operations[0]);
  } else {
    select.value = "";
  }
  refreshInspectionPhaseChoices({ preserve });
}

function refreshInspectionPhaseChoices({ preserve = true, preferredPhase } = {}) {
  const select = $("inspectionPhase");
  const previous = preferredPhase || (preserve ? select.value : "");
  const partNum = $("partNum").value.trim().toLowerCase();
  const operation = $("operationCode").value;
  const order = ["Setup", "Startup", "In Process", "Coil Change", "Spool", "End of Spool"];
  const phases = [...new Set((state.snapshot?.inspectionPlans || [])
    .filter(plan => plan.partNum.toLowerCase() === partNum && operationKeyFor(plan) === operation)
    .map(plan => normalizeInspectionPhase(plan.inspectionPhase)))];
  phases.sort((a, b) => {
    const rank = phase => order.includes(phase) ? order.indexOf(phase) : order.length;
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  fillSelect(select, ["", ...phases], phase => phase,
    phase => phase || (phases.length ? "Select phase" : "Select part and operation"));
  select.disabled = phases.length === 0;
  select.value = previous && phases.includes(normalizeInspectionPhase(previous))
    ? normalizeInspectionPhase(previous) : "";
}

function displayPlansForPhase(plans, phase) {
  const activePhase = normalizeInspectionPhase(phase);
  return plans
    .filter((plan) => normalizeInspectionPhase(plan.inspectionPhase) === activePhase)
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.characteristicName.localeCompare(b.characteristicName))
    .map((plan) => ({
      ...plan,
      isActiveForSelectedPhase: true,
      selectedInspectionPhase: phase
    }));
}

function planUsesMachineCounterFrequency(plan) {
  return plan.frequencyType === "Quantity" &&
    ["Pieces", "Box"].includes(plan.frequencyUnit);
}

function planIsDueAtCurrentMachineCounter(plan) {
  if (machineCounterBelowJobMinimum()) return false;
  if (isBoxNumberInspectionPlan(plan)) {
    return state.selectedPlans.some(other => !isBoxNumberInspectionPlan(other) && planIsDueAtCurrentMachineCounter(other));
  }
  if (!planUsesMachineCounterFrequency(plan)) {
    return true;
  }

  if (!machineCounterComplete()) {
    return false;
  }

  const counter = Number(machineCounterValue());
  if (planRequiresReinspection(plan)) return true;
  const nextDue = nextMachineCounterDueForPlan(plan);
  return nextDue !== null && counter >= nextDue;
}

function planRequiresReinspection(plan) {
  const index = state.selectedPlans.findIndex(candidate => candidate === plan ||
    (plan.id && candidate.id === plan.id) ||
    (plan.characteristicName && candidate.characteristicName === plan.characteristicName &&
      candidate.partNum === plan.partNum && candidate.processCode === plan.processCode &&
      candidate.operationSeq === plan.operationSeq && candidate.inspectionPhase === plan.inspectionPhase));
  return index >= 0 && state.contexts[index]?.frequencyStatus?.requiresReinspection === true;
}

function minimumJobMachineCounter() {
  const jobNum = $("jobNum").value.trim().toLowerCase();
  const cached = state.jobMachineCounterMinimumCache;
  if (cached?.jobNum === jobNum && cached.history === state.jobNotes && cached.contexts === state.contexts) return cached.value;
  const saved = (state.jobNotes || []).filter(entry =>
    String(entry.jobNum || "").trim().toLowerCase() === jobNum &&
    ["PhaseComplete", "InspectionFailed"].includes(entry.entryType))
    .map(entry => Number(entry.machineCounter) || 0);
  const value = Math.max(0, ...saved, ...(state.contexts || []).map(context => Number(context?.minimumMachineCounter) || 0));
  state.jobMachineCounterMinimumCache = { jobNum, history: state.jobNotes, contexts: state.contexts, value };
  return value;
}

function machineCounterBelowJobMinimum() {
  const value = machineCounterValue();
  return value !== "" && Number.isFinite(Number(value)) && Number(value) < minimumJobMachineCounter();
}

function selectedSetNeedsMachineCounter(set) {
  return (set?.plans || []).some(planUsesMachineCounterFrequency);
}

function requiredPhasesForOperation(set) {
  const partNum = String(set?.partNum || "").toLowerCase();
  const operationKey = operationKeyFor(set || {});
  const phases = new Set((state.snapshot?.inspectionPlans || [])
    .filter((plan) =>
      plan.partNum.toLowerCase() === partNum &&
      operationKeyFor(plan) === operationKey)
    .map((plan) => normalizeInspectionPhase(plan.inspectionPhase)));
  return {
    setup: phases.has("Setup"),
    startup: phases.has("Startup")
  };
}

async function requiredPhaseGate(jobNum, resourceId, set) {
  const phase = normalizeInspectionPhase(set?.activePhase || set?.inspectionPhase || $("inspectionPhase").value);
  if (!["Startup", "In Process"].includes(phase)) {
    return { allowed: true };
  }

  const required = requiredPhasesForOperation(set);
  if ((phase === "Startup" && !required.setup) || (phase === "In Process" && !required.setup && !required.startup)) {
    return { allowed: true };
  }

  const history = await jobHistoryForPhaseGate(jobNum);
  const hasSetup = !required.setup || phaseCompletionExists(history, set, "Setup");
  const hasStartup = !required.startup || phaseCompletionExists(history, set, "Startup");
  if (phase === "Startup" && !hasSetup) {
    return {
      allowed: false,
      message: `Setup is required before Startup for ${set.partNum} / ${operationLabelFor(set)} on ${resourceId}. Complete Setup first, then run Startup.`
    };
  }

  if (phase === "In Process") {
    if (!hasSetup) {
      return {
        allowed: false,
        message: `Setup is required before In Process for ${set.partNum} / ${operationLabelFor(set)} on ${resourceId}. Complete Setup first.`
      };
    }

    if (!hasStartup) {
      return {
        allowed: false,
        message: `Startup is required before In Process for ${set.partNum} / ${operationLabelFor(set)} on ${resourceId}. Complete Startup first.`
      };
    }
  }

  return { allowed: true };
}

async function jobHistoryForPhaseGate(jobNum) {
  if (!jobNum) {
    return [];
  }

  const cacheKey = jobNum.trim().toLowerCase();
  if (state.phaseGateHistoryCache.has(cacheKey)) {
    return state.phaseGateHistoryCache.get(cacheKey);
  }

  const history = await api(`/jobs/${encodeURIComponent(jobNum)}/history`);
  state.phaseGateHistoryCache.set(cacheKey, history);
  return history;
}

function invalidatePhaseGateHistory(jobNum) {
  if (!jobNum) {
    return;
  }

  state.phaseGateHistoryCache.delete(jobNum.trim().toLowerCase());
}

function completionBaselineKey({ jobNum }) {
  return String(jobNum || "").trim().toLowerCase();
}

function recordCompletedMachineCounterBaseline(counter) {
  if (!Number.isFinite(Number(counter))) {
    return;
  }

  const { jobNum, resourceId, set } = selectedValues();
  const key = completionBaselineKey({ jobNum, resourceId, set });
  if (!key) {
    return;
  }

  state.completedMachineCounterBaselines.set(key, Math.max(Number(counter), state.completedMachineCounterBaselines.get(key) || 0));
}

function latestCompletedMachineCounterBaseline() {
  const jobNum = $("jobNum").value.trim();
  const key = completionBaselineKey({ jobNum });
  const localBaseline = key ? state.completedMachineCounterBaselines.get(key) || 0 : 0;
  const historyBaseline = Math.max(0, ...(state.jobNotes || [])
    .filter((entry) =>
      entry.entryType === "PhaseComplete" &&
      String(entry.jobNum || "").toLowerCase() === jobNum.toLowerCase() &&
      Number.isFinite(Number(entry.machineCounter)))
    .map((entry) => Number(entry.machineCounter)));
  return Math.max(localBaseline, historyBaseline);
}

function phaseCompletionExists(history, set, phase) {
  return (history || []).some((entry) =>
    entry.entryType === "PhaseComplete" &&
    String(entry.partNum || "").toLowerCase() === String(set.partNum || "").toLowerCase() &&
    String(entry.processCode || "").toLowerCase() === String(set.processCode || "").toLowerCase() &&
    Number(entry.operationSeq || 0) === Number(set.operationSeq || 0) &&
    normalizeInspectionPhase(entry.inspectionPhase) === normalizeInspectionPhase(phase));
}

function selectedValues() {
  const set = selectedInspectionSet();
  return {
    jobNum: $("jobNum").value.trim(),
    resourceId: $("resourceId").value,
    set
  };
}

async function login(event) {
  event.preventDefault();
  const signInButton = $("loginForm").querySelector("button[type='submit']");
  try {
    signInButton.disabled = true;
    $("loginMessage").textContent = "Signing in...";
    $("loginMessage").className = "message";
    const userName = $("userName").value.trim();
    const password = $("password").value;
    state.currentShift = $("loginShift").value;
    state.user = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ userName, password })
    });
    saveRefreshSession();
    await startAuthenticatedSession();
    $("loginMessage").textContent = "";
  } catch (error) {
    $("loginMessage").textContent = readableError(error);
    $("loginMessage").className = "message error";
    document.body.classList.add("login-active");
    $("loginPanel").classList.remove("hidden");
    $("workPanel").classList.add("hidden");
  } finally {
    signInButton.disabled = false;
  }
}

async function startAuthenticatedSession() {
  state.sessionInvalid = false;
  $("loginMessage").textContent = "Loading inspection data...";
  setStatus($("userBadge"), `${state.user.userName} (${formatRoleList(state.user.roles)}) / ${state.currentShift}`, "ok");
  document.body.classList.remove("login-active");
  $("logoutButton").classList.remove("hidden");
  $("loginPanel").classList.add("hidden");
  $("workPanel").classList.remove("hidden");
  state.inspectionDrafts = readSavedInspectionDrafts();
  if (canAccessNavigation()) {
    $("loginMessage").textContent = "Loading setup data...";
    $("navTabs").classList.remove("hidden");
    await loadSetupAdmin();
  }
  await loadSnapshot({ restoreWorkContext: hasPermission("CanEnterInspections") });
  if (hasPermission("CanEnterInspections")) await syncPendingCompletions({ silent: true });
  else showPanel("data");
}

function clearSavedSession() {
  window.localStorage.removeItem(SESSION_STORAGE_KEY);
  window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
}

function saveRefreshSession() {
  window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
    userName: state.user.userName, sessionToken: state.user.sessionToken, shift: state.currentShift
  }));
}

async function resumeRefreshSession() {
  // A fresh visit must sign in; only a reload may resume this tab's session.
  window.localStorage.removeItem(SESSION_STORAGE_KEY);
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(SESSION_STORAGE_KEY) || "null");
    if (performance.getEntriesByType("navigation")[0]?.type !== "reload" || !saved?.userName || !saved?.sessionToken) {
      clearSavedSession();
      return;
    }
    state.user = await api(`/auth/me?userName=${encodeURIComponent(saved.userName)}`, {
      headers: { "X-SPCStar-Session": saved.sessionToken }
    });
    state.currentShift = saved.shift || state.user.shift;
    saveRefreshSession();
    await startAuthenticatedSession();
    $("loginMessage").textContent = "";
  } catch {
    clearSavedSession();
    state.user = null;
    document.body.classList.add("login-active");
    $("loginPanel").classList.remove("hidden");
    for (const id of ["workPanel", "setupPanel", "dataPanel", "adminPanel", "navTabs", "logoutButton"]) $(id).classList.add("hidden");
    setStatus($("userBadge"), "Not signed in");
    $("loginMessage").textContent = "Please sign in again.";
  }
}

function saveCurrentWorkContext() {
  if (!state.user?.userName) {
    return;
  }

  window.localStorage.setItem(WORK_CONTEXT_STORAGE_KEY, JSON.stringify({
    userName: state.user.userName,
    jobNum: $("jobNum").value.trim(),
    resourceId: $("resourceId").value,
    partNum: $("partNum").value.trim(),
    operationCode: $("operationCode").value,
    inspectionPhase: $("inspectionPhase").value,
    machineCounter: $("machineCounter").value
  }));
}

function readSavedWorkContext() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(WORK_CONTEXT_STORAGE_KEY) || "null");
    if (!saved || saved.userName?.toLowerCase() !== state.user?.userName?.toLowerCase()) {
      return null;
    }
    return saved;
  } catch {
    return null;
  }
}

function clearSavedWorkContext() {
  window.localStorage.removeItem(WORK_CONTEXT_STORAGE_KEY);
}

function saveInspectionDrafts() {
  if (!state.user?.userName) {
    return;
  }

  window.localStorage.setItem(INSPECTION_DRAFT_STORAGE_KEY, JSON.stringify({
    userName: state.user.userName,
    entries: [...state.inspectionDrafts.entries()]
  }));
}

function scheduleInspectionDraftSave() {
  window.clearTimeout(state.inspectionDraftSaveTimer);
  state.inspectionDraftSaveTimer = window.setTimeout(() => {
    state.inspectionDraftSaveTimer = null;
    saveInspectionDrafts();
  }, 250);
}

function scheduleInspectionInputUiRefresh(input) {
  window.clearTimeout(state.inspectionInputUiTimer);
  state.inspectionInputUiTimer = window.setTimeout(() => {
    state.inspectionInputUiTimer = null;
    updateCurrentPlanStatus(input);
    updateInspectionSubmitState();
  }, 50);
}

function readSavedInspectionDrafts() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(INSPECTION_DRAFT_STORAGE_KEY) || "null");
    if (!saved || saved.userName?.toLowerCase() !== state.user?.userName?.toLowerCase() || !Array.isArray(saved.entries)) {
      return new Map();
    }
    return new Map(saved.entries);
  } catch {
    return new Map();
  }
}

function clearSavedInspectionDrafts() {
  window.localStorage.removeItem(INSPECTION_DRAFT_STORAGE_KEY);
}

function readPendingCompletions() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PENDING_COMPLETIONS_STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function savePendingCompletions(items) {
  window.localStorage.setItem(PENDING_COMPLETIONS_STORAGE_KEY, JSON.stringify(items));
}

function queuePendingCompletion(item) {
  const pending = readPendingCompletions();
  pending.push(item);
  savePendingCompletions(pending);
  setStatus($("syncStatus"), `${pending.length} pending sync`, "warn");
}

function isLikelyConnectionError(error) {
  return !navigator.onLine ||
    error instanceof TypeError ||
    /failed to fetch|networkerror|load failed|temporarily unavailable/i.test(error?.message || "");
}

async function syncPendingCompletions(options = {}) {
  const pending = readPendingCompletions();
  if (!pending.length) {
    return;
  }

  const remaining = [];
  let synced = 0;
  for (const item of pending) {
    try {
      await submitCompletionPayload(item);
      synced += 1;
    } catch (error) {
      remaining.push(item);
      if (isLikelyConnectionError(error)) {
        remaining.push(...pending.slice(pending.indexOf(item) + 1));
        break;
      }
    }
  }

  savePendingCompletions(remaining);
  if (remaining.length) {
    setStatus($("syncStatus"), `${remaining.length} pending sync`, "warn");
  } else {
    setStatus($("syncStatus"), "Online", "ok");
  }

  if (!options.silent && synced > 0) {
    showEntryMessage(`${synced} pending inspection${synced === 1 ? "" : "s"} synced.`, "ok");
  }
}

function clearLoginFields() {
  $("userName").value = "";
  $("password").value = "";
}

function toggleChangePassword() {
  $("changePasswordPanel").classList.toggle("hidden");
  $("changePasswordMessage").textContent = "";
  $("changePasswordMessage").className = "message";
  $("changePasswordUserName").value = $("userName").value.trim();
}

async function changePassword() {
  try {
    await api("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        userName: $("changePasswordUserName").value.trim(),
        currentPassword: $("currentPassword").value,
        newPassword: $("newPassword").value,
        confirmPassword: $("confirmPassword").value
      })
    });
    $("password").value = $("newPassword").value;
    $("currentPassword").value = "";
    $("newPassword").value = "";
    $("confirmPassword").value = "";
    $("changePasswordMessage").textContent = "Password changed.";
    $("changePasswordMessage").className = "message ok";
  } catch (error) {
    $("changePasswordMessage").textContent = readableError(error);
    $("changePasswordMessage").className = "message error";
  }
}

async function loadSnapshot(options = {}) {
  state.snapshot = await api("/sync/setup-snapshot");
  fillDatalist($("jobOptions"), state.snapshot.jobs, (job) => job.jobNum);
  fillDatalist($("partOptions"), state.snapshot.parts, (part) => part.partNum);
  $("jobNum").value = "";
  refreshMachineDropdowns();
  fillDatalist($("productGroupOptions"), productGroups(), (group) => group);
  $("partNum").value = "";
  refreshWorkJobPartChoices();
  refreshOperationChoices({ preserve: false });
  if (canAccessNavigation()) {
    configureSetupAccess();
    renderPartReviewControls();
    renderReportControls();
    renderPartReview();
    if (canManageRules()) {
      renderGlobalRuleSetting();
    }
    if (canManageInspectionSetup()) {
      renderSetupEditChoices();
    }
    if (canManageUsers()) {
      renderUserProductGroupPicker();
    }
    if (canManageMachines()) {
      renderMachines();
    }
  }
  clearWorkContext();
  if (options.restoreWorkContext) {
    await restoreWorkContext();
  }
}

async function restoreWorkContext() {
  const saved = readSavedWorkContext();
  if (!saved?.jobNum || !saved.resourceId || !saved.partNum || !saved.operationCode) {
    return;
  }

  $("jobNum").value = saved.jobNum;
  $("partNum").value = saved.partNum;
  refreshWorkJobPartChoices();
  refreshMachineDropdowns();
  $("resourceId").value = machinesForSelectedPart().some((resource) => resource.resourceId === saved.resourceId)
    ? saved.resourceId
    : "";
  refreshOperationChoices({ preserve: false });
  $("operationCode").value = [...$("operationCode").options].some((option) => option.value === saved.operationCode)
    ? saved.operationCode
    : "";
  refreshInspectionPhaseChoices({ preferredPhase: saved.inspectionPhase });

  if (!$("resourceId").value || !$("operationCode").value) {
    clearSavedWorkContext();
    return;
  }

  const counter = String(saved.machineCounter ?? "");
  if ($("inspectionPhase").value === saved.inspectionPhase && /^\d+$/.test(counter) && Number.isSafeInteger(Number(counter))) {
    $("machineCounter").value = counter;
  }
  await loadContext();
}

function fillSelect(select, rows, valueOf, labelOf) {
  select.innerHTML = "";
  rows.forEach((row, index) => {
    const option = document.createElement("option");
    option.value = valueOf(row, index);
    option.textContent = labelOf(row, index);
    select.appendChild(option);
  });
}

function fillDatalist(list, rows, valueOf) {
  list.innerHTML = "";
  rows.forEach((row) => {
    const option = document.createElement("option");
    option.value = valueOf(row);
    list.appendChild(option);
  });
}

function productGroups() {
  const groups = [
    ...(state.snapshot?.productGroups || []),
    ...(state.snapshot?.parts || []).map((part) => part.productGroup || "General"),
    ...(state.snapshot?.resources || []).flatMap((resource) => resource.productGroups || []),
    ...(state.users || []).flatMap((user) => user.productGroups || [])
  ];
  return [...new Set(groups.map(normalizeProductGroupName).filter(Boolean))].sort();
}

function normalizeProductGroupName(value) {
  const group = String(value || "General").trim();
  if (!group) return "General";
  if (group === "Ethicon Cutting Edge - Driller") return "Ethicon Cutting Edge - Drilled";
  if (group === "Ethicon Taperpoint - Driller") return "Ethicon Taperpoint - Drilled";
  if (group === "Ethicon Ethalloy Cardio") return "Ethicon Ethalloy Cardio - Needles";
  if (group === "Ethicon Everpoint") return "Ethicon Everpoint - Needles";
  return group;
}

function normalizeInspectionPhase(value) {
  if (!value) return "In Process";
  const phase = value.trim().toLowerCase();
  if (phase === "startup") return "Startup";
  if (phase === "set up" || phase === "setup") return "Setup";
  if (phase === "coil change" || phase === "coilchange") return "Coil Change";
  if (phase === "spool" || phase === "spool start") return "Spool";
  if (phase === "end of spool" || phase === "endofspool" || phase === "spool end") return "End of Spool";
  if (phase === "in process" || phase === "inprocess") return "In Process";
  return value.trim();
}

function updatePartFromJob() {
  const job = state.snapshot.jobs.find((item) => item.jobNum.toLowerCase() === $("jobNum").value.trim().toLowerCase());
  if (job && state.snapshot.parts.some((part) => part.partNum.toLowerCase() === job.partNum.toLowerCase())) {
    $("partNum").value = job.partNum;
    refreshOperationChoices({ preserve: false });
    refreshMachineDropdowns();
  }
  refreshWorkJobPartChoices();
}

function workJobPartChoices(jobValue, partValue) {
  const normalize = value => String(value || "").trim().toLowerCase();
  const jobNum = normalize(jobValue);
  const partNum = normalize(partValue);
  const jobs = state.snapshot?.jobs || [];
  const parts = state.snapshot?.parts || [];
  const exactPart = parts.some(part => normalize(part.partNum) === partNum);
  const exactJob = jobs.find(job => normalize(job.jobNum) === jobNum);
  const matchingJobs = exactJob ? [exactJob] : jobs.filter(job => normalize(job.jobNum).startsWith(jobNum));
  const matchingParts = new Set(matchingJobs.map(job => normalize(job.partNum)));
  return {
    jobs: jobs.filter(job => !partNum || (exactPart
      ? normalize(job.partNum) === partNum : normalize(job.partNum).startsWith(partNum))),
    parts: parts.filter(part => !jobNum || matchingJobs.length === 0 || matchingParts.has(normalize(part.partNum)))
  };
}

function refreshWorkJobPartChoices() {
  const choices = workJobPartChoices($("jobNum").value, $("partNum").value);
  fillDatalist($("workJobOptions"), choices.jobs, job => job.jobNum);
  fillDatalist($("workPartOptions"), choices.parts, part => part.partNum);
  updateJobPartLock();
}

function updateJobPartLock() {
  const jobNum = $("jobNum").value.trim();
  const job = (state.snapshot?.jobs || []).find(item => item.jobNum.toLowerCase() === jobNum.toLowerCase());
  $("partNum").readOnly = Boolean(job);
  if (job) $("partNum").value = job.partNum;
  const button = $("loadInspectionButton");
  if (button) button.textContent = "Load Inspection";
}

function updateJobFromPart() {
  const partNum = $("partNum").value.trim().toLowerCase();
  const job = (state.snapshot?.jobs || []).find(item =>
    item.jobNum.toLowerCase() === $("jobNum").value.trim().toLowerCase());
  const exactPart = (state.snapshot?.parts || []).some(part => part.partNum.toLowerCase() === partNum);
  if (job && partNum && (exactPart
      ? job.partNum.toLowerCase() !== partNum : !job.partNum.toLowerCase().startsWith(partNum))) {
    $("jobNum").value = "";
  }
  refreshWorkJobPartChoices();
}

function rememberJobPart(jobNum, partNum) {
  if (!jobNum || !partNum || !state.snapshot) return;
  state.snapshot.jobs ||= [];
  if (!state.snapshot.jobs.some(job => job.jobNum.toLowerCase() === jobNum.trim().toLowerCase())) {
    state.snapshot.jobs.push({ jobNum: jobNum.trim(), partNum: partNum.trim() });
  }
}

function workJobPartMismatchMessage(jobNum, partNum, history = []) {
  const job = (state.snapshot?.jobs || []).find(item =>
    item.jobNum.toLowerCase() === jobNum.trim().toLowerCase());
  const savedParts = [...new Set(history.filter(entry =>
    String(entry.jobNum || "").toLowerCase() === jobNum.trim().toLowerCase() && entry.partNum)
    .map(entry => entry.partNum.toLowerCase()))];
  if (!job && savedParts.length > 1) return `Job ${jobNum} has saved records for multiple parts. QA must review the job before more data is saved.`;
  const assignedPart = job?.partNum || savedParts[0];
  return assignedPart && assignedPart.toLowerCase() !== partNum.trim().toLowerCase()
    ? `Job ${job?.jobNum || jobNum} belongs to part ${assignedPart}. Select its matching part or a different job.`
    : "";
}

async function loadContext(event) {
  event?.preventDefault();
  const { jobNum, resourceId, set } = selectedValues();
  const partNum = $("partNum").value.trim();
  const operationKey = $("operationCode").value;
  if (!jobNum || !resourceId || !partNum || !operationKey) {
    state.selectedPlans = [];
    state.contexts = [];
    renderEmptyContext();
    return;
  }

  if (!$("inspectionPhase").value) {
    state.selectedPlans = [];
    state.contexts = [];
    renderEmptyContext("Select an inspection phase before loading the inspection.");
    return;
  }

  const jobPartMismatch = workJobPartMismatchMessage(jobNum, partNum);
  if (jobPartMismatch) {
    state.selectedPlans = [];
    state.contexts = [];
    renderEmptyContext(jobPartMismatch);
    return;
  }

  if (!set) {
    state.selectedPlans = [];
    state.contexts = [];
    renderEmptyContext(`Part ${partNum} is not set up. Ask QA or Archon to add the inspection plan before inspecting.`);
    return;
  }

  if (!set.plans.length) {
    state.selectedPlans = [];
    state.contexts = [];
    renderEmptyContext(`No inspection items are required for ${$("inspectionPhase").value} on ${partNum} / ${operationLabelFor(set)}.`);
    return;
  }

  const selectionMatches = () => {
    const current = selectedValues();
    return current.jobNum === jobNum && current.resourceId === resourceId &&
      $("partNum").value.trim().toLowerCase() === partNum.toLowerCase() &&
      $("operationCode").value === operationKey &&
      normalizeInspectionPhase($("inspectionPhase").value) === normalizeInspectionPhase(set.activePhase || set.inspectionPhase);
  };

  try {
    $("partNum").readOnly = true;
    const savedJob = await api(`/jobs/${encodeURIComponent(jobNum)}/load`, {
      method: "POST", body: JSON.stringify({ partNum })
    });
    rememberJobPart(savedJob.jobNum, savedJob.partNum);
    updateJobPartLock();
  } catch (error) {
    updateJobPartLock();
    if (!selectionMatches()) return;
    state.selectedPlans = [];
    state.contexts = [];
    renderEmptyContext(readableError(error));
    return;
  }
  if (!selectionMatches()) return;

  let materialHistory;
  try {
    materialHistory = await api(`/jobs/${encodeURIComponent(jobNum)}/history`);
    state.phaseGateHistoryCache.set(jobNum.toLowerCase(), materialHistory);
  } catch (error) {
    materialHistory = state.phaseGateHistoryCache.get(jobNum.toLowerCase());
    if (!materialHistory) {
      state.selectedPlans = [];
      state.contexts = [];
      renderEmptyContext("Could not verify the saved material issue. " + readableError(error));
      return;
    }
  }
  const savedJobPartMismatch = workJobPartMismatchMessage(jobNum, partNum, materialHistory);
  if (savedJobPartMismatch) {
    state.selectedPlans = [];
    state.contexts = [];
    renderEmptyContext(savedJobPartMismatch);
    return;
  }
  const phaseGate = await requiredPhaseGate(jobNum, resourceId, set);
  if (!phaseGate.allowed) {
    state.selectedPlans = [];
    state.contexts = [];
    state.materialIssueBlocked = false;
    renderEmptyContext(phaseGate.message);
    return;
  }

  const materialGate = requiredMaterialIssueGate(materialHistory, jobNum, set);
  state.materialIssueBlocked = !materialGate.allowed;
  if (!materialGate.allowed) {
    state.selectedPlans = [];
    state.contexts = [];
    renderEmptyContext(materialGate.message);
    $("materialPanel").classList.remove("hidden");
    renderConfiguredMaterialFields(set);
    $("materialMessage").textContent = materialGate.message;
    $("materialMessage").className = "message error";
    document.querySelector(".material-lot-input[required]")?.focus();
    return;
  }

  if ($("entryMessage").textContent.startsWith("Save the material issue at job start before beginning the inspection. Missing material lot:")) {
    $("entryMessage").textContent = "";
    $("entryMessage").className = "message";
  }

  state.selectedPlans = set.plans;
  state.contexts = state.selectedPlans.map(() => null);
  saveCurrentWorkContext();
  renderContext();
  const contextKey = `${jobNum}|${resourceId}|${set.partNum}|${operationKeyFor(set)}|${set.activePhase || set.inspectionPhase}`;
  try {
    const contexts = await loadVariableContexts(jobNum, resourceId, state.selectedPlans);
    const current = selectedValues();
    const currentKey = current.set
      ? `${current.jobNum}|${current.resourceId}|${current.set.partNum}|${operationKeyFor(current.set)}|${current.set.activePhase || current.set.inspectionPhase}`
      : "";
    if (currentKey !== contextKey) {
      return;
    }

    state.contexts = contexts;
    state.activeLock = activeLockFromContexts();
    renderLock(state.activeLock);
    renderVariables();
    renderMeanSummary();
    renderTrendChoices();
    loadTrend();
  } catch (error) {
    showEntryMessage("Inspection plan loaded, but live status could not be refreshed. " + readableError(error), "error");
  }
}

function renderEmptyContext(message = "") {
  const jobNum = $("jobNum").value.trim();
  $("contextTitle").textContent = "Inspection Items";
  $("contextSubtitle").textContent = "Enter a job number, machine, part number, and operation, then start inspecting.";
  renderLock(null);
  $("measurementForm").classList.add("hidden");
  $("devicePanel").classList.add("hidden");
  $("trendPanel").classList.add("hidden");
  $("jobNotesPanel").classList.toggle("hidden", !jobNum);
  $("materialPanel").classList.add("hidden");
  $("tagsDivider").classList.add("hidden");
  $("tagsSection").classList.add("hidden");
  $("jobTagsList").innerHTML = "";
  $("measurementVariableList").innerHTML = "";
  $("machineCounter").value = "";
  $("machineCounterDueMessage").textContent = "";
  $("meanSummary").innerHTML = "";
  $("trendCharacteristic").innerHTML = "";
  $("entryMessage").textContent = message;
  $("entryMessage").className = message ? "message error" : "message";
  $("jobTagsForm").innerHTML = "";
  $("jobTagsForm").classList.add("hidden");
  $("tagMessage").textContent = "";
  $("materialFieldRows").innerHTML = "";
  $("materialMessage").textContent = "";
  if (!jobNum) {
    $("jobNoteText").value = "";
  }
  $("jobNoteMessage").textContent = "";
  if (jobNum) {
    loadJobNotes(jobNum).catch(() => {});
  } else {
    state.jobNotes = [];
    renderJobNotes([]);
  }
  drawTrend([]);
}

async function loadVariableContext(jobNum, resourceId, plan) {
  const params = new URLSearchParams({
    jobNum,
    partNum: plan.partNum,
    processCode: plan.processCode,
    operationSeq: String(plan.operationSeq),
    resourceId,
    characteristicName: plan.characteristicName,
    inspectionPhase: plan.inspectionPhase || $("inspectionPhase").value
  });
  return api(`/work-context?${params}`);
}

async function loadVariableContexts(jobNum, resourceId, plans) {
  if (!plans.length) {
    return [];
  }

  const firstPlan = plans[0];
  return api("/work-context/batch", {
    method: "POST",
    body: JSON.stringify({
      jobNum,
      partNum: firstPlan.partNum,
      processCode: firstPlan.processCode,
      operationSeq: firstPlan.operationSeq,
      resourceId,
      inspectionPhase: firstPlan.inspectionPhase || $("inspectionPhase").value,
      characteristicNames: plans.map((plan) => plan.characteristicName)
    })
  });
}

function renderContext() {
  const { jobNum, resourceId, set } = selectedValues();
  $("contextTitle").textContent = "Inspection Items";
  $("contextSubtitle").textContent = `${jobNum} / ${resourceId} / ${set.partNum} / ${set.processCode} ${set.operationSeq} / ${set.activePhase || set.inspectionPhase}`;
  renderDevicePanelForMachine(resourceId);
  $("measurementForm").classList.remove("hidden");
  $("trendPanel").classList.remove("hidden");
  $("jobNotesPanel").classList.remove("hidden");
  $("materialPanel").classList.remove("hidden");
  renderConfiguredJobDataFields(set);
  renderConfiguredMaterialFields(set);
  const hasEditableTags = document.querySelectorAll(".job-tag-input").length > 0;
  const hasPartFacts = document.querySelectorAll(".job-data-fact").length > 0;
  $("tagsDivider").classList.toggle("hidden", !hasEditableTags && !hasPartFacts);
  $("tagsSection").classList.toggle("hidden", !hasEditableTags && !hasPartFacts);
  $("jobTagsForm").classList.toggle("hidden", !hasEditableTags);
  state.activeLock = activeLockFromContexts();
  renderLock(state.activeLock);
  renderVariables();
  renderMeanSummary();
  renderTrendChoices();
  loadTrend();
  loadJobNotes(jobNum);
  loadJobTags(jobNum);
}

function renderConfiguredJobDataFields(set) {
  const uniqueFields = (state.snapshot.partJobDataFields || [])
    .filter((field) =>
      field.partNum.toLowerCase() === set.partNum.toLowerCase() &&
      jobDataFieldAppliesToSelectedSet(field, set) &&
      !isBuiltInOrPartStandardJobData(field.fieldName) &&
      !isRedundantJobDataField(field.fieldName) &&
      !isMaterialLotJobDataField(field.fieldName))
    .reduce((unique, field) => {
      const key = String(field.fieldName || "").trim().toLowerCase();
      const existing = unique.get(key);
      if (!existing || (field.displayOrder ?? 0) < (existing.displayOrder ?? 0)) {
        unique.set(key, field);
      }
      return unique;
    }, new Map());
  const fields = Array.from(uniqueFields.values())
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  const form = $("jobTagsForm");
  $("jobTagsList").innerHTML = partStandardJobData(set).map((fact) => `
    <div class="job-data-fact">
      <span>${escapeHtml(fact.label)}</span>
      <strong>${escapeHtml(fact.value)}</strong>
    </div>`).join("");
  form.innerHTML = fields.map((field, index) => {
    const isBoxField = isBoxNumberJobDataField(field.fieldName);
    return `
    <label>
      ${escapeHtml(field.fieldName)}
      <input id="job-tag-${index}" name="job-tag-${index}" class="job-tag-input" data-tag-name="${escapeHtml(field.fieldName)}" data-per-inspection="${isPerInspectionJobDataField(field.fieldName) ? "true" : "false"}" autocomplete="off" ${isBoxField ? `inputmode="numeric"` : ""} ${jobDataFieldIsRequiredAtLoad(field) ? "required" : ""}>
      ${field.instruction ? `<small id="job-tag-instruction-${index}">${escapeHtml(field.instruction)}</small>` : ""}
    </label>`;
  }).join("") + (fields.length ? `<button type="submit" class="secondary">Save Job Data</button>` : "");
  form.querySelectorAll(".job-tag-input[data-per-inspection='true']").forEach((input) => {
    input.addEventListener("input", updateInspectionSubmitState);
    input.addEventListener("keydown", handlePerInspectionJobDataKeydown);
  });
}

function firstPerInspectionJobDataInput() {
  return [...document.querySelectorAll(".job-tag-input[data-per-inspection='true']")]
    .find((input) => !input.disabled && input.offsetParent !== null) || null;
}

function firstOpenInspectionEntryInput() {
  return [...document.querySelectorAll(".measurement-input")]
    .find((input) =>
      !input.disabled &&
      !input.readOnly &&
      input.dataset.submitted !== "true" &&
      input.offsetParent !== null) ||
    firstPerInspectionJobDataInput() ||
    null;
}

function noDueInspectionEntryMessage() {
  const set = selectedInspectionSet();
  const nextDue = nextMachineCounterDue(set?.plans || []);
  if (nextDue) {
    return `No inspection entry is due until Machine Counter ${formatInteger(nextDue)}.`;
  }

  return "No inspection entry is due at this Machine Counter.";
}

function handlePerInspectionJobDataKeydown(event) {
  const input = event.target;
  if (!input?.classList?.contains("job-tag-input")) {
    return;
  }

  if (event.key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
    updateInspectionSubmitState();
    return;
  }

  if (event.key !== "Tab" || event.shiftKey) {
    return;
  }

  if (input.required && !input.value.trim()) {
    event.preventDefault();
    event.stopPropagation();
    showEntryMessage(`Fill in ${input.dataset.tagName || "job data"} before moving on.`, "error");
    input.focus();
    return;
  }

  const fields = [...document.querySelectorAll(".job-tag-input[data-per-inspection='true']")]
    .filter((field) => !field.disabled && field.offsetParent !== null);
  const index = fields.indexOf(input);
  const next = fields.slice(index + 1)[0] || firstOpenMeasurementInput();
  if (next) {
    event.preventDefault();
    event.stopPropagation();
    updateInspectionSubmitState();
    next.focus();
    next.select?.();
  }
}

function jobDataFieldAppliesToSelectedSet(field, set) {
  if (!isPerInspectionJobDataField(field.fieldName)) {
    return true;
  }

  const activePhase = normalizeInspectionPhase(set.activePhase || set.inspectionPhase);
  return normalizeInspectionPhase(field.inspectionPhase) === activePhase;
}

function isBuiltInOrPartStandardJobData(fieldName) {
  const normalized = String(fieldName || "").trim().toLowerCase();
  return normalized === "machine #" ||
    normalized === "machine number" ||
    normalized === "machine" ||
    normalized === "blank code" ||
    normalized === "hole size";
}

function jobDataFieldIsRequiredAtLoad(field) {
  return Boolean(field?.isRequired) && !isRedundantJobDataField(field.fieldName);
}

function isRedundantJobDataField(fieldName) {
  return isPaperCountJobDataField(fieldName) || isNmSpoolJobDataField(fieldName);
}

function isPaperCountJobDataField(fieldName) {
  const normalized = String(fieldName || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  return normalized === "startcount" ||
    normalized === "startingcount" ||
    normalized === "initialcount" ||
    normalized === "endcount" ||
    normalized === "endingcount" ||
    normalized === "finalcount";
}

function isNmSpoolJobDataField(fieldName) {
  const normalized = String(fieldName || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  return normalized === "nmjobspool" ||
    normalized === "nmjobspoolnumber" ||
    normalized === "nmspool" ||
    normalized === "nmspoolnumber";
}

function isMaterialLotJobDataField(fieldName) {
  const normalized = String(fieldName || "").trim().toLowerCase();
  return normalized.includes("bimetal lot") ||
    normalized.includes("material lot") ||
    normalized.includes("raw material lot");
}

function isPerInspectionJobDataField(fieldName) {
  return isBoxNumberJobDataField(fieldName);
}

function partStandardJobData(set) {
  return [
    ["Blank Code", set.blankCode],
    ["Hole Size", set.holeSize]
  ]
    .filter(([, value]) => String(value || "").trim())
    .map(([label, value]) => ({ label, value }));
}

function renderConfiguredMaterialFields(set) {
  const fields = (state.snapshot.partMaterialFields || [])
    .filter((field) =>
      field.partNum.toLowerCase() === set.partNum.toLowerCase())
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  const materialLotJobDataFields = (state.snapshot.partJobDataFields || [])
    .filter((field) =>
      field.partNum.toLowerCase() === set.partNum.toLowerCase() &&
      normalizeInspectionPhase(field.inspectionPhase) === normalizeInspectionPhase(set.inspectionPhase) &&
      isMaterialLotJobDataField(field.fieldName))
    .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  const rows = $("materialFieldRows");
  const materialFields = fields;
  const materialRows = materialFields.map((field, index) => {
    const current = currentMaterialLot(field.materialPartNum, field.materialName);
    return `
    <section class="material-field-row" data-material-name="${escapeHtml(field.materialName || "")}" data-material-description="${escapeHtml(field.materialDescription || "")}">
      <div class="material-field-heading">
        <h3>${escapeHtml(field.materialName)}${field.materialDescription ? ` - ${escapeHtml(field.materialDescription)}` : ""}</h3>
      </div>
      <label>
        Material part number
        <input id="material-part-${index}" name="material-part-${index}" class="material-part-input" data-material-index="${index}" autocomplete="off" inputmode="text" value="${escapeHtml(field.materialPartNum || "")}" readonly aria-readonly="true">
      </label>
      <div class="material-lot-field">
        <p class="current-material-lot" data-lot-issued="${Boolean(current?.newLotNum)}" data-material-part-num="${escapeHtml(field.materialPartNum || "")}" data-material-name="${escapeHtml(field.materialName || "")}">Current lot: <strong>${escapeHtml(current?.newLotNum || "Not issued")}</strong></p>
        <label>
          New lot number
          <input id="material-lot-${index}" name="material-lot-${index}" class="material-lot-input" data-material-index="${index}" autocomplete="off" inputmode="text" maxlength="${MAX_LOT_NUMBER_LENGTH}" ${field.isRequired && !current ? "required" : ""}>
        </label>
      </div>
      <label>
        Reason
        <select id="material-reason-${index}" name="material-reason-${index}" class="material-reason-input" data-material-index="${index}" required>
          <option value="Material change" ${current ? "selected" : ""}>Material change</option>
          <option value="Material issue at job start" ${current ? "" : "selected"}>Material issue at job start</option>
        </select>
      </label>
    </section>`;
  });
  const materialLotRows = materialLotJobDataFields.map((field, index) => `
    <section class="material-field-row" data-material-tag-name="${escapeHtml(field.fieldName)}" data-material-name="${escapeHtml(materialNameFromLotField(field.fieldName))}">
      <h3>${escapeHtml(field.fieldName)}</h3>
      <label>
        New lot number
        <input id="material-lot-tag-${index}" name="material-lot-tag-${index}" class="material-lot-input" data-material-index="tag-${index}" autocomplete="off" inputmode="text" maxlength="${MAX_LOT_NUMBER_LENGTH}" ${field.isRequired ? "required" : ""}>
      </label>
      <label>
        Reason
        <select id="material-reason-tag-${index}" name="material-reason-tag-${index}" class="material-reason-input" data-material-index="tag-${index}" required>
          <option value="Material change">Material change</option>
          <option value="Material issue at job start">Material issue at job start</option>
        </select>
      </label>
    </section>`);
  rows.innerHTML = [...materialRows, ...materialLotRows].join("");
}

function materialNameFromLotField(fieldName) {
  return String(fieldName || "Material")
    .replace(/#/g, "")
    .replace(/\blot\b/ig, "")
    .replace(/\s+/g, " ")
    .trim() || "Material";
}

function latestMaterialIssue(history, jobNum, partNum, materialPartNum, materialName = "") {
  const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  const names = new Set((state.snapshot?.partMaterialFields || []).filter(field => same(field.partNum, partNum) && same(field.materialPartNum, materialPartNum)).map(field => String(field.materialName || "").toLowerCase()));
  return history.filter(entry => entry.entryType === "Material" && same(entry.jobNum, jobNum) &&
    same(entry.partNum, partNum) && same(entry.materialPartNum, materialPartNum) &&
    (!materialName || same(entry.materialName, materialName) || (!entry.materialName && names.size <= 1)) && String(entry.newLotNum || "").trim())
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0] || null;
}

function requiredMaterialIssueGate(history, jobNum, set) {
  const required = (state.snapshot.partMaterialFields || []).filter(field =>
    String(field.partNum).toLowerCase() === String(set.partNum).toLowerCase() && field.isRequired);
  const missing = [...new Map(required.filter(field => !latestMaterialIssue(history, jobNum, set.partNum, field.materialPartNum, field.materialName))
    .map(field => [`${field.materialPartNum}|${field.materialName}`.toLowerCase(), field])).values()];
  return { allowed: !missing.length, message: missing.length
    ? `Save the material issue at job start before beginning the inspection. Missing material lot: ${missing.map(field => `${field.materialName} (${field.materialPartNum})`).join(", ")}.` : "" };
}

function currentMaterialLot(materialPartNum, materialName = "") {
  const { jobNum, set } = selectedValues();
  return latestMaterialIssue(state.phaseGateHistoryCache.get(jobNum.toLowerCase()) || [], jobNum, set?.partNum, materialPartNum, materialName);
}

function updateCurrentMaterialLots() {
  document.querySelectorAll(".current-material-lot").forEach(label => {
    const current = currentMaterialLot(label.dataset.materialPartNum, label.dataset.materialName);
    label.querySelector("strong").textContent = current?.newLotNum || "Not issued";
    label.dataset.lotIssued = String(Boolean(current?.newLotNum));
    const row = label.closest(".material-field-row");
    if (current) {
      row.querySelector(".material-lot-input").required = false;
      row.querySelector(".material-reason-input").value = "Material change";
    }
  });
}

function renderLock(activeLock) {
  if (isSuppressedLock(activeLock)) {
    activeLock = null;
  }

  const banner = $("lockBanner");
  const panel = $("overridePanel");
  if (!activeLock) {
    banner.classList.add("hidden");
    banner.textContent = "";
    panel.classList.add("hidden");
    document.body.classList.remove("lock-active");
    state.manualFailureDialog = false;
    $("causeCategory").value = "";
    $("overrideMessage").textContent = "";
    setLockFormBusy(false);
    return;
  }
  const isManualFailure = activeLock.manualFailedInspection === true;
  state.manualFailureDialog = isManualFailure;
  banner.classList.remove("hidden");
  const lockText = isManualFailure
    ? `FAILED INSPECTION: ${activeLock.detail || "Enter the reason this inspection failed."}`
    : `LOCKED: ${activeLock.characteristicName} - ${ruleLabel(activeLock.ruleTriggered)} at ${formatTime(activeLock.lockedAt)}${activeLock.detail ? `. ${activeLock.detail}` : ""}`;
  banner.textContent = lockText;
  panel.classList.remove("hidden");
  document.body.classList.add("lock-active");
  setLockFormBusy(false);
  panel.querySelector(".panel-heading p")?.remove();
  const heading = panel.querySelector(".panel-heading h2");
  if (heading) {
    heading.textContent = isManualFailure ? "End Failed Inspection" : "Clear Lock";
  }
  const detail = document.createElement("p");
  detail.textContent = lockText;
  panel.querySelector(".panel-heading").appendChild(detail);
  $("overrideUserName").value = canCurrentUserOverride() ? state.user.userName : "";
  $("clearLockButton").classList.toggle("hidden", isManualFailure);
  $("refreshLockStatusButton").classList.toggle("hidden", isManualFailure);
  $("failInspectionButton").textContent = isManualFailure ? "End Inspection as Failed" : "End Failed Inspection";
  $("failInspectionButton").disabled = false;
  updateLockCategoryActions();
}

function isSuppressedLock(lock) {
  const alertId = lock?.alertId || "";
  return alertId && state.suppressedClearedLockIds.has(alertId);
}

function activeLockFromContexts(contexts = state.contexts) {
  return contexts.find((context) => context?.activeLock && !isSuppressedLock(context.activeLock))?.activeLock || null;
}

function setLockFormBusy(isBusy) {
  const form = $("overrideForm");
  if (!form) {
    return;
  }

  form.querySelectorAll("input, select, textarea, button").forEach((control) => {
    control.disabled = isBusy;
  });
  const submitButton = form.querySelector("button[type='submit']");
  if (submitButton) {
    submitButton.textContent = isBusy ? "Clearing..." : "Clear Lock";
  }
}

function hideLockPanelImmediately() {
  const banner = $("lockBanner");
  const panel = $("overridePanel");
  banner.classList.add("hidden");
  banner.textContent = "";
  panel.classList.add("hidden");
  panel.style.display = "none";
  document.body.classList.remove("lock-active");
}

function restoreLockPanelDisplay() {
  const panel = $("overridePanel");
  panel.style.display = "";
}

function userErrorUsesSignedInSession(lock = state.pendingClearLock || state.activeLock) {
  const user = String(state.user?.userName || "").trim();
  return $("causeCategory").value === "User Error" && Boolean(user) &&
    (lock?.manualFailedInspection === true || String(lock?.operatorUserId || "").toLowerCase() === user.toLowerCase());
}

function updateLockCategoryActions() {
  const hasCategory = Boolean($("causeCategory").value);
  const isUserError = $("causeCategory").value === "User Error";
  $("clearLockButton").classList.toggle("hidden", !isUserError);
  $("failInspectionButton").classList.toggle("hidden", !hasCategory || isUserError);
  $("causeTextLabel").classList.toggle("hidden", !hasCategory || isUserError);
  $("solutionTextLabel").classList.toggle("hidden", !hasCategory || isUserError);
  const userInput = $("overrideUserName").closest("label");
  const passwordInput = $("overridePassword").closest("label");
  const useSession = userErrorUsesSignedInSession();
  userInput?.classList.toggle("hidden", !hasCategory || useSession);
  passwordInput?.classList.toggle("hidden", !hasCategory || useSession);
  $("lockSignoffUserLabel").textContent = isUserError ? "User" : "Line Tech / QA signoff";
  $("overrideUserName").value = isUserError || hasPermission("CanOverrideDriftLock") ? state.user?.userName || "" : "";
  $("overridePassword").value = "";
}

function renderVariables() {
  const measurementList = $("measurementVariableList");
  const currentEntryStatuses = currentEntryStatusByPlan();
  measurementList.innerHTML = "";
  const set = selectedInspectionSet();
  if (!state.selectedPlans.length) {
    const message = machineCounterDueMessage(set);
    measurementList.innerHTML = `<p class="message">${escapeHtml(message)}</p>`;
    $("machineCounter").disabled = false;
    wireMeasurementDeviceInputs();
    updateInspectionSubmitState();
    return;
  }

  state.selectedPlans.forEach((plan, index) => {
    const context = state.contexts[index];
    const card = document.createElement("section");
    const isInactive = plan.isActiveForSelectedPhase === false;
    const isAttribute = plan.characteristicType === "Attribute";
    const isRecordOnly = !isAttribute && !hasSpecLimits(plan, context);
    const entryCount = inspectionEntryCount(plan);
    const status = inspectionItemStatus(plan, context, isAttribute, isRecordOnly, currentEntryStatuses.get(index));
    const lowerSpecLimit = firstFiniteValue(context?.lowerSpecLimit, plan.lsl);
    const upperSpecLimit = firstFiniteValue(context?.upperSpecLimit, plan.usl);
    const lowerControlLimit = firstFiniteValue(context?.lowerControlLimit, plan.lcl);
    const upperControlLimit = firstFiniteValue(context?.upperControlLimit, plan.ucl);
    const entryStarter = isAttribute ? "" : measurementEntryStarter(plan, context);
    const isIdentifier = isBoxNumberInspectionPlan(plan);
    const entryPlaceholder = isIdentifier ? "" : isGagePinBlockHoleDiameterPlan(plan) ? "Pin 1-7" : entryStarter || "0.0000";
    const entryDecimals = isAttribute ? 0 : measurementEntryDecimalPlaces(plan, context);
    const instructionText = inspectionInstructionText(plan);
    const processWarning = context?.processWarning;
    card.className = `variable-card ${status.className}${isInactive ? " inactive-plan-card" : ""}`;
    card.dataset.planIndex = String(index);
    card.innerHTML = `
      <div class="inspection-status-rail" aria-label="${escapeHtml(status.label)}" title="${escapeHtml(status.label)}">
        <span>${escapeHtml(status.shortLabel)}</span>
      </div>
      <div>
        <div class="variable-header">
          <div class="variable-title">
            <strong>${plan.characteristicName}</strong>
            <span>${isAttribute ? "Accept / Reject" : isRecordOnly ? `No spec limits${plan.unitOfMeasure ? ` (${plan.unitOfMeasure})` : ""}` : plan.unitOfMeasure}</span>
          </div>
          <div class="sample-meta">
            ${isInactive ? `
              <span class="inactive-required-badge">${escapeHtml(plan.inactiveReason || `Not required for ${plan.selectedInspectionPhase || $("inspectionPhase").value}`)}</span>` : `
              <span>${plan.inspectionPhase || "In Process"}</span>
              <span>${escapeHtml(inspectionSampleQuantityLabel(plan))}</span>
              <span>${formatFrequency(plan)}</span>
              ${dueStatusBadge(plan, index)}`}
          </div>
        </div>
        ${processWarning ? `
          <div class="process-warning-pill" title="${escapeHtml(processWarning.detail || "")}">
            <strong>Watch</strong>
            <span>${escapeHtml(processWarning.detail || ruleLabel(processWarning.ruleTriggered))}</span>
          </div>` : ""}
        ${plan.inspectionMethod || instructionText ? `
          <div class="inspection-item-context">
            ${renderInspectionTools(plan.inspectionMethod)}
            ${instructionText ? `<span class="inspection-sample-context">${escapeHtml(instructionText)}</span>` : ""}
          </div>` : ""}
        ${isAttribute || isRecordOnly ? "" : `
          <div class="limit-grid">
            <div><span>LSL</span><strong>${formatSpecificationNumber(lowerSpecLimit, plan, "lsl")}</strong></div>
            <div><span>Target</span><strong>${formatSpecificationNumber(plan.nominal, plan, "nominal")}</strong></div>
            <div><span>USL</span><strong>${formatSpecificationNumber(upperSpecLimit, plan, "usl")}</strong></div>
            <div><span>LCL</span><strong>${formatSpecificationNumber(lowerControlLimit, plan, "lcl")}</strong></div>
            <div><span>Center</span><strong>${formatSpecificationNumber(plan.nominal, plan, "nominal")}</strong></div>
            <div><span>UCL</span><strong>${formatSpecificationNumber(upperControlLimit, plan, "ucl")}</strong></div>
          </div>`}
      </div>
      ${isInactive ? `
        <div class="inactive-plan-note">${escapeHtml(plan.inactiveReason || "This item is part of the full inspection plan, but it is not entered during this inspection type.")}</div>` : `
        ${renderInspectionSampleInputs(plan, index, entryCount, entryStarter, entryDecimals, entryPlaceholder, isIdentifier)}`}`;
    if (isInactive) {
      card.querySelectorAll(".measurement-input").forEach((input) => {
        input.disabled = true;
        input.title = `Not required for ${plan.selectedInspectionPhase || $("inspectionPhase").value}`;
      });
    }
    measurementList.appendChild(card);
    updateSampleWatchStatuses(card, context);
  });
  document.querySelectorAll(".measurement-input").forEach((input) => {
    restoreMeasurementDraft(input);
  });
  updateCalculatedRemovalInputs().catch(() => {});
  applyMachineCounterDueState();
  wireMeasurementDeviceInputs();
  updateInspectionSubmitState();
}

function inspectionToolLabels(method) {
  const text = String(method || "").trim();
  const labels = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") depth = Math.max(0, depth - 1);
    const spacedSeparator = (text[i] === "/" || text[i] === "&") &&
      /\s/.test(text[i - 1] || "") && /\s/.test(text[i + 1] || "");
    const fixtureComma = text[i] === "," && /^\s*FX\d+\b/i.test(text.slice(i + 1));
    if (depth === 0 && (spacedSeparator || text[i] === ";" || fixtureComma)) {
      labels.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  labels.push(text.slice(start).trim());
  return labels.filter(Boolean).flatMap(label => {
    const fixture = label.match(/^(.+\S)\s+(FX\d+)$/i);
    return fixture ? [fixture[1], fixture[2]] : [label];
  });
}

function renderInspectionTools(method) {
  const labels = inspectionToolLabels(method);
  return labels.length ? `<div class="inspection-tools">${labels.map(label => `<span class="inspection-tool">${escapeHtml(label)}</span>`).join("")}</div>` : "";
}

function inspectionMeasuringPlaces(plan) {
  if (plan?.characteristicType === "Attribute") return [];
  if (Number.isInteger(plan?.measurementsPerSample) && plan.measurementsPerSample > 0)
    return plan.measurementsPerSample > 1 ? Array.from({length:plan.measurementsPerSample}, (_,i)=>`Place ${i+1}`) : [];
  if (plan?.sampleLayout === "Standard") return [];
  const part = String(plan?.partNum || "");
  const name = normalizedInspectionItemName(plan?.characteristicName);
  const count = Number(plan?.sampleSize);
  if ((part === "61033" && count === 6 && ["semi shears to spring top lower", "semi shears to spring top upper"].includes(name)) ||
      (part === "70123" && count === 2 && ["contact centered on arm", "terminal legs bend"].includes(name)) ||
      (["70305", "70307", "70310"].includes(part) && name === "jaw height" && [4, 8].includes(count)) ||
      (plan?.sampleLayout === "LowerUpper" && count === 12)) return ["Place 1", "Place 2"];
  if (part === "70306" && name === "weld nub dia 2x" && count === 6) return ["Weld nub 1", "Weld nub 2"];
  const group = String(plan?.productGroup || "").toLowerCase();
  if (group.includes("ethicon cutting edge") && group.includes("needles") && !group.includes("drilled") &&
      name === "polished l3" && [2, 6].includes(count)) return ["Left", "Right"];
  return [];
}

function renderInspectionSampleInputs(plan, index, entryCount, entryStarter, entryDecimals, entryPlaceholder, isIdentifier) {
  const isAttribute = plan.characteristicType === "Attribute";
  const grouped = ["FrontBack", "LowerUpper"].includes(plan.sampleLayout) && entryCount % 2 === 0;
  const places = inspectionMeasuringPlaces(plan);
  const groupedByPiece = places.length > 1 && entryCount % places.length === 0;
  const field = sampleIndex => {
    const label = isAttribute ? (grouped ? "Result" : "Disposition") : groupedByPiece ? places[sampleIndex % places.length]
      : measurementSampleLabel(plan, sampleIndex).replace(grouped ? /^(Front|Back|Lower|Upper) - / : /$^/, "");
    return `<label${isAttribute ? ' class="measurement-choice-field"' : ""}>${escapeHtml(label)}${isAttribute ? `
      <select id="measurement-${index}-${sampleIndex}" name="measurement-${index}-${sampleIndex}" class="measurement-input" data-plan-index="${index}" data-sample-index="${sampleIndex}" data-entry-type="Attribute">
        <option value="">Select</option><option value="1">Accept</option><option value="0">Reject</option>
      </select>` : `
      <input id="measurement-${index}-${sampleIndex}" name="measurement-${index}-${sampleIndex}" class="measurement-input" data-plan-index="${index}" data-sample-index="${sampleIndex}" data-entry-type="Variable" data-entry-starter="${escapeHtml(entryStarter)}" data-entry-decimals="${entryDecimals}" type="text" inputmode="${isIdentifier ? "numeric" : "decimal"}" ${isIdentifier ? 'pattern="[0-9]+"' : ""} autocomplete="off" placeholder="${escapeHtml(entryPlaceholder)}">`}</label>`;
  };
  const pieces = (start, count) => Array.from({ length: count / places.length }, (_, piece) => `
    <fieldset class="sample-piece-group"><legend>Sample ${piece + 1}</legend><div class="sample-piece-inputs">
      ${places.map((_, place) => field(start + piece * places.length + place)).join("")}
    </div></fieldset>`).join("");
  if (groupedByPiece && !grouped) return `<div class="sample-inputs sample-piece-layout">${pieces(0, entryCount)}</div>`;
  if (!grouped) return `<div class="sample-inputs">${Array.from({ length: entryCount }, (_, i) => field(i)).join("")}</div>`;
  const perSide = entryCount / 2;
  const sides = plan.sampleLayout === "LowerUpper" ? ["Lower", "Upper"] : ["Front", "Back"];
  return `<div class="sample-inputs front-back-layout">${sides.map((side, sideIndex) => `
    <fieldset class="sample-side-group" data-sample-side="${side}"><legend>${side}</legend><div class="${groupedByPiece ? "sample-piece-layout" : "sample-side-inputs"}">
      ${groupedByPiece ? pieces(sideIndex * perSide, perSide) : Array.from({ length: perSide }, (_, i) => field(sideIndex * perSide + i)).join("")}
    </div></fieldset>`).join("")}</div>`;
}

function currentEntryStatusByPlan() {
  const statuses = new Map();
  document.querySelectorAll(".measurement-input:not(:disabled)").forEach((input) => {
    const planIndex = Number(input.dataset.planIndex);
    const plan = state.selectedPlans[planIndex];
    if (!plan || !inputHasValue(input)) {
      return;
    }

    const context = state.contexts[planIndex];
    const isAttribute = input.dataset.entryType === "Attribute";
    const isSubmitted = input.dataset.submitted === "true" && input.value === input.dataset.lastSubmittedValue;
    const status = statuses.get(planIndex) || {
      hasValue: false,
      hasUnsavedValue: false,
      hasBadValue: false,
      hasGoodValue: false,
      isAttribute,
      isRecordOnly: !isAttribute && !hasSpecLimits(plan, context)
    };
    status.hasValue = true;
    status.hasUnsavedValue = status.hasUnsavedValue || !isSubmitted;

    const value = Number(input.value);
    if (isAttribute) {
      status.hasBadValue = status.hasBadValue || value === 0;
      status.hasGoodValue = status.hasGoodValue || value === 1;
    } else if (Number.isFinite(value)) {
      const lsl = firstFiniteValue(context?.lowerSpecLimit, plan?.lsl);
      const usl = firstFiniteValue(context?.upperSpecLimit, plan?.usl);
      status.hasBadValue = status.hasBadValue ||
        (lsl !== null && value < lsl) ||
        (usl !== null && value > usl);
      status.hasGoodValue = status.hasGoodValue || !status.hasBadValue;
    }

    statuses.set(planIndex, status);
  });
  return statuses;
}

function inspectionInstructionText(plan) {
  const original = formatInstructionSpecificationNumbers(plan, String(plan?.location || ""));
  if (plan?.characteristicType === "Variable") return removeRedundantMeasurementInstructions(plan, original);
  if (plan?.characteristicType !== "Attribute" || physicalSampleQuantity(plan) === null) return original;
  // Remove only repeated inspection quantities; retention and preparation stay intact.
  const isSideVariable = plan?.sampleLayout === "FrontBack";
  const sideInstruction = !isSideVariable && /\b(?:\d+|one)\s+Front\s+(?:and|\+)\s+(?:\d+|one)\s+Back\b/i.test(original)
    ? " Take equal numbers from Front and Back." : "";
  const cleaned = original
    .replace(/\b(?:Startup|Setup|In Process|Coil Change)(?:\s*(?:\/|and)\s*(?:Startup|Setup|In Process|Coil Change))*\s*:\s*(?:inspect\s+|full inspection on\s+)?\d+\s+(?:Front\b[^.;]*|(?:consecutive\s+)?(?:physical\s+)?pieces?\b[^.;]*)[.;]?/gi, "")
    .replace(/\bInspect\s+\d+\s+Lower\s+and\s+\d+\s+Upper\s+pieces?\s+at\s+Startup\s*\/\s*Coil Change\.?/gi, "")
    .replace(/\bInspect\s+\d+\s+Front\s+and\s+\d+\s+Back\s+(?:physical\s+)?pieces?(?:\s+for ID stamp orientation)?\s*[.;]?/gi, "")
    .replace(/\bUse\s+\d+\s+additional\s+(?:physical\s+)?pieces?\s+per\s+[\d,]+\.?/gi, "Use additional pieces for the destructive checks.")
    .replace(/\bInspect\s+\d+\s+(?:physical\s+)?pieces?\s+per\s+[\d,]+(?:\s*\(\d+\s+at\s+Setup\s*\/\s*Startup\))?\s*[.;]?/gi, "")
    .replace(/\bInspect\s+\d+\s+(?:physical\s+)?pieces?\s+at\s+Startup\s*\/\s*Coil Change\s*[.;]?/gi, "")
    .replace(/\binspect\s+\d+\s+pieces?\s+from each side\s+at\s+Startup\s*\/\s*Coil Change\s*[.;]?/gi, "")
    .replace(/\bInspect\s+\d+\s+pieces?\s+per side\s+for\b/gi, "Check for")
    .replace(/\bInspect\s+\d+\s+pieces?\s+per side\s*[.;]?/gi, "")
    .replace(/\bInspect\s+\d+\s+(?:physical\s+)?pieces?\s*[.;]/gi, "")
    .replace(/\bInspect\s+\d+\s+needles,\s*one per spindle\s*[.;]?/gi, "Take one needle from each spindle.")
    .replace(/\b(?:Record one|One)\s+(?:lot disposition|lot Accept\s*\/\s*Reject|Accept\s*\/\s*Reject\s+(?:for the lot|per configured attribute))\s*\.?/gi, "")
    .replace(/;\s*(?=[.;]|$)/g, "")
    .replace(/\s+([.;])/g, "$1")
    .replace(/([.;])\s*[.;]/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/(^|[.;]\s+)retain\b/g, "$1Retain")
    .trim();
  return `${cleaned}${sideInstruction}`.trim();
}

function removeRedundantMeasurementInstructions(plan, instruction) {
  const number = "[+-]?(?:\\d*\\.\\d+|\\d+)";
  const units = '(?:\\s*(?:degrees?|deg|inches?|inch|in(?!\\s+Process\\b)|lbs?|lbf|amps?|amp)\\b|\\s*")?';
  const equal = (text, value) => value !== null && value !== undefined && text !== "" &&
    Math.abs(Number(text) - Number(value)) < 1e-12;
  let text = instruction;
  // Only remove limits that match the numeric bounds already displayed on this card.
  text = text.replace(new RegExp(`(?<![\\w#])(${number})\\s*(?:-|to)\\s*(${number})${units}`, "gi"),
    (match, low, high) => equal(low, plan.lsl) && equal(high, plan.usl) ? "" : match);
  text = text.replace(new RegExp(`(?<![\\w#])(${number})${units}\\s*(?:\\+/-|±)\\s*(${number})${units}`, "gi"),
    (match, center, tolerance) => equal(String(Number(center) - Number(tolerance)), plan.lsl) &&
      equal(String(Number(center) + Number(tolerance)), plan.usl) ? "" : match);
  text = text.replace(new RegExp(`(?<![\\w#])(${number})${units}\\s*(max(?:imum)?|min(?:imum)?)(?!\\w)\\.?`, "gi"),
    (match, value, bound) => equal(value, /^max/i.test(bound) ? plan.usl : plan.lsl) ? "" : match);
  const firstLabel = measurementSampleLabel(plan, 0);
  if (firstLabel.startsWith("Front -")) {
    text = text.replace(/\b(?:Setup|Startup|In Process)(?:\s*\/\s*(?:Setup|Startup|In Process))*\s*:\s*\d+\s+(?:Front\b[^.;]*|pieces?\b[^.;]*)[.;]?/gi, "")
      .replace(/\breadings?\s+\d+\s*-\s*\d+\s+Front\s*,\s*\d+\s*-\s*\d+\s+Back\s*\.?/gi, "");
    if (firstLabel.includes("Place")) text = text.replace(/\bMeasure\s+2\s+places\s+per\s+piece\s*\.?/gi, "");
  }
  text = text.replace(/\bInspect\s+\d+\s+needles,\s*one per spindle\s*[.;]?/gi, "Take one needle from each spindle.")
    .replace(/\bInspect\s+\d+\s+(?:physical\s+)?pieces?\s+at\s+(?:Setup|Startup|In Process|Coil Change)(?:\s*\/\s*(?:Setup|Startup|In Process|Coil Change))*\s*[.;]?/gi, "")
    .replace(/\b(?:inspect\s+)?\d+\s+(?:consecutive\s+)?(?:physical\s+)?pieces?\s+per\s+[\d,]+\s*[.;]?/gi, "")
    .replace(/\bon each of\s+\d+\s+pieces?\s+per side\b/gi, "on each sampled piece")
    .replace(/\s+(;|\.(?!\d))/g, "$1").replace(/^(?:\s|;|\.(?!\d))+|[\s;]+$/g, "")
    .replace(/([.;])\s*[.;](?!\d)/g, "$1").replace(/:\s*\./g, ".")
    .replace(/[,:;\-]\s*$/g, "").replace(/\b([AB])\s+Below\b/g, "$1: Below")
    .replace(/\s+/g, " ").trim();
  if (normalizedInspectionItemName(text) === normalizedInspectionItemName(plan.characteristicName)) return "";
  return text;
}

function inspectionSampleQuantityLabel(plan) {
  if (Number.isInteger(plan?.samplesPerSection) && plan.samplesPerSection > 0 && plan.measurementsPerSample > 0) {
    const count = plan.samplesPerSection;
    const section = ["FrontBack", "LowerUpper"].includes(plan.sampleLayout) ? " per section" : "";
    const places = plan.characteristicType !== "Attribute" && plan.measurementsPerSample > 1 ? ` / ${plan.measurementsPerSample} places per piece` : "";
    return `Sample size ${count} ${count === 1 ? "piece" : "pieces"}${section}${places}`;
  }
  const places = inspectionMeasuringPlaces(plan);
  if (places.length > 1) {
    const physical = Number(plan.sampleSize) / places.length;
    const perSide = plan.sampleLayout === "FrontBack" && plan.inspectionPhase === "In Process";
    const perLocation = plan.sampleLayout === "LowerUpper";
    const quantity = perSide || perLocation ? physical / 2 : physical;
    const suffix = perSide ? " per side" : perLocation ? " per location" : plan.sampleLayout === "FrontBack" ? " total" : "";
    const kind = places[0] === "Left" ? "sides" : places[0].startsWith("Weld nub") ? "nubs" : "places";
    return `Sample size ${quantity} ${quantity === 1 ? "piece" : "pieces"}${suffix} / ${places.length} ${kind} per piece`;
  }
  if (Number.isInteger(plan?.physicalSampleSize) && plan.physicalSampleSize > 0) {
    if (plan.sampleLayout === "FrontBack" && plan.physicalSampleSize % 2 === 0) {
      const perSide = plan.inspectionPhase === "In Process" ||
        normalizedInspectionItemName(plan.characteristicName) === "visual verify id stamp orientation";
      const quantity = perSide ? plan.physicalSampleSize / 2 : plan.physicalSampleSize;
      return `Sample size ${quantity} ${quantity === 1 ? "piece" : "pieces"} ${perSide ? "per side" : "total"}`;
    }
    return `Sample size ${plan.physicalSampleSize} ${plan.physicalSampleSize === 1 ? "piece" : "pieces"}`;
  }
  if (plan?.characteristicType !== "Attribute") {
    return isCuttingEdgeNeedleBlankL3(plan) && Number(plan.sampleSize) === 6
      ? "3 samples / 2 sides" : `Sample size ${plan.sampleSize}`;
  }
  const group = String(plan?.productGroup || "").toLowerCase();
  const name = normalizedInspectionItemName(plan?.characteristicName);
  if (group.includes("drilled") && name === "overall visual on needles in box") return "Sample: box contents";
  const quantity = physicalSampleQuantity(plan);
  return quantity === null ? "Sample quantity not configured" : `Sample size ${quantity} ${quantity === 1 ? "piece" : "pieces"}`;
}

function physicalSampleQuantity(plan) {
  if (Number.isInteger(plan?.physicalSampleSize) && plan.physicalSampleSize > 0) return plan.physicalSampleSize;
  const group = String(plan?.productGroup || "").toLowerCase();
  const part = String(plan?.partNum || "");
  const name = normalizedInspectionItemName(plan?.characteristicName);
  const phase = normalizedInspectionItemName(plan?.inspectionPhase);
  const instruction = String(plan?.location || "");
  // These clauses describe physical pieces, unlike the single saved A/R result.
  const phaseClauses = [...instruction.matchAll(/((?:Startup|Setup|In Process|Coil Change)(?:\s*\/\s*(?:Startup|Setup|In Process|Coil Change))*)\s*:\s*([^.;]+)/gi)];
  const selected = phaseClauses.filter(match => match[1].split("/").some(item => normalizedInspectionItemName(item) === phase));
  const text = selected.length ? selected.map(match => match[2]).join("; ")
    : instruction.replace(/((?:Startup|Setup|In Process|Coil Change)(?:\s*\/\s*(?:Startup|Setup|In Process|Coil Change))*)\s*:\s*[^.;]+[.;]?/gi, "");
  const frontBack = text.match(/(\d+)\s+Front\s*(?:and|\+)\s*(\d+)\s+Back\b/i);
  if (frontBack) return Number(frontBack[1]) + Number(frontBack[2]);
  const lowerUpper = text.match(/(\d+)\s+Lower\s+and\s+(\d+)\s+Upper\s+piece/i);
  if (lowerUpper) return /\b(?:lower|upper)\b/.test(name) ? Number(/\blower\b/.test(name) ? lowerUpper[1] : lowerUpper[2])
    : Number(lowerUpper[1]) + Number(lowerUpper[2]);
  const count = text.match(/(?:inspect|use)\s+(\d+)\s+(?:additional\s+|consecutive\s+)?(?:physical\s+)?(?:pieces?|needles?)\b/i)
    || text.match(/^\s*(\d+)\s+(?:physical\s+)?(?:pieces?|needles?)\b/i);
  if (count) {
    const perSide = /pieces?\s+(?:from each|per)\s+side/i.test(text);
    return Number(count[1]) * (perSide && !/\b(?:lower|upper)\b/.test(name) ? 2 : 1);
  }
  // Source-sheet exceptions whose instructions do not repeat a sample quantity.
  if (part === "70306" && name === "verify id stamp b its legible") return 1;
  if (part === "70311" && ["prior heat test gap opens closes", "armature side edge to compensator edge"].includes(name)) return 3;
  if (["70122", "70123"].includes(part) && ["tg01 6 32 tap", "arm centered on part"].includes(name)) return 1;
  if (["70305", "70307", "70310"].includes(part) && name === "overall visual" && ["setup", "startup"].includes(phase)) return 2;
  if (["70305", "70310"].includes(part) && name === "jaw profile no clip" && phase === "coil change") return 2;
  if (group === "ethicon taperpoint - needles" && name.startsWith("transition taper profile spindle")) return 1;
  if (group === "ethicon cutting edge - needles" && name === "tail correct orientation") return 3;
  if (part === "78011" && ["overall visual", "flatness", "pull test", "hook opening g203", "strap opening g204"].includes(name)) return 1;
  return null;
}

function inspectionEntryCount(plan) {
  if (plan?.characteristicType === "Attribute" && ["FrontBack", "LowerUpper"].includes(plan?.sampleLayout)) return 2;
  return plan?.characteristicType === "Attribute" || isBoxNumberInspectionPlan(plan) ? 1 : Math.max(Number(plan?.sampleSize || 1), 1);
}

function machineCounterDueMessage(set) {
  if (!selectedSetNeedsMachineCounter(set)) {
    return "No inspection items are required for this selection.";
  }

  const duePlans = (set?.plans || []).filter(planUsesMachineCounterFrequency);
  const dueThreshold = nextMachineCounterDue(duePlans);
  const dueText = dueThreshold ? ` First due item starts at ${formatInteger(dueThreshold)}.` : "";

  if (!machineCounterComplete()) {
    return `No inspection items are configured for this selection.${dueText}`;
  }

  return `No inspection items are configured for this selection at Machine Counter ${formatInteger(Number(machineCounterValue()))}.${dueText}`;
}

function nextMachineCounterDue(plans) {
  if (!plans?.length) return null;
  const candidates = plans
    .map(nextMachineCounterDueForPlan)
    .filter((value) => Number.isFinite(value) && value > 0);
  return candidates.length ? Math.min(...candidates) : null;
}

function nextMachineCounterDueForPlan(plan) {
  if (isBoxNumberInspectionPlan(plan)) return null;
  if (!planUsesMachineCounterFrequency(plan)) {
    return null;
  }

  const index = state.selectedPlans.findIndex(candidate => candidate === plan ||
    (plan.characteristicName && candidate.characteristicName === plan.characteristicName &&
      candidate.partNum === plan.partNum && candidate.processCode === plan.processCode &&
      candidate.operationSeq === plan.operationSeq && candidate.inspectionPhase === plan.inspectionPhase));
  const due = state.contexts[index]?.nextMachineCounterDue;
  return isFiniteValue(due) ? Number(due) : null;
}

function formatInteger(value) {
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 0 });
}

function inspectionItemStatus(plan, context, isAttribute, isRecordOnly, currentEntryStatus = null) {
  if (context?.activeLock && !isSuppressedLock(context.activeLock)) {
    return {
      className: "inspection-status-bad",
      shortLabel: "Lock",
      label: `Locked: ${context.activeLock.detail || context.activeLock.characteristicName || "inspection item"}`
    };
  }

  if (currentEntryStatus?.hasValue) {
    if (currentEntryStatus.hasBadValue) {
      return {
        className: "inspection-status-bad",
        shortLabel: isAttribute ? "Reject" : "Spec",
        label: isAttribute ? "Current entry is rejected" : "Current entry is outside specification"
      };
    }

    if (currentEntryStatus.hasUnsavedValue) {
      return {
        className: "inspection-status-neutral",
        shortLabel: "Edit",
        label: "Current entry has not been saved yet"
      };
    }
  }

  if (context?.processWarning) {
    return {
      className: "inspection-status-warn",
      shortLabel: "Watch",
      label: `Process drift: ${context.processWarning.detail || ruleLabel(context.processWarning.ruleTriggered)}`
    };
  }

  if (currentEntryStatus?.hasValue) {
    return {
      className: currentEntryStatus.isRecordOnly ? "inspection-status-record" : "inspection-status-good",
      shortLabel: currentEntryStatus.isRecordOnly ? "No spec" : "OK",
      label: currentEntryStatus.isRecordOnly ? "Current entry saved without spec limits" : "Current entry is within specification"
    };
  }

  const points = context?.recentMeasurements || [];
  if (!points.length) {
    return {
      className: isRecordOnly ? "inspection-status-record" : "inspection-status-neutral",
      shortLabel: isRecordOnly ? "No spec" : "New",
      label: isRecordOnly ? "Required entry without spec limits" : "No measurements recorded yet"
    };
  }

  if (isAttribute) {
    return { className: "inspection-status-good", shortLabel: "OK", label: "Recent attribute entries accepted" };
  }

  if (isRecordOnly) {
    return { className: "inspection-status-record", shortLabel: "No spec", label: "Required entry without spec limits" };
  }

  const values = points.map((point) => Number(point.value)).filter(Number.isFinite);
  if (!values.length) {
    return { className: "inspection-status-neutral", shortLabel: "New", label: "No numeric measurements recorded yet" };
  }

  const lcl = firstFiniteValue(context?.lowerControlLimit);
  const ucl = firstFiniteValue(context?.upperControlLimit);
  const effectiveRule = plan.alertRuleSet === "GlobalDefault" ? state.snapshot?.settings?.globalAlertRuleSet : plan.alertRuleSet;
  if (effectiveRule === "Custom") {
    return { className: "inspection-status-good", shortLabel: "OK", label: "No active Watch condition" };
  }
  const outOfControl = values.some((value) =>
    (lcl !== null && value < lcl) ||
    (ucl !== null && value > ucl));
  if (outOfControl || points.some((point) => point.hasRuleViolation)) {
    return { className: "inspection-status-warn", shortLabel: "Watch", label: "Recent value needs process review" };
  }

  return { className: "inspection-status-good", shortLabel: "OK", label: "Recent values are within current limits" };
}

function firstFiniteValue(...values) {
  const value = values.find((item) => isFiniteValue(item));
  return value === undefined ? null : Number(value);
}

function measurementEntryStarter(plan, context = null) {
  if (isBoxNumberInspectionPlan(plan)) return "";
  if (suppressesDeviceMeasurementStarter(plan)) return "";
  const limits = [
    plan?.lslText ?? context?.lowerSpecLimit ?? plan?.lsl,
    plan?.uslText ?? context?.upperSpecLimit ?? plan?.usl
  ].filter(value => value !== null && value !== undefined && String(value).trim() !== "");
  if (!limits.length) return "";
  const prefixes = limits.map(value => {
    const text = String(value).trim();
    if (!Number.isFinite(Number(text))) return 0;
    return /^0?\.00/.test(text) ? 2 : /^0?\.0/.test(text) ? 1 : 0;
  });
  const shared = Math.min(...prefixes);
  return shared === 2 ? ".00" : shared === 1 ? ".0" : "";
}

function suppressesDeviceMeasurementStarter(plan) {
  if (normalizedInspectionItemName(plan?.inspectionMethod).includes("indicator")) {
    return true;
  }

  const productGroup = String(plan?.productGroup || "").toLowerCase();
  if (!productGroup.includes("ethicon")) {
    return false;
  }

  const itemName = normalizedInspectionItemName(plan?.characteristicName);
  const isDrilledNeedle = productGroup.includes("drilled");
  const isNeedleBlank = productGroup.includes("needles") && !isDrilledNeedle;

  if (isCuttingEdgeIndicatorStarterPlan(plan, productGroup, itemName) ||
      isTaperpointIndicatorStarterPlan(plan, productGroup, itemName)) {
    return true;
  }

  if (isNeedleBlank) {
    return inspectionItemStartsWith(itemName, "a dim") || inspectionItemStartsWith(itemName, "t dim");
  }

  if (isDrilledNeedle) {
    return inspectionItemStartsWith(itemName, "t dim") || inspectionItemStartsWith(itemName, "hole depth") ||
      inspectionItemStartsWith(itemName, "hole dia") || inspectionItemStartsWith(itemName, "hole diameter");
  }

  return false;
}

function isCuttingEdgeIndicatorStarterPlan(plan, productGroup, itemName) {
  if (!productGroup.includes("ethicon cutting edge") ||
      !productGroup.includes("needles") ||
      productGroup.includes("drilled")) {
    return false;
  }

  const originalName = String(plan?.characteristicName || "");
  return inspectionItemStartsWith(itemName, "a dim") ||
    inspectionItemStartsWith(itemName, "t dim") ||
    inspectionItemStartsWith(itemName, "raw a") ||
    /\braw\s*\*/i.test(originalName);
}

function isTaperpointIndicatorStarterPlan(plan, productGroup, itemName) {
  if (!productGroup.includes("ethicon taperpoint") ||
      !productGroup.includes("needles") ||
      productGroup.includes("drilled")) {
    return false;
  }

  return inspectionItemStartsWith(itemName, "a dim") ||
    inspectionItemStartsWith(itemName, "t dim");
}

function requiresSingleZeroMeasurementStarter(plan) {
  const productGroup = String(plan?.productGroup || "").toLowerCase();
  if (!productGroup.includes("ethicon taperpoint") || !productGroup.includes("needles") || productGroup.includes("drilled")) {
    return false;
  }

  const itemName = normalizedInspectionItemName(plan?.characteristicName);
  return inspectionItemStartsWith(itemName, "y dim") || inspectionItemStartsWith(itemName, "l26 dim");
}

function isGagePinBlockHoleDiameterPlan(plan) {
  const productGroup = String(plan?.productGroup || "").toLowerCase();
  if (!productGroup.includes("ethicon") || !productGroup.includes("drilled")) {
    return false;
  }

  const itemName = normalizedInspectionItemName(plan?.characteristicName);
  const method = normalizedInspectionItemName(plan?.inspectionMethod);
  return (itemName === "hole diameter" || itemName === "hole dia") &&
    method.includes("gage pin block");
}

function gagePinDiameterForPlan(plan, pinNumber) {
  if (!Number.isInteger(pinNumber) || pinNumber < 1 || pinNumber > 7) {
    return "";
  }

  return plan?.gagePinDiameters?.[pinNumber - 1] || "";
}

function applyGagePinInputMapping(input) {
  const plan = state.selectedPlans[Number(input.dataset.planIndex)];
  if (!isGagePinBlockHoleDiameterPlan(plan)) {
    return false;
  }

  const match = input.value.trim().match(/^(?:pin\s*)?([1-7])$/i);
  if (!match) {
    const pin = Number(input.dataset.gagePinNumber);
    if (input.value !== gagePinDiameterForPlan(plan, pin)) input.dataset.gagePinNumber = "";
    return false;
  }

  const pinNumber = Number(match[1]);
  const diameter = gagePinDiameterForPlan(plan, pinNumber);
  if (!diameter) {
    return false;
  }

  input.value = diameter;
  input.dataset.gagePinNumber = String(pinNumber);
  input.title = `Pin ${pinNumber} recorded as ${diameter} in.`;
  return true;
}

function normalizedInspectionItemName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function inspectionItemStartsWith(itemName, prefix) {
  return itemName === prefix || itemName.startsWith(`${prefix} `);
}

function measurementEntryDecimalPlaces(plan, context = null) {
  if (isBoxNumberInspectionPlan(plan)) return 0;
  const specTexts = [plan?.lslText, plan?.uslText].filter(value => typeof value === "string" && value.trim() !== "");
  const specNumbers = [context?.lowerSpecLimit, context?.upperSpecLimit, plan?.lsl, plan?.usl]
    .filter(value => value !== null && value !== undefined && value !== "")
    .map(Number).filter(Number.isFinite);
  const inferredDecimals = Math.max(0,
    ...specTexts.map(value => (value.trim().split(".")[1] || "").length),
    ...specNumbers.map(decimalPlacesForNumber));
  return inferredDecimals;
}

function isCuttingEdgeNeedleBlankL3(plan) {
  const productGroup = String(plan?.productGroup || "").toLowerCase();
  if (!productGroup.includes("ethicon cutting edge") || !productGroup.includes("needles") || productGroup.includes("drilled")) {
    return false;
  }

  return normalizedInspectionItemName(plan?.characteristicName).includes("l3");
}

function isCalculatedRemovalPlan(plan) {
  const productGroup = String(plan?.productGroup || "").toLowerCase();
  if (!productGroup.includes("ethicon") || !productGroup.includes("needles")) {
    return false;
  }

  return normalizedInspectionItemName(plan?.characteristicName).includes("removal");
}

function isRawRemovalSourcePlan(plan) {
  const name = normalizedInspectionItemName(plan?.characteristicName);
  return /\braw\b/.test(name);
}

function isPolishedRemovalSourcePlan(plan) {
  const name = normalizedInspectionItemName(plan?.characteristicName);
  return /\bpolish(?:ed)?\b/.test(name);
}

function removalPairKey(plan) {
  return String(plan?.characteristicName || "")
    .toLowerCase()
    .replace(/\*/g, " star ")
    .replace(/\bactual\b/g, " ")
    .replace(/\bdim\b/g, " ")
    .replace(/\bref\b/g, " ")
    .replace(/\breading\b/g, " ")
    .replace(/\bfrom\b/g, " ")
    .replace(/\braw\b/g, " ")
    .replace(/\bpolish(?:ed)?\b/g, " ")
    .replace(/\bremoval\b/g, " ")
    .replace(/\bat\b/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim() || "default";
}

function inputForPlanSample(planIndex, sampleIndex) {
  return document.querySelector(`.measurement-input[data-plan-index="${planIndex}"][data-sample-index="${sampleIndex}"]`);
}

function formatCalculatedRemovalValue(value) {
  return Number(value).toFixed(4);
}

function measurementSampleLabel(plan, sampleIndex) {
  if (plan?.measurementsPerSample > 0 && ["Standard", "FrontBack", "LowerUpper"].includes(plan.sampleLayout)) {
    const count = plan.characteristicType === "Attribute" ? (plan.sampleLayout === "Standard" ? 1 : 2) : Number(plan.sampleSize);
    const sections = plan.sampleLayout === "Standard" ? 1 : 2;
    const places = plan.characteristicType === "Attribute" ? 1 : plan.measurementsPerSample;
    const perSection = count / sections;
    if (sampleIndex >= 0 && sampleIndex < count && Number.isInteger(perSection) && perSection % places === 0) {
      const labels = plan.sampleLayout === "LowerUpper" ? ["Lower", "Upper"] : ["Front", "Back"];
      const offset = sampleIndex % perSection;
      return (sections === 2 ? `${labels[Math.floor(sampleIndex / perSection)]} - ` : "") +
        `Sample ${Math.floor(offset / places)+1}${places > 1 ? ` - Place ${offset % places+1}` : ""}`;
    }
  }
  if (plan?.sampleLayout === "Standard") return `Sample ${sampleIndex+1}`;
  if (String(plan?.partNum) === "70123" && Number(plan.sampleSize) === 2 && sampleIndex >= 0 && sampleIndex < 2 &&
      ["contact centered on arm", "terminal legs bend"].includes(normalizedInspectionItemName(plan.characteristicName))) {
    return `Sample 1 - Place ${sampleIndex + 1}`;
  }
  if (String(plan?.partNum) === "61033" && Number(plan.sampleSize) === 6 && sampleIndex >= 0 && sampleIndex < 6 &&
      ["semi shears to spring top lower", "semi shears to spring top upper"].includes(normalizedInspectionItemName(plan.characteristicName))) {
    return `Sample ${Math.floor(sampleIndex / 2) + 1} - Place ${sampleIndex % 2 + 1}`;
  }
  if (["FrontBack", "LowerUpper"].includes(plan?.sampleLayout)) {
    const count = plan.characteristicType === "Attribute" ? 2 : Number(plan.sampleSize);
    const perSide = count / 2;
    const places = plan.sampleLayout === "LowerUpper" || normalizedInspectionItemName(plan.characteristicName) === "jaw height" ? 2 : 1;
    if (perSide > 0 && Number.isInteger(perSide) && sampleIndex >= 0 && sampleIndex < count) {
      const offset = sampleIndex % perSide;
      const sides = plan.sampleLayout === "LowerUpper" ? ["Lower", "Upper"] : ["Front", "Back"];
      return `${sides[sampleIndex < perSide ? 0 : 1]} - Sample ${Math.floor(offset / places) + 1}${places > 1 ? ` - Place ${offset % places + 1}` : ""}`;
    }
  }
  if (["70305", "70307", "70310"].includes(String(plan?.partNum)) && plan?.characteristicType !== "Attribute") {
    const name = normalizedInspectionItemName(plan?.characteristicName);
    const phase = plan?.inspectionPhase;
    const isInitial = phase === "Setup" || phase === "Startup";
    const isInProcess = phase === "In Process";
    const isJawHeight = name === "jaw height";
    const isShear = name === "brazed contact to jaw shear force";
    const sideChecks = ["jaw width", "jaw length", "jaw length with contact", "jaw with contact thickness",
      "side contact location", "jaw with contact angle", "bottom contact location", "contact diameter after welding",
      "jaw leg width", "jaw tab width", "jaw tab center", "jaw tab angle"];
    if ((isInitial || isInProcess) && (isJawHeight || isShear || sideChecks.includes(name))) {
      const places = isJawHeight ? 2 : 1;
      const piecesPerSide = isInitial ? 1 : isShear ? 3 : 2;
      const readingsPerSide = piecesPerSide * places;
      if (Number(plan.sampleSize) === readingsPerSide * 2 && sampleIndex >= 0 && sampleIndex < readingsPerSide * 2) {
        const side = sampleIndex < readingsPerSide ? "Front" : "Back";
        const sideIndex = sampleIndex % readingsPerSide;
        const piece = Math.floor(sideIndex / places) + 1;
        return `${side} - Sample ${piece}${places > 1 ? ` - Place ${sideIndex % places + 1}` : ""}`;
      }
    }
  }
  if (String(plan?.partNum) === "70306" &&
      String(plan?.characteristicName).toLowerCase() === "weld nub dia. (2x)" && Number(plan?.sampleSize) === 6) {
    return `Sample ${Math.floor(sampleIndex / 2) + 1} - Weld nub ${sampleIndex % 2 + 1}`;
  }
  if (isCuttingEdgeNeedleBlankL3(plan)) {
    if (Number(plan?.sampleSize) === 6) {
      return `Sample ${Math.floor(sampleIndex / 2) + 1} - ${sampleIndex % 2 === 0 ? "Left" : "Right"}`;
    }
    if (Number(plan?.sampleSize) === 2) {
      return sampleIndex === 0 ? "Left" : sampleIndex === 1 ? "Right" : `Sample ${sampleIndex + 1}`;
    }
  }

  return `Sample ${sampleIndex + 1}`;
}

function measurementEntryNumbers(plan, context = null) {
  return [
    context?.lowerSpecLimit,
    context?.upperSpecLimit,
    context?.lowerControlLimit,
    context?.upperControlLimit,
    plan?.lsl,
    plan?.usl,
    plan?.nominal,
    plan?.lcl,
    plan?.ucl
  ]
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
}

function decimalPlacesForNumber(value) {
  const text = String(value);
  if (text.includes("e-")) {
    const [coefficient, exponent] = text.split("e-");
    const coefficientDecimals = (coefficient.split(".")[1] || "").length;
    return Number(exponent) + coefficientDecimals;
  }

  const decimals = text.split(".")[1] || "";
  return decimals.replace(/0+$/, "").length;
}

function leadingDecimalZeroCount(value) {
  let remaining = Math.abs(Number(value));
  let count = 0;
  while (remaining > 0 && remaining < 0.1 && count < 4) {
    count += 1;
    remaining *= 10;
  }

  return count;
}

function draftKeyForInput(input) {
  const plan = state.selectedPlans[Number(input.dataset.planIndex)];
  if (!plan) {
    return "";
  }

  const { jobNum, resourceId } = selectedValues();
  return [
    jobNum,
    resourceId,
    plan.partNum,
    plan.processCode,
    plan.operationSeq,
    plan.inspectionPhase || $("inspectionPhase").value,
    plan.characteristicName,
    input.dataset.sampleIndex
  ].join("|").toLowerCase();
}

function restoreMeasurementDraft(input) {
  const key = draftKeyForInput(input);
  const draft = key ? state.inspectionDrafts.get(key) : null;
  input.dataset.clientRecordId = draft?.clientRecordId || newClientRecordId();
  input.dataset.submitted = draft?.submitted ? "true" : "false";
  input.dataset.lastSubmittedValue = draft?.lastSubmittedValue || "";
  input.dataset.lastSubmittedNumericValue = draft?.lastSubmittedNumericValue || "";
  input.dataset.gagePinNumber = draft?.gagePinNumber || "";
  if (!draft) {
    applyMeasurementEntryStarter(input);
    return;
  }

  input.value = draft.value || "";
  const plan = state.selectedPlans[Number(input.dataset.planIndex)];
  if (suppressesDeviceMeasurementStarter(plan) &&
      input.dataset.submitted !== "true" &&
      [".0", ".00"].includes(input.value.trim())) {
    input.value = "";
  }
  if (!inputHasValue(input) && input.dataset.submitted !== "true") {
    applyMeasurementEntryStarter(input);
  }
}

function updateMeasurementDraft(input, updates = {}) {
  const key = draftKeyForInput(input);
  if (!key) {
    return;
  }

  const existing = state.inspectionDrafts.get(key) || {};
  state.inspectionDrafts.set(key, {
    ...existing,
    clientRecordId: input.dataset.clientRecordId || existing.clientRecordId || newClientRecordId(),
    value: inputHasValue(input) ? input.value : "",
    submitted: input.dataset.submitted === "true",
    lastSubmittedValue: input.dataset.lastSubmittedValue || "",
    lastSubmittedNumericValue: input.dataset.lastSubmittedNumericValue || "",
    gagePinNumber: input.dataset.gagePinNumber || "",
    ...updates
  });
  scheduleInspectionDraftSave();
}

function clearMeasurementDraftsForCurrentInspection() {
  const keys = [...document.querySelectorAll(".measurement-input:not(:disabled)")]
    .map((input) => draftKeyForInput(input))
    .filter(Boolean);
  keys.forEach((key) => state.inspectionDrafts.delete(key));
  saveInspectionDrafts();
}

function clearVisibleMeasurementInputs() {
  document.querySelectorAll(".measurement-input:not(:disabled)").forEach((input) => {
    input.value = "";
    input.dataset.clientRecordId = newClientRecordId();
    input.dataset.submitted = "false";
    input.dataset.lastSubmittedValue = "";
    input.dataset.lastSubmittedNumericValue = "";
    input.dataset.gagePinNumber = "";
    applyMeasurementEntryStarter(input);
  });
}

function snapshotMeasurementInputs() {
  return [...document.querySelectorAll(".measurement-input:not(:disabled)")].map((input) => ({
    key: draftKeyForInput(input),
    value: inputHasValue(input) ? input.value : "",
    clientRecordId: input.dataset.clientRecordId || "",
    submitted: input.dataset.submitted === "true",
    lastSubmittedValue: input.dataset.lastSubmittedValue || "",
    lastSubmittedNumericValue: input.dataset.lastSubmittedNumericValue || "",
    gagePinNumber: input.dataset.gagePinNumber || ""
  })).filter((item) => item.key);
}

function restoreMeasurementInputSnapshot(snapshot) {
  if (!snapshot.length) {
    return;
  }

  const inputs = [...document.querySelectorAll(".measurement-input:not(:disabled)")];
  snapshot.forEach((item) => {
    state.inspectionDrafts.set(item.key, {
      clientRecordId: item.clientRecordId || newClientRecordId(),
      value: item.value,
      submitted: item.submitted,
      lastSubmittedValue: item.lastSubmittedValue,
      lastSubmittedNumericValue: item.lastSubmittedNumericValue,
      gagePinNumber: item.gagePinNumber || ""
    });

    const input = inputs.find((candidate) => draftKeyForInput(candidate) === item.key);
    if (!input) {
      return;
    }

    input.value = item.value;
    input.dataset.clientRecordId = item.clientRecordId || input.dataset.clientRecordId || newClientRecordId();
    input.dataset.submitted = item.submitted ? "true" : "false";
    input.dataset.lastSubmittedValue = item.lastSubmittedValue;
    input.dataset.lastSubmittedNumericValue = item.lastSubmittedNumericValue;
    input.dataset.gagePinNumber = item.gagePinNumber || "";
    if (!inputHasValue(input) && input.dataset.submitted !== "true") {
      applyMeasurementEntryStarter(input);
    }
  });
  saveInspectionDrafts();
}

async function updateCalculatedRemovalInputs(options = {}) {
  const groups = new Map();
  state.selectedPlans.forEach((plan, planIndex) => {
    if (plan.characteristicType === "Attribute") {
      return;
    }

    const key = removalPairKey(plan);
    const group = groups.get(key) || { raw: null, polished: null, removals: [] };
    if (isCalculatedRemovalPlan(plan)) {
      group.removals.push({ plan, planIndex });
    } else if (isRawRemovalSourcePlan(plan)) {
      group.raw = { plan, planIndex };
    } else if (isPolishedRemovalSourcePlan(plan)) {
      group.polished = { plan, planIndex };
    }
    groups.set(key, group);
  });

  document.querySelectorAll(".measurement-input[data-calculated-removal='true']").forEach((input) => {
    input.readOnly = false;
    input.dataset.calculatedRemoval = "false";
    input.title = "";
  });

  for (const group of groups.values()) {
    if (!group.raw || !group.polished || !group.removals.length) {
      continue;
    }

    for (const removal of group.removals) {
      const removalCount = inspectionEntryCount(removal.plan);
      const rawCount = inspectionEntryCount(group.raw.plan);
      const polishedCount = inspectionEntryCount(group.polished.plan);
      for (let sampleIndex = 0; sampleIndex < removalCount; sampleIndex += 1) {
        const rawInput = inputForPlanSample(group.raw.planIndex, Math.min(sampleIndex, rawCount - 1));
        const polishedInput = inputForPlanSample(group.polished.planIndex, Math.min(sampleIndex, polishedCount - 1));
        const removalInput = inputForPlanSample(removal.planIndex, sampleIndex);
        if (!rawInput || !polishedInput || !removalInput || removalInput.disabled) {
          continue;
        }

        removalInput.readOnly = true;
        removalInput.dataset.calculatedRemoval = "true";
        removalInput.title = "Calculated from Raw minus Polished.";
        if (!inputHasValue(rawInput) || !inputHasValue(polishedInput)) {
          continue;
        }

        const rawValue = Number(rawInput.value);
        const polishedValue = Number(polishedInput.value);
        if (!Number.isFinite(rawValue) || !Number.isFinite(polishedValue)) {
          continue;
        }

        const calculatedValue = formatCalculatedRemovalValue(rawValue - polishedValue);
        if (removalInput.value !== calculatedValue) {
          removalInput.value = calculatedValue;
          removalInput.dataset.submitted = removalInput.dataset.lastSubmittedValue === calculatedValue ? "true" : "false";
          updateMeasurementDraft(removalInput);
          updateCurrentPlanStatus(removalInput);
        }

        if (options.submit === true &&
            inputHasValue(removalInput) &&
            !(removalInput.dataset.submitted === "true" && removalInput.value === removalInput.dataset.lastSubmittedValue)) {
          const result = await submitMeasurementInput(removalInput, { reloadOnSuccess: false, calculated: true });
          if (result === "locked" || result === "warning") {
            return result;
          }
        }
      }
    }
  }

  updateInspectionSubmitState();
  return "submitted";
}

function sectionHeading(text) {
  const heading = document.createElement("h3");
  heading.className = "inspection-section-heading";
  heading.textContent = text;
  return heading;
}

function renderMeanSummary() {
  const summary = $("meanSummary");
  summary.innerHTML = "";
  if (!state.selectedPlans.length) {
    summary.className = "mean-summary empty";
    return;
  }

  summary.className = "mean-summary capability-table";
  summary.innerHTML = `
    <div class="capability-row capability-header">
      <span>Variable</span>
      <span>Min</span>
      <span>Max</span>
      <span>Mean</span>
      <span>Overall Std Dev</span>
      <span>Cp</span>
      <span>Cpk</span>
      <span>Pp</span>
      <span>Ppk</span>
    </div>`;
  state.selectedPlans.forEach((plan, index) => {
    const points = state.contexts[index]?.recentMeasurements || [];
    const item = document.createElement("div");
    item.className = "capability-row";
    if (plan.characteristicType === "Attribute") {
      const accepted = points.filter((point) => Number(point.value) === 1).length;
      item.innerHTML = `
        <span>${plan.characteristicName}</span>
        <span class="muted-cell">-</span>
        <span class="muted-cell">-</span>
        <span>${accepted}/${points.length || 0}</span>
        <span class="muted-cell">Accept/Reject</span>
        <span class="muted-cell">-</span>
        <span class="muted-cell">-</span>
        <span class="muted-cell">-</span>`;
      summary.appendChild(item);
      return;
    }
    const capability = state.contexts[index]?.capability || {};
    const isRecordOnly = !hasSpecLimits(plan, state.contexts[index]);
    item.innerHTML = `
      <span>${escapeHtml(plan.characteristicName)}<small class="capability-basis">N ${capability.count || 0} / ${capability.subgroupCount || 0} groups</small></span>
      <span>${formatMeasurementNumber(capability.min, plan)}</span>
      <span>${formatMeasurementNumber(capability.max, plan)}</span>
      <span>${formatStatisticNumber(capability.mean, plan)}</span>
      <span>${formatStatisticNumber(capability.stdDev, plan)}</span>
      ${isRecordOnly ? `
      <span class="record-only-cell">No spec limits</span>` : `
      <span>${capabilityBadge(capability.cp, capability.calculationMethod)}</span>
      <span>${capabilityBadge(capability.cpk, capability.calculationMethod)}</span>
      <span>${capabilityBadge(capability.pp, "Overall sample standard deviation")}</span>
      <span>${capabilityBadge(capability.ppk, "Overall sample standard deviation")}</span>`}`;
    summary.appendChild(item);
  });
}

function hasSpecLimits(plan, context) {
  return isFiniteValue(context?.lowerSpecLimit) ||
    isFiniteValue(context?.upperSpecLimit) ||
    isFiniteValue(plan?.lsl) ||
    isFiniteValue(plan?.usl);
}

function isFiniteValue(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
}

function capabilityBadge(value, method = "") {
  return `<span class="capability-chip capability-neutral" title="${escapeHtml(`${method ? method + '. ' : ''}Calculated estimate only; no capability acceptance requirement assigned. Stability and distribution suitability are not automatically established.`)}">${formatCapabilityNumber(value)}</span>`;
}

function formatCapabilityNumber(value) {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) {
    return "-";
  }

  const numericValue = Number(value);
  if (numericValue > 10) {
    return ">10.00";
  }

  if (numericValue < -10) {
    return "<-10.00";
  }

  return numericValue.toFixed(2);
}

function formatStatisticNumber(value, plan = null) {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) {
    return "-";
  }

  const numericValue = Number(value);
  if (requiresFixedFourDecimalDisplay(plan)) {
    return numericValue.toFixed(4);
  }

  const rounded = numericValue.toFixed(5).replace(/\.?0+$/, "");
  if (rounded === "0" && numericValue !== 0) {
    return numericValue > 0 ? "<0.00001" : ">-0.00001";
  }

  return rounded;
}

function standardDeviation(values) {
  if (values.length < 2) return null;
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const variance = values.reduce((total, value) => total + ((value - mean) ** 2), 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function formatFrequency(plan) {
  if (isBoxNumberInspectionPlan(plan)) {
    const others = state.selectedPlans.filter(other => !isBoxNumberInspectionPlan(other) && other.isActiveForSelectedPhase !== false &&
      other.partNum === plan.partNum && other.processCode === plan.processCode && other.operationSeq === plan.operationSeq &&
      other.inspectionPhase === plan.inspectionPhase);
    const quantities = others.filter(other => other.frequencyType === "Quantity" && other.frequencyUnit === "Pieces" && Number(other.frequencyValue) > 0);
    const source = quantities.sort((a,b) => Number(a.frequencyValue) - Number(b.frequencyValue))[0]
      || others.find(other => other.frequencyType === "Event");
    return source ? formatFrequency(source) : "Each inspection";
  }
  const unit = {
    Minutes: "minutes",
    Hours: "hours",
    Pieces: "parts",
    StartOfJob: "start of job",
    MaterialChange: "material change",
    ToolChange: "tool change",
    Restart: "restart",
    Shift: "shift"
  }[plan.frequencyUnit] || plan.frequencyUnit;

  if (plan.frequencyType === "Quantity") {
    if (plan.firstDueValue && Number(plan.firstDueValue) !== Number(plan.frequencyValue)) {
      return `First due at ${plan.firstDueValue} ${unit}, then every ${plan.frequencyValue} ${unit}`;
    }
    return `Every ${plan.frequencyValue} ${unit}`;
  }

  if (plan.frequencyType === "Time") {
    return `Every ${plan.frequencyValue} ${unit}`;
  }

  return `At ${unit}`;
}

function dueStatusBadge(plan, planIndex) {
  const status = dueStatusForPlan(plan);
  return `<span class="due-status-badge ${status.className}" data-plan-index="${planIndex}" title="${escapeHtml(status.title)}">${escapeHtml(status.label)}</span>`;
}

function refreshDueStatusBadges() {
  document.querySelectorAll(".due-status-badge[data-plan-index]").forEach((badge) => {
    const plan = state.selectedPlans[Number(badge.dataset.planIndex)];
    if (!plan) {
      return;
    }

    const status = dueStatusForPlan(plan);
    badge.classList.remove("due-status-neutral", "due-status-due", "due-status-overdue");
    badge.classList.add(status.className);
    badge.title = status.title;
    badge.textContent = status.label;
  });
}

function dueStatusForPlan(plan) {
  if (isBoxNumberInspectionPlan(plan)) {
    return planIsDueAtCurrentMachineCounter(plan)
      ? { className: "due-status-due", label: "Due now", title: "Record the box number with this inspection." }
      : { className: "due-status-neutral", label: "With inspection", title: "Record the box number when an inspection is due." };
  }
  if (machineCounterBelowJobMinimum()) {
    return { className: "due-status-neutral", label: "Check counter", title: `Machine Counter must be at least ${formatInteger(minimumJobMachineCounter())}.` };
  }
  if (planRequiresReinspection(plan)) {
    return { className: "due-status-due", label: "Repeat now", title: "Repeat the failed inspection without waiting for another machine count." };
  }
  if (plan.frequencyType === "Quantity" && planUsesMachineCounterFrequency(plan)) {
    const unit = plan.frequencyUnit === "Pieces" ? "parts" : String(plan.frequencyUnit || "parts").toLowerCase();
    const every = Math.max(Number(plan.frequencyValue || 0), 1);
    const nextDue = nextMachineCounterDueForPlan(plan);
    if (!machineCounterComplete()) {
      return {
        className: "due-status-neutral",
        label: "Enter counter",
        title: `Enter Machine Counter to compare against next due at ${formatInteger(nextDue)} ${unit}.`
      };
    }

    const counter = Number(machineCounterValue());
    if (!planIsDueAtCurrentMachineCounter(plan)) {
      return {
        className: "due-status-neutral",
        label: "Not due yet",
        title: `Machine Counter ${formatInteger(counter)} is before next due at ${formatInteger(nextDue)} ${unit}.`
      };
    }

    return {
      className: "due-status-due",
      label: "Due now",
      title: `Machine Counter ${formatInteger(counter)} is at or beyond next due at ${formatInteger(nextDue)} ${unit}. Frequency is every ${formatInteger(every)} ${unit}.`
    };
  }

  if (plan.frequencyType === "Time") {
    return {
      className: "due-status-neutral",
      label: "Timed",
      title: formatFrequency(plan)
    };
  }

  return {
    className: "due-status-due",
    label: "Event",
    title: formatFrequency(plan)
  };
}

async function submitMeasurement(event) {
  event.preventDefault();
  if (state.inspectionSubmitting) {
    return;
  }

  await withInspectionSubmitFeedback(async () => {
    if (!machineCounterComplete()) {
      showEntryMessage("Enter a valid Machine Counter before submitting the inspection. It cannot be below the latest saved counter for this job.", "error");
      return;
    }
    const pendingResult = await submitPendingMeasurementInputs();
    if (pendingResult === "locked" || pendingResult === "error" || pendingResult === "empty") {
      return;
    }

    if (!inspectionEntryComplete()) {
      showEntryMessage(missingInspectionSamplesMessage(), "error");
      updateInspectionSubmitState();
      return;
    }

    await resetCompletedInspectionEntry();
  });
}

function inputHasValue(input) {
  const value = input.value.trim();
  return value.length > 0 && value !== (input.dataset.entryStarter || "");
}

async function submitPendingMeasurementInputs() {
  const inputs = completionRequiredInputs()
    .filter((input) =>
      !input.disabled &&
      inputHasValue(input) &&
      !(input.dataset.submitted === "true" && input.value === input.dataset.lastSubmittedValue));

  for (const input of inputs) {
    const result = await submitSingleMeasurementAndAdvance(input, false);
    if (result === "locked" || result === "error" || result === "empty") {
      return result;
    }
  }

  return "submitted";
}

async function submitSingleMeasurementAndAdvance(input, moveNext, options = {}) {
  window.clearTimeout(input._autoAdvanceTimer);
  normalizeMeasurementInput(input);
  if (!inputHasValue(input)) {
    showEntryMessage(`Fill in ${sampleLabel(input)} before moving on.`, "error");
    if (options.keepFocusWhenEmpty) {
      input.focus();
    }
    return "empty";
  }

  const formatError = measurementInputFormatError(input);
  if (formatError) {
    showEntryMessage(formatError, "error");
    input.focus();
    return "error";
  }

  if (input.dataset.submitted === "true" && input.value === input.dataset.lastSubmittedValue) {
    if (moveNext) {
      focusNextMeasurementInput(input);
    }
    return "unchanged";
  }

  const planIndex = Number(input.dataset.planIndex);
  const plan = state.selectedPlans[planIndex];
  const shouldHoldFocusForLock = measurementInputWouldLock(input, plan, state.contexts[planIndex]);
  const canAdvanceBeforeSave = moveNext && !shouldHoldFocusForLock;
  if (canAdvanceBeforeSave) {
    focusNextMeasurementInput(input);
  }

  try {
    const pending = input._submitPromise;
    if (pending) {
      const pendingResult = await pending;
      if (moveNext && !canAdvanceBeforeSave && pendingResult !== "locked" && !state.activeLock) {
        focusNextMeasurementInput(input);
      }
      return pendingResult;
    }

    const submission = submitMeasurementInput(input, { reloadOnSuccess: false });
    input._submitPromise = submission;
    const result = await submission;
    if (moveNext && !canAdvanceBeforeSave && result !== "locked" && !state.activeLock) {
      focusNextMeasurementInput(input);
    }
    return result;
  } catch {
    return "error";
  } finally {
    input._submitPromise = null;
  }
}

function wireMeasurementDeviceInputs() {
  document.querySelectorAll(".measurement-input").forEach((input) => {
    input.addEventListener("focus", () => {
      input.closest("label")?.classList.add("device-input-active");
      placeCaretAfterEntryStarter(input);
    });
    input.addEventListener("input", () => {
      if (input.dataset.entryType === "Variable") {
        applyGagePinInputMapping(input);
        const limitedValue = capMeasurementDecimalPlaces(input.value);
        if (limitedValue !== input.value) {
          input.value = limitedValue;
        }
      }
      if (input.value !== input.dataset.lastSubmittedValue) {
        input.dataset.submitted = "false";
      }
      updateMeasurementDraft(input);
      scheduleInspectionInputUiRefresh(input);
      scheduleAutoAdvanceMeasurement(input);
    });
    input.addEventListener("blur", async () => {
      input.closest("label")?.classList.remove("device-input-active");
      if (input.dataset.tabSubmitting === "true" || input.dataset.autoSubmitting === "true" || input.dataset.changeSubmitting === "true" || input.disabled || !inputHasValue(input) || (input.dataset.submitted === "true" && input.value === input.dataset.lastSubmittedValue)) {
        return;
      }
      if (measurementInputHasIncompletePrecision(input)) {
        return;
      }
      await submitSingleMeasurementAndAdvance(input, false);
    });
    input.addEventListener("change", async () => {
      if (input.dataset.entryType === "Attribute" && inputHasValue(input)) {
        input.dataset.changeSubmitting = "true";
        try {
          await submitSingleMeasurementAndAdvance(input, true);
        } finally {
          input.dataset.changeSubmitting = "false";
        }
      }
    });
    input.addEventListener("keydown", async (event) => {
      if (event.key !== "Enter" && event.key !== "Tab") return;
      if (event.key === "Tab" && !inputHasValue(input)) {
        showEntryMessage(`Fill in ${sampleLabel(input)} before moving on.`, "error");
        return;
      }
      event.preventDefault();
      input.dataset.tabSubmitting = "true";
      await submitSingleMeasurementAndAdvance(input, true, { keepFocusWhenEmpty: event.key === "Enter" });
      input.dataset.tabSubmitting = "false";
    });
    input.addEventListener("paste", () => {
      window.setTimeout(() => {
        normalizeMeasurementInput(input);
        updateMeasurementDraft(input);
        updateCurrentPlanStatus(input);
      }, 0);
    });
  });
}

function updateCurrentPlanStatus(input) {
  updatePlanStatus(Number(input.dataset.planIndex));
}

function updatePlanStatus(planIndex) {
  planIndex = Number(planIndex);
  const plan = state.selectedPlans[planIndex];
  if (!plan) {
    return;
  }

  const card = document.querySelector(`.variable-card[data-plan-index="${planIndex}"]`);
  if (!card || card.classList.contains("inactive-plan-card")) {
    return;
  }

  const context = state.contexts[planIndex];
  const isAttribute = plan.characteristicType === "Attribute";
  const isRecordOnly = !isAttribute && !hasSpecLimits(plan, context);
  const status = inspectionItemStatus(plan, context, isAttribute, isRecordOnly, currentEntryStatusByPlan().get(planIndex));
  card.classList.remove("inspection-status-good", "inspection-status-warn", "inspection-status-bad", "inspection-status-record", "inspection-status-neutral");
  card.classList.add(status.className);
  const rail = card.querySelector(".inspection-status-rail");
  const railText = rail?.querySelector("span");
  if (rail) {
    rail.setAttribute("aria-label", status.label);
    rail.title = status.label;
  }
  if (railText) {
    railText.textContent = status.shortLabel;
  }
  updateProcessWarningPill(card, context?.processWarning);
  updateSampleWatchStatuses(card, context);
}

function sampleWatchStatusMarkup(lanes, side = "") {
  return lanes.map(lane => {
    const location = side ? lane.lane.replace(`${side} / `, "").replace(side, "") : lane.lane;
    const status = lane.isWatch ? "WATCH" : lane.sampleCount > 0 ? "OK" : "NEW";
    return `<span class="sample-watch-state ${lane.isWatch ? "is-watch" : lane.sampleCount > 0 ? "is-okay" : ""}" title="${escapeHtml(lane.detail || status)}">${escapeHtml(location ? `${location}: ` : "")}${status}${lane.isWatch && lane.recoverySamples > 0 ? ` - Recovery ${lane.recoverySamples}/${lane.recoveryRequired || 2}` : ""}</span>`;
  }).join("");
}

function updateSampleWatchStatuses(card, context) {
  card.querySelectorAll(".sample-watch-statuses").forEach(node => node.remove());
  const groups = [...card.querySelectorAll(".sample-side-group")];
  groups.forEach(group => group.classList.remove("sample-side-watch", "sample-side-okay"));
  if (!Array.isArray(context?.sampleWatches)) return;
  const add = (host, lanes, side) => {
    if (!lanes.length) return;
    const status = document.createElement("div");
    status.className = "sample-watch-statuses";
    status.setAttribute("aria-live", "polite");
    status.innerHTML = sampleWatchStatusMarkup(lanes, side);
    if (side) {
      host.classList.toggle("sample-side-watch", lanes.some(lane => lane.isWatch));
      host.classList.toggle("sample-side-okay", lanes.every(lane => !lane.isWatch && lane.sampleCount > 0));
      host.querySelector("legend").insertAdjacentElement("afterend", status);
    } else host.querySelector(".sample-inputs")?.insertAdjacentElement("beforebegin", status);
  };
  if (groups.length) groups.forEach(group => add(group,
    context.sampleWatches.filter(lane => lane.lane === group.dataset.sampleSide || lane.lane.startsWith(`${group.dataset.sampleSide} / `)), group.dataset.sampleSide));
  else add(card, context.sampleWatches, "");
}

function updateProcessWarningPill(card, warning) {
  let pill = card.querySelector(".process-warning-pill");
  if (!warning) {
    pill?.remove();
    return;
  }

  if (!pill) {
    pill = document.createElement("div");
    pill.className = "process-warning-pill";
    const header = card.querySelector(".variable-header");
    header?.insertAdjacentElement("afterend", pill);
  }

  pill.title = warning.detail || "";
  pill.innerHTML = `
    <strong>Watch</strong>
    <span>${escapeHtml(warning.detail || ruleLabel(warning.ruleTriggered))}</span>`;
}

async function submitMeasurementInput(input, options = {}) {
  if (input.disabled || input.dataset.submitting === "true") return;
  if (!inputHasValue(input)) return;
  const formatError = measurementInputFormatError(input);
  if (formatError) {
    showEntryMessage(formatError, "error");
    throw new Error(formatError);
  }
  await waitForPendingLockClear();
  const { jobNum, resourceId } = selectedValues();
  const plan = state.selectedPlans[Number(input.dataset.planIndex)];
  const phaseGate = await requiredPhaseGate(jobNum, resourceId, selectedInspectionSet());
  if (!phaseGate.allowed) {
    showEntryMessage(phaseGate.message, "error");
    throw new Error(phaseGate.message);
  }
  if (input.dataset.entryType === "Variable") {
    input.value = capMeasurementDecimalPlaces(input.value);
    updateMeasurementDraft(input);
  }

  const value = Number(input.value);
  if (!Number.isFinite(value)) {
    showEntryMessage(`${sampleLabel(input)} must be numeric.`, "error");
    throw new Error(`${sampleLabel(input)} must be numeric.`);
  }

  input.dataset.submitting = "true";
  try {
    const planIndex = Number(input.dataset.planIndex);
    const needsImmediateLockCheck = measurementInputWouldLock(input, plan, state.contexts[planIndex]);
    await api("/inspections/measurements", {
      method: "POST",
      body: JSON.stringify({
        jobNum,
        partNum: plan.partNum,
        processCode: plan.processCode,
        operationSeq: plan.operationSeq,
        resourceId,
        characteristicName: plan.characteristicName,
        inspectionPhase: plan.inspectionPhase || $("inspectionPhase").value,
        sampleIndex: Number(input.dataset.sampleIndex),
        gagePinNumber: input.dataset.gagePinNumber ? Number(input.dataset.gagePinNumber) : null,
        value,
        timestamp: new Date().toISOString(),
        operatorUserId: state.user.userName,
        deviceId: "browser-dev",
        clientRecordId: input.dataset.clientRecordId || newClientRecordId(),
        submittedAt: new Date().toISOString()
      })
    });
    markAcceptedMeasurementInput(input, value);
    const pinText = input.dataset.gagePinNumber ? ` Pin ${input.dataset.gagePinNumber} recorded as ${input.value} in.` : "";
    showEntryMessage(options.calculated === true ? `${sampleLabel(input)} calculated and saved.` : `${sampleLabel(input)} saved.${pinText}`, "ok");
    updateCurrentPlanStatus(input);
    if (input.dataset.calculatedRemoval !== "true") {
      const calculatedResult = await updateCalculatedRemovalInputs({ submit: true });
      if (calculatedResult === "locked" || calculatedResult === "warning") {
        return calculatedResult;
      }
    }
    if (inspectionEntryComplete()) {
      updateInspectionSubmitState();
      showEntryMessage("Inspection entries saved. Review them, then click Submit Inspection.", "ok");
    }
    updateInspectionSubmitState();
    const refresh = refreshPlanContextAfterMeasurement(jobNum, resourceId, plan, planIndex, input);
    if (needsImmediateLockCheck) {
      const refreshResult = await refresh;
      if (refreshResult === "locked" || refreshResult === "warning") {
        return refreshResult;
      }
    } else {
      refresh.catch(() => {});
    }
    if (options.reloadOnSuccess === true) {
      await loadContext();
    }
    return inspectionEntryComplete() ? "complete" : "submitted";
  } catch (error) {
    if (/active lock|is locked/i.test(error.message || "")) {
      const latestContext = await loadVariableContext(jobNum, resourceId, plan).catch(() => null);
      if (latestContext?.activeLock) {
        state.suppressedClearedLockIds.delete(latestContext.activeLock.alertId);
        state.contexts[Number(input.dataset.planIndex)] = latestContext;
        state.activeLock = latestContext.activeLock;
        restoreLockPanelDisplay();
        renderLock(state.activeLock);
      }
    }
    showEntryMessage("Measurement rejected. " + readableError(error), "error");
    throw error;
  } finally {
    input.dataset.submitting = "false";
  }
}

function measurementInputWouldLock(input, plan, context) {
  if (isGagePinBlockHoleDiameterPlan(plan) && input.dataset.gagePinNumber === "7") return true;
  const value = Number(input.value);
  if (!Number.isFinite(value)) {
    return false;
  }

  if (input.dataset.entryType === "Attribute") {
    return value === 0;
  }

  const lowerSpecLimit = firstFiniteValue(context?.lowerSpecLimit, plan?.lsl);
  const upperSpecLimit = firstFiniteValue(context?.upperSpecLimit, plan?.usl);
  return (lowerSpecLimit !== null && value < lowerSpecLimit) ||
    (upperSpecLimit !== null && value > upperSpecLimit);
}

async function refreshPlanContextAfterMeasurement(jobNum, resourceId, plan, planIndex, input) {
  const latestContext = await loadVariableContext(jobNum, resourceId, plan);
  state.contexts[planIndex] = latestContext;
  renderMeanSummary();
  updatePlanStatus(planIndex);
  updateInspectionSubmitState();

  if (latestContext?.activeLock && !isSuppressedLock(latestContext.activeLock)) {
    await loadJobNotes(jobNum);
    state.activeLock = latestContext.activeLock;
    renderLock(state.activeLock);
    showEntryMessage(`${sampleLabel(input)} saved. Lock detected.`, "error");
    return "locked";
  }

  if (latestContext?.processWarning) {
    loadJobNotes(jobNum).catch(() => {});
    showEntryMessage(`${sampleLabel(input)} saved. Process drift warning: ${ruleLabel(latestContext.processWarning.ruleTriggered)}.`, "warn");
    return "warning";
  }

  loadJobNotes(jobNum).catch(() => {});
  return "submitted";
}

function markAcceptedMeasurementInput(input, value) {
  input.dataset.submitted = "true";
  input.dataset.lastSubmittedValue = input.value;
  input.dataset.lastSubmittedNumericValue = String(value);
  updateMeasurementDraft(input, {
    value: input.value,
    submitted: true,
    lastSubmittedValue: input.value,
    lastSubmittedNumericValue: String(value)
  });
  const label = input.closest("label");
  label?.classList.add("measurement-submitted");
  window.setTimeout(() => label?.classList.remove("measurement-submitted"), 900);
  updateInspectionSubmitState();
}

function capMeasurementDecimalPlaces(value) {
  const normalized = String(value || "").replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized.trim())) return normalized;
  const decimalIndex = normalized.indexOf(".");
  if (decimalIndex < 0) {
    return normalized;
  }

  const allowedEnd = decimalIndex + 1 + MAX_MEASUREMENT_DECIMAL_PLACES;
  return normalized.length > allowedEnd ? normalized.slice(0, allowedEnd) : normalized;
}

function scheduleAutoAdvanceMeasurement(input) {
  window.clearTimeout(input._autoAdvanceTimer);
  if (!measurementInputReadyToAutoAdvance(input)) {
    return;
  }

  input._autoAdvanceTimer = window.setTimeout(async () => {
    if (!measurementInputReadyToAutoAdvance(input)) {
      return;
    }

    input.dataset.autoSubmitting = "true";
    try {
      await submitSingleMeasurementAndAdvance(input, true);
    } finally {
      input.dataset.autoSubmitting = "false";
    }
  }, 1000);
}

function measurementInputReadyToAutoAdvance(input) {
  const plan = state.selectedPlans[Number(input.dataset.planIndex)];
  if (
    input.disabled ||
    input.dataset.entryType !== "Variable" ||
    isBoxNumberInspectionPlan(plan) ||
    input.dataset.submitting === "true" ||
    input.dataset.submitted === "true" && input.value === input.dataset.lastSubmittedValue ||
    !inputHasValue(input)
  ) {
    return false;
  }

  const expectedDecimals = measurementInputExpectedDecimalPlaces(input);
  if (!Number.isInteger(expectedDecimals)) {
    return false;
  }

  const normalized = capMeasurementDecimalPlaces(input.value.trim());
  if (!Number.isFinite(Number(normalized))) {
    return false;
  }

  if (expectedDecimals <= 0) {
    return !measurementInputHasIncompleteWholeNumber(input) && !/[.+-]$/.test(normalized);
  }

  const decimalIndex = normalized.indexOf(".");
  if (decimalIndex < 0) {
    return false;
  }

  const actualDecimals = normalized.slice(decimalIndex + 1).length;
  return actualDecimals >= expectedDecimals;
}

function measurementInputExpectedDecimalPlaces(input) {
  const planIndex = Number(input.dataset.planIndex);
  const plan = state.selectedPlans[planIndex];
  const configuredDecimals = measurementEntryDecimalPlaces(plan, state.contexts[planIndex]);
  return configuredDecimals;
}

function measurementInputHasIncompletePrecision(input) {
  if (input.dataset.entryType !== "Variable") return false;
  const expectedDecimals = measurementInputExpectedDecimalPlaces(input);
  if (expectedDecimals <= 0) return measurementInputHasIncompleteWholeNumber(input);
  const text = input.value.trim().replace(",", ".");
  const decimalIndex = text.indexOf(".");
  return decimalIndex < 0 || text.slice(decimalIndex + 1).length < expectedDecimals;
}

function measurementInputHasIncompleteWholeNumber(input) {
  if (input.dataset.entryType !== "Variable" || Number(input.dataset.entryDecimals || 0) > 0) {
    return false;
  }
  const planIndex = Number(input.dataset.planIndex);
  const plan = state.selectedPlans[planIndex];
  const context = state.contexts[planIndex];
  const lsl = firstFiniteValue(context?.lowerSpecLimit, plan?.lsl);
  if (lsl === null || lsl < 10) {
    return false;
  }
  const minimumDigits = String(Math.trunc(lsl)).length;
  const wholeDigits = input.value.trim().replace(/^[+-]/, "").split(".")[0].length;
  return wholeDigits < minimumDigits;
}

function inspectionEntryComplete() {
  const inputs = completionRequiredInputs();
  return inputs.length > 0 && inputs.every((input) =>
    input.dataset.submitted === "true" &&
    input.value === input.dataset.lastSubmittedValue);
}

function missingInspectionSamplesMessage() {
  const missing = completionRequiredInputs()
    .filter((input) => !(input.dataset.submitted === "true" && input.value === input.dataset.lastSubmittedValue))
    .slice(0, 3)
    .map(sampleLabel);
  if (!missing.length) {
    return "Complete and save every sample before submitting the inspection.";
  }

  const suffix = completionRequiredInputs().filter((input) => !(input.dataset.submitted === "true" && input.value === input.dataset.lastSubmittedValue)).length > missing.length
    ? " and more"
    : "";
  return `Complete and save: ${missing.join(", ")}${suffix}.`;
}

function completionRequiredInputs() {
  const inputs = [...document.querySelectorAll(".measurement-input:not(:disabled)")];
  const startedPlans = new Set(inputs
    .filter((input) => inputHasValue(input) || input.dataset.submitted === "true")
    .map((input) => Number(input.dataset.planIndex)));
  return inputs.filter((input) => {
    const planIndex = Number(input.dataset.planIndex);
    const plan = state.selectedPlans[planIndex];
    return planIsRequiredForCompletion(plan) || startedPlans.has(planIndex);
  });
}

function planHasStartedEntries(planIndex) {
  return [...document.querySelectorAll(`.measurement-input[data-plan-index="${planIndex}"]`)]
    .some((input) => inputHasValue(input) || input.dataset.submitted === "true");
}

function planIsRequiredForCompletion(plan) {
  if (isBoxNumberInspectionPlan(plan)) return planIsDueAtCurrentMachineCounter(plan);
  return !planUsesMachineCounterFrequency(plan) || planIsDueAtCurrentMachineCounter(plan);
}

function applyMachineCounterDueState() {
  const belowMinimum = machineCounterBelowJobMinimum();
  const startedPlans = state.selectedPlans.map((_, index) => planHasStartedEntries(index));
  const inspectionStarted = startedPlans.some(Boolean);
  state.selectedPlans.forEach((plan, planIndex) => {
    const inputs = [...document.querySelectorAll(`.measurement-input[data-plan-index="${planIndex}"]`)];
    if (!inputs.length) {
      return;
    }

    const dueOrStarted = startedPlans[planIndex] || (!belowMinimum && planIsRequiredForCompletion(plan));
    inputs.forEach((input) => {
      // A history refresh may raise the counter minimum while someone is typing.
      // Preserve editable fields; the counter must still be corrected before submission.
      const keepEditable = belowMinimum && inspectionStarted && !input.disabled;
      input.disabled = !(dueOrStarted || keepEditable);
      input.title = input.disabled ? "Not due at this Machine Counter." : "";
    });
  });
  updateMachineCounterDueMessage();
}

function updateMachineCounterDueMessage() {
  const message = $("machineCounterDueMessage");
  if (!message) {
    return;
  }
  message.classList.remove("hidden");

  const set = selectedInspectionSet();
  const nextScheduled = nextMachineCounterDue(set?.plans || []);
  const minimumCounter = minimumJobMachineCounter();
  if (set && selectedSetNeedsMachineCounter(set) &&
      !(set.plans || []).some(planRequiresReinspection) &&
      nextScheduled !== null && nextScheduled <= minimumCounter &&
      (machineCounterValue() === "" || machineCounterBelowJobMinimum())) {
    message.textContent = `Inspection already due (scheduled at ${formatInteger(nextScheduled)}). Enter the current Machine Counter, at least ${formatInteger(minimumCounter)}.`;
    return;
  }
  if (machineCounterBelowJobMinimum() && !state.machineCounterEditing) {
    message.textContent = `Machine Counter cannot be below ${formatInteger(minimumJobMachineCounter())}, the latest saved counter for this job. Your entries are preserved. Correct the counter before submitting.`;
    return;
  }
  if (!set || !selectedSetNeedsMachineCounter(set)) {
    message.textContent = "";
    return;
  }

  const hasDueEntry = (set.plans || []).some(planIsRequiredForCompletion);
  if ((set.plans || []).some(planRequiresReinspection)) {
    message.textContent = "Repeat the failed inspection now. Enter the current Machine Counter; no additional count is required.";
    return;
  }
  if (!machineCounterComplete()) {
    const nextDue = nextMachineCounterDue(set.plans || []);
    message.textContent = nextDue
      ? `Next inspection due at Machine Counter ${formatInteger(nextDue)}. Enter the current Machine Counter.`
      : "Enter the current Machine Counter.";
    return;
  }
  if (hasDueEntry) {
    message.textContent = "Inspection entries are due at this Machine Counter.";
    return;
  }

  const nextDue = nextMachineCounterDue(set.plans || []);
  message.textContent = nextDue
    ? `No inspection due until Machine Counter ${formatInteger(nextDue)}.`
    : "No inspection due at this Machine Counter.";
}

function machineCounterValue() {
  return $("machineCounter").value.trim();
}

function machineCounterComplete() {
  const value = machineCounterValue();
  return value.length > 0 && Number.isInteger(Number(value)) && Number(value) >= 0 && !machineCounterBelowJobMinimum();
}

function perInspectionJobDataComplete() {
  return [...document.querySelectorAll(".job-tag-input[data-per-inspection='true'][required]")]
    .every((input) => input.value.trim().length > 0);
}

function normalizeMachineCounterInput() {
  const input = $("machineCounter");
  input.value = input.value.replace(/[^\d]/g, "");
}

function commitMachineCounterEntry(event) {
  state.machineCounterEditing = event?.type === "input";
  normalizeMachineCounterInput();
  saveCurrentWorkContext();
  applyMachineCounterDueState();
  refreshDueStatusBadges();
  updateInspectionSubmitState();
}

function updateInspectionSubmitState() {
  const button = $("completeInspectionButton");
  const endButton = $("endInspectionButton");
  if (!button || !endButton) {
    return;
  }

  const inputs = completionRequiredInputs();
  const hasInputs = inputs.length > 0;
  button.classList.toggle("hidden", !hasInputs);
  endButton.classList.toggle("hidden", !hasInputs);
  $("machineCounter").disabled = false;
  button.disabled = state.inspectionSubmitting || Boolean(state.activeLock);
  endButton.disabled = state.inspectionSubmitting || Boolean(state.activeLock);
}

async function withInspectionSubmitFeedback(action) {
  const button = $("completeInspectionButton");
  const originalText = button?.textContent || "Submit Inspection";
  state.inspectionSubmitting = true;
  if (button) {
    button.classList.add("is-submitting");
    button.textContent = "Submitting...";
  }
  updateInspectionSubmitState();
  try {
    await action();
  } finally {
    state.inspectionSubmitting = false;
    if (button) {
      button.classList.remove("is-submitting");
      button.textContent = originalText;
    }
    updateInspectionSubmitState();
  }
}

async function resetCompletedInspectionEntry() {
  if (state.activeLock) {
    showEntryMessage("Clear the active lock before submitting this inspection.", "error");
    return;
  }

  if (!machineCounterComplete()) {
    showEntryMessage("Enter the Machine Counter before submitting this inspection.", "error");
    $("machineCounter").focus();
    return;
  }

  if (!perInspectionJobDataComplete()) {
    showEntryMessage("Complete the required per-inspection job data before submitting this inspection.", "error");
    document.querySelector(".job-tag-input[data-per-inspection='true'][required]:invalid, .job-tag-input[data-per-inspection='true'][required]")?.focus();
    return;
  }

  try {
    await saveCompletedInspection();
  } catch (error) {
    if (isLikelyConnectionError(error)) {
      queuePendingCompletion(buildCompletionPayload());
      state.preserveInspectionEntriesUntil = 0;
      clearMeasurementDraftsForCurrentInspection();
      clearVisibleMeasurementInputs();
      clearPerInspectionJobDataInputs();
      $("machineCounter").value = "";
      saveCurrentWorkContext();
      updateInspectionSubmitState();
      showEntryMessage("Server is unavailable. Inspection saved locally for sync; continue with the next inspection.", "warn");
      return;
    }

    showEntryMessage("Inspection could not be submitted. " + readableError(error), "error");
    return;
  }

  invalidatePhaseGateHistory($("jobNum").value.trim());
  recordCompletedMachineCounterBaseline(Number(machineCounterValue()));
  state.preserveInspectionEntriesUntil = 0;
  clearMeasurementDraftsForCurrentInspection();
  clearVisibleMeasurementInputs();
  clearPerInspectionJobDataInputs();
  $("machineCounter").value = "";
  saveCurrentWorkContext();
  updateInspectionSubmitState();
  showEntryMessage("Inspection submitted. Fields cleared for the next inspection.", "ok");
  returnToInspectionBeginning();
  loadContext().catch((error) => {
    showEntryMessage("Inspection submitted, but live status could not be refreshed. " + readableError(error), "warn");
  });
}

function returnToInspectionBeginning() {
  $("machineCounter").focus({ preventScroll: true });
  $("measurementPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function failedInspectionInputs() {
  return [...document.querySelectorAll(".measurement-input")]
    .filter((input) => input.dataset.submitted === "true" || input.value.trim());
}

function buildFailedInspectionPayload(reason, details = {}) {
  const { jobNum, resourceId, set } = selectedValues();
  if (!set) {
    throw new Error("No inspection plan is loaded.");
  }

  return {
    jobNum,
    partNum: set.partNum,
    processCode: set.processCode,
    operationSeq: set.operationSeq,
    resourceId,
    inspectionPhase: set.activePhase || set.inspectionPhase || $("inspectionPhase").value,
    failedByUserId: state.user.userName,
    machineCounter: machineCounterComplete() ? Number(machineCounterValue()) : null,
    measurementClientRecordIds: failedInspectionInputs()
      .map((input) => input.dataset.clientRecordId)
      .filter(Boolean),
    activeAlertId: state.activeLock?.manualFailedInspection ? null : state.activeLock?.alertId || null,
    reason,
    causeCategory: details.causeCategory || null,
    causeText: details.causeText || null,
    solutionText: details.solutionText || null,
    signOffUserName: $("overrideUserName").value.trim(),
    signOffPassword: $("overridePassword").value,
    requiredCharacteristicNames: state.selectedPlans
      .filter((plan, index) => planIsRequiredForCompletion(plan) || planHasStartedEntries(index))
      .map(plan => plan.characteristicName)
  };
}

function lockFailureDetails() {
  const causeCategory = $("causeCategory").value;
  const causeText = $("causeText").value.trim();
  const solutionText = $("solutionText").value.trim();
  return {
    causeCategory,
    causeText,
    solutionText
  };
}

function validateFailedInspectionDetails() {
  if (machineCounterBelowJobMinimum()) {
    $("overrideMessage").textContent = `Machine Counter cannot be below ${formatInteger(minimumJobMachineCounter())}, the latest saved counter for this job.`;
    $("overrideMessage").className = "message error";
    return null;
  }
  const details = lockFailureDetails();
  if (!["Machine", "Tooling", "Material"].includes(details.causeCategory)) {
    $("overrideMessage").textContent = "User Error must be cleared for correction. Select Machine, Tooling, or Material to end a failed inspection.";
    $("overrideMessage").className = "message error";
    return null;
  }
  if (!details.causeText) {
    $("overrideMessage").textContent = "Cause details are required before ending the inspection.";
    $("overrideMessage").className = "message error";
    return null;
  }

  if (!details.solutionText) {
    $("overrideMessage").textContent = "Action taken is required before ending the inspection.";
    $("overrideMessage").className = "message error";
    return null;
  }

  if (!$("overrideUserName").value.trim() || !$("overridePassword").value) {
    $("overrideMessage").textContent = "A Line Tech or QA must enter their username and password to sign off this failure.";
    $("overrideMessage").className = "message error";
    return null;
  }

  return details;
}

async function endFailedInspection() {
  if (!state.activeLock) {
    $("overrideMessage").textContent = "No active lock is loaded.";
    $("overrideMessage").className = "message error";
    return;
  }

  const details = validateFailedInspectionDetails();
  if (!details) {
    return;
  }

  const reason = state.activeLock.manualFailedInspection ? details.causeText : details.solutionText;
  $("failInspectionButton").disabled = true;
  $("overrideMessage").textContent = "Ending failed inspection...";
  $("overrideMessage").className = "message";
  try {
    await api("/inspections/fail", {
      method: "POST",
      body: JSON.stringify(buildFailedInspectionPayload(reason, details))
    });
    $("overridePassword").value = "";
    invalidatePhaseGateHistory($("jobNum").value.trim());
    state.activeLock = null;
    state.manualFailureDialog = false;
    state.preserveInspectionEntriesUntil = 0;
    clearMeasurementDraftsForCurrentInspection();
    clearVisibleMeasurementInputs();
    clearPerInspectionJobDataInputs();
    $("machineCounter").value = "";
    saveCurrentWorkContext();
    await loadContext();
    await loadJobNotes($("jobNum").value.trim());
    updateInspectionSubmitState();
    $("overrideMessage").textContent = "Inspection marked failed. A fresh inspection is ready.";
    $("overrideMessage").className = "message ok";
    showEntryMessage("Inspection marked failed. A fresh inspection is ready.", "error");
    renderLock(null);
  } catch (error) {
    $("overrideMessage").textContent = readableError(error);
    $("overrideMessage").className = "message error";
  } finally {
    $("failInspectionButton").disabled = false;
  }
}

async function endCurrentInspectionFromPage() {
  const { jobNum, set } = selectedValues();
  if (!jobNum || !set) {
    showEntryMessage("Load an inspection before ending it.", "error");
    return;
  }

  if (state.activeLock) {
    showEntryMessage("Use the lock screen to end an inspection while a lock is active.", "error");
    return;
  }

  showManualFailedInspectionDialog();
}

function showManualFailedInspectionDialog() {
  const { set } = selectedValues();
  const phase = set?.activePhase || set?.inspectionPhase || $("inspectionPhase").value || "Inspection";
  state.activeLock = {
    manualFailedInspection: true,
    alertId: "",
    characteristicName: phase,
    ruleTriggered: "ManualFailedInspection",
    lockedAt: new Date().toISOString(),
    detail: `${phase} inspection will be marked failed. Enter the cause and action taken.`
  };
  $("causeCategory").value = "";
  $("causeText").value = "";
  $("solutionText").value = "";
  renderLock(state.activeLock);
  $("causeCategory").focus();
  $("overridePanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function saveCompletedInspection() {
  const { jobNum, resourceId, set } = selectedValues();
  if (!set) {
    throw new Error("No inspection plan is loaded.");
  }

  const phaseGate = await requiredPhaseGate(jobNum, resourceId, set);
  if (!phaseGate.allowed) {
    throw new Error(phaseGate.message);
  }

  await submitCompletionPayload(buildCompletionPayload());
}

function buildCompletionPayload() {
  const { jobNum, resourceId, set } = selectedValues();
  if (!set) {
    throw new Error("No inspection plan is loaded.");
  }

  const tags = perInspectionJobDataPayload();
  return {
    id: newClientRecordId(),
    queuedAt: new Date().toISOString(),
    jobTagsRequest: tags && {
      jobNum,
      partNum: set.partNum,
      resourceId,
      operatorUserId: state.user.userName,
      tags,
      updatedAt: new Date().toISOString()
    },
    completionRequest: {
      jobNum,
      partNum: set.partNum,
      processCode: set.processCode,
      operationSeq: set.operationSeq,
      resourceId,
      inspectionPhase: set.activePhase || set.inspectionPhase || $("inspectionPhase").value,
      machineCounter: Number(machineCounterValue()),
      measurementClientRecordIds: completionRequiredInputs()
        .map((input) => input.dataset.clientRecordId)
        .filter(Boolean)
    }
  };
}

async function submitCompletionPayload(payload) {
  if (payload.jobTagsRequest) {
    await api(`/jobs/${encodeURIComponent(payload.jobTagsRequest.jobNum)}/tags`, {
      method: "POST",
      body: JSON.stringify(payload.jobTagsRequest)
    });
  }

  await api("/inspections/complete", {
    method: "POST",
    body: JSON.stringify(payload.completionRequest)
  });
}

function perInspectionJobDataPayload() {
  const tags = {};
  document.querySelectorAll(".job-tag-input[data-per-inspection='true']").forEach((input) => {
    const value = input.value.trim();
    if (value) {
      tags[input.dataset.tagName] = value;
    }
  });

  if (!Object.keys(tags).length) {
    return null;
  }

  return tags;
}

async function savePerInspectionJobDataForCompletion(jobNum, resourceId, set) {
  const tags = perInspectionJobDataPayload();
  if (!tags) {
    return;
  }

  await api(`/jobs/${encodeURIComponent(jobNum)}/tags`, {
    method: "POST",
    body: JSON.stringify({
      jobNum,
      partNum: set.partNum,
      resourceId,
      operatorUserId: state.user.userName,
      tags,
      updatedAt: new Date().toISOString()
    })
  });
}

function clearPerInspectionJobDataInputs() {
  document.querySelectorAll(".job-tag-input[data-per-inspection='true']").forEach((input) => {
    input.value = "";
  });
}

function sampleLabel(input) {
  const plan = state.selectedPlans[Number(input.dataset.planIndex)];
  return `${plan?.characteristicName || "value"} sample ${Number(input.dataset.sampleIndex) + 1}`;
}

function normalizeMeasurementInput(input) {
  if (input.dataset.entryType !== "Variable") return;
  if (!inputHasValue(input)) return;
  if (applyGagePinInputMapping(input)) {
    updateMeasurementDraft(input);
    return;
  }
  input.value = capMeasurementDecimalPlaces(input.value.trim());
  updateMeasurementDraft(input);
}

function measurementInputFormatError(input) {
  if (input.dataset.entryType !== "Variable") return null;
  const text = input.value.trim().replace(",", ".");
  const plan = state.selectedPlans[Number(input.dataset.planIndex)];
  if (isBoxNumberInspectionPlan(plan)) {
    return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? null : `${sampleLabel(input)} must be a whole number.`;
  }
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) {
    return `${sampleLabel(input)} must contain one complete numeric measurement.`;
  }
  if (measurementInputExpectedDecimalPlaces(input) > 0 && !text.includes(".")) {
    return `${sampleLabel(input)} must include a decimal point. Enter the complete measurement.`;
  }
  return null;
}

function parseDeviceMeasurement(rawValue, plan = null) {
  const matches = [...String(rawValue).replace(",", ".").matchAll(/[-+]?(?:\d+\.\d*|\.\d+|\d+)/g)];
  if (!matches.length) {
    return null;
  }

  const token = matches[matches.length - 1][0];
  const normalized = normalizeIndicatorToken(token, plan);
  return normalized ? capMeasurementDecimalPlaces(normalized) : null;
}

function normalizeIndicatorToken(token, plan = null) {
  const cleaned = String(token || "").trim().replace(/^\+/, "");
  if (!cleaned || cleaned.includes(".")) {
    return cleaned;
  }

  if (!isFx33IndicatorDimPlan(plan)) {
    return cleaned;
  }

  const numericValue = Number(cleaned);
  if (!Number.isFinite(numericValue)) {
    return cleaned;
  }

  const reference = firstFiniteValue(
    plan?.nominal,
    plan?.lsl !== null && plan?.lsl !== undefined && plan?.usl !== null && plan?.usl !== undefined
      ? (Number(plan.lsl) + Number(plan.usl)) / 2
      : null,
    plan?.lsl,
    plan?.usl);
  const divisors = [1000, 10000, 100000];
  const best = divisors
    .map((divisor) => numericValue / divisor)
    .filter((value) => Number.isFinite(value) && value > 0 && value < 1)
    .sort((left, right) => Math.abs(left - (reference ?? 0.03)) - Math.abs(right - (reference ?? 0.03)))[0];

  return Number.isFinite(best) ? best.toFixed(4) : cleaned;
}

function isFx33IndicatorDimPlan(plan) {
  const method = normalizedInspectionItemName(plan?.inspectionMethod);
  if (!method.includes("indicator fx33")) {
    return false;
  }

  const itemName = normalizedInspectionItemName(plan?.characteristicName);
  return inspectionItemStartsWith(itemName, "a dim") || inspectionItemStartsWith(itemName, "t dim") || itemName === "t dim";
}

function setDeviceStatus(message, kind = "neutral") {
  $("deviceStatus").textContent = message;
  $("deviceStatus").className = `message ${kind}`;
}

function selectedMachineConfig(resourceId = $("resourceId").value) {
  return (state.snapshot?.resources || []).find((resource) => resource.resourceId.toLowerCase() === String(resourceId || "").toLowerCase()) || null;
}

function renderDevicePanelForMachine(resourceId) {
  const resource = selectedMachineConfig(resourceId);
  const isSerial = resource?.deviceProfile === "serial-text";
  $("devicePanel").classList.toggle("hidden", !isSerial);
  if (!isSerial) {
    setDeviceStatus("Keyboard input ready.", "neutral");
    return;
  }

  setDeviceStatus(`Gauge configured for ${resource.resourceId} at ${resource.serialBaudRate || 9600} baud.`, "neutral");
  updateDeviceControls(Boolean(state.device.serialPort));
}

function updateDeviceControls(connected) {
  $("connectSerialDeviceButton").classList.toggle("hidden", connected);
  $("disconnectSerialDeviceButton").classList.toggle("hidden", !connected);
}

async function connectSerialDevice() {
  if (!("serial" in navigator)) {
    const secureContextText = window.isSecureContext
      ? "Use desktop Chrome or Edge with Web Serial enabled."
      : "Serial gauges require a secure browser connection. Use HTTPS for the SPC-Star server URL, or test from localhost on the server.";
    setDeviceStatus(`Serial device connection is not available here. ${secureContextText}`, "error");
    return;
  }

  const resource = selectedMachineConfig();
  if (resource?.deviceProfile !== "serial-text") {
    setDeviceStatus("This machine is not configured for a serial gauge.", "error");
    return;
  }

  try {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: Number(resource.serialBaudRate) || 9600 });
    state.device.serialPort = port;
    state.device.serialReading = true;
    state.device.buffer = "";
    updateDeviceControls(true);
    setDeviceStatus("Gauge connected.", "ok");
    readSerialDevice(port);
  } catch (error) {
    setDeviceStatus(readableError(error), "error");
    await disconnectSerialDevice();
  }
}

async function readSerialDevice(port) {
  const decoder = new TextDecoder();
  while (state.device.serialReading && port.readable) {
    const reader = port.readable.getReader();
    state.device.serialReader = reader;
    try {
      while (state.device.serialReading) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          handleSerialDeviceText(decoder.decode(value, { stream: true }));
        }
      }
    } catch (error) {
      if (state.device.serialReading) {
        setDeviceStatus(readableError(error), "error");
      }
    } finally {
      reader.releaseLock();
      state.device.serialReader = null;
    }
  }
}

function handleSerialDeviceText(text) {
  state.device.buffer += text;
  const lines = state.device.buffer.split(/\r?\n/);
  state.device.buffer = lines.pop() || "";
  lines.map((line) => line.trim()).filter(Boolean).forEach(queueDeviceMeasurement);
  if (state.device.buffer.length > 80) {
    queueDeviceMeasurement(state.device.buffer);
    state.device.buffer = "";
  }
}

function queueDeviceMeasurement(rawValue) {
  state.device.pending = state.device.pending
    .catch(() => {})
    .then(() => applyDeviceMeasurement(rawValue));
}

async function applyDeviceMeasurement(rawValue) {
  const input = activeMeasurementInput() || firstOpenMeasurementInput();
  if (!input) {
    setDeviceStatus("Load an inspection and select a measurement field.", "error");
    return;
  }

  if (input.dataset.entryType !== "Variable") {
    setDeviceStatus("Serial readings can only fill measured-variable fields.", "error");
    return;
  }

  const plan = state.selectedPlans[Number(input.dataset.planIndex)];
  const parsed = parseDeviceMeasurement(rawValue, plan);
  if (parsed === null) {
    setDeviceStatus(`No numeric reading found in ${rawValue}.`, "error");
    return;
  }

  input.focus();
  input.value = parsed;
  const result = await submitSingleMeasurementAndAdvance(input, true);
  if (result === "submitted") {
    setDeviceStatus(`Gauge reading ${parsed} accepted.`, "ok");
  } else if (result === "locked") {
    setDeviceStatus(`Gauge reading ${parsed} submitted and triggered a lock.`, "error");
  }
}

function activeMeasurementInput() {
  return document.activeElement?.classList?.contains("measurement-input") &&
    !document.activeElement.disabled &&
    document.activeElement.dataset.submitted !== "true"
    ? document.activeElement
    : null;
}

function firstOpenMeasurementInput() {
  return [...document.querySelectorAll(".measurement-input")]
    .find((input) => !input.disabled && input.dataset.submitted !== "true" && input.dataset.entryType === "Variable") || null;
}

async function disconnectSerialDevice() {
  state.device.serialReading = false;
  try {
    await state.device.serialReader?.cancel();
  } catch {
  }

  try {
    await state.device.serialPort?.close();
  } catch {
  }

  state.device.serialReader = null;
  state.device.serialPort = null;
  state.device.buffer = "";
  updateDeviceControls(false);
  renderDevicePanelForMachine($("resourceId").value);
}

function focusNextMeasurementInput(currentInput) {
  const inputs = [...document.querySelectorAll(".measurement-input")];
  let index = inputs.indexOf(currentInput);
  if (index < 0) {
    const planIndex = Number(currentInput.dataset.planIndex);
    const sampleIndex = Number(currentInput.dataset.sampleIndex);
    index = inputs.findIndex((input) =>
      Number(input.dataset.planIndex) > planIndex ||
      (Number(input.dataset.planIndex) === planIndex && Number(input.dataset.sampleIndex) > sampleIndex));
    index -= 1;
  }
  const next = inputs.slice(index + 1).find((input) => !input.disabled && !input.readOnly);
  if (next) {
    next.focus();
    next.select?.();
  }
}

function showEntryMessage(message, kind) {
  $("entryMessage").textContent = message;
  $("entryMessage").className = `message ${kind}`;
}

function renderTrendChoices() {
  const select = $("trendCharacteristic");
  const previous = state.trendCharacteristic || select.value;
  fillSelect(select, state.selectedPlans, (plan) => plan.characteristicName, (plan) => plan.characteristicName);
  if (state.selectedPlans.some((plan) => plan.characteristicName === previous)) {
    select.value = previous;
  }
  state.trendCharacteristic = select.value;
  state.trendChartType = $("trendChartType").value;
}

async function loadTrend() {
  const { jobNum, resourceId, set } = selectedValues();
  if (!set || !state.trendCharacteristic) {
    drawTrend([]);
    return;
  }

  const data = await api("/charts/data", {
    method: "POST",
    body: JSON.stringify({
      chartType: "IndividualsMovingRange",
      jobNum,
      partNum: set.partNum,
      resourceId,
      characteristicName: state.trendCharacteristic,
      from: null,
      to: null,
      inspectionPhase: set.inspectionPhase || $("inspectionPhase").value,
      processCode: set.processCode,
      operationSeq: set.operationSeq
    })
  });

  drawTrend(data.points, data);
}

function drawTrend(points, data = {}) {
  const canvas = $("trendCanvas");
  resetChartPointHover(canvas);
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const padding = { left: 42, right: 18, top: 18, bottom: 34 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const values = points.map((point) => Number(point.value));
  const limitValues = [data.lowerControlLimit, data.upperControlLimit, data.lowerSpecLimit, data.upperSpecLimit]
    .filter((value) => value !== null && value !== undefined)
    .map(Number);

  if (!values.length) {
    $("trendMessage").textContent = "No trend data yet.";
    drawChartFrame(ctx, padding, plotWidth, plotHeight);
    return;
  }

  const chartType = state.trendChartType || "Individuals";
  $("trendMessage").textContent = `${points.length} point${points.length === 1 ? "" : "s"} for ${state.trendCharacteristic} / ${chartTypeLabel(chartType)}`;
  const min = Math.min(...values, ...limitValues);
  const max = Math.max(...values, ...limitValues);
  const { low, high } = chartDisplayBounds(min, max, isBoxNumberJobDataField(state.trendCharacteristic));
  const x = (index) => padding.left + (points.length === 1 ? plotWidth / 2 : (index / (points.length - 1)) * plotWidth);
  const y = (value) => padding.top + (1 - ((Number(value) - low) / (high - low))) * plotHeight;

  drawChartFrame(ctx, padding, plotWidth, plotHeight);
  if (chartType === "Histogram") {
    drawHistogram(ctx, points, padding, plotWidth, plotHeight, low, high);
  } else if (chartType === "MovingRange") {
    drawMovingRange(ctx, points, padding, plotWidth, plotHeight);
  } else {
    if (chartType === "ControlLimits") {
      drawLimitLine(ctx, y, data.upperControlLimit, "UCL", "#c76508", width, padding);
      drawLimitLine(ctx, y, data.lowerControlLimit, "LCL", "#c76508", width, padding);
      drawLimitLine(ctx, y, data.upperSpecLimit, "USL", "#b42318", width, padding, data.upperSpecLimitText);
      drawLimitLine(ctx, y, data.lowerSpecLimit, "LSL", "#b42318", width, padding, data.lowerSpecLimitText);
    }
    if (chartType === "Run") {
      drawLimitLine(ctx, y, data.mean, "Mean", "#067647", width, padding);
    }
    drawLineSeries(ctx, points, (point, index) => x(index), (point) => y(point.value));
  }

  ctx.fillStyle = "#5f6f82";
  ctx.font = "12px Segoe UI, Arial";
  ctx.fillText(formatChartNumber(low), 6, padding.top + plotHeight);
  ctx.fillText(formatChartNumber(high), 6, padding.top + 8);
}

function chartDisplayBounds(min, max, wholeNumbers = false) {
  const spread = max === min ? 1 : max - min;
  let low = min - spread * 0.1;
  let high = max + spread * 0.1;
  if (wholeNumbers) {
    low = Math.max(0, Math.floor(low));
    high = low + Math.max(4, Math.ceil((high - low) / 4) * 4);
  }
  return { low, high };
}

function formatChartNumber(value) {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) return "-";
  return String(Number(Number(value).toPrecision(12)));
}

function chartPointColor(point, normalColor = "#0f63b8") {
  const failures = ["SpecLimitViolation", "AttributeRejected"];
  if (point.isFailed || (point.ruleViolations || []).some(rule => failures.includes(rule))) return "#b42318";
  if (point.isWatch) return "#e0a000";
  return normalColor;
}

function chartPointHoverText(point) {
  const lines = [`Value: ${formatNumber(point.value)}`];
  if (point.rangeValue !== undefined) lines.push(`Moving range: ${formatChartNumber(point.rangeValue)}`);
  if (point.timestamp) lines.push(formatDateTime(point.timestamp));
  return lines.join("\n");
}

function resetChartPointHover(canvas) {
  canvas._chartHoverPoints = [];
  if (canvas._chartHoverTooltip) {
    canvas._chartHoverTooltip.hidden = true;
    return;
  }
  const tooltip = document.createElement("div");
  tooltip.className = "chart-point-tooltip";
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  canvas.parentElement.appendChild(tooltip);
  canvas._chartHoverTooltip = tooltip;
  canvas.addEventListener("pointerleave", () => { tooltip.hidden = true; });
  canvas.addEventListener("pointermove", (event) => {
    const bounds = canvas.getBoundingClientRect();
    let nearest = null;
    let distance = 12 * 12;
    for (const candidate of canvas._chartHoverPoints) {
      const x = bounds.left + candidate.x * bounds.width / canvas.width;
      const y = bounds.top + candidate.y * bounds.height / canvas.height;
      const squared = (x - event.clientX) ** 2 + (y - event.clientY) ** 2;
      if (squared <= distance) { nearest = candidate; distance = squared; }
    }
    if (!nearest) { tooltip.hidden = true; return; }
    tooltip.textContent = chartPointHoverText(nearest.point);
    tooltip.hidden = false;
    const size = tooltip.getBoundingClientRect();
    const left = Math.max(8, Math.min(event.clientX + 14, window.innerWidth - size.width - 8));
    const top = Math.max(8, Math.min(event.clientY + 14, window.innerHeight - size.height - 8));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  });
}

function drawLineSeries(ctx, points, xOf, yOf) {
  ctx.strokeStyle = "#0f63b8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach((point, index) => {
    const x = xOf(point, index);
    const y = yOf(point, index);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  points.forEach((point, index) => {
    ctx.beginPath();
    ctx.fillStyle = chartPointColor(point);
    ctx.arc(xOf(point, index), yOf(point, index), 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.canvas?._chartHoverPoints?.push({ x: xOf(point, index), y: yOf(point, index), point });
  });
}

function drawMovingRange(ctx, points, padding, plotWidth, plotHeight) {
  const rangePoints = points
    .map((point) => ({ ...point, rangeValue: Number(point.movingRange) }))
    .filter((point) => Number.isFinite(point.rangeValue));
  if (!rangePoints.length) return;
  const maxRange = Math.max(...rangePoints.map((point) => point.rangeValue), 1);
  const x = (_, index) => padding.left + (rangePoints.length === 1 ? plotWidth / 2 : (index / (rangePoints.length - 1)) * plotWidth);
  const y = (point) => padding.top + (1 - (point.rangeValue / (maxRange * 1.1))) * plotHeight;
  drawLineSeries(ctx, rangePoints, x, y);
}

function drawHistogram(ctx, points, padding, plotWidth, plotHeight, low, high) {
  const values = points.map((point) => Number(point.value));
  const binCount = Math.min(8, Math.max(4, Math.ceil(Math.sqrt(values.length))));
  const binWidth = (high - low) / binCount || 1;
  const bins = Array.from({ length: binCount }, () => 0);
  values.forEach((value) => {
    const index = Math.min(binCount - 1, Math.max(0, Math.floor((value - low) / binWidth)));
    bins[index] += 1;
  });
  const maxBin = Math.max(...bins, 1);
  const barGap = 5;
  const barWidth = plotWidth / binCount - barGap;
  bins.forEach((count, index) => {
    const height = (count / maxBin) * plotHeight;
    const x = padding.left + index * (plotWidth / binCount) + barGap / 2;
    const y = padding.top + plotHeight - height;
    ctx.fillStyle = "#0f63b8";
    ctx.fillRect(x, y, Math.max(4, barWidth), height);
  });
}

function chartTypeLabel(value) {
  return {
    Individuals: "Individuals",
    MovingRange: "Moving range",
    Run: "Run chart",
    Histogram: "Histogram",
    ControlLimits: "Control / spec limits",
    GlobalDefault: "Use Global Default",
    WesternElectric: "Western Electric",
    NelsonRules: "Nelson Rules",
    Cusum: "CUSUM",
    Ewma: "EWMA",
    MovingAverageTrend: "Moving Average Trend",
    LinearTrendSlope: "Linear Trend / Slope",
    Custom: "Custom Rule",
    SpecLimitOnly: "Spec Limit Only",
    None: "No Automatic Rule"
  }[value] || value;
}

const RULE_DETAILS = {
  GlobalDefault: {
    title: "Use Global Default",
    subtitle: "Part-level inheritance",
    body: `
      <p>This option tells a part setup to use whatever rule is selected as the plant-wide global default. It is useful when most parts should follow the same drift detection protocol.</p>
      <h3>How it works</h3>
      <ul>
        <li>The global rule is selected at the top of the Rules tab.</li>
        <li>Any part set to Use Global Default follows that global rule automatically.</li>
        <li>If the global rule is changed later, those inherited part setups change with it.</li>
        <li>Parts with a specific override keep their own rule and do not follow the global change.</li>
      </ul>`
  },
  WesternElectric: {
    title: "Western Electric",
    subtitle: "Classic control-chart pattern detection",
    body: `
      <p>Western Electric rules look for non-random process behavior on a control chart. They are designed to catch process shifts before the process produces a long run of bad parts.</p>
      <h3>Protocol used in SPC-Star</h3>
      <ul>
        <li>One point beyond a control limit triggers a lock.</li>
        <li>Two of three recent points near the same control limit triggers a lock.</li>
        <li>Four of five recent points moving toward the same limit triggers a lock.</li>
        <li>Eight consecutive points on the same side of centerline triggers a lock.</li>
      </ul>
      <h3>When to use it</h3>
      <p>Use this as the standard process-control method for stable, measured variables where control limits are meaningful and enough history exists to detect patterns.</p>`
  },
  NelsonRules: {
    title: "Nelson Rules",
    subtitle: "Extended trend and pattern detection",
    body: `
      <p>Nelson rules expand on control-chart logic by adding more pattern checks. SPC-Star currently applies the Western Electric checks and adds a Nelson-style six-point trend rule.</p>
      <h3>Protocol used in SPC-Star</h3>
      <ul>
        <li>All active Western Electric checks are still evaluated.</li>
        <li>Six consecutive points rising triggers a Nelson trend lock.</li>
        <li>Six consecutive points falling triggers a Nelson trend lock.</li>
      </ul>
      <h3>When to use it</h3>
      <p>Use Nelson Rules when gradual tool wear, material change, machine warm-up, or operator method changes can create a steady directional drift before values exceed limits.</p>`
  },
  Cusum: {
    title: "CUSUM",
    subtitle: "Cumulative sum shift detection",
    body: `
      <p>CUSUM tracks accumulated deviation from the process center. Small offsets that look harmless one point at a time can become obvious when their cumulative effect keeps building.</p>
      <h3>Protocol used in SPC-Star</h3>
      <ul>
        <li>The process centerline is used as the target.</li>
        <li>The reference value is one-half sigma.</li>
        <li>The action limit is five sigma.</li>
        <li>If the positive or negative cumulative sum exceeds the action limit, SPC-Star triggers a CUSUM shift lock.</li>
      </ul>
      <h3>When to use it</h3>
      <p>Use CUSUM when you care about small sustained shifts, such as tool wear or a machine slowly moving away from target.</p>`
  },
  Ewma: {
    title: "EWMA",
    subtitle: "Exponentially weighted moving average",
    body: `
      <p>EWMA smooths the process using a weighted average. Recent measurements matter most, but older measurements still influence the signal.</p>
      <h3>Protocol used in SPC-Star</h3>
      <ul>
        <li>Lambda is 0.20, so recent points receive 20 percent of the new weighted average.</li>
        <li>The starting EWMA value is the process centerline.</li>
        <li>The EWMA limit is calculated from sigma and lambda.</li>
        <li>If the weighted average moves beyond the EWMA limit, SPC-Star triggers an EWMA shift lock.</li>
      </ul>
      <h3>When to use it</h3>
      <p>Use EWMA for noisy measurements where individual points bounce around but the smoothed process direction matters.</p>`
  },
  MovingAverageTrend: {
    title: "Moving Average Trend",
    subtitle: "Recent-window average shift",
    body: `
      <p>Moving average trend detection compares the average of a recent group of points against the centerline. It is simpler than EWMA and easy to explain on the floor.</p>
      <h3>Protocol used in SPC-Star</h3>
      <ul>
        <li>The latest five measurements are averaged.</li>
        <li>If that average is at least one sigma away from center, SPC-Star triggers a moving-average trend lock.</li>
      </ul>
      <h3>When to use it</h3>
      <p>Use this when short-term process movement matters and you want a clear recent-sample rule.</p>`
  },
  LinearTrendSlope: {
    title: "Linear Trend / Slope",
    subtitle: "Directional drift over a recent window",
    body: `
      <p>Linear trend detection fits a simple slope across recent points. It looks for steady movement in one direction, not just values sitting above or below center.</p>
      <h3>Protocol used in SPC-Star</h3>
      <ul>
        <li>The latest six measurements are evaluated.</li>
        <li>SPC-Star calculates the slope across the window.</li>
        <li>The slope must be strong enough and the total movement across the window must be at least one sigma.</li>
      </ul>
      <h3>When to use it</h3>
      <p>Use this for gradual wear patterns where each value may still be acceptable, but the direction is clearly heading toward trouble.</p>`
  },
  Custom: {
    title: "Custom Rule",
    subtitle: "Individual samples / warning only",
    body: `
      <p>Choose how many consecutive saved samples must move toward a specification limit. Separate sides and measuring locations are evaluated independently. This rule does not use sigma or require control limits.</p>`
  },
  SpecLimitOnly: {
    title: "Spec Limit Only",
    subtitle: "Customer specification guardrail",
    body: `
      <p>Spec Limit Only ignores drift patterns and locks only when a value is outside the lower or upper specification limit.</p>
      <h3>Protocol used in SPC-Star</h3>
      <ul>
        <li>A value below LSL locks the inspection.</li>
        <li>A value above USL locks the inspection.</li>
        <li>Control-limit drift patterns do not create locks.</li>
      </ul>
      <h3>When to use it</h3>
      <p>Use this when only direct pass/fail conformance should stop the process, or when control limits are not yet mature.</p>`
  },
  None: {
    title: "No Automatic Rule",
    subtitle: "No drift pattern rule",
    body: `
      <p>This setting records measurements without automatic drift pattern checks. Direct failed inspections still stop the process.</p>
      <h3>What still applies</h3>
      <ul>
        <li>Inspection data is still saved.</li>
        <li>Charts and review data still update.</li>
        <li>Measured values below LSL or above USL still lock.</li>
        <li>Accept/Reject attribute failures still lock because they are direct failed inspections.</li>
      </ul>`
  }
};

function drawChartFrame(ctx, padding, plotWidth, plotHeight) {
  ctx.strokeStyle = "#d7e1ec";
  ctx.lineWidth = 1;
  ctx.strokeRect(padding.left, padding.top, plotWidth, plotHeight);
  ctx.strokeStyle = "#edf4fb";
  for (let index = 1; index < 4; index++) {
    const y = padding.top + (plotHeight / 4) * index;
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(padding.left + plotWidth, y);
    ctx.stroke();
  }
}

function drawLimitLine(ctx, scaleY, value, label, color, width, padding, valueText = null) {
  if (value === null || value === undefined) return;
  const y = scaleY(value);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(padding.left, y);
  ctx.lineTo(width - padding.right, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.font = "11px Segoe UI, Arial";
  ctx.textAlign = "right";
  ctx.fillText(`${label}: ${valueText ?? formatChartNumber(value)}`, width - padding.right - 4, y - 4);
  ctx.textAlign = "left";
}

async function loadJobTags(jobNum) {
  document.querySelectorAll(".job-tag-input").forEach((input) => {
    input.value = "";
  });

  if (!jobNum) return;

  try {
    const tags = await api(`/jobs/${encodeURIComponent(jobNum)}/tags`);
    tags.forEach((tag) => {
      const input = [...document.querySelectorAll(".job-tag-input")]
        .find((field) => field.dataset.tagName.toLowerCase() === tag.tagName.toLowerCase());
      if (input && input.dataset.perInspection !== "true") {
        input.value = tag.tagValue || "";
      }
    });
    $("tagMessage").textContent = tags.length ? `Loaded ${tags.length} job tag${tags.length === 1 ? "" : "s"}.` : "";
    $("tagMessage").className = "message";
  } catch (error) {
    $("tagMessage").textContent = readableError(error);
    $("tagMessage").className = "message error";
  }
}

async function saveJobTags(event) {
  event.preventDefault();
  const { jobNum, resourceId, set } = selectedValues();
  if (!jobNum || !resourceId || !set) {
    $("tagMessage").textContent = "Start work before saving tags.";
    $("tagMessage").className = "message error";
    return;
  }

  const tags = {};
  document.querySelectorAll(".job-tag-input").forEach((input) => {
    if (input.dataset.perInspection === "true") {
      return;
    }

    const value = input.value.trim();
    if (!value && !input.required) {
      return;
    }

    tags[input.dataset.tagName] = value;
  });

  if (!Object.keys(tags).length) {
    $("tagMessage").textContent = "Per-inspection fields are saved when you submit the inspection.";
    $("tagMessage").className = "message";
    return;
  }

  try {
    await api(`/jobs/${encodeURIComponent(jobNum)}/tags`, {
      method: "POST",
      body: JSON.stringify({
        jobNum,
        partNum: set.partNum,
        resourceId,
        operatorUserId: state.user.userName,
        tags,
        updatedAt: new Date().toISOString()
      })
    });
    $("tagMessage").textContent = "Tags saved.";
    $("tagMessage").className = "message ok";
    await loadJobNotes(jobNum);
  } catch (error) {
    $("tagMessage").textContent = readableError(error);
    $("tagMessage").className = "message error";
  }
}

async function saveMaterialChange(event) {
  event.preventDefault();
  const { jobNum, resourceId, set } = selectedValues();
  const entries = [...document.querySelectorAll(".material-field-row")]
    .map((row) => ({
      materialPartNum: (row.querySelector(".material-part-input")?.value || row.dataset.materialName || "").trim(),
      materialName: row.dataset.materialName || "",
      materialDescription: row.dataset.materialDescription || "",
      newLotNum: row.querySelector(".material-lot-input").value.trim(),
      reason: row.querySelector(".material-reason-input").value
    }))
    .filter((entry) => entry.newLotNum);
  if (!jobNum || !resourceId || !set) {
    $("materialMessage").textContent = "Start work before saving a material lot.";
    $("materialMessage").className = "message error";
    return;
  }

  if (!entries.length || entries.some((entry) => !entry.materialPartNum || !entry.newLotNum)) {
    $("materialMessage").textContent = "Material part number and new lot number are required for each material entry.";
    $("materialMessage").className = "message error";
    return;
  }

  const jobPartMismatch = workJobPartMismatchMessage(jobNum, set.partNum,
    state.phaseGateHistoryCache?.get(jobNum.toLowerCase()) || []);
  if (jobPartMismatch) {
    $("materialMessage").textContent = jobPartMismatch;
    $("materialMessage").className = "message error";
    return;
  }

  if (entries.some((entry) => entry.newLotNum.length > MAX_LOT_NUMBER_LENGTH)) {
    $("materialMessage").textContent = `Lot number cannot exceed ${MAX_LOT_NUMBER_LENGTH} characters.`;
    $("materialMessage").className = "message error";
    return;
  }

  try {
    for (const entry of entries) {
      const savedMaterial = await api("/material-changes", {
        method: "POST",
        body: JSON.stringify({
          jobNum,
          partNum: set.partNum,
          materialPartNum: entry.materialPartNum,
          materialName: entry.materialName,
          materialDescription: entry.materialDescription,
          oldLotNum: currentMaterialLot(entry.materialPartNum, entry.materialName)?.newLotNum || "",
          newLotNum: entry.newLotNum,
          quantityLoaded: null,
          resourceId,
          operatorUserId: state.user.userName,
          timestamp: new Date().toISOString(),
          reason: entry.reason,
          deviceId: "browser-dev",
          clientRecordId: newClientRecordId(),
          submittedAt: new Date().toISOString()
        })
      });
      rememberJobPart(savedMaterial.jobNum, savedMaterial.partNum);
    }
    document.querySelectorAll(".material-lot-input").forEach((input) => {
      input.value = "";
    });
    $("materialMessage").textContent = `${entries.length} material lot${entries.length === 1 ? "" : "s"} saved.`;
    $("materialMessage").className = "message ok";
    await loadJobNotes(jobNum);
    updateCurrentMaterialLots();
    if (state.materialIssueBlocked) await loadContext();
  } catch (error) {
    $("materialMessage").textContent = readableError(error);
    $("materialMessage").className = "message error";
  }
}

async function loadJobNotes(jobNum) {
  if (!jobNum) {
    renderJobNotes([]);
    return;
  }

  try {
    const history = await api(`/jobs/${encodeURIComponent(jobNum)}/history`);
    state.phaseGateHistoryCache.set(jobNum.trim().toLowerCase(), history);
    state.jobNotes = history;
    renderJobNotes(history);
    if (!$("measurementForm").classList.contains("hidden")) {
      applyMachineCounterDueState();
      refreshDueStatusBadges();
    }
  } catch (error) {
    $("jobNoteMessage").textContent = readableError(error);
    $("jobNoteMessage").className = "message error";
  }
}

async function saveJobNote(event) {
  event.preventDefault();
  const { jobNum, resourceId, set } = selectedValues();
  const noteText = $("jobNoteText").value.trim();
  if (!jobNum || !resourceId || !set) {
    $("jobNoteMessage").textContent = "Start work before saving a job note.";
    $("jobNoteMessage").className = "message error";
    return;
  }

  if (!noteText) {
    $("jobNoteMessage").textContent = "Enter a note before submitting.";
    $("jobNoteMessage").className = "message error";
    return;
  }

  try {
    await api(`/jobs/${encodeURIComponent(jobNum)}/notes`, {
      method: "POST",
      body: JSON.stringify({
        jobNum,
        partNum: set.partNum,
        resourceId,
        operatorUserId: state.user.userName,
        noteText,
        timestamp: new Date().toISOString()
      })
    });
    $("jobNoteText").value = "";
    $("jobNoteMessage").textContent = "Job note saved.";
    $("jobNoteMessage").className = "message ok";
    await loadJobNotes(jobNum);
  } catch (error) {
    $("jobNoteMessage").textContent = readableError(error);
    $("jobNoteMessage").className = "message error";
  }
}

function renderJobNotes(entries) {
  const activityTime = entry => Math.max(
    new Date(entry.timestamp).getTime(),
    ...(entry.entryType === "Note" ? (entry.noteReplies || []).map(reply => new Date(reply.timestamp).getTime()) : [])
  );
  renderHistoryList($("jobNoteList"), [...entries].sort((a, b) => activityTime(b) - activityTime(a)));
}

function renderHistoryList(list, entries) {
  entries = entries.filter((entry) => entry.entryType !== "Lock");
  if (!entries.length) {
    list.className = "job-note-list empty";
    list.textContent = "No history for this job yet.";
    return;
  }

  list.className = "job-note-list";
  list.innerHTML = "";
  entries.forEach((entry) => {
    const item = document.createElement("article");
    item.className = `job-note-item ${entry.entryType === "Lock" ? "lock-history-item" : entry.entryType === "Material" ? "material-history-item" : entry.entryType === "JobData" ? "job-data-history-item" : entry.entryType === "PhaseComplete" ? "phase-complete-history-item" : entry.entryType === "InspectionFailed" ? "failed-inspection-history-item" : ""}`;
    const meta = document.createElement("div");
    meta.className = "job-note-meta";
    const user = document.createElement("strong");
    user.textContent = historyEntryTitle(entry);
    const details = document.createElement("span");
    details.textContent = `${formatDateTime(entry.timestamp)} / ${entry.partNum} / ${entry.resourceId}`;
    const text = document.createElement("p");
    if (entry.entryType === "Lock") {
      text.textContent = lockHistoryText(entry);
    } else if (entry.entryType === "Material") {
      text.textContent = materialHistoryText(entry);
    } else if (entry.entryType === "JobData") {
      text.textContent = jobDataHistoryText(entry);
    } else if (entry.entryType === "PhaseComplete") {
      text.textContent = phaseCompletionHistoryText(entry);
    } else if (entry.entryType === "MeasurementEdit") {
      text.textContent = measurementEditHistoryText(entry);
    } else if (entry.entryType === "MachineCounterEdit") {
      text.textContent = machineCounterEditHistoryText(entry);
    } else if (entry.entryType === "InspectionFailed") {
      text.textContent = failedInspectionHistoryText(entry);
    } else if (entry.entryType === "Measurement") {
      text.textContent = measurementHistoryText(entry);
    } else {
      text.textContent = entry.noteText;
    }
    meta.append(user, details);
    item.append(meta, text);
    if (entry.entryType === "Note" && entry.noteReplies?.length) {
      const replies = document.createElement("div");
      replies.innerHTML = renderNoteReplies(entry.noteReplies);
      item.appendChild(replies);
    }
    if (entry.entryType === "Material" && canEditMaterialLots()) {
      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.className = "secondary compact-history-button";
      editButton.textContent = "Edit Lot";
      editButton.addEventListener("click", () => editMaterialLot(entry));
      item.appendChild(editButton);
    }
    if (list.id === "jobNoteList" && canCorrectJobMachineCounter(entry)) {
      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.className = "secondary compact-history-button";
      editButton.textContent = "Edit Machine Count";
      editButton.addEventListener("click", () => openJobMachineCounterEditor(entry, item, editButton));
      item.appendChild(editButton);
    }
    list.appendChild(item);
  });
}

function canCorrectJobMachineCounter(entry) {
  return hasPermission("CanEnterInspections") && ["PhaseComplete", "InspectionFailed"].includes(entry.entryType) &&
    (canEditInspectionHistory() || String(entry.operatorUserId || "").toLowerCase() === String(state.user?.userName || "").toLowerCase());
}

function openJobMachineCounterEditor(entry, item, editButton) {
  if (!canCorrectJobMachineCounter(entry) || item.querySelector(".job-counter-edit")) return;
  const editor = document.createElement("div");
  editor.className = "job-counter-edit";
  editor.innerHTML = `<label><span>Correct Machine Count</span><input class="job-counter-value" type="number" min="0" max="9007199254740991" step="1" value="${escapeHtml(entry.machineCounter ?? "")}"></label>
    <label><span>Reason for correction</span><input class="job-counter-reason" type="text"></label>
    <div class="job-counter-actions"><button type="button" class="job-counter-save">Save Count</button><button type="button" class="secondary job-counter-cancel">Cancel</button></div>
    <p class="message job-counter-message" role="status"></p>`;
  editButton.hidden = true;
  editor.querySelector(".job-counter-cancel").addEventListener("click", () => { editor.remove(); editButton.hidden = false; });
  editor.querySelector(".job-counter-save").addEventListener("click", () => saveJobMachineCounter(entry, editor, editButton));
  editor.querySelectorAll("input").forEach(input => input.addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); editor.querySelector(".job-counter-save").click(); }
  }));
  item.appendChild(editor);
  editor.querySelector(".job-counter-value").focus();
}

async function saveJobMachineCounter(entry, editor, editButton) {
  if (editor.inert || !canCorrectJobMachineCounter(entry)) return;
  const input = editor.querySelector(".job-counter-value");
  const reason = editor.querySelector(".job-counter-reason").value.trim();
  const message = editor.querySelector(".job-counter-message");
  const counter = Number(input.value);
  if (!input.value.trim() || !Number.isSafeInteger(counter) || counter < 0 || !reason) {
    message.textContent = "Enter a whole-number Machine Count and a reason for the correction.";
    message.className = "message error job-counter-message";
    return;
  }
  editor.inert = true;
  message.textContent = "Saving correction...";
  let saved = false;
  try {
    await api(`/jobs/${encodeURIComponent(entry.jobNum)}/inspections/${entry.id}/machine-counter`, {
      method: "PATCH", body: JSON.stringify({ machineCounter: counter, reason,
        expectedMachineCounter: entry.machineCounter ?? null, isFailed: entry.entryType === "InspectionFailed" })
    });
    saved = true;
    state.completedMachineCounterBaselines.delete(completionBaselineKey({ jobNum: entry.jobNum }));
    state.jobMachineCounterMinimumCache = null;
    if (selectedValues().jobNum !== entry.jobNum) return;
    const { resourceId } = selectedValues();
    const plans = state.selectedPlans;
    const contexts = resourceId && plans.length ? await loadVariableContexts(entry.jobNum, resourceId, plans) : null;
    const history = await api(`/jobs/${encodeURIComponent(entry.jobNum)}/history`);
    if (selectedValues().jobNum !== entry.jobNum) return;
    if (contexts && state.selectedPlans === plans && selectedValues().resourceId === resourceId) state.contexts = contexts;
    state.jobNotes = history;
    state.phaseGateHistoryCache.set(entry.jobNum.trim().toLowerCase(), history);
    renderJobNotes(history);
    applyMachineCounterDueState();
    refreshDueStatusBadges();
    $("jobNoteMessage").textContent = "Machine Count corrected. Inspection results are unchanged.";
    $("jobNoteMessage").className = "message ok";
  } catch (error) {
    message.textContent = saved ? "Correction saved. Reload the job to refresh history and the next due count." : readableError(error);
    message.className = "message error job-counter-message";
    if (saved) { editor.querySelector(".job-counter-save").disabled = true; editButton.hidden = true; }
  } finally { editor.inert = false; }
}

function historyEntryTitle(entry) {
  if (entry.entryType === "Measurement") {
    return `${entry.characteristicName} inspection`;
  }

  if (entry.entryType === "MeasurementEdit") {
    return `${entry.characteristicName} edited`;
  }

  if (entry.entryType === "MachineCounterEdit") {
    return "Machine Counter edited";
  }

  if (entry.entryType === "Lock") {
    return `${entry.characteristicName} ${entry.status === "Active" ? "locked" : "lock cleared"}`;
  }

  if (entry.entryType === "Material") {
    return entry.materialName || `Material ${entry.materialPartNum || "event"}`;
  }

  if (entry.entryType === "JobData") {
    if (isMaterialLotJobDataField(entry.tagName)) {
      return `Material - ${entry.tagName || "Lot"}`;
    }

    return `Job Data - ${entry.tagName || "Field"}`;
  }

  if (entry.entryType === "PhaseComplete") {
    return `${entry.inspectionPhase || "Inspection"} inspection ${entry.completionNumber || 1} completed`;
  }

  if (entry.entryType === "InspectionFailed") {
    return `${entry.inspectionPhase || "Inspection"} inspection ${entry.failureNumber || 1} ${entry.manuallyEnded ? "ended by operator" : "failed"}`;
  }

  return entry.operatorUserId;
}

function historyEntryUser(entry) {
  const shift = entry.operatorShift ? ` (${entry.operatorShift})` : "";
  if (entry.entryType === "Lock" && entry.status !== "Active" && entry.overrideUserId) {
    return `${entry.overrideUserId}${shift}`;
  }

  return entry.operatorUserId ? `${entry.operatorUserId}${shift}` : "-";
}

function measurementHistoryText(entry) {
  const value = entry.characteristicType === "Attribute"
    ? Number(entry.value) === 1 ? "Accept" : "Reject"
    : formatNumber(entry.value);
  const flags = entry.isOutOfSpec ? " Out of spec." : entry.isOutOfControl ? " Out of control." : "";
  return `${entry.inspectionPhase}: ${value} on ${entry.resourceId}.${flags}`;
}

function measurementEditHistoryText(entry) {
  const reason = entry.reason ? ` Reason: ${entry.reason}.` : "";
  return `Edited from ${entry.oldInspectionPhase}: ${formatNumber(entry.oldValue)} to ${entry.newInspectionPhase}: ${formatNumber(entry.newValue)} by ${entry.operatorUserId}.${reason}`;
}

function applyMeasurementEntryStarter(input) {
  if (input.dataset.entryType !== "Variable" || input.value.trim()) {
    return;
  }

  const starter = input.dataset.entryStarter || "";
  if (starter) {
    input.value = starter;
  }
}

function placeCaretAfterEntryStarter(input) {
  const starter = input.dataset.entryStarter || "";
  if (!starter || input.value !== starter || typeof input.setSelectionRange !== "function") {
    return;
  }

  window.setTimeout(() => input.setSelectionRange(starter.length, starter.length), 0);
}

function machineCounterEditHistoryText(entry) {
  const oldValue = entry.oldMachineCounter === null || entry.oldMachineCounter === undefined ? "blank" : formatInteger(Number(entry.oldMachineCounter));
  const newValue = entry.newMachineCounter === null || entry.newMachineCounter === undefined ? "blank" : formatInteger(Number(entry.newMachineCounter));
  const reason = entry.reason ? ` Reason: ${entry.reason}.` : "";
  return `Edited from ${oldValue} to ${newValue} by ${entry.operatorUserId}.${reason}`;
}

function phaseCompletionHistoryText(entry) {
  const operation = entry.processCode
    ? ` Operation: ${entry.processCode}${entry.operationSeq ? ` ${entry.operationSeq}` : ""}.`
    : "";
  const counter = entry.machineCounter !== null && entry.machineCounter !== undefined
    ? ` Machine Counter: ${entry.machineCounter}.`
    : "";
  const box = inspectionBoxNumberText(entry);
  return `${entry.inspectionPhase || "Inspection"} inspection ${entry.completionNumber || 1} completed by ${historyEntryUser(entry)}.${counter}${box}${operation}`;
}

function failedInspectionHistoryText(entry) {
  const operation = entry.processCode
    ? ` Operation: ${entry.processCode}${entry.operationSeq ? ` ${entry.operationSeq}` : ""}.`
    : "";
  const counter = entry.machineCounter !== null && entry.machineCounter !== undefined
    ? ` Machine Counter: ${entry.machineCounter}.`
    : "";
  if (entry.manuallyEnded) {
    const reason = entry.causeText || entry.reason || entry.noteText || "No reason recorded";
    const action = entry.solutionText ? ` Action: ${entry.solutionText}.` : "";
    return `${entry.inspectionPhase || "Inspection"} inspection ${entry.failureNumber || 1} ended by operator. Reason: ${reason}. Signed off by ${historyEntryUser(entry)}.${counter}${operation}${action}`;
  }
  const count = Array.isArray(entry.measurementIds) ? ` ${entry.measurementIds.length} inspection entries captured.` : "";
  const failureDetail = entry.detail ? ` Failed: ${entry.detail}.` : "";
  const cause = entry.causeCategory || entry.causeText
    ? ` Cause: ${[entry.causeCategory, entry.causeText].filter(Boolean).join(" - ")}.`
    : "";
  const action = entry.solutionText ? ` Action: ${entry.solutionText}.` : "";
  const reason = entry.reason || entry.noteText ? ` Reason: ${entry.reason || entry.noteText}.` : "";
  return `${entry.inspectionPhase || "Inspection"} inspection ${entry.failureNumber || 1} marked failed by ${historyEntryUser(entry)}.${counter}${operation}${count}${failureDetail}${cause}${action}${reason}`;
}

function lockHistoryText(entry) {
  const parts = [`${ruleLabel(entry.ruleTriggered)}.`];
  if (entry.status === "Active") {
    parts.push("This lock is still active.");
  }

  if (entry.overrideUserId) {
    parts.push(`Cleared by ${entry.overrideUserId}${entry.overrideRole ? ` (${entry.overrideRole})` : ""} at ${formatDateTime(entry.unlockedAt)}.`);
  }

  if (entry.causeCategory || entry.causeText) {
    parts.push(`Cause: ${[entry.causeCategory, entry.causeText].filter(Boolean).join(" - ")}.`);
  }

  if (entry.solutionText) {
    parts.push(`Action: ${entry.solutionText}.`);
  }

  return parts.join(" ");
}

function materialHistoryText(entry) {
  const parts = [`${entry.materialPartNum || "Material"} lot ${entry.newLotNum || "-"}.`];
  if (entry.materialDescription) parts.push(`${entry.materialDescription}.`);
  if (entry.reason) parts.push(`${entry.reason}.`);
  if (entry.quantityLoaded !== null && entry.quantityLoaded !== undefined) {
    parts.push(`Quantity ${formatNumber(entry.quantityLoaded)}.`);
  }
  parts.push(`Recorded by ${entry.operatorUserId}.`);
  return parts.join(" ");
}

function jobDataHistoryText(entry) {
  if (isMaterialLotJobDataField(entry.tagName)) {
    return `${entry.tagName || "Material lot"}: ${entry.tagValue || "-"}. Recorded by ${entry.operatorUserId}.`;
  }

  return `${entry.tagName || "Job data"}: ${entry.tagValue || "-"}. Recorded by ${entry.operatorUserId}.`;
}

function inspectionBoxNumberText(entry) {
  const boxEntry = (entry.jobDataEntries || [])
    .find((jobData) => isBoxNumberJobDataField(jobData.tagName));
  return boxEntry ? ` ${boxEntry.tagName}: ${boxEntry.tagValue || "-"}.` : "";
}

function isBoxNumberJobDataField(fieldName) {
  const normalized = String(fieldName || "").trim().toLowerCase();
  return normalized === "box" ||
    normalized === "box #" ||
    normalized === "box number" ||
    normalized === "tote" ||
    normalized === "tote #" ||
    normalized === "tote number" ||
    normalized === "serial #" ||
    normalized === "serial number" ||
    normalized === "serial number / box number";
}

function isBoxNumberInspectionPlan(plan) {
  return isBoxNumberJobDataField(plan?.characteristicName);
}

function isDrilledSerialInspectionPlan(plan) {
  const name = normalizedInspectionItemName(plan?.characteristicName);
  return String(plan?.productGroup || "").toLowerCase().includes("drilled") &&
    (name === "serial" || name === "serial number" || name === "serial number box number");
}

function canEditMaterialLots() {
  return hasPermission("CanManageInspectionPlans") || hasPermission("CanUseGodMode");
}

async function editMaterialLot(entry, options = {}) {
  const currentLot = entry.newLotNum || "";
  const newLot = window.prompt(`Correct lot number for ${entry.materialPartNum || "material"}:`, currentLot);
  if (newLot === null) {
    return;
  }

  const trimmedLot = newLot.trim();
  if (!trimmedLot) {
    showEntryMessage("Corrected lot number is required.", "error");
    return;
  }

  if (trimmedLot.length > MAX_LOT_NUMBER_LENGTH) {
    showEntryMessage(`Lot number cannot exceed ${MAX_LOT_NUMBER_LENGTH} characters.`, "error");
    return;
  }

  try {
    await api(`/material-changes/${entry.id}/lot`, {
      method: "PATCH",
      body: JSON.stringify({
        newLotNum: trimmedLot,
        editedByUserId: state.user.userName,
        editedAt: new Date().toISOString()
      })
    });
    const activeJobNum = selectedValues().jobNum || entry.jobNum;
    if (activeJobNum) {
      await loadJobNotes(activeJobNum);
    }
    if (options.refreshReview) {
      await loadReview();
    }
    showMaterialEditMessage("Material lot corrected.", "ok", options);
  } catch (error) {
    showMaterialEditMessage("Material lot was not updated. " + readableError(error), "error", options);
  }
}

function showMaterialEditMessage(message, kind, options = {}) {
  if (options.refreshReview && $("reviewMessage")) {
    $("reviewMessage").textContent = message;
    $("reviewMessage").className = `message ${kind}`;
    return;
  }

  showEntryMessage(message, kind);
}

async function clearLock(event) {
  event?.preventDefault?.();
  if (!$("causeCategory").value) {
    $("overrideMessage").textContent = "Select a cause category.";
    $("overrideMessage").className = "message error";
    $("causeCategory").focus();
    return;
  }
  if ($("causeCategory").value !== "User Error") {
    $("overrideMessage").textContent = "Only User Error can clear a lock. Use End Failed Inspection for this cause.";
    $("overrideMessage").className = "message error";
    return;
  }
  if (state.activeLock?.manualFailedInspection) {
    state.activeLock = null;
    renderLock(null);
    showEntryMessage("Correct the entry and continue the inspection.", "ok");
    return;
  }

  const clearedLock = state.pendingClearLock || state.activeLock;
  if (!clearedLock) {
    return;
  }

  const alertId = clearedLock.alertId || "";
  if (state.pendingLockClearPromise && state.pendingLockClearAlertId === alertId) {
    return;
  }

  const clearRequest = buildLockClearRequest(clearedLock);
  hideLockForClearIntent(clearedLock);

  let resolvePendingLockClear;
  let rejectPendingLockClear;
  state.pendingLockClearAlertId = alertId;
  state.pendingLockClearPromise = new Promise((resolve, reject) => {
    resolvePendingLockClear = resolve;
    rejectPendingLockClear = reject;
  });
  state.pendingLockClearPromise.catch(() => {});
  applyLocalLockClear(clearedLock);

  afterLockScreenPaint(() => {
    showEntryMessage("Clearing User Error...", "");
    finishClearLock(clearedLock, resolvePendingLockClear, rejectPendingLockClear, clearRequest);
  });
}

function hideLockForClearIntent(lock = state.activeLock) {
  if (!lock) {
    return;
  }

  state.pendingClearLock = lock;
  if (lock.alertId) {
    state.suppressedClearedLockIds.add(lock.alertId);
  }
  state.activeLock = null;
  hideLockPanelImmediately();
}

function buildLockClearRequest(clearedLock) {
    const useSession = userErrorUsesSignedInSession(clearedLock);
    return {
      overrideUserName: useSession ? state.user.userName : $("overrideUserName").value.trim(),
      overridePassword: useSession ? "" : $("overridePassword").value,
      causeCategory: $("causeCategory").value,
      causeText: "",
      solutionText: "",
      whyStandardProcessWasBypassed: null,
      unlockedAt: new Date().toISOString()
    };
}

function finishClearLock(clearedLock, resolvePendingLockClear, rejectPendingLockClear, clearRequest) {
  try {
    const payload = clearRequest || buildLockClearRequest(clearedLock);

    api(`/alerts/${clearedLock.alertId}/override`, {
      method: "POST",
      body: JSON.stringify(payload)
    })
      .then(() => {
          showEntryMessage("Lock cleared. Correct the entry and continue.", "ok");
          resolvePendingLockClear?.();
          if (state.pendingLockClearAlertId === (clearedLock.alertId || "")) {
            state.pendingLockClearPromise = null;
            state.pendingLockClearAlertId = "";
          }
          if (state.pendingClearLock?.alertId === clearedLock.alertId) {
            state.pendingClearLock = null;
          }
          $("overridePassword").value = "";
          $("causeCategory").value = "";
          $("causeText").value = "";
          $("solutionText").value = "";
          const { jobNum } = selectedValues();
          if (jobNum) {
            loadJobNotes(jobNum).catch(() => {});
          }
        })
        .catch((error) => {
          rejectPendingLockClear?.(error);
          if (state.pendingLockClearAlertId === (clearedLock.alertId || "")) {
            state.pendingLockClearPromise = null;
            state.pendingLockClearAlertId = "";
          }
          if (state.pendingClearLock?.alertId === clearedLock.alertId) {
            state.pendingClearLock = null;
          }
          restoreRejectedLockClear(clearedLock, error);
        });
  } catch (error) {
    rejectPendingLockClear?.(error);
    state.pendingLockClearPromise = null;
    state.pendingLockClearAlertId = "";
    if (state.pendingClearLock?.alertId === clearedLock.alertId) {
      state.pendingClearLock = null;
    }
    restoreRejectedLockClear(clearedLock, error);
  }
}

function restoreRejectedLockClear(lock, error) {
  state.suppressedClearedLockIds.delete(lock.alertId);
  state.activeLock = lock;
  restoreLockPanelDisplay();
  renderLock(lock);
  const message = "Lock was not cleared. " + readableError(error);
  $("overrideMessage").textContent = message;
  $("overrideMessage").className = "message error";
  showEntryMessage(message, "error");
}

function afterLockScreenPaint(action) {
  const run = () => window.setTimeout(action, 0);
  if (typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(run);
    return;
  }

  run();
}

function applyLocalLockClear(clearedLock) {
  const affectedPlanIndex = planIndexForLock(clearedLock);
  state.preserveInspectionEntriesUntil = Date.now() + 10000;
  const nextLock = clearActiveLockFromLocalContext(clearedLock);
  restoreLockPanelDisplay();
  renderLock(nextLock);
  releaseLockMeasurementForCorrection(clearedLock);
  if (!nextLock) {
    focusLockMeasurementInput(clearedLock);
  }

  // These summaries must not block correction or restore an older input value.
  afterLockScreenPaint(() => {
    if (affectedPlanIndex >= 0) {
      updatePlanStatus(affectedPlanIndex);
    }
    updateInspectionSubmitState();
  });
  if (nextLock) {
    showEntryMessage("Lock cleared locally. Another active lock still needs attention.", "error");
  }
}

async function waitForPendingLockClear() {
  if (!state.pendingLockClearPromise) {
    return;
  }

  showEntryMessage("Finishing lock clear. Your corrected entry will save in a moment.", "ok");
  await state.pendingLockClearPromise;
}

function clearActiveLockFromLocalContext(clearedLock) {
  if (!clearedLock) {
    state.activeLock = null;
    return null;
  }

  state.contexts = state.contexts.map((context) => {
    if (context?.activeLock?.alertId !== clearedLock.alertId) {
      return context;
    }

    return { ...context, activeLock: null };
  });
  state.activeLock = activeLockFromContexts();
  return state.activeLock;
}

function planIndexForLock(lock) {
  if (!lock) {
    return -1;
  }

  return state.selectedPlans.findIndex((plan) =>
    String(plan.characteristicName || "").toLowerCase() === String(lock.characteristicName || "").toLowerCase() ||
    String(plan.partNum) === "61033" && plan.sampleLayout === "LowerUpper" &&
    plan.characteristicName === "Semi Shears to Spring Top" &&
    ["Semi Shears to Spring Top - Lower", "Semi Shears to Spring Top - Upper"].includes(lock.characteristicName));
}

function focusLockMeasurementInput(lock) {
  const planIndex = planIndexForLock(lock);
  if (planIndex < 0) {
    return;
  }

  const input = [...document.querySelectorAll(`.measurement-input[data-plan-index="${planIndex}"]`)]
    .find((candidate) => !candidate.disabled);
  input?.focus();
  input?.select?.();
}

function releaseLockMeasurementForCorrection(lock) {
  const planIndex = planIndexForLock(lock);
  if (planIndex < 0) {
    return;
  }

  document.querySelectorAll(`.measurement-input[data-plan-index="${planIndex}"]`).forEach((input) => {
    const plan = state.selectedPlans[planIndex];
    if (!measurementInputWouldLock(input, plan, state.contexts[planIndex])) {
      return;
    }
    window.clearTimeout(input._autoAdvanceTimer);
    input.dataset.submitted = "false";
    input.dataset.submitting = "false";
    input.dataset.autoSubmitting = "false";
    input.dataset.tabSubmitting = "false";
    input.closest("label")?.classList.remove("measurement-submitted");
    updateMeasurementDraft(input, { submitted: false });
  });
}

async function refreshContextDataWithoutClearingEntries() {
  const { jobNum, resourceId } = selectedValues();
  if (!jobNum || !resourceId || !state.selectedPlans.length) {
    return;
  }

  state.contexts = await loadVariableContexts(jobNum, resourceId, state.selectedPlans);
  state.activeLock = activeLockFromContexts();
  renderLock(state.activeLock);
  renderMeanSummary();
  renderTrendChoices();
  await loadTrend();
  await loadJobNotes(jobNum);
}

async function refreshLockStatus() {
  $("overrideMessage").textContent = "Refreshing lock status...";
  $("overrideMessage").className = "message";
  const preservedInputs = snapshotMeasurementInputs();
  const preservedMachineCounter = machineCounterValue();
  state.preserveInspectionEntriesUntil = Date.now() + 10000;
  try {
    await refreshContextDataWithoutClearingEntries();
    restoreMachineCounterValue(preservedMachineCounter);
    restoreMeasurementInputSnapshot(preservedInputs);
    if (state.activeLock) {
      $("overrideMessage").textContent = "Lock is still active. Clear only for User Error, or end the failed inspection for Machine, Tooling, or Material.";
      $("overrideMessage").className = "message error";
    } else {
      $("overrideMessage").textContent = "No active lock found. Inspection entry is available again.";
      $("overrideMessage").className = "message ok";
    }
  } catch (error) {
    $("overrideMessage").textContent = "Lock status was not refreshed. " + readableError(error);
    $("overrideMessage").className = "message error";
  }
}

function resetLockForm() {
  $("overrideUserName").value = canCurrentUserOverride() ? state.user.userName : "";
  $("overridePassword").value = "";
  $("causeCategory").value = "";
  $("causeText").value = "";
  $("solutionText").value = "";
  $("overrideMessage").textContent = "Unlock form reset.";
  $("overrideMessage").className = "message";
  updateLockCategoryActions();
}

function canCurrentUserOverride() {
  const lock = state.activeLock || state.pendingClearLock;
  return state.user?.permissions?.includes("CanOverrideDriftLock") === true || isArchonSystemManager(state.user) ||
    (hasPermission("CanEnterInspections") && String(lock?.operatorUserId || "").toLowerCase() === String(state.user?.userName || "").toLowerCase());
}

function restoreMachineCounterValue(value) {
  if (value !== null && value !== undefined && value !== "") {
    $("machineCounter").value = value;
  }
}

function isArchonSystemManager(user) {
  return user?.roles?.some(role => role.toLowerCase() === "god") === true;
}

function hasPermission(permission) {
  return state.user?.permissions?.includes(permission) === true;
}

function canManageSetup() {
  return canManageInspectionSetup() || canManageMachines() || canManageUsers() || canManageRules() || canArchiveData();
}

function canManageInspectionSetup() {
  return hasPermission("CanManageInspectionPlans");
}

function canManageMachines() {
  return hasPermission("CanManageInspectionPlans");
}

function canManageUsers() {
  return hasPermission("CanManageUsers");
}

function canManageRules() {
  return hasPermission("CanManageInspectionPlans");
}

function canImportSetupData() {
  return state.user?.roles?.some(role => role.toLowerCase() === "god") === true && hasPermission("CanImportSetupData");
}

function assignableRoles() {
  return canArchiveData()
    ? state.roles
    : state.roles.filter((role) => role.toLowerCase() !== "god");
}

function roleDisplayName(role) {
  return role?.toLowerCase() === "god" ? "System Manager" : role;
}

function formatRoleList(roles) {
  return (roles || []).map(roleDisplayName).join(", ");
}

function changeHistoryQuery(page = 1) {
  const values = {search:$("changeHistorySearch").value.trim(),userName:$("changeHistoryUser").value.trim(),
    area:$("changeHistoryArea").value,partNum:$("changeHistoryPart").value.trim(),
    from:dateTimeLocalValue("changeHistoryFrom"),to:dateTimeLocalValue("changeHistoryTo"),page,pageSize:50};
  return new URLSearchParams(Object.entries(values).filter(([,value])=>value!==null && value!=="")).toString();
}

async function loadChangeHistory(page = 1) {
  if (!canViewChangeHistory()) return;
  const request = (state.changeHistoryRequest || 0) + 1;
  state.changeHistoryRequest = request;
  $("changeHistoryMessage").textContent = "Loading...";
  $("changeHistoryMessage").className = "message";
  try {
    const result = await api(`/admin/change-history?${changeHistoryQuery(page)}`);
    if (request !== state.changeHistoryRequest) return;
    state.changeHistoryPage = result.page;
    $("changeHistoryRows").innerHTML = result.entries.length ? result.entries.map(entry=>{
      const details = entry.changes.map(record=>`<section class="saved-change-record">
        <h3>${escapeHtml([record.partNum,record.operation,record.phase,record.record].filter(Boolean).join(" / "))} <span>${escapeHtml(record.action)}</span></h3>
        <table><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>${record.fields.map(field=>`<tr><td>${escapeHtml(field.field)}</td><td>${escapeHtml(field.before ?? "(blank)")}</td><td>${escapeHtml(field.after ?? "(blank)")}</td></tr>`).join("")}</tbody></table>
      </section>`).join("");
      const first = entry.changes[0];
      const sameRecord = first && entry.changes.every(record=>record.record===first.record && record.partNum===first.partNum);
      const firstField = first?.fields[0];
      const sameField = firstField && entry.changes.every(record=>record.fields.length===1 && record.fields[0].field===firstField.field && record.fields[0].before===firstField.before && record.fields[0].after===firstField.after);
      const recordName = first ? [first.partNum,first.record].filter(Boolean).join(" / ") : "";
      const summary = sameRecord ? `${recordName}${sameField ? `: ${firstField.field} ${firstField.before ?? "(blank)"} -> ${firstField.after ?? "(blank)"}` : `: ${first.action.toLowerCase()}`}${entry.changes.length>1 ? ` (${entry.changes.length} phases)` : ""}` : entry.summary;
      return `<tr><td>${escapeHtml(formatDateTime(entry.savedAt))}</td><td>${escapeHtml(entry.userName)}</td><td>${escapeHtml(entry.changes[0]?.area || entry.source)}</td><td>${details ? `<details><summary>${escapeHtml(summary)}</summary>${entry.reason ? `<p>Reason: ${escapeHtml(entry.reason)}</p>` : ""}${details}</details>` : escapeHtml(entry.summary)}</td></tr>`;
    }).join("") : '<tr><td colspan="4">No saved changes found.</td></tr>';
    $("changeHistoryMessage").textContent = `${result.total} saved change${result.total===1?"":"s"}`;
    $("changeHistoryPager").classList.toggle("hidden", result.total <= result.pageSize);
    $("changeHistoryPrevious").disabled = result.page <= 1;
    $("changeHistoryNext").disabled = result.page * result.pageSize >= result.total;
    $("changeHistoryPage").textContent = `Page ${result.page} of ${Math.max(1,Math.ceil(result.total/result.pageSize))}`;
  } catch (error) {
    if (request !== state.changeHistoryRequest) return;
    $("changeHistoryMessage").textContent = readableError(error);
    $("changeHistoryMessage").className = "message error";
  }
}

async function exportChangeHistory() {
  if (!canViewChangeHistory()) return;
  try {
    const response = await sessionFetch(`/admin/change-history/export.csv?${changeHistoryQuery()}`, {headers:{
      "X-SPCStar-User":state.user.userName,"X-SPCStar-Session":state.user.sessionToken}});
    if (!response.ok) throw new Error(await response.text());
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");link.href=url;link.download=`SPC-Star Change History ${new Date().toISOString().slice(0,10)}.csv`;
    link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  } catch (error) { $("changeHistoryMessage").textContent = readableError(error);$("changeHistoryMessage").className="message error"; }
}

function actingSessionQuery() {
  return `actingUserName=${encodeURIComponent(state.user?.userName || "")}&actingSessionToken=${encodeURIComponent(state.user?.sessionToken || "")}`;
}

function canArchiveData() {
  return hasPermission("CanUseGodMode");
}

function canViewChangeHistory() {
  return hasPermission("CanViewChangeHistory") || canArchiveData();
}

function canAccessAdmin() {
  return canArchiveData() || canViewChangeHistory();
}

function canViewAdminNotes() {
  return canViewChangeHistory();
}

function adminNotesQuery(page = 1) {
  const values = { search: $("adminNotesSearch").value.trim(), partNum: $("adminNotesPart").value.trim(),
    jobNum: $("adminNotesJob").value.trim(), resourceId: $("adminNotesMachine").value.trim(),
    userName: $("adminNotesUser").value.trim(), repliedBy: $("adminNotesRepliedBy").value.trim(), from: dateTimeLocalValue("adminNotesFrom"),
    to: dateTimeLocalValue("adminNotesTo"), page, pageSize: 50 };
  return new URLSearchParams(Object.entries(values).filter(([, value]) => value !== null && value !== "")).toString();
}

function renderNoteReplies(replies = []) {
  return `<div class="note-replies" aria-label="Responses">${replies.map(reply => `<article class="note-reply">
    <div class="note-reply-meta"><strong>${escapeHtml(reply.userName)}</strong><span>${escapeHtml(formatDateTime(reply.timestamp))}</span></div>
    <p class="note-reply-text">${escapeHtml(reply.replyText)}</p>
  </article>`).join("")}</div>`;
}

async function saveAdminNoteReply(event) {
  const form = event.target.closest(".admin-note-reply-form");
  if (!form) return;
  event.preventDefault();
  if (!canViewAdminNotes() || form.dataset.saving === "true") return;
  const input = form.querySelector("textarea");
  const message = form.querySelector(".message");
  const button = form.querySelector('button[type="submit"]');
  const replyText = input.value.trim();
  if (!replyText) { message.textContent = "Enter a response."; message.className = "message error"; return; }
  if (!form.dataset.requestId || form.dataset.sentText !== replyText) form.dataset.requestId = newRequestId();
  form.dataset.sentText = replyText;
  form.dataset.saving = "true";
  button.disabled = true;
  input.readOnly = true;
  message.textContent = "Saving response...";
  message.className = "message";
  try {
    const note = await api(`/admin/job-notes/${encodeURIComponent(form.dataset.noteId)}/replies`, {
      method: "POST", body: JSON.stringify({ replyText, clientRequestId: form.dataset.requestId })
    });
    if (!form.isConnected || !canViewAdminNotes()) return;
    const cell = form.closest("td");
    cell.querySelector(".note-replies").outerHTML = renderNoteReplies(note.replies);
    input.value = "";
    delete form.dataset.requestId;
    delete form.dataset.sentText;
    message.textContent = "Response saved.";
    message.className = "message ok";
  } catch (error) {
    if (!form.isConnected) return;
    message.textContent = readableError(error);
    message.className = "message error";
  } finally {
    form.dataset.saving = "false";
    button.disabled = false;
    input.readOnly = false;
  }
}

async function loadAdminNotes(page = 1) {
  if (!canViewAdminNotes()) return;
  const request = (state.adminNotesRequest || 0) + 1;
  state.adminNotesRequest = request;
  $("adminNotesMessage").textContent = "Loading notes...";
  $("adminNotesMessage").className = "message";
  $("adminNotesRows").replaceChildren();
  $("adminNotesPager").classList.add("hidden");
  try {
    const result = await api(`/admin/job-notes?${adminNotesQuery(page)}`);
    if (request !== state.adminNotesRequest || !canViewAdminNotes()) return;
    state.adminNotesPage = result.page;
    $("adminNotesRows").innerHTML = result.entries.map(note => `<tr>
      <td data-label="Date / Time">${escapeHtml(formatDateTime(note.timestamp))}</td>
      <td data-label="Job">${escapeHtml(note.jobNum)}</td>
      <td data-label="Part">${escapeHtml(note.partNum)}</td>
      <td data-label="Machine">${escapeHtml(note.resourceId)}</td>
      <td data-label="Posted By">${escapeHtml(note.operatorUserId)}</td>
      <td data-label="Note" class="admin-note-text"><div class="admin-note-original">${escapeHtml(note.noteText)}</div>
        ${renderNoteReplies(note.replies)}
        <details class="admin-note-response"><summary>Reply</summary>
          <form class="admin-note-reply-form" data-note-id="${escapeHtml(note.id)}">
            <label>Response<textarea rows="3" maxlength="1000" required></textarea></label>
            <button type="submit" class="secondary compact-button">Send Response</button>
            <p class="message" role="status"></p>
          </form>
        </details>
      </td>
    </tr>`).join("");
    const first = result.total ? (result.page - 1) * result.pageSize + 1 : 0;
    const last = first ? first + result.entries.length - 1 : 0;
    $("adminNotesMessage").textContent = result.total ? `${first}-${last} of ${result.total} notes` : "No notes found.";
    $("adminNotesPager").classList.toggle("hidden", result.total <= result.pageSize);
    $("adminNotesPrevious").disabled = result.page <= 1;
    $("adminNotesNext").disabled = result.page * result.pageSize >= result.total;
    $("adminNotesPage").textContent = `Page ${result.page} of ${Math.max(1, Math.ceil(result.total / result.pageSize))}`;
  } catch (error) {
    if (request !== state.adminNotesRequest) return;
    $("adminNotesMessage").textContent = readableError(error);
    $("adminNotesMessage").className = "message error";
  }
}

function canEditInspectionHistory() {
  return hasPermission("CanEditInspectionHistory");
}

function canViewHistory() {
  return hasPermission("CanExportQAData") || canManageSetup();
}

function canAccessSetup() {
  return canManageInspectionSetup() || canManageMachines() || canManageUsers() || canManageRules();
}

function canAccessNavigation() {
  return canAccessSetup() || canViewHistory() || canArchiveData();
}

function sectionsForPanel(panel) {
  return { setup: ["Inspection", "Users", "Machines", "Rules"], data: ["Ledger", "Quality", "Charts", "Issues", "Cert"], admin: ["Archive", "ChangeHistory", "Notes"] }[panel] || [];
}

function panelForSection(section) {
  return ["setup", "data", "admin"].find(panel => sectionsForPanel(panel).includes(section));
}

function setupSectionAccess(sectionName) {
  return {
    Inspection: canManageInspectionSetup(),
    Machines: canManageMachines(),
    Users: canManageUsers(),
    Rules: canManageRules(),
    Ledger: canViewHistory(),
    Quality: canViewHistory(),
    Charts: canViewHistory(),
    Issues: canViewHistory(),
    Cert: canViewHistory(),
    Archive: canArchiveData(),
    ChangeHistory: canViewChangeHistory(),
    Notes: canViewAdminNotes()
  }[sectionName] === true;
}

function defaultSetupSection(panel = "setup") {
  return sectionsForPanel(panel).find(setupSectionAccess);
}

function setSetupSectionVisibility(sectionName) {
  const historySelected = ["Ledger", "Quality", "Charts", "Issues"].includes(sectionName);
  $("setupHistorySection").classList.toggle("hidden", !historySelected);
  for (const view of ["Ledger", "Quality", "Charts", "Issues"]) {
    $(`history${view}View`).classList.toggle("hidden", view !== sectionName);
    $(`history${view}Tab`).classList.toggle("active", view === sectionName);
  }
  const sections = ["Inspection", "Machines", "Users", "Rules", "Cert", "Archive", "ChangeHistory", "Notes"];
  sections.forEach((section) => {
    $(`setup${section}Section`).classList.toggle("hidden", section !== sectionName);
    $(`setup${section}SectionTab`).classList.toggle("active", section === sectionName);
  });
}

function configureSetupAccess() {
  $("setupTab").classList.toggle("hidden", !canAccessSetup());
  $("dataTab").classList.toggle("hidden", !canViewHistory());
  $("adminTab").classList.toggle("hidden", !canAccessAdmin());
  $("inspectionTab").classList.toggle("hidden", !hasPermission("CanEnterInspections"));
  ["Ledger", "Quality", "Charts", "Issues"].forEach(view => {
    $(`history${view}Tab`).classList.toggle("hidden", !canViewHistory());
  });
  if (!canViewHistory()) $("setupHistorySection").classList.add("hidden");
  ["Inspection", "Machines", "Users", "Rules", "Cert", "Archive", "ChangeHistory", "Notes"].forEach((section) => {
    const hasAccess = setupSectionAccess(section);
    $(`setup${section}SectionTab`).classList.toggle("hidden", !hasAccess);
    if (!hasAccess) {
      $(`setup${section}Section`).classList.add("hidden");
    }
  });
  document.querySelectorAll(".import-only").forEach((element) => {
    element.classList.toggle("hidden", !canImportSetupData());
  });
}

function showPanel(panelName) {
  if (!state.user) return;
  configureSetupAccess();
  const remembered = state.navigationSections?.[panelName];
  const section = sectionsForPanel(panelName).includes(remembered) && setupSectionAccess(remembered)
    ? remembered : defaultSetupSection(panelName);
  if (panelName !== "inspect" && section) {
    showSetupSection(section);
    return;
  }
  if (hasPermission("CanEnterInspections")) setMainPanelVisibility("inspect");
  else if (canViewHistory()) showSetupSection(defaultSetupSection("data"));
}

function setMainPanelVisibility(panelName) {
  state.activePanel = panelName;
  for (const [name, panelId, tabId] of [
    ["inspect", "workPanel", "inspectionTab"], ["setup", "setupPanel", "setupTab"],
    ["data", "dataPanel", "dataTab"], ["admin", "adminPanel", "adminTab"]
  ]) {
    $(panelId).classList.toggle("hidden", name !== panelName);
    $(tabId).classList.toggle("active", name === panelName);
  }
}

function showSetupSection(sectionName) {
  if (!state.user || !setupSectionAccess(sectionName)) return;
  state.setupSection = sectionName;
  const panel = panelForSection(sectionName);
  state.navigationSections ||= {};
  state.navigationSections[panel] = sectionName;
  setMainPanelVisibility(panel);

  if (["Ledger", "Quality", "Charts", "Issues"].includes(sectionName)) {
    syncHistoryFiltersFrom(state.historyView);
    state.historyView = sectionName;
    seedHistoryFiltersFromWorkContext();
    applyHistoryFilters();
  }

  setSetupSectionVisibility(sectionName);
  if (sectionName === "ChangeHistory") loadChangeHistory(1);
  if (sectionName === "Notes") loadAdminNotes(1);
}

function seedHistoryFiltersFromWorkContext() {
  if (!state.historyFilters.partNum) {
    state.historyFilters.partNum = $("partNum").value.trim();
  }

  if (!state.historyFilters.jobNum) {
    state.historyFilters.jobNum = $("jobNum").value.trim();
  }

  if (state.historyFilters.jobNum && !state.historyFilters.partNum) {
    state.historyFilters.partNum = partNumForJob(state.historyFilters.jobNum);
  }
}

function showHistoryView(viewName) {
  showSetupSection(viewName);
}

function dataFilterControls() {
  return {
    Ledger: ["partReviewFilter", "reviewJobNum", "reviewOperationCode", "reviewInspectionPhase", "reviewMachine", "reviewShift", "reviewVariable", "reviewFrom", "reviewTo"],
    Quality: ["qualityPart", "qualityJob", "qualityOperation", "qualityPhase", "qualityMachine", "qualityShift", "qualityVariableFilter", "qualityFrom", "qualityTo"],
    Charts: ["reportPartNum", "reportJobNum", "reportOperationCode", "reportInspectionPhase", "reportResourceId", "reportShift", "reportCharacteristicName", "reportFrom", "reportTo"],
    Issues: ["topIssuesPartNum", "topIssuesJobNum", "topIssuesOperation", "topIssuesPhase", "topIssuesResourceId", "topIssuesShift", "topIssuesCharacteristicName", "topIssuesFrom", "topIssuesTo"]
  };
}

function initializeDataFilters() {
  const labels = ["Part", "Job", "Operation", "Phase", "Machine", "Shift", "Variable", "From", "To"];
  const phases = ["", "Setup", "Startup", "In Process", "Coil Change", "Spool", "End of Spool"];
  const shifts = ["", "1st Half Days", "1st Half Nights", "2nd Half Days", "2nd Half Nights", "5 Day"];
  for (const [view, ids] of Object.entries(dataFilterControls())) {
    const parent = $(ids[0]).closest("form, .review-filter-bar");
    parent.classList.add("data-filter-grid");
    const fields = ids.map((id, index) => {
      const input = $(id);
      let label = input.closest("label");
      if (!label) {
        label = document.createElement("label");
        input.before(label);
        label.append(input);
      }
      for (const node of [...label.childNodes]) if (node.nodeType === Node.TEXT_NODE) node.remove();
      label.prepend(document.createTextNode(labels[index]));
      if (index === 3 || index === 5) {
        const values = index === 3 ? phases : shifts;
        fillSelect(input, values, value => value, value => value || (index === 3 ? "All phases" : "All shifts"));
      }
      input.addEventListener("change", () => {
        syncHistoryFiltersFrom(view);
        applyHistoryFilters();
      });
      if (index < 2) input.addEventListener("input", () => {
        const jobPart = partNumForJob($(ids[1]).value.trim());
        if (index === 1 && jobPart) $(ids[0]).value = jobPart;
        if (index === 0 && jobPart && $(ids[0]).value.trim() &&
            !jobPart.toLowerCase().startsWith($(ids[0]).value.trim().toLowerCase())) $(ids[1]).value = "";
        syncHistoryFiltersFrom(view);
        applyHistoryFilters();
      });
      return label;
    });
    parent.prepend(...fields);
  }
}

function syncHistoryFiltersFrom(source) {
  const ids = dataFilterControls()[source];
  if (!ids) return;
  const keys = ["partNum", "jobNum", "operation", "phase", "machine", "shift", "variable", "from", "to"];
  ids.forEach((id, index) => { state.historyFilters[keys[index]] = $(id).value.trim(); });
  if (state.historyFilters.jobNum && !state.historyFilters.partNum) {
    state.historyFilters.partNum = partNumForJob(state.historyFilters.jobNum);
  }
}

function applyHistoryFilters() {
  const keys = ["partNum", "jobNum", "operation", "phase", "machine", "shift", "variable", "from", "to"];
  for (const [view, ids] of Object.entries(dataFilterControls())) {
    $(ids[0]).value = state.historyFilters.partNum || "";
    $(ids[1]).value = state.historyFilters.jobNum || "";
    refreshDataFilterChoices(view);
    ids.forEach((id, index) => { $(id).value = state.historyFilters[keys[index]] || ""; });
    refreshDataFilterChoices(view);
    const filterKey = JSON.stringify(ids.map(id => $(id).value));
    state.dataFilterKeys ||= {};
    if (state.dataFilterKeys[view] !== filterKey) invalidateDataFilterResults(view);
    state.dataFilterKeys[view] = filterKey;
  }
  refreshReviewJobPartChoices();
}

function invalidateDataFilterResults(view) {
  if (view === "Ledger") {
    $("partReviewList").replaceChildren();
    $("jobReviewPanel").classList.add("hidden");
    $("reviewMessage").textContent = "";
  } else if (view === "Quality") {
    ++state.qualityRequest; ++state.qualityFailureRequest;
    $("qualityLoad").disabled = false;
    $("qualityResults").classList.add("hidden");
    $("qualityMessage").textContent = "";
  } else if (view === "Charts") {
    $("reportChartGrid").replaceChildren();
    $("reportMessage").textContent = "";
  } else if (view === "Issues") {
    $("topIssuesList").replaceChildren();
    $("topIssuesMessage").textContent = "";
  }
}

function refreshDataFilterChoices(view) {
  const ids = dataFilterControls()[view];
  const part = $(ids[0]).value.trim(), job = $(ids[1]).value.trim();
  const choices = workJobPartChoices(job, part);
  for (const [id, rows, key] of [[ids[0], choices.parts, "partNum"], [ids[1], choices.jobs, "jobNum"]]) {
    const listId = `${id}DataOptions`;
    let list = $(listId);
    if (!list) { list = document.createElement("datalist"); list.id = listId; $(id).after(list); }
    $(id).setAttribute("list", listId);
    fillDatalist(list, rows, row => row[key]);
  }
  const plans = (state.snapshot?.inspectionPlans || []).filter(plan => !part || plan.partNum.toLowerCase() === part.toLowerCase());
  const operations = [...new Map(plans.map(plan => [operationKeyFor(plan), plan])).values()];
  const operation = $(ids[2]), previous = operation.value;
  fillSelect(operation, [{processCode:"", operationSeq:"", processDescription:"All operations"}, ...operations],
    row => row.processCode ? operationKeyFor(row) : "", row => row.processCode ? `${operationLabelFor(row)} / ${row.operationSeq}` : row.processDescription);
  operation.value = [...operation.options].some(option => option.value === previous) ? previous : "";
  const machine = $(ids[4]), oldMachine = machine.value;
  fillSelect(machine, [{resourceId:"", description:"All machines"}, ...(state.snapshot?.resources || [])], row => row.resourceId, row => row.resourceId || row.description);
  machine.value = oldMachine;
  const names = [...new Set(plans.filter(plan => (!operation.value || operationKeyFor(plan) === operation.value) &&
    (!$(ids[3]).value || normalizeInspectionPhase(plan.inspectionPhase) === normalizeInspectionPhase($(ids[3]).value)))
    .sort((a,b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)).map(plan => plan.characteristicName))];
  const listId = `${ids[6]}DataOptions`;
  let list = $(listId);
  if (!list) { list = document.createElement("datalist"); list.id = listId; $(ids[6]).after(list); }
  $(ids[6]).setAttribute("list", listId);
  fillDatalist(list, names, name => name);
}

function dataReviewRequest(view) {
  const ids = dataFilterControls()[view];
  const [processCode, seq] = $(ids[2]).value.split("|");
  return {
    partNum: $(ids[0]).value.trim() || null, jobNum: $(ids[1]).value.trim() || null,
    processCode: processCode || null, operationSeq: seq ? Number(seq) : null,
    inspectionPhase: $(ids[3]).value || null, resourceId: $(ids[4]).value || null,
    operatorShift: $(ids[5]).value || null, characteristicName: $(ids[6]).value.trim() || null,
    from: dateTimeLocalValue(ids[7]), to: dateTimeLocalValue(ids[8])
  };
}

function ledgerReviewQuery() {
  const query = dataReviewRequest("Ledger");
  query.shift = query.operatorShift;
  return new URLSearchParams(Object.entries(query).filter(([,value]) => value !== null)).toString();
}

function partNumForJob(jobNum) {
  return state.snapshot?.jobs?.find((job) => job.jobNum.toLowerCase() === jobNum.toLowerCase())?.partNum || "";
}

async function logout() {
  if (state.user) {
    try {
      await fetch("/auth/logout", { method: "POST", headers: {
        "X-SPCStar-User": state.user.userName, "X-SPCStar-Session": state.user.sessionToken
      }});
    } catch { /* Always clear this browser's sign-in, including while offline. */ }
  }
  $("sessionSignInDialog").close();
  state.sessionInvalid = false;
  disconnectSerialDevice();
  clearSavedSession();
  clearSavedWorkContext();
  clearSavedInspectionDrafts();
  state.user = null;
  state.adminNotesRequest = (state.adminNotesRequest || 0) + 1;
  state.adminNotesPage = 1;
  $("adminNotesRows").replaceChildren();
  $("adminNotesMessage").textContent = "";
  $("adminNotesFilterForm").querySelectorAll("input").forEach(input => { input.value = ""; });
  state.snapshot = null;
  state.contexts = [];
  state.selectedPlans = [];
  state.jobNotes = [];
  state.trendCharacteristic = "";
  state.activeLock = null;
  state.inspectionDrafts = new Map();
  state.users = [];
  state.roles = [];
  state.currentShift = $("loginShift").value;
  document.body.classList.add("login-active");
  setStatus($("userBadge"), "Not signed in");
  $("logoutButton").classList.add("hidden");
  $("navTabs").classList.add("hidden");
  $("loginPanel").classList.remove("hidden");
  $("workPanel").classList.add("hidden");
  $("setupPanel").classList.add("hidden");
  $("dataPanel").classList.add("hidden");
  $("adminPanel").classList.add("hidden");
  $("inspectionTab").classList.add("active");
  $("setupTab").classList.remove("active");
  $("dataTab").classList.remove("active");
  $("adminTab").classList.remove("active");
  state.activePanel = "inspect";
  state.navigationSections = {};
  $("password").value = "";
  renderEmptyContext();
}

function clearWorkContext() {
  state.contexts = [];
  state.selectedPlans = [];
  state.jobNotes = [];
  state.trendCharacteristic = "";
  state.activeLock = null;
  renderEmptyContext();
}

function clearSelectedWorkContext() {
  clearSavedWorkContext();
  clearWorkContext();
}

async function loadSetupAdmin() {
  configureSetupAccess();
  if (canManageUsers()) {
    state.roles = await api("/setup/roles");
    state.users = await api("/setup/users");
    fillSelect($("setupRole"), assignableRoles(), (role) => role, roleDisplayName);
    renderUserProductGroupPicker();
    renderUsers();
  }
}

function renderPartReviewControls() {
  $("partReviewFilter").placeholder = "Part number";
  refreshReviewJobPartChoices();
  refreshQualityChoices();
}

function refreshQualityChoices() {
  refreshDataFilterChoices("Quality");
}

async function loadPartQuality(event) {
  event?.preventDefault();
  const request = ++state.qualityRequest;
  ++state.qualityFailureRequest;
  const partNum = $("qualityPart").value.trim();
  if (!partNum) return;
  const [processCode, operationSeq] = $("qualityOperation").value.split("|");
  $("qualityLoad").disabled = true;
  $("qualityMessage").textContent = "Loading part quality...";
  $("qualityMessage").className = "message";
  $("qualityResults").classList.add("hidden");
  try {
    const query = dataReviewRequest("Quality");
    const result = await api("/history/part-quality", {method:"POST",body:JSON.stringify(query)});
    if (request !== state.qualityRequest) return;
    state.qualityResult = result; state.qualityVariable = "";
    state.qualityQuery = query;
    fillSelect($("qualityFailureVariable"), [{key:"",name:"Select a variable"}, ...result.variables], row => row.key,
      row => row.key ? `${row.name} / ${row.processCode} ${row.operationSeq} (${row.failed})` : row.name);
    $("qualityFailureMessage").textContent = "";
    $("qualityResults").classList.remove("hidden");
    $("qualityPartHeading").textContent = `${result.partNum} / ${result.description}`;
    const totals = [["Finalized Inspections",result.inspections],["Passed",result.passed],["Failed",result.failed],["Pass Rate",qualityPercent(result.passRate)]];
    $("qualityTotals").innerHTML = totals.map(([label,value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("");
    const gaps = [];
    if (result.missingReadingLinks) gaps.push(`${result.missingReadingLinks} inspections have missing reading links; variable totals are incomplete.`);
    if (result.unassignedFailures) gaps.push(`${result.unassignedFailures} failures have no recorded failed-variable association.`);
    $("qualityCoverage").textContent = gaps.join(" "); $("qualityCoverage").className = gaps.length ? "message error" : "message";
    $("qualityMessage").textContent = result.inspections ? "" : "No finalized inspections match these filters.";
    renderQualityVariables(); renderQualityFailures();
    if (query.characteristicName && result.variables.length === 1) await loadQualityFailures(result.variables[0].key);
  } catch (error) {
    if (request !== state.qualityRequest) return;
    $("qualityMessage").textContent = readableError(error); $("qualityMessage").className = "message error";
  } finally { if (request === state.qualityRequest) $("qualityLoad").disabled = false; }
}

function qualityPercent(value) {
  return value === null || value === undefined ? "-" : `${Number(value).toLocaleString(undefined,{maximumFractionDigits:2})}%`;
}

function renderQualityVariables() {
  const search = $("qualitySearch").value.trim().toLowerCase();
  const rows = (state.qualityResult?.variables || []).filter(row => `${row.name} ${row.processCode}`.toLowerCase().includes(search));
  $("qualityVariables").innerHTML = rows.length ? rows.map(row => `<tr class="${row.failed ? "quality-failed-variable" : ""}">
    <td><button type="button" class="quality-variable-link" data-quality-variable="${escapeHtml(row.key)}">${escapeHtml(row.name)}</button></td>
    <td>${escapeHtml(row.processCode)} ${row.operationSeq}</td><td>${row.checked}</td><td>${row.failed}</td>
    <td>${qualityPercent(row.failureRate)}</td><td>${row.lastFailure ? formatDateTime(row.lastFailure) : "-"}</td></tr>`).join("") : '<tr><td colspan="6">No matching variables.</td></tr>';
  $("qualityVariables").querySelectorAll("[data-quality-variable]").forEach(button => button.addEventListener("click", () => {
    loadQualityFailures(button.dataset.qualityVariable);
    $("qualityFailuresHeading").scrollIntoView({block:"nearest"});
  }));
}

async function loadQualityFailures(variableKey, page = 1) {
  const request = ++state.qualityFailureRequest;
  state.qualityVariable = variableKey;
  $("qualityFailureVariable").value = variableKey;
  $("qualityFailures").innerHTML = "";
  $("qualityFailurePager").classList.add("hidden");
  $("qualityFailureMessage").textContent = "";
  if (!variableKey || !state.qualityQuery) { renderQualityFailures(); return; }
  $("qualityFailureMessage").textContent = "Loading variable failures...";
  $("qualityFailureMessage").className = "message";
  try {
    const result = await api("/history/part-quality", {method:"POST", body:JSON.stringify({...state.qualityQuery,variableKey,page,pageSize:20})});
    if (request !== state.qualityFailureRequest) return;
    Object.assign(state.qualityResult, {failures:result.failures,matchingFailures:result.matchingFailures,
      failurePage:result.failurePage,failurePageSize:result.failurePageSize});
    $("qualityFailureMessage").textContent = "";
    renderQualityFailures();
  } catch(error) {
    if (request !== state.qualityFailureRequest) return;
    $("qualityFailureMessage").textContent = readableError(error);
    $("qualityFailureMessage").className = "message error";
  }
}

function renderQualityFailures() {
  const result = state.qualityResult;
  if (!result) return;
  const variable = result.variables.find(row => row.key === state.qualityVariable);
  const failures = variable ? result.failures.filter(row => row.variableKeys.includes(variable.key)) : [];
  $("qualityFailuresHeading").textContent = variable ? `${variable.name} / Failed Inspections (${result.matchingFailures})` : "Variable Failures";
  const page = result.failurePage || 1, size = result.failurePageSize || 20, count = variable ? result.matchingFailures : 0;
  $("qualityFailurePager").classList.toggle("hidden", !variable || !count);
  $("qualityFailuresPrevious").disabled = page <= 1;
  $("qualityFailuresNext").disabled = page * size >= count;
  $("qualityFailuresPage").textContent = count ? `${(page-1)*size+1}-${Math.min(page*size,count)} of ${count}` : "";
  if (!variable) { $("qualityFailures").innerHTML = '<p class="empty">No variable selected.</p>'; return; }
  const cleanDetail = text => {
    let detail = String(text || "").trim();
    const prefix = `${variable.name}:`;
    while (detail.toLowerCase().startsWith(prefix.toLowerCase())) detail = detail.slice(prefix.length).trim();
    return detail;
  };
  $("qualityFailures").innerHTML = failures.length ? failures.map(row => `<article class="quality-failure">
    <header class="quality-failure-heading"><strong>${escapeHtml(row.inspectionPhase)} inspection ${row.number} failed</strong><span>Job ${escapeHtml(row.jobNum)} / ${escapeHtml(row.resourceId)} / ${escapeHtml(formatDateTime(row.at))}</span></header>
    <dl class="quality-failure-details">
      <dt>Part / Variable</dt><dd>${escapeHtml(result.partNum || state.qualityQuery?.partNum || "")} / ${escapeHtml(variable.name)}</dd>
      <dt>Inspection Phase</dt><dd>${escapeHtml(row.inspectionPhase || "Not recorded")}</dd>
      <dt>Operation</dt><dd>${escapeHtml(row.processCode)} ${row.operationSeq}</dd>
      <dt>Operator / Shift</dt><dd>${escapeHtml(row.operator)} / ${escapeHtml(row.shift || "Not recorded")}</dd>
      <dt>Machine Counter</dt><dd>${escapeHtml(row.machineCounter ?? "Not recorded")}</dd>
      <dt>Violation</dt><dd>${escapeHtml(cleanDetail(row.detail) || cleanDetail(row.recordedDetail) || "No violation detail recorded")}</dd>
      ${cleanDetail(row.recordedDetail) && cleanDetail(row.detail) && cleanDetail(row.recordedDetail) !== cleanDetail(row.detail) ? `<dt>Failure Description</dt><dd>${escapeHtml(cleanDetail(row.recordedDetail))}</dd>` : ""}
      <dt>Cause Category</dt><dd>${escapeHtml(row.category || "Not recorded")}</dd>
      <dt>Cause Details</dt><dd>${escapeHtml(row.cause || "Not recorded")}</dd>
      <dt>Action Taken</dt><dd>${escapeHtml(row.action || "Not recorded")}</dd>
      <dt>Failure Notes</dt><dd>${escapeHtml(row.reason || "Not recorded")}</dd>
      <dt>Failed Readings</dt><dd>${row.failedReadings.length ? row.failedReadings.map(reading => `${escapeHtml(reading.variable)}: ${escapeHtml(reading.value)} ${escapeHtml(reading.unit)}`).join("<br>") : "No linked failed readings recorded"}</dd>
    </dl></article>`).join("") : '<p class="empty">No recorded failures for this selection.</p>';
}

function refreshReviewJobPartChoices() {
  const choices = workJobPartChoices($("reviewJobNum").value, $("partReviewFilter").value);
  fillDatalist($("reviewJobOptions"), choices.jobs, job => job.jobNum);
  fillDatalist($("reviewPartOptions"), choices.parts, part => part.partNum);
}

function updateReviewJobFromPart() {
  const partNum = $("partReviewFilter").value.trim().toLowerCase();
  const job = (state.snapshot?.jobs || []).find(item =>
    item.jobNum.toLowerCase() === $("reviewJobNum").value.trim().toLowerCase());
  const exactPart = (state.snapshot?.parts || []).some(part => part.partNum.toLowerCase() === partNum);
  if (job && partNum && (exactPart
      ? job.partNum.toLowerCase() !== partNum : !job.partNum.toLowerCase().startsWith(partNum))) {
    $("reviewJobNum").value = "";
  }
  refreshReviewJobPartChoices();
}

function updateReviewPartFromJob() {
  const partNum = partNumForJob($("reviewJobNum").value.trim());
  if (partNum) $("partReviewFilter").value = partNum;
  refreshReviewJobPartChoices();
}

function renderReportControls() {
  refreshReviewOperationChoices();
  refreshReportOperationChoices();
  fillSelect($("reportResourceId"), [{ resourceId: "", description: "All machines" }, ...state.snapshot.resources], (resource) => resource.resourceId, (resource) => resource.resourceId || resource.description);
  fillSelect($("topIssuesResourceId"), [{ resourceId: "", description: "All machines" }, ...state.snapshot.resources], (resource) => resource.resourceId, (resource) => resource.resourceId || resource.description);
  refreshReportCharacteristicChoices();
}

function refreshReviewOperationChoices() {
  refreshDataFilterChoices("Ledger");
}

function refreshReportOperationChoices() {
  refreshDataFilterChoices("Charts");
  refreshReportCharacteristicChoices();
}

async function loadReview() {
  const partNum = $("partReviewFilter").value.trim();
  const jobNum = $("reviewJobNum").value.trim();
  if (!jobNum) {
    $("partReviewList").classList.remove("hidden");
    await renderPartReview();
    $("jobReviewPanel").classList.add("hidden");
    $("reviewMessage").textContent = "";
    $("reviewMessage").className = "message";
    return;
  }

  if (!partNum) {
    $("reviewMessage").textContent = "Select a part before reviewing a job.";
    $("reviewMessage").className = "message error";
    $("jobReviewPanel").classList.add("hidden");
    return;
  }

  try {
    $("partReviewList").classList.add("hidden");
    const query = ledgerReviewQuery();
    const review = await api(`/review/job?${query}`);
    if (query !== ledgerReviewQuery()) return;
    renderJobReview(review);
    $("reviewMessage").textContent = `${jobNum} review loaded.`;
    $("reviewMessage").className = "message ok";
  } catch (error) {
    $("reviewMessage").textContent = readableError(error);
    $("reviewMessage").className = "message error";
    $("jobReviewPanel").classList.add("hidden");
  }
}

function renderSetupEditChoices() {
  const sets = [{ key: "", label: "Create new part setup" }, ...setupInspectionSets().map((set) => ({
    key: set.key,
    label: `${set.partNum} / ${set.productGroup || "General"} / ${set.processCode}`
  }))];
  fillSelect($("setupEditPartSelect"), sets, (set) => set.key, (set) => set.label);
}

function renderGlobalRuleSetting() {
  $("globalAlertRuleSet").value = state.snapshot.settings?.globalAlertRuleSet || "WesternElectric";
  updateRuleDescription();
  loadCustomRuleForm();
}

async function renderPartReview() {
  const container = $("partReviewList");
  const selectedPart = $("partReviewFilter").value;
  if (!selectedPart) {
    container.className = "data-table empty";
    container.textContent = "Select a part to review capability across all jobs.";
    return;
  }

  try {
    const query = ledgerReviewQuery();
    const rows = await api(`/review/part?${query}`);
    if (query !== ledgerReviewQuery()) return;
    renderReviewSummary(rows, container, "No measured-variable data for this part.");
  } catch (error) {
    container.className = "data-table empty";
    container.textContent = readableError(error);
  }
}

function renderJobReview(review) {
  $("jobReviewPanel").classList.remove("hidden");
  renderReviewSummary(review.variableSummary || [], $("jobReviewSummary"), "No summary data for this job.");
  renderReviewMeasurements(review.measurements || [], review.history || [], ledgerDateRange());
}

function renderReviewSummary(rows, container, emptyMessage) {
  if (!rows.length) {
    container.className = "data-table empty";
    container.textContent = emptyMessage;
    return;
  }

  container.className = "data-table review-summary-table";
  container.innerHTML = `
    <div class="data-row header">
      <span>Scope</span><span>Operation</span><span>Phase</span><span>Variable</span><span>Type</span><span>Mean</span><span>Std Dev</span><span>Cpk</span><span>Ppk</span><span>Count</span>
    </div>`;
  rows.forEach((row) => {
    const item = document.createElement("div");
    item.className = "data-row";
    item.innerHTML = `
      <span>${row.jobNum}</span>
      <span>${row.processCode || ""} ${row.operationSeq || ""}</span>
      <span>${row.inspectionPhases || ""}</span>
      <span>${row.characteristicName}</span>
      <span>${row.characteristicType === "Attribute" ? "Accept/Reject" : "Measured"}</span>
      <span>${formatStatisticNumber(row.mean)}</span>
      <span>${formatStatisticNumber(row.stdDev)}</span>
      <span>${capabilityBadge(row.cpk)}</span>
      <span>${capabilityBadge(row.ppk)}</span>
      <span>${row.count}</span>`;
    container.appendChild(item);
  });
}

async function saveReviewMeasurement(id, item) {
  if (!canEditInspectionHistory()) return;
  const row = item.closest(".data-row");
  const value = Number(row.querySelector(".review-measurement-value").value);
  const inspectionPhase = row.querySelector(".review-measurement-phase").value;
  if (!Number.isFinite(value)) {
    $("reviewMessage").textContent = "Measurement value must be numeric.";
    $("reviewMessage").className = "message error";
    return;
  }

  const reason = window.prompt("Enter the reason for changing this inspection entry:");
  if (!reason || !reason.trim()) {
    $("reviewMessage").textContent = "A reason is required when changing inspection history.";
    $("reviewMessage").className = "message error";
    return;
  }

  try {
    await api(`/review/measurements/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ value, inspectionPhase, editedByUserId: state.user.userName, reason: reason.trim() })
    });
    $("reviewMessage").textContent = "Inspection entry updated.";
    $("reviewMessage").className = "message ok";
    await loadReview();
  } catch (error) {
    $("reviewMessage").textContent = readableError(error);
    $("reviewMessage").className = "message error";
  }
}

async function saveReviewMachineCounter(id, item) {
  if (!canEditInspectionHistory()) return;
  const input = item.querySelector(".review-machine-counter-value");
  const rawValue = input?.value.trim() || "";
  const machineCounter = rawValue ? Number(rawValue) : null;
  if (rawValue && (!Number.isInteger(machineCounter) || machineCounter < 0)) {
    $("reviewMessage").textContent = "Machine Counter must be a whole number.";
    $("reviewMessage").className = "message error";
    return;
  }

  const reason = window.prompt("Enter the reason for changing this Machine Counter:");
  if (!reason || !reason.trim()) {
    $("reviewMessage").textContent = "A reason is required when changing inspection history.";
    $("reviewMessage").className = "message error";
    return;
  }

  try {
    await api(`/review/completions/${id}/machine-counter`, {
      method: "PATCH",
      body: JSON.stringify({ machineCounter, editedByUserId: state.user.userName, reason: reason.trim() })
    });
    $("reviewMessage").textContent = "Machine Counter updated.";
    $("reviewMessage").className = "message ok";
    await loadReview();
  } catch (error) {
    $("reviewMessage").textContent = readableError(error);
    $("reviewMessage").className = "message error";
  }
}

function renderReviewMeasurements(measurements, history, dateRange = {}) {
  const container = $("jobReviewMeasurements");
  const filteredHistory = filterLedgerItemsByDate(history || [], dateRange, "timestamp")
    .filter((entry) => entry.entryType !== "Lock");
  const measurementById = new Map((measurements || []).map((measurement) => [String(measurement.id).toLowerCase(), measurement]));
  const jobDataEntries = filteredHistory.filter((entry) => entry.entryType === "JobData");
  const materialEntries = filteredHistory.filter((entry) => entry.entryType === "Material");
  const phaseCompletions = filteredHistory.filter((entry) => entry.entryType === "PhaseComplete");
  const historyRows = filteredHistory
    .filter((entry) => {
      if (entry.entryType === "JobData") {
        return !phaseCompletions.some((completion) => reviewJobDataBelongsToCompletion(entry, completion));
      }

      if (entry.entryType === "Material") {
        return !phaseCompletions.some((completion) => reviewTraceabilityEventBelongsToCompletion(entry, completion));
      }

      return true;
    });
  const rows = [
    ...historyRows.map((entry) => ({ kind: "History", timestamp: entry.timestamp, entry }))
  ].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  if (!rows.length) {
    container.className = "data-table empty";
    container.textContent = "No job history for this job.";
    return;
  }

  container.className = "data-table review-measurement-table";
  container.innerHTML = `
    <div class="data-row header">
      <span>Latest</span><span>Operation</span><span>Phase</span><span>Inspection Item</span><span>Summary / Details</span><span>Machine</span><span>User</span><span></span>
    </div>`;
  rows.forEach((row) => {
    if (row.kind === "History") {
      renderReviewHistoryEvent(container, row.entry, measurementById, jobDataEntries, materialEntries);
      return;
    }

    renderReviewMeasurementGroup(container, row.group);
  });
}

function reviewJobDataBelongsToCompletion(jobDataEntry, completionEntry) {
  if (jobDataEntry.entryType !== "JobData" || completionEntry.entryType !== "PhaseComplete") {
    return false;
  }

  if (String(jobDataEntry.partNum || "").toLowerCase() !== String(completionEntry.partNum || "").toLowerCase()) {
    return false;
  }

  if (String(jobDataEntry.resourceId || "").toLowerCase() !== String(completionEntry.resourceId || "").toLowerCase()) {
    return false;
  }

  return new Date(jobDataEntry.timestamp) <= new Date(completionEntry.timestamp);
}

function ledgerDateRange() {
  return {
    from: dateTimeLocalValue("reviewFrom"),
    to: dateTimeLocalValue("reviewTo"),
    operation: $("reviewOperationCode").value,
    shift: $("reviewShift").value,
    inspectionPhase: $("reviewInspectionPhase").value
  };
}

function filterLedgerItemsByDate(items, dateRange, fieldName) {
  const from = dateRange.from ? new Date(dateRange.from) : null;
  const to = dateRange.to ? new Date(dateRange.to) : null;
  return items.filter((item) => {
    const date = new Date(item[fieldName]);
    if (Number.isNaN(date.getTime())) {
      return true;
    }

    return (!from || date >= from) && (!to || date <= to) &&
      ledgerItemMatchesOperation(item, dateRange.operation) &&
      ledgerItemMatchesPhase(item, dateRange.inspectionPhase) &&
      (!dateRange.shift || String(item.operatorShift || "").toLowerCase() === dateRange.shift.toLowerCase());
  });
}

function ledgerItemMatchesOperation(item, operationFilter) {
  if (!operationFilter) {
    return true;
  }
  const operation = operationDisplayForLedgerItem(item);
  return operation.toLowerCase() === operationFilter.replace("|", " ").toLowerCase();
}

function ledgerItemMatchesPhase(item, phaseFilter) {
  if (!phaseFilter) {
    return true;
  }
  const phase = normalizeInspectionPhase(item.inspectionPhase || item.newInspectionPhase || "");
  return phase.toLowerCase() === normalizeInspectionPhase(phaseFilter).toLowerCase();
}

function operationDisplayForLedgerItem(item) {
  if (item.processCode) {
    return `${item.processCode} ${item.operationSeq || ""}`.trim();
  }
  return "";
}

function reviewTraceabilityEventBelongsToCompletion(traceabilityEntry, completionEntry) {
  if (completionEntry.entryType !== "PhaseComplete") {
    return false;
  }

  if (String(traceabilityEntry.partNum || "").toLowerCase() !== String(completionEntry.partNum || "").toLowerCase()) {
    return false;
  }

  if (String(traceabilityEntry.resourceId || "").toLowerCase() !== String(completionEntry.resourceId || "").toLowerCase()) {
    return false;
  }

  const traceabilityTime = new Date(traceabilityEntry.timestamp);
  const completionTime = new Date(completionEntry.timestamp);
  if (Number.isNaN(traceabilityTime.getTime()) || Number.isNaN(completionTime.getTime())) {
    return false;
  }

  return traceabilityTime <= completionTime &&
    traceabilityTime >= new Date(completionTime.getTime() - 2 * 60 * 1000);
}

function groupReviewMeasurements(measurements) {
  const groups = new Map();
  measurements.forEach((measurement) => {
    const key = [
      measurement.processCode,
      measurement.operationSeq,
      measurement.resourceId,
      reviewMeasurementDateKey(measurement.timestamp),
      normalizeInspectionPhase(measurement.inspectionPhase),
      measurement.characteristicName,
      measurement.characteristicType
    ].join("|");
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(measurement);
  });

  return [...groups.values()].map((items, index) => {
    const sorted = [...items].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    return {
      id: `review-measurement-group-${index}`,
      items: sorted,
      latest: sorted[0],
      summary: reviewMeasurementGroupSummary(sorted)
    };
  });
}

function reviewMeasurementGroupSummary(items) {
  const latest = items[0];
  const outOfSpec = items.filter((item) => item.isOutOfSpec).length;
  const outOfControl = items.filter((item) => item.isOutOfControl).length;
  if (latest.characteristicType === "Attribute") {
    const accepted = items.filter((item) => Number(item.value) === 1).length;
    const rejected = items.length - accepted;
    return `${items.length} entries · Accept ${accepted} · Reject ${rejected}${outOfSpec ? ` · ${outOfSpec} out of spec` : ""}`;
  }

  const values = items.map((item) => Number(item.value)).filter(Number.isFinite);
  const mean = values.reduce((total, value) => total + value, 0) / Math.max(values.length, 1);
  const min = values.length ? Math.min(...values) : null;
  const max = values.length ? Math.max(...values) : null;
  const flags = [
    outOfSpec ? `${outOfSpec} out of spec` : "",
    items.some((item) => item.isWatch) ? "Watch" : "",
    outOfControl ? `${outOfControl} out of control` : ""
  ].filter(Boolean).join(" · ");
  return `${items.length} entries · Mean ${formatStatisticNumber(mean)} · Range ${formatNumber(min)} - ${formatNumber(max)}${flags ? ` · ${flags}` : ""}`;
}

function reviewMeasurementDateKey(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toISOString().slice(0, 10);
}

function renderReviewMeasurementGroup(container, group) {
  const measurement = group.latest;
  const machines = [...new Set(group.items.map((item) => item.resourceId))];
  const users = [...new Set(group.items.map((item) => item.operatorShift ? `${item.operatorUserId} (${item.operatorShift})` : item.operatorUserId))];
  const item = document.createElement("div");
  item.className = `data-row review-measurement-group-row ${group.items.some((entry) => entry.isOutOfSpec) ? "measurement-out-spec" : group.items.some((entry) => entry.isWatch) ? "measurement-watch" : group.items.some((entry) => entry.isOutOfControl) ? "measurement-out-control" : ""}`;
  item.innerHTML = `
    <span>${formatDateTime(measurement.timestamp)}</span>
    <span>${escapeHtml(measurement.processCode)} ${measurement.operationSeq}</span>
    <span>${escapeHtml(measurement.inspectionPhase)}</span>
    <span>${escapeHtml(measurement.characteristicName)}<small>${escapeHtml(measurement.characteristicType === "Attribute" ? "Accept/Reject" : "Measured")}</small></span>
    <span>${escapeHtml(group.summary)}</span>
    <span>${escapeHtml(machines.join(", "))}</span>
    <span>${escapeHtml(users.slice(0, 2).join(", "))}${users.length > 2 ? `<small>${users.length - 2} more</small>` : ""}</span>
    <span><button type="button" class="secondary compact-button">Details</button></span>`;
  item.querySelector("button").addEventListener("click", () => toggleReviewMeasurementGroup(container, group.id));
  container.appendChild(item);
  group.items.forEach((entry) => renderReviewMeasurementDetail(container, group.id, entry));
}

function toggleReviewMeasurementGroup(container, groupId) {
  const rows = container.querySelectorAll(`[data-review-group="${groupId}"]`);
  const shouldShow = [...rows].some((row) => row.classList.contains("hidden"));
  rows.forEach((row) => row.classList.toggle("hidden", !shouldShow));
}

function renderReviewMeasurementDetail(container, groupId, measurement) {
  const item = document.createElement("div");
  item.dataset.reviewGroup = groupId;
  item.className = `data-row review-measurement-detail-row hidden ${measurement.isOutOfSpec ? "measurement-out-spec" : measurement.isWatch ? "measurement-watch" : measurement.isOutOfControl ? "measurement-out-control" : ""}`;
  item.innerHTML = `
    <span>${formatDateTime(measurement.timestamp)}</span>
    <span>${escapeHtml(measurement.processCode)} ${measurement.operationSeq}</span>
    <span>
      ${canEditInspectionHistory() ? `<select class="review-measurement-phase">
        <option value="Startup" ${measurement.inspectionPhase === "Startup" ? "selected" : ""}>Startup</option>
        <option value="Setup" ${measurement.inspectionPhase === "Setup" ? "selected" : ""}>Setup</option>
        <option value="In Process" ${measurement.inspectionPhase === "In Process" ? "selected" : ""}>In Process</option>
        <option value="Spool" ${normalizeInspectionPhase(measurement.inspectionPhase) === "Spool" ? "selected" : ""}>Spool</option>
      </select>` : escapeHtml(measurement.inspectionPhase)}
    </span>
    <span>${escapeHtml(measurement.characteristicName)}${measurement.sampleLabel ? `<small>${escapeHtml(measurement.sampleLabel)}</small>` : ""}${measurement.isWatch ? `<small class="status-text warn">Watch: ${escapeHtml(measurement.watchReason)}</small>` : ""}</span>
    <span>${reviewMeasurementValueControl(measurement)}</span>
    <span>${escapeHtml(measurement.resourceId)}${measurement.isOutOfSpec ? ` <strong class="status-text bad">Out of spec</strong>` : measurement.isOutOfControl ? ` <strong class="status-text warn">Out of control</strong>` : ""}</span>
    <span>${escapeHtml(measurement.operatorUserId)}${measurement.operatorShift ? ` (${escapeHtml(measurement.operatorShift)})` : ""}</span>
    <span>${canEditInspectionHistory() ? '<button type="button" class="secondary compact-button">Save</button>' : ""}</span>`;
  item.querySelector("button")?.addEventListener("click", () => saveReviewMeasurement(measurement.id, item));
  container.appendChild(item);
}

function renderReviewHistoryEvent(container, entry, measurementById = new Map(), jobDataEntries = [], materialEntries = []) {
  if (entry.entryType === "Lock") return;
  const item = document.createElement("div");
  item.className = `data-row review-history-event-row ${entry.entryType === "Lock" ? "measurement-out-control" : ""} ${entry.entryType === "MeasurementEdit" ? "measurement-edit-history" : ""} ${entry.entryType === "PhaseComplete" ? "phase-complete-history-row" : ""} ${entry.entryType === "InspectionFailed" ? "measurement-out-spec" : ""}`;
  const completionMeasurements = inspectionCompletionMeasurements(entry, measurementById);
  const completionJobData = inspectionCompletionJobData(entry, jobDataEntries);
  const completionMaterials = inspectionCompletionMaterials(entry, materialEntries);
  const completionMetadata = inspectionCompletionMetadata(entry);
  const completionGroupId = `review-inspection-completion-${entry.id}`;
  const details = entry.entryType === "Lock"
    ? lockHistoryText(entry)
    : entry.entryType === "Material"
      ? materialHistoryText(entry)
      : entry.entryType === "JobData"
        ? jobDataHistoryText(entry)
        : entry.entryType === "PhaseComplete"
          ? phaseCompletionHistoryText(entry)
          : entry.entryType === "InspectionFailed"
            ? failedInspectionHistoryText(entry)
            : entry.entryType === "MeasurementEdit"
              ? measurementEditHistoryText(entry)
              : entry.entryType === "MachineCounterEdit"
                ? machineCounterEditHistoryText(entry)
                : entry.noteText;
  const action = entry.entryType === "Material" && canEditMaterialLots()
    ? `<button type="button" class="secondary compact-button" data-action="edit-material-lot">Edit Lot</button>`
    : completionMeasurements.length || completionJobData.length || completionMaterials.length || completionMetadata.length
      ? `<button type="button" class="secondary compact-button" data-action="details">Details</button>`
      : "";
  item.innerHTML = `
    <span>${formatDateTime(entry.timestamp)}</span>
    <span>${escapeHtml(operationDisplayForLedgerItem(entry) || "-")}</span>
    <span>${escapeHtml(entry.inspectionPhase || entry.newInspectionPhase || "-")}</span>
    <span>${escapeHtml(historyEntryTitle(entry))}</span>
    <span>${escapeHtml(details || "")}${entry.entryType === "Note" && entry.noteReplies?.length ? renderNoteReplies(entry.noteReplies) : ""}</span>
    <span>${escapeHtml(entry.resourceId || "-")}</span>
    <span>${escapeHtml(historyEntryUser(entry))}</span>
    <span>${action}</span>`;
  item.querySelector("[data-action='details']")?.addEventListener("click", () => toggleReviewMeasurementGroup(container, completionGroupId));
  item.querySelector("[data-action='edit-material-lot']")?.addEventListener("click", () => editMaterialLot(entry, { refreshReview: true }));
  container.appendChild(item);
  completionMetadata.forEach((metadata) => renderReviewCompletionMetadataDetail(container, completionGroupId, metadata, entry));
  completionMaterials.forEach((material) => renderReviewCompletionMaterialDetail(container, completionGroupId, material, entry));
  completionJobData.forEach((jobData) => renderReviewJobDataDetail(container, completionGroupId, jobData, entry));
  completionMeasurements.forEach((measurement) => renderReviewMeasurementDetail(container, completionGroupId, measurement));
}

function inspectionCompletionMetadata(entry) {
  if (entry.entryType !== "PhaseComplete" && entry.entryType !== "InspectionFailed") {
    return [];
  }

  const metadata = [{ label: "Machine Counter", value: entry.machineCounter ?? "" }];
  if (!entry.measurementIds?.length) {
    metadata.push({label: "Inspection Readings", value: "No measurement links were saved with this inspection record."});
  }
  return metadata;
}

function renderReviewCompletionMetadataDetail(container, groupId, metadata, completionEntry) {
  const item = document.createElement("div");
  item.dataset.reviewGroup = groupId;
  item.className = "data-row review-job-data-detail-row hidden";
  const isMachineCounter = canEditInspectionHistory() && metadata.label === "Machine Counter" && completionEntry.entryType === "PhaseComplete";
  item.innerHTML = `
    <span>${formatDateTime(completionEntry.timestamp)}</span>
    <span>${escapeHtml(operationDisplayForLedgerItem(completionEntry) || "-")}</span>
    <span>${escapeHtml(completionEntry.inspectionPhase || "-")}</span>
    <span>${escapeHtml(metadata.label)}<small>Inspection Data</small></span>
    <span>${isMachineCounter
      ? `<input class="review-machine-counter-value" type="number" min="0" step="1" value="${escapeHtml(metadata.value)}">`
      : escapeHtml(metadata.value)}</span>
    <span>${escapeHtml(completionEntry.resourceId || "-")}</span>
    <span>${escapeHtml(historyEntryUser(completionEntry))}</span>
    <span>${isMachineCounter ? `<button type="button" class="secondary compact-button">Save</button>` : ""}</span>`;
  item.querySelector("button")?.addEventListener("click", () => saveReviewMachineCounter(completionEntry.id, item));
  container.appendChild(item);
}

function inspectionCompletionMaterials(entry, materialEntries) {
  if (entry.entryType !== "PhaseComplete") {
    return [];
  }

  return materialEntries
    .filter((material) => reviewTraceabilityEventBelongsToCompletion(material, entry))
    .sort((a, b) => String(a.materialPartNum || "").localeCompare(String(b.materialPartNum || "")));
}

function renderReviewCompletionMaterialDetail(container, groupId, material, completionEntry) {
  const item = document.createElement("div");
  item.dataset.reviewGroup = groupId;
  item.className = "data-row review-job-data-detail-row hidden";
  item.innerHTML = `
    <span>${formatDateTime(material.timestamp)}</span>
    <span>${escapeHtml(operationDisplayForLedgerItem(completionEntry) || "-")}</span>
    <span>${escapeHtml(completionEntry.inspectionPhase || "-")}</span>
    <span>${escapeHtml(material.materialName || material.materialPartNum || "Material")}<small>${escapeHtml(material.materialPartNum || "")}${material.materialDescription ? ` - ${escapeHtml(material.materialDescription)}` : ""}</small></span>
    <span>${escapeHtml(material.newLotNum || "-")}</span>
    <span>${escapeHtml(material.resourceId || completionEntry.resourceId || "-")}</span>
    <span>${escapeHtml(historyEntryUser(material))}</span>
    <span></span>`;
  container.appendChild(item);
}

function inspectionCompletionJobData(entry, jobDataEntries) {
  if (entry.entryType !== "PhaseComplete") {
    return [];
  }

  if (Array.isArray(entry.jobDataEntries)) {
    return [...entry.jobDataEntries].sort((a, b) => String(a.tagName || "").localeCompare(String(b.tagName || "")));
  }

  return jobDataEntries
    .filter((jobData) => reviewJobDataBelongsToCompletion(jobData, entry))
    .sort((a, b) => String(a.tagName || "").localeCompare(String(b.tagName || "")));
}

function renderReviewJobDataDetail(container, groupId, jobData, completionEntry) {
  const item = document.createElement("div");
  const isMaterialLot = isMaterialLotJobDataField(jobData.tagName);
  item.dataset.reviewGroup = groupId;
  item.className = "data-row review-job-data-detail-row hidden";
  item.innerHTML = `
    <span>${formatDateTime(jobData.timestamp)}</span>
    <span>${escapeHtml(operationDisplayForLedgerItem(completionEntry) || "-")}</span>
    <span>${escapeHtml(completionEntry.inspectionPhase || "-")}</span>
    <span>${escapeHtml(jobData.tagName || (isMaterialLot ? "Material" : "Job Data"))}<small>${isMaterialLot ? "Material" : "Job Data"}</small></span>
    <span>${escapeHtml(jobData.tagValue || "-")}</span>
    <span>${escapeHtml(jobData.resourceId || completionEntry.resourceId || "-")}</span>
    <span>${escapeHtml(historyEntryUser(jobData))}</span>
    <span></span>`;
  container.appendChild(item);
}

function inspectionCompletionMeasurements(entry, measurementById) {
  if ((entry.entryType !== "PhaseComplete" && entry.entryType !== "InspectionFailed") || !Array.isArray(entry.measurementIds)) {
    return [];
  }

  return entry.measurementIds
    .map((id) => measurementById.get(String(id).toLowerCase()))
    .filter(Boolean)
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
}

function reviewMeasurementValueControl(row) {
  if (!canEditInspectionHistory()) return escapeHtml(row.characteristicType === "Attribute" ? (Number(row.value) === 1 ? "Accept" : "Reject") : (row.valueText ?? String(row.value)));
  if (row.characteristicType === "Attribute") {
    return `
      <select class="review-measurement-value">
        <option value="1" ${Number(row.value) === 1 ? "selected" : ""}>Accept</option>
        <option value="0" ${Number(row.value) === 0 ? "selected" : ""}>Reject</option>
      </select>`;
  }

  return `<input class="review-measurement-value" type="number" step="0.00001" value="${escapeHtml(row.valueText ?? String(row.value))}">`;
}


async function loadTopIssues(event) {
  event?.preventDefault();
  try {
    const selectedLimit = Number($("topIssuesLimit").value);
    const filters = dataReviewRequest("Issues");
    const rows = await api("/history/top-issues", {
      method: "POST",
      body: JSON.stringify({
        ...filters,
        limit: Number.isFinite(selectedLimit) ? selectedLimit : 25
      })
    });
    if (JSON.stringify(filters) !== JSON.stringify(dataReviewRequest("Issues"))) return;
    const issueGroups = collapseTopIssueRows(rows);
    renderTopIssues(issueGroups);
    $("topIssuesMessage").textContent = `${issueGroups.length} issue group${issueGroups.length === 1 ? "" : "s"} loaded.`;
    $("topIssuesMessage").className = "message ok";
  } catch (error) {
    $("topIssuesMessage").textContent = readableError(error);
    $("topIssuesMessage").className = "message error";
  }
}

function renderTopIssues(rows) {
  const container = $("topIssuesList");
  if (!rows.length) {
    container.className = "data-table empty";
    container.textContent = "No out-of-spec or rejected-attribute events found for those filters.";
    return;
  }

  container.className = "top-issues-list";
  container.innerHTML = "";
  rows.forEach((row) => {
    const item = document.createElement("div");
    item.className = "top-issue-card";
    const causeCategoryLabel = topBreakdownLabel(row.causeBreakdown, row.causeCategory || "");
    const causeDetailLabel = topBreakdownLabel(row.causeDetailBreakdown, row.causeDetailSummary || "");
    const signalLabel = topBreakdownLabel(row.signalBreakdown, row.signalSummary || ruleLabel(row.ruleTriggered));
    item.innerHTML = `
      <div class="top-issue-summary">
        <div class="top-issue-title">
          <strong>${escapeHtml(row.characteristicName)}</strong>
          <small>Part ${escapeHtml(row.partNum)}</small>
        </div>
        <div class="top-issue-stat">
          <span>Events</span>
          <strong>${row.eventCount}</strong>
          ${row.activeCount ? `<small>${row.activeCount} active</small>` : ""}
        </div>
        <div class="top-issue-stat">
          <span>Scope</span>
          <strong>${row.distinctJobCount} job${row.distinctJobCount === 1 ? "" : "s"}</strong>
          <small>${row.distinctMachineCount} machine${row.distinctMachineCount === 1 ? "" : "s"}</small>
        </div>
        <div class="top-issue-latest">
          <span>Latest</span>
          <strong>${escapeHtml(row.latestJobNum)}</strong>
          <small>${escapeHtml(row.latestResourceId)}${row.latestOperatorShift ? ` / ${escapeHtml(row.latestOperatorShift)}` : ""} / ${formatDateTime(row.latestEventAt)}</small>
        </div>
      </div>
      <div class="top-issue-breakdowns">
        ${renderIssueBreakdown("Signals", row.signalBreakdown, signalLabel)}
        ${renderIssueBreakdown("Cause Categories", row.causeBreakdown, "No dropdown category saved")}
        ${renderIssueBreakdown("Cause Details", row.causeDetailBreakdown, causeDetailLabel || "No cause detail saved")}
        ${renderIssueBreakdown("Last Solutions", row.solutionBreakdown, row.latestSolution || "No solution saved")}
      </div>`;
    container.appendChild(item);
  });
}

function collapseTopIssueRows(rows) {
  const groups = new Map();
  rows.forEach((row) => {
    const key = [
      row.partNum || "",
      row.characteristicName || ""
    ].join("|").toLowerCase();
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, {
        ...row,
        causeCounts: causeCountsFromRow(row),
        causeDetailCounts: causeDetailCountsFromRow(row),
        signalCounts: signalCountsFromRow(row),
        solutionCounts: solutionCountsFromRow(row)
      });
      return;
    }

    existing.eventCount += row.eventCount || 0;
    existing.activeCount += row.activeCount || 0;
    existing.distinctJobCount += row.distinctJobCount || 0;
    existing.distinctMachineCount += row.distinctMachineCount || 0;
    mergeCauseCounts(existing.causeCounts, causeCountsFromRow(row));
    mergeCauseCounts(existing.causeDetailCounts, causeDetailCountsFromRow(row));
    mergeCauseCounts(existing.signalCounts, signalCountsFromRow(row));
    mergeCauseCounts(existing.solutionCounts, solutionCountsFromRow(row));
    existing.causeCategory = topCountLabel(existing.causeCounts, "");
    existing.causeDetailSummary = topCountLabel(existing.causeDetailCounts);
    existing.signalSummary = topCountLabel(existing.signalCounts);

    if (new Date(row.latestEventAt) > new Date(existing.latestEventAt)) {
      existing.latestEventAt = row.latestEventAt;
      existing.latestJobNum = row.latestJobNum;
      existing.latestResourceId = row.latestResourceId;
      existing.latestOperatorShift = row.latestOperatorShift;
      existing.latestDetail = row.latestDetail;
      existing.latestSolution = row.latestSolution;
    } else if (!existing.latestSolution && row.latestSolution) {
      existing.latestSolution = row.latestSolution;
    }
  });

  return [...groups.values()]
    .map((row) => ({
      ...row,
      causeCategory: topCountLabel(row.causeCounts, ""),
      causeDetailSummary: topCountLabel(row.causeDetailCounts),
      signalSummary: row.signalSummary || topCountLabel(row.signalCounts),
      causeBreakdown: breakdownItems(row.causeCounts),
      causeDetailBreakdown: row.causeDetailBreakdown?.length ? row.causeDetailBreakdown : breakdownItems(row.causeDetailCounts),
      signalBreakdown: row.signalBreakdown?.length ? row.signalBreakdown : breakdownItems(row.signalCounts),
      solutionBreakdown: row.solutionBreakdown?.length ? row.solutionBreakdown : breakdownItems(row.solutionCounts)
    }))
    .sort((a, b) =>
      (b.eventCount || 0) - (a.eventCount || 0) ||
      (b.activeCount || 0) - (a.activeCount || 0) ||
      new Date(b.latestEventAt) - new Date(a.latestEventAt));
}

function causeCountsFromRow(row) {
  if (row.causeBreakdown?.length) {
    return countsFromBreakdown(row.causeBreakdown);
  }
  return row.causeCategory
    ? new Map([[row.causeCategory, row.eventCount || 0]])
    : new Map();
}

function causeDetailCountsFromRow(row) {
  if (row.causeDetailBreakdown?.length) {
    return countsFromBreakdown(row.causeDetailBreakdown);
  }
  return new Map([[row.causeDetailSummary || "No cause detail entered", row.eventCount || 0]]);
}

function signalCountsFromRow(row) {
  if (row.signalBreakdown?.length) {
    return countsFromBreakdown(row.signalBreakdown);
  }
  const signal = row.signalSummary || ruleLabel(row.ruleTriggered) || "Unspecified";
  return new Map([[signal, row.eventCount || 0]]);
}

function solutionCountsFromRow(row) {
  if (row.solutionBreakdown?.length) {
    return countsFromBreakdown(row.solutionBreakdown);
  }
  return new Map([[row.latestSolution || "No solution entered", row.eventCount || 0]]);
}

function countsFromBreakdown(items) {
  const counts = new Map();
  items.forEach((item) => {
    const label = item.label || "Unspecified";
    counts.set(label, (counts.get(label) || 0) + (item.count || 0));
  });
  return counts;
}

function mergeCauseCounts(target, source) {
  source.forEach((count, cause) => {
    target.set(cause, (target.get(cause) || 0) + count);
  });
}

function breakdownItems(counts) {
  return [...counts.entries()]
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label, count]) => ({ label, count }));
}

function topCountLabel(counts, fallback = "Unspecified") {
  const items = breakdownItems(counts);
  if (!items.length) {
    return fallback;
  }
  return items[0].label;
}

function topBreakdownLabel(items, fallback) {
  return items?.length ? items[0].label : fallback;
}

function renderIssueBreakdown(title, items = [], emptyLabel = "Unspecified") {
  const rows = items.length ? items : (emptyLabel ? [{ label: emptyLabel, count: 0 }] : []);
  if (!rows.length) {
    return "";
  }
  return `
    <section class="issue-breakdown-panel">
      <h4>${escapeHtml(title)}</h4>
      <div class="issue-breakdown-list">
        ${rows.map((item) => `
          <div class="issue-breakdown-row">
            <span>${escapeHtml(item.label)}</span>
            <strong>${item.count}</strong>
          </div>`).join("")}
      </div>
    </section>`;
}

async function exportLedgerXlsx() {
  const partNum = $("partReviewFilter").value.trim();
  const jobNum = $("reviewJobNum").value.trim();
  if (!partNum && !jobNum) {
    $("reviewMessage").textContent = "Enter a part or job before exporting ledger history.";
    $("reviewMessage").className = "message error";
    return;
  }

  try {
    const response = await sessionFetch("/exports/history-ledger.xlsx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partNums: partNum ? [partNum] : [],
        jobNums: jobNum ? [jobNum] : [],
        from: dateTimeLocalValue("reviewFrom"),
        to: dateTimeLocalValue("reviewTo"),
        operation: $("reviewOperationCode").value || null,
        inspectionPhase: $("reviewInspectionPhase").value || null,
        shift: $("reviewShift").value || null,
        resourceId: $("reviewMachine").value || null,
        characteristicName: $("reviewVariable").value.trim() || null
      })
    });
    if (!response.ok) {
      throw new Error(await response.text());
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = ledgerExportFileName(partNum, jobNum);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    $("reviewMessage").textContent = "Ledger export created.";
    $("reviewMessage").className = "message ok";
  } catch (error) {
    $("reviewMessage").textContent = readableError(error);
    $("reviewMessage").className = "message error";
  }
}

function ledgerExportFileName(partNum, jobNum) {
  const scope = jobNum || partNum || "History";
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
  return `SPC-Star Ledger ${scope} ${stamp}.xlsx`;
}

async function runReport(event) {
  event.preventDefault();
  try {
    const filters = dataReviewRequest("Charts");
    const baseRequest = reportRequest(null);
    const candidates = reportCharacteristicCandidates();
    const results = [];
    for (const characteristicName of candidates) {
      const data = await api("/charts/data", {
        method: "POST",
        body: JSON.stringify({...baseRequest, characteristicName})
      });
      if (data.points.length || $("reportCharacteristicName").value.trim()) {
        results.push({ characteristicName, data });
      }
    }

    if (!results.length) {
      const data = await api("/charts/data", {
        method: "POST",
        body: JSON.stringify({...baseRequest, characteristicName:candidates[0] || null})
      });
      results.push({ characteristicName: candidates[0] || $("reportCharacteristicName").value.trim() || "No matching variable", data });
    }

    if (JSON.stringify(filters) !== JSON.stringify(dataReviewRequest("Charts"))) return;
    renderReportCharts(results);
    const pointCount = results.reduce((total, result) => total + result.data.points.length, 0);
    $("reportMessage").textContent = `${results.length} chart${results.length === 1 ? "" : "s"} / ${pointCount} point${pointCount === 1 ? "" : "s"} loaded.`;
    $("reportMessage").className = "message ok";
  } catch (error) {
    $("reportMessage").textContent = readableError(error);
    $("reportMessage").className = "message error";
  }
}

function reportRequest(characteristicName) {
  const operation = selectedReportOperation();
  return {
    ...dataReviewRequest("Charts"),
    chartType: "IndividualsMovingRange",
    jobNum: $("reportJobNum").value.trim() || null,
    partNum: $("reportPartNum").value.trim() || null,
    processCode: operation?.processCode || null,
    operationSeq: operation?.operationSeq || null,
    resourceId: $("reportResourceId").value || null,
    characteristicName,
    from: dateTimeLocalValue("reportFrom"),
    to: dateTimeLocalValue("reportTo"),
    inspectionPhase: $("reportInspectionPhase").value || null
  };
}

function reportCharacteristicCandidates() {
  const entered = $("reportCharacteristicName").value.trim();
  if (entered) {
    return [entered];
  }

  return orderedReportCharacteristicNames();
}

function refreshReportCharacteristicChoices() {
  fillDatalist($("reportCharacteristicOptions"), orderedReportCharacteristicNames(), (name) => name);
}

function orderedReportCharacteristicNames() {
  const partFilter = reportPartFilter();
  const operation = selectedReportOperation();
  const phaseFilter = $("reportInspectionPhase").value;
  const plans = state.snapshot.inspectionPlans.filter((plan) =>
    (!partFilter || plan.partNum.toLowerCase() === partFilter.toLowerCase()) &&
    (!operation || operationKeyFor(plan) === operationKeyFor(operation)) &&
    (!phaseFilter || normalizeInspectionPhase(plan.inspectionPhase) === normalizeInspectionPhase(phaseFilter)));
  const names = plans.slice().sort((a, b) =>
    a.partNum.localeCompare(b.partNum, undefined, { numeric: true }) ||
    a.processCode.localeCompare(b.processCode) ||
    (a.operationSeq ?? 0) - (b.operationSeq ?? 0) ||
    (a.displayOrder ?? Number.MAX_SAFE_INTEGER) - (b.displayOrder ?? Number.MAX_SAFE_INTEGER))
    .map((plan) => plan.characteristicName);
  const seen = new Set();
  return names.filter((name) => {
    if (!name || seen.has(name.toLowerCase())) return false;
    seen.add(name.toLowerCase());
    return true;
  });
}

function reportPartFilter() {
  const reportPart = $("reportPartNum").value.trim();
  const reportJob = $("reportJobNum").value.trim();
  const jobPart = state.snapshot.jobs.find((job) => job.jobNum.toLowerCase() === reportJob.toLowerCase())?.partNum || "";
  return reportPart || jobPart;
}

function selectedReportOperation() {
  const value = $("reportOperationCode").value;
  if (!value) {
    return null;
  }

  const [processCode, operationSeqText] = value.split("|");
  return {
    processCode,
    operationSeq: Number(operationSeqText)
  };
}

function renderReportCharts(results) {
  const grid = $("reportChartGrid");
  grid.innerHTML = "";
  results.forEach((result) => {
    const card = document.createElement("section");
    card.className = "report-chart-card";
    card.innerHTML = `
      <h3>${escapeHtml(result.characteristicName)}</h3>
      <canvas class="trend-canvas" width="940" height="260"></canvas>`;
    grid.appendChild(card);
    drawReport(result.data.points, result.data, {
      canvas: card.querySelector("canvas"),
      characteristicName: result.characteristicName
    });
  });
}

function dateTimeLocalValue(id) {
  const value = $(id).value;
  return value ? new Date(value).toISOString() : null;
}

function drawReport(points, data = {}, options = {}) {
  const canvas = options.canvas;
  resetChartPointHover(canvas);
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  const padding = { left: 62, right: 78, top: 58, bottom: 48 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const chartType = $("reportChartType").value;
  drawReportHeader(ctx, width, points, data, chartType, options.characteristicName);
  drawChartFrame(ctx, padding, plotWidth, plotHeight);
  if (!points.length) {
    drawEmptyChartMessage(ctx, width, height);
    return;
  }

  const values = points.map((point) => Number(point.value));
  const limitValues = [data.lowerControlLimit, data.upperControlLimit, data.lowerSpecLimit, data.upperSpecLimit]
    .filter((value) => value !== null && value !== undefined)
    .map(Number);
  const min = Math.min(...values, ...limitValues);
  const max = Math.max(...values, ...limitValues);
  const { low, high } = chartDisplayBounds(min, max,
    isBoxNumberJobDataField(options.characteristicName || $("reportCharacteristicName").value));

  if (chartType === "Histogram") {
    drawHistogram(ctx, points, padding, plotWidth, plotHeight, low, high);
    drawHistogramDetails(ctx, points, padding, plotWidth, plotHeight, low, high);
    return;
  }

  if (chartType === "MovingRange") {
    drawMovingRange(ctx, points, padding, plotWidth, plotHeight);
    drawMovingRangeDetails(ctx, points, padding, plotWidth, plotHeight);
    drawXAxisDetails(ctx, points, padding, plotWidth, plotHeight);
    return;
  }

  const x = (index) => padding.left + (points.length === 1 ? plotWidth / 2 : (index / (points.length - 1)) * plotWidth);
  const y = (value) => padding.top + (1 - ((Number(value) - low) / (high - low))) * plotHeight;
  drawYAxisDetails(ctx, padding, plotWidth, plotHeight, low, high);
  drawXAxisDetails(ctx, points, padding, plotWidth, plotHeight);
  if (chartType === "ControlLimits") {
    drawLimitLine(ctx, y, data.upperControlLimit, "UCL", "#c76508", width, padding);
    drawLimitLine(ctx, y, data.lowerControlLimit, "LCL", "#c76508", width, padding);
    drawLimitLine(ctx, y, data.upperSpecLimit, "USL", "#b42318", width, padding, data.upperSpecLimitText);
    drawLimitLine(ctx, y, data.lowerSpecLimit, "LSL", "#b42318", width, padding, data.lowerSpecLimitText);
  }
  if (chartType === "Run") {
    drawLimitLine(ctx, y, data.mean, "Mean", "#067647", width, padding);
  }
  drawLineSeries(ctx, points, (point, index) => x(index), (point) => y(point.value));
  drawPointValueDetails(ctx, points, (point, index) => x(index), (point) => y(point.value));
}

function drawReportHeader(ctx, width, points, data, chartType, characteristicName) {
  const values = points.map((point) => Number(point.value)).filter(Number.isFinite);
  const stats = values.length ? {
    count: values.length,
    min: Math.min(...values),
    max: Math.max(...values),
    mean: values.reduce((total, value) => total + value, 0) / values.length,
    stdDev: standardDeviation(values)
  } : null;
  const filters = [
    $("reportPartNum").value.trim() || "All parts",
    $("reportJobNum").value.trim() || "All jobs",
    selectedReportOperation() ? $("reportOperationCode").selectedOptions[0]?.textContent || "Selected operation" : "All operations",
    characteristicName || $("reportCharacteristicName").value.trim() || "All variables",
    $("reportInspectionPhase").value || "All phases"
  ].join(" / ");
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 14px Segoe UI, Arial";
  ctx.fillText(`${chartTypeLabel(chartType)} Report`, 12, 20);
  ctx.fillStyle = "#5f6f82";
  ctx.font = "11px Segoe UI, Arial";
  ctx.fillText(filters, 12, 38);
  if (!stats) return;
  const summary = `Count ${stats.count}   Min ${formatNumber(stats.min)}   Max ${formatNumber(stats.max)}   Mean ${formatStatisticNumber(data.mean ?? stats.mean)}   Std Dev ${formatStatisticNumber(stats.stdDev)}`;
  ctx.fillStyle = "#344054";
  ctx.textAlign = "right";
  ctx.fillText(summary, width - 12, 20);
  ctx.textAlign = "left";
}

function drawEmptyChartMessage(ctx, width, height) {
  ctx.fillStyle = "#5f6f82";
  ctx.font = "13px Segoe UI, Arial";
  ctx.textAlign = "center";
  ctx.fillText("No matching data for this report.", width / 2, height / 2);
  ctx.textAlign = "left";
}

function drawYAxisDetails(ctx, padding, plotWidth, plotHeight, low, high) {
  ctx.fillStyle = "#5f6f82";
  ctx.font = "11px Segoe UI, Arial";
  ctx.textAlign = "right";
  for (let index = 0; index <= 4; index++) {
    const value = high - ((high - low) / 4) * index;
    const y = padding.top + (plotHeight / 4) * index;
    ctx.fillText(formatChartNumber(value), padding.left - 8, y + 4);
  }
  ctx.textAlign = "left";
}

function drawXAxisDetails(ctx, points, padding, plotWidth, plotHeight) {
  if (!points.length) return;
  const indexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  ctx.fillStyle = "#5f6f82";
  ctx.font = "10px Segoe UI, Arial";
  ctx.textAlign = "center";
  indexes.forEach((pointIndex) => {
    const x = padding.left + (points.length === 1 ? plotWidth / 2 : (pointIndex / (points.length - 1)) * plotWidth);
    ctx.fillText(formatShortDateTime(points[pointIndex].timestamp), x, padding.top + plotHeight + 20);
  });
  ctx.textAlign = "left";
}

function drawPointValueDetails(ctx, points, xOf, yOf) {
  const shouldLabelAll = points.length <= 18;
  ctx.font = "10px Segoe UI, Arial";
  ctx.textAlign = "center";
  points.forEach((point, index) => {
    if (!shouldLabelAll && index !== 0 && index !== points.length - 1 && !point.hasRuleViolation && !point.isWatch && !point.isFailed) return;
    const x = xOf(point, index);
    const y = yOf(point, index);
    ctx.fillStyle = chartPointColor(point, "#344054");
    ctx.fillText(formatNumber(point.value), x, Math.max(12, y - 8));
  });
  ctx.textAlign = "left";
}

function histogramBins(points, low, high) {
  const values = points.map((point) => Number(point.value));
  const binCount = Math.min(8, Math.max(4, Math.ceil(Math.sqrt(values.length))));
  const binWidth = (high - low) / binCount || 1;
  const bins = Array.from({ length: binCount }, (_, index) => ({
    count: 0,
    low: low + index * binWidth,
    high: low + (index + 1) * binWidth
  }));
  values.forEach((value) => {
    const index = Math.min(binCount - 1, Math.max(0, Math.floor((value - low) / binWidth)));
    bins[index].count += 1;
  });
  return bins;
}

function drawHistogramDetails(ctx, points, padding, plotWidth, plotHeight, low, high) {
  const bins = histogramBins(points, low, high);
  const maxBin = Math.max(...bins.map((bin) => bin.count), 1);
  drawYAxisDetails(ctx, padding, plotWidth, plotHeight, 0, maxBin);
  ctx.fillStyle = "#344054";
  ctx.font = "10px Segoe UI, Arial";
  ctx.textAlign = "center";
  bins.forEach((bin, index) => {
    const x = padding.left + (index + 0.5) * (plotWidth / bins.length);
    const y = padding.top + plotHeight - (bin.count / maxBin) * plotHeight;
    ctx.fillText(String(bin.count), x, y - 5);
    ctx.fillText(`${formatChartNumber(bin.low)}-${formatChartNumber(bin.high)}`, x, padding.top + plotHeight + 18);
  });
  ctx.textAlign = "left";
}

function drawMovingRangeDetails(ctx, points, padding, plotWidth, plotHeight) {
  const ranges = points.map((point) => Number(point.movingRange)).filter(Number.isFinite);
  if (!ranges.length) return;
  const high = Math.max(...ranges, 1) * 1.1;
  drawYAxisDetails(ctx, padding, plotWidth, plotHeight, 0, high);
  ctx.fillStyle = "#344054";
  ctx.font = "10px Segoe UI, Arial";
  ctx.textAlign = "center";
  points.forEach((point, index) => {
    const range = Number(point.movingRange);
    if (!Number.isFinite(range)) return;
    if (points.length > 18 && index !== points.length - 1 && !point.hasRuleViolation && !point.isWatch && !point.isFailed) return;
    const x = padding.left + (points.length === 1 ? plotWidth / 2 : (index / (points.length - 1)) * plotWidth);
    const y = padding.top + (1 - (range / high)) * plotHeight;
    ctx.fillStyle = chartPointColor(point, "#344054");
    ctx.fillText(formatChartNumber(range), x, Math.max(12, y - 8));
  });
  ctx.textAlign = "left";
}

function renderMachines() {
  const list = $("machineList");
  const allMachines = state.snapshot?.resources || [];
  refreshMachineProductGroupFilter();
  const machines = filteredSetupMachines();
  if (!machines.length) {
    list.className = "setup-list empty";
    list.textContent = state.machineProductGroupFilter
      ? "No machines assigned to this product group yet."
      : "No machines configured.";
    if (!allMachines.length) {
      newMachine();
    }
    return;
  }

  list.className = "setup-list";
  list.innerHTML = "";
  machines
    .slice()
    .sort((a, b) => a.resourceId.localeCompare(b.resourceId))
    .forEach((resource) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = `setup-row user-list-row ${state.selectedResourceId.toLowerCase() === resource.resourceId.toLowerCase() ? "selected" : ""}`;
      row.innerHTML = `
        <span>
          <strong>${escapeHtml(resource.resourceId)}</strong>
          <span>${escapeHtml(resource.description || "No description")}</span>
          <small>${escapeHtml(machineProductGroupText(resource))}</small>
        </span>`;
      row.addEventListener("click", () => selectMachine(resource.resourceId));
      list.appendChild(row);
    });

  if (!state.selectedResourceId || !machines.some((resource) => resource.resourceId.toLowerCase() === state.selectedResourceId.toLowerCase())) {
    selectMachine(machines[0].resourceId);
  }
  renderMachineFilterMessage(machines.length, allMachines.length);
}

function selectMachine(resourceId) {
  const resource = state.snapshot?.resources?.find((item) => item.resourceId.toLowerCase() === resourceId.toLowerCase());
  if (!resource) {
    newMachine();
    return;
  }

  state.selectedResourceId = resource.resourceId;
  $("machineDetailTitle").textContent = `Edit ${resource.resourceId}`;
  $("setupResourceId").value = resource.resourceId;
  $("setupOriginalResourceId").value = resource.resourceId;
  $("setupResourceDescription").value = resource.description || "";
  $("setupDeviceProfile").value = resource.deviceProfile || "keyboard";
  $("setupSerialBaudRate").value = String(resource.serialBaudRate || 9600);
  renderMachineProductGroupPicker(resource.productGroups || []);
  $("deleteSelectedMachineButton").disabled = false;
  renderMachines();
}

function newMachine() {
  state.selectedResourceId = "";
  $("machineDetailTitle").textContent = "New Machine";
  $("setupResourceId").value = "";
  $("setupOriginalResourceId").value = "";
  $("setupResourceDescription").value = "";
  $("setupDeviceProfile").value = "keyboard";
  $("setupSerialBaudRate").value = "9600";
  renderMachineProductGroupPicker([]);
  $("deleteSelectedMachineButton").disabled = true;
  renderMachinesWithoutSelection();
}

function renderMachinesWithoutSelection() {
  const selected = state.selectedResourceId;
  state.selectedResourceId = "";
  const list = $("machineList");
  if (!list || !(state.snapshot?.resources || []).length) return;
  list.querySelectorAll(".user-list-row").forEach((row) => row.classList.remove("selected"));
  state.selectedResourceId = selected;
}

async function saveMachine(event) {
  event.preventDefault();
  try {
    const result = await api("/setup/resources", {
      method: "POST",
      body: JSON.stringify({
        resourceId: $("setupResourceId").value.trim(),
        description: $("setupResourceDescription").value.trim(),
        originalResourceId: $("setupOriginalResourceId").value.trim() || null,
        deviceProfile: $("setupDeviceProfile").value,
        serialBaudRate: Number($("setupSerialBaudRate").value),
        productGroups: selectedMachineProductGroups()
      })
    });
    await refreshMachines(result.resourceId);
    $("machineSetupMessage").textContent = "Machine saved.";
    $("machineSetupMessage").className = "message ok";
  } catch (error) {
    $("machineSetupMessage").textContent = readableError(error);
    $("machineSetupMessage").className = "message error";
  }
}

async function deleteSelectedMachine() {
  const resourceId = $("setupOriginalResourceId").value.trim();
  if (!resourceId) {
    return;
  }

  try {
    await api(`/setup/resources/${encodeURIComponent(resourceId)}`, { method: "DELETE" });
    await refreshMachines("");
    newMachine();
    $("machineSetupMessage").textContent = "Machine deleted.";
    $("machineSetupMessage").className = "message ok";
  } catch (error) {
    $("machineSetupMessage").textContent = readableError(error);
    $("machineSetupMessage").className = "message error";
  }
}

async function refreshMachines(selectedResourceId) {
  state.snapshot.resources = await api("/setup/resources");
  state.selectedResourceId = selectedResourceId || "";
  refreshMachineDropdowns();
  renderMachines();
}

function refreshMachineProductGroupFilter() {
  const select = $("machineProductGroupFilter");
  if (!select) return;
  const previous = state.machineProductGroupFilter || select.value || "";
  fillSelect(select, ["", ...productGroups()], (group) => group, (group) => group || "All product groups");
  select.value = [...select.options].some((option) => option.value === previous) ? previous : "";
  state.machineProductGroupFilter = select.value;
}

function filteredSetupMachines() {
  const machines = state.snapshot?.resources || [];
  if (!state.machineProductGroupFilter) {
    return machines;
  }

  return machines.filter((resource) => machineAllowedForProductGroup(resource, state.machineProductGroupFilter));
}

function renderMachineFilterMessage(visibleCount, totalCount) {
  const message = $("machineFilterMessage");
  if (!message) return;
  message.textContent = state.machineProductGroupFilter
    ? `${visibleCount} of ${totalCount} machines available for ${state.machineProductGroupFilter}.`
    : `${totalCount} machines loaded.`;
  message.className = "message";
}

function renderMachineProductGroupPicker(selectedGroups = selectedMachineProductGroups()) {
  const picker = $("setupMachineProductGroups");
  const groups = productGroups();
  if (!groups.length) {
    picker.className = "product-group-picker empty";
    picker.textContent = "No product groups loaded.";
    return;
  }

  const selected = new Set(selectedGroups);
  picker.className = "product-group-picker";
  picker.innerHTML = "";
  groups.forEach((group) => {
    const option = document.createElement("label");
    option.className = "product-group-option";
    option.innerHTML = `
      <input type="checkbox" value="${escapeHtml(group)}">
      <span>${escapeHtml(group)}</span>`;
    option.querySelector("input").checked = selected.has(group);
    picker.appendChild(option);
  });
}

function selectedMachineProductGroups() {
  return [...$("setupMachineProductGroups").querySelectorAll("input[type='checkbox']:checked")]
    .map((input) => input.value);
}

function machineProductGroupText(resource) {
  return resource.productGroups?.length
    ? `Allowed: ${resource.productGroups.join(", ")}`
    : "Allowed: all product groups";
}

function refreshMachineDropdowns() {
  const currentMachine = $("resourceId").value;
  const machines = machinesForSelectedPart();
  fillSelect($("resourceId"), [{ resourceId: "", description: "Select machine" }, ...machines], (resource) => resource.resourceId, (resource) => resource.resourceId || resource.description);
  if (machines.some((resource) => resource.resourceId === currentMachine)) {
    $("resourceId").value = currentMachine;
  } else {
    $("resourceId").value = "";
  }
  renderReportControls();
}

function machinesForSelectedPart() {
  const part = findPart($("partNum").value.trim());
  if (!part) {
    return state.snapshot?.resources || [];
  }

  return machinesForProductGroup(part.productGroup || "General");
}

function machinesForProductGroup(productGroup) {
  return (state.snapshot?.resources || []).filter((resource) => machineAllowedForProductGroup(resource, productGroup));
}

function machineAllowedForProductGroup(resource, productGroup) {
  const group = String(productGroup || "General").trim().toLowerCase();
  const groups = resource.productGroups || [];
  return !groups.length || groups.some((item) => String(item || "").trim().toLowerCase() === group);
}

function usersByAccessLevel(users) {
  const groups = [
    { key: "operator", label: "Operators", users: [] },
    { key: "linetech", label: "Line Techs", users: [] },
    { key: "qa", label: "QA", users: [] },
    { key: "qa - read only", label: "QA - Read only", users: [] },
    { key: "god", label: "System Managers", users: [] }
  ];
  const other = { key: "other", label: "Other / Unassigned", users: [] };
  for (const user of users) {
    const roles = new Set((user.roles || []).map(role => role.toLowerCase()));
    const key = ["god", "qa - read only", "qa", "linetech", "operator"].find(role => roles.has(role));
    (groups.find(group => group.key === key) || other).users.push(user);
  }
  if (other.users.length) groups.push(other);
  groups.forEach(group => group.users.sort((a, b) => a.userName.localeCompare(b.userName, undefined, { sensitivity: "base", numeric: true })));
  return groups;
}

function renderUsers() {
  const list = $("userList");
  if (!state.users.length) {
    list.className = "setup-list empty";
    list.textContent = "No users loaded.";
    renderUserDetail(null);
    return;
  }

  const openGroups = new Map([...list.querySelectorAll("details[data-user-role]")].map(group => [group.dataset.userRole, group.open]));
  list.className = "setup-list";
  list.innerHTML = "";
  const selectedExists = state.users.some((user) => user.userName === state.selectedUserName);
  if (state.selectedUserName && !selectedExists) {
    state.selectedUserName = "";
  }
  usersByAccessLevel(state.users).forEach(group => {
    const branch = document.createElement("details");
    branch.className = "user-access-group";
    branch.dataset.userRole = group.key;
    branch.open = openGroups.get(group.key) === true || group.users.some(user => user.userName === state.selectedUserName);
    const heading = document.createElement("summary");
    heading.innerHTML = `${escapeHtml(group.label)} <span class="user-access-count">${group.users.length}</span>`;
    branch.appendChild(heading);
    group.users.forEach((user) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = `setup-row user-list-row ${user.userName === state.selectedUserName ? "selected" : ""}`;
      row.setAttribute("aria-pressed", String(user.userName === state.selectedUserName));
      const productGroupText = user.productGroups?.length ? user.productGroups.join(", ") : "No product groups assigned";
      const shiftText = user.shift || "Unassigned shift";
      row.innerHTML = `
        <span>
          <strong>${escapeHtml(user.userName)}</strong>
          <span>${escapeHtml(formatRoleList(user.roles))} · ${escapeHtml(shiftText)}</span>
          <small>${escapeHtml(productGroupText)}</small>
        </span>`;
      row.addEventListener("click", () => selectUser(user.userName));
      branch.appendChild(row);
    });
    list.appendChild(branch);
  });

  if (state.selectedUserName) {
    renderUserDetail(state.users.find((user) => user.userName === state.selectedUserName) || null);
  } else {
    renderUserDetail(null);
  }
}

function selectUser(userName) {
  state.selectedUserName = userName;
  const user = state.users.find((item) => item.userName === userName) || null;
  renderUsers();
  renderUserDetail(user);
}

function newUser() {
  state.selectedUserName = "";
  renderUsers();
  renderUserDetail({
    userName: "",
    shift: "",
    roles: [assignableRoles()[0] || ""],
    productGroups: []
  }, true);
}

function renderUserDetail(user, isNew = false) {
  const panel = $("userDetailPanel");
  const hasUser = Boolean(user);
  panel.classList.toggle("empty", !hasUser);
  $("userSetupForm").querySelector(".user-detail-grid").classList.toggle("hidden", !hasUser);
  $("userSetupForm").querySelector(".permission-panel").classList.toggle("hidden", !hasUser);
  $("userDetailTitle").textContent = isNew ? "New User" : hasUser ? user.userName : "Select a user";
  $("userDetailSubtitle").textContent = isNew
    ? "Create the account, set the role, and choose approved product groups."
    : hasUser
      ? "Edit role and product group access. Use reset only when a password is forgotten."
      : "Choose a user from the list or create a new account.";
  $("setupUserName").value = user?.userName || "";
  $("setupUserName").disabled = Boolean(hasUser && !isNew);
  $("setupPassword").value = "";
  $("setupPasswordLabel").classList.toggle("hidden", hasUser && !isNew);
  const role = user?.roles?.[0] || assignableRoles()[0] || "";
  if (role && ![...$("setupRole").options].some((option) => option.value === role)) {
    const option = document.createElement("option");
    option.value = role;
    option.textContent = role;
    option.disabled = true;
    $("setupRole").appendChild(option);
  }
  $("setupRole").value = role;
  setShiftSelection(user?.shift || "");
  setUserProductGroupSelection(user?.productGroups || []);
  $("resetSelectedUserPasswordButton").classList.toggle("hidden", !hasUser || isNew);
  $("deleteSelectedUserButton").classList.toggle("hidden", !hasUser || isNew);
  $("userSetupForm").querySelector("button[type='submit']").classList.toggle("hidden", !hasUser);
}

function setShiftSelection(shift) {
  const select = $("setupShift");
  const normalized = shift || "";
  if (normalized && ![...select.options].some((option) => option.value === normalized)) {
    const option = document.createElement("option");
    option.value = normalized;
    option.textContent = normalized;
    select.appendChild(option);
  }
  select.value = normalized;
}

function renderUserProductGroupPicker(selectedGroups = selectedUserProductGroups()) {
  const picker = $("setupUserProductGroups");
  const groups = productGroups();
  if (!groups.length) {
    picker.className = "product-group-picker empty";
    picker.textContent = "No product groups loaded.";
    return;
  }

  picker.className = "product-group-picker";
  picker.innerHTML = "";
  groups.forEach((group) => {
    const option = document.createElement("label");
    option.className = "product-group-option";
    option.innerHTML = `
      <input type="checkbox" value="${escapeHtml(group)}">
      <span>${escapeHtml(group)}</span>`;
    option.querySelector("input").checked = selectedGroups.includes(group);
    picker.appendChild(option);
  });
}

function selectedUserProductGroups() {
  return [...$("setupUserProductGroups").querySelectorAll("input[type='checkbox']:checked")]
    .map((input) => input.value);
}

function setUserProductGroupSelection(groups) {
  const selected = new Set(groups);
  $("setupUserProductGroups").querySelectorAll("input[type='checkbox']").forEach((input) => {
    input.checked = selected.has(input.value);
  });
}

async function deleteUser(userName) {
  if (!userName) {
    $("userSetupMessage").textContent = "Select a user to delete.";
    $("userSetupMessage").className = "message error";
    return;
  }

  if (!window.confirm(`Delete ${userName}?`)) {
    return;
  }

  try {
    await api(`/setup/users/${encodeURIComponent(userName)}?${actingSessionQuery()}`, { method: "DELETE" });
    $("userSetupMessage").textContent = `${userName} deleted.`;
    $("userSetupMessage").className = "message ok";
    state.selectedUserName = "";
    await loadSetupAdmin();
  } catch (error) {
    $("userSetupMessage").textContent = readableError(error);
    $("userSetupMessage").className = "message error";
  }
}

async function resetUserPassword(userName) {
  if (!userName) {
    $("userSetupMessage").textContent = "Select a user to reset.";
    $("userSetupMessage").className = "message error";
    return;
  }

  const temporaryPassword = window.prompt(`Enter a temporary password for ${userName}:`, "test");
  if (temporaryPassword === null) {
    return;
  }

  try {
    await api("/setup/users/reset-password", {
      method: "POST",
      body: JSON.stringify({ userName, temporaryPassword, actingUserName: state.user?.userName || "", actingSessionToken: state.user?.sessionToken || "" })
    });
    $("userSetupMessage").textContent = `${userName} password reset.`;
    $("userSetupMessage").className = "message ok";
    await loadSetupAdmin();
  } catch (error) {
    $("userSetupMessage").textContent = readableError(error);
    $("userSetupMessage").className = "message error";
  }
}

async function saveUser(event) {
  event.preventDefault();
  const userName = $("setupUserName").value.trim();
  try {
    await api("/setup/users", {
      method: "POST",
      body: JSON.stringify({
        userName,
        password: $("setupPassword").value,
        shift: $("setupShift").value,
        roles: [$("setupRole").value],
        productGroups: selectedUserProductGroups(),
        actingUserName: state.user?.userName || "",
        actingSessionToken: state.user?.sessionToken || ""
      })
    });
    $("setupPassword").value = "";
    $("userSetupMessage").textContent = "User saved.";
    $("userSetupMessage").className = "message ok";
    state.selectedUserName = userName;
    await loadSetupAdmin();
  } catch (error) {
    $("userSetupMessage").textContent = readableError(error);
    $("userSetupMessage").className = "message error";
  }
}

async function importUsersXlsx(event) {
  event.preventDefault();
  if (!canImportSetupData()) {
    $("userImportMessage").textContent = "Import is restricted to System Manager access.";
    $("userImportMessage").className = "message error";
    return;
  }

  const file = $("userImportFile").files[0];
  if (!file) {
    $("userImportMessage").textContent = "Select a user permissions workbook to import.";
    $("userImportMessage").className = "message error";
    return;
  }

  try {
    const formData = new FormData();
    formData.append("file", file);
    const result = await api(`/setup/users/import-xlsx?${actingSessionQuery()}`, {
      method: "POST",
      body: formData
    });
    $("userImportMessage").textContent = `${result.count} users imported.`;
    $("userImportMessage").className = "message ok";
    $("userImportFile").value = "";
    await loadSetupAdmin();
  } catch (error) {
    $("userImportMessage").textContent = readableError(error);
    $("userImportMessage").className = "message error";
  }
}

function setupVariableRowTemplate() {
  // Hidden limit and rule fields preserve saved configuration during unrelated edits.
  return `
    <div class="setup-variable-header">
    <label class="setup-order-field"><span>Order</span><input class="setup-display-order" type="number" min="1" step="1"></label>
    <label class="setup-name-field"><span>Inspection item</span><input class="setup-characteristic-name" required></label>
    <label class="setup-type-field">
      <span>Type</span>
      <select class="setup-characteristic-type">
        <option value=""></option>
        <option value="Variable">Measured</option>
        <option value="Attribute">Accept / Reject</option>
      </select>
    </label>
    <label class="setup-unit-field"><span>Unit</span><input class="setup-unit"></label>
    <div class="setup-row-actions">
      <button type="button" class="secondary setup-icon-button move-variable-up-button" title="Move variable up" aria-label="Move variable up"><img src="/icons/arrow-up.svg" alt="" width="16" height="16"></button>
      <button type="button" class="secondary setup-icon-button move-variable-down-button" title="Move variable down" aria-label="Move variable down"><img src="/icons/arrow-down.svg" alt="" width="16" height="16"></button>
      <button type="button" class="secondary setup-icon-button remove-variable-button" title="Remove variable" aria-label="Remove variable"><img src="/icons/trash.svg" alt="" width="16" height="16"></button>
    </div>
    </div>
    <div class="setup-variable-details">
    <label class="setup-location-field"><span>Requirement / context</span><textarea class="setup-location" rows="2"></textarea></label>
    <label class="setup-method-field"><span>Method / tool</span><textarea class="setup-method" rows="2"></textarea></label>
    </div>
    <div class="setup-variable-settings">
      <input class="setup-lcl" type="hidden">
      <input class="setup-ucl" type="hidden">
      <section class="setup-sampling-fields">
        <h4>Sampling</h4>
        <label class="setup-layout-field"><span>Layout</span><select class="setup-sample-layout"><option value="Standard">Standard</option><option value="FrontBack">Front / Back</option><option value="LowerUpper">Upper / Lower</option></select></label>
        <label class="setup-places-field"><span>Measurements / sample</span><input class="setup-measurements-per-sample" type="number" min="1" step="1" value="1"></label>
      </section>
      <section class="setup-spec-fields">
        <h4>Specification limits</h4>
        <label class="numeric-setup-field"><span>LSL</span><input class="setup-lsl" type="number" step="any"></label>
        <label class="numeric-setup-field"><span>Target</span><input class="setup-nominal" type="number" step="any"></label>
        <label class="numeric-setup-field"><span>USL</span><input class="setup-usl" type="number" step="any"></label>
      </section>
    </div>
    <section class="setup-phase-matrix">
      <h4>Phase requirements</h4>
      <div class="setup-phase-grid">
        <div class="setup-phase-grid-header"><span>Phase</span><span>Use</span><span>Samples / section</span><span>Sampling summary</span><span>Frequency type</span><span>Frequency</span><span>First due</span><span>Unit</span></div>
        ${["Setup", ...INSPECTION_PHASES.filter(phase => phase !== "Setup")].map((phase) => setupPhaseRowTemplate(phase)).join("")}
      </div>
    </section>`;
}

function setupPhaseRowTemplate(phase) {
  return `
    <div class="setup-phase-row" data-phase="${escapeHtml(phase)}">
      <span class="setup-phase-name">${escapeHtml(phase)}</span>
      <input class="setup-phase-required" type="checkbox" aria-label="${escapeHtml(phase)} required">
      <input class="setup-phase-sample-size" type="number" min="1" step="1" aria-label="${escapeHtml(phase)} samples per section">
      <span class="setup-sampling-total" aria-live="polite"></span>
      <select class="setup-phase-frequency-type" aria-label="${escapeHtml(phase)} frequency type">
        <option value=""></option>
        <option value="Quantity">Quantity</option>
        <option value="Time">Time</option>
        <option value="Event">Event</option>
      </select>
      <input class="setup-phase-frequency-value" type="number" min="1" aria-label="${escapeHtml(phase)} frequency">
      <input class="setup-phase-first-due-value" type="number" min="1" aria-label="${escapeHtml(phase)} first due">
      <select class="setup-phase-frequency-unit" aria-label="${escapeHtml(phase)} frequency unit"></select>
      <input class="setup-phase-alert-rule-set" type="hidden" value="GlobalDefault">
    </div>`;
}

function setupJobDataFieldTemplate() {
  return `
    <label><span>Field name</span><input class="setup-job-data-field-name" required></label>
    <label>
      <span>Required</span>
      <select class="setup-job-data-required">
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    </label>
    <button type="button" class="secondary compact-button remove-job-data-field-button">Remove</button>`;
}

function setupMaterialRowTemplate() {
  return `
    <label><span>Material</span><input class="setup-material-name" required></label>
    <label><span>Material part number</span><input class="setup-material-part-num" required></label>
    <label><span>Description</span><input class="setup-material-description" required></label>
    <label>
      <span>Required</span>
      <select class="setup-material-required">
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    </label>
    <button type="button" class="secondary compact-button remove-material-button">Remove</button>`;
}

function addSetupJobDataFieldRow(values = {}) {
  const row = document.createElement("div");
  row.className = "setup-job-data-field-row";
  row.dataset.originalFieldName = values.fieldName || "";
  row.innerHTML = setupJobDataFieldTemplate();
  row.querySelector(".setup-job-data-field-name").value = values.fieldName || "";
  row.querySelector(".setup-job-data-required").value = String(values.isRequired ?? true);
  row.querySelector(".remove-job-data-field-button").addEventListener("click", () => row.remove());
  $("setupJobDataFieldRows").appendChild(row);
}

function addSetupMaterialRow(values = {}) {
  const row = document.createElement("div");
  row.className = "setup-material-row";
  row.dataset.originalMaterialName = values.materialName || "";
  row.innerHTML = setupMaterialRowTemplate();
  row.querySelector(".setup-material-name").value = values.materialName || "";
  row.querySelector(".setup-material-part-num").value = values.materialPartNum || "";
  row.querySelector(".setup-material-description").value = values.materialDescription || "";
  row.querySelector(".setup-material-required").value = String(values.isRequired ?? true);
  row.querySelector(".remove-material-button").addEventListener("click", () => row.remove());
  $("setupMaterialRows").appendChild(row);
}

function addSetupVariableRow(values = {}, type = values.characteristicType || "") {
  const row = document.createElement("div");
  row.className = "setup-variable-row";
  row.dataset.originalCharacteristicName = values.characteristicName || "";
  row.innerHTML = setupVariableRowTemplate();
  row.querySelector(".setup-display-order").value = values.displayOrder ?? "";
  row.querySelector(".setup-characteristic-name").value = values.characteristicName || "";
  row.querySelector(".setup-characteristic-type").value = type;
  row.querySelector(".setup-unit").value = values.unitOfMeasure || "";
  row.querySelector(".setup-location").value = values.location || "";
  row.querySelector(".setup-method").value = values.inspectionMethod || "";
  row.querySelector(".setup-sample-layout").value = values.sampleLayout || "Standard";
  row.querySelector(".setup-measurements-per-sample").value = setupSamplingFromPlan(values).measurementsPerSample;
  row.dataset.samplingConfigured = String(Boolean(values.measurementsPerSample) || !values.characteristicName);
  const samplingChanged = () => { row.dataset.samplingConfigured = "true"; updateSetupSamplingPreview(row); };
  row.querySelector(".setup-sample-layout").addEventListener("change", samplingChanged);
  row.querySelector(".setup-measurements-per-sample").addEventListener("input", samplingChanged);
  row.querySelector(".setup-nominal").value = values.nominalText ?? values.nominal ?? "";
  row.querySelector(".setup-lsl").value = values.lslText ?? values.lsl ?? "";
  row.querySelector(".setup-usl").value = values.uslText ?? values.usl ?? "";
  row.querySelector(".setup-lcl").value = values.lcl ?? "";
  row.querySelector(".setup-ucl").value = values.ucl ?? "";
  row.querySelector(".setup-characteristic-type").addEventListener("change", () => updateSetupVariableType(row));
  row.querySelector(".setup-display-order").addEventListener("change", () => moveSetupVariableRowToPosition(row, Number(row.querySelector(".setup-display-order").value)));
  row.querySelectorAll(".setup-phase-row").forEach((phaseRow) => {
    phaseRow.querySelector(".setup-phase-frequency-type").addEventListener("change", () => updatePhaseFrequencyUnits(phaseRow));
    phaseRow.querySelector(".setup-phase-sample-size").addEventListener("input", samplingChanged);
    phaseRow.querySelector(".setup-phase-required").addEventListener("change", () => updateSetupSamplingPreview(row));
  });
  populatePhaseRows(row, values.phaseSettings || phaseSettingsFromPlan(values));
  row.querySelector(".remove-variable-button").addEventListener("click", () => {
    const container = row.parentElement;
    if (container?.children.length === 1 && container.id === "setupVariableRows") {
      row.querySelectorAll("input, textarea").forEach((input) => { input.value = ""; });
      row.querySelectorAll(".setup-phase-row").forEach((phaseRow) => {
        phaseRow.querySelector(".setup-phase-required").checked = false;
        phaseRow.querySelector(".setup-phase-frequency-type").value = "";
        phaseRow.querySelector(".setup-phase-frequency-value").value = "";
        phaseRow.querySelector(".setup-phase-first-due-value").value = "";
        phaseRow.querySelector(".setup-phase-alert-rule-set").value = "GlobalDefault";
        updatePhaseFrequencyUnits(phaseRow, "");
      });
      updateSetupSamplingPreview(row);
      updateSetupVariableOrderInputs();
      return;
    }
    row.remove();
    updateSetupVariableOrderInputs();
  });
  $("setupVariableRows").appendChild(row);
  row.querySelector(".move-variable-up-button").addEventListener("click", () => moveSetupVariableRow(row, -1));
  row.querySelector(".move-variable-down-button").addEventListener("click", () => moveSetupVariableRow(row, 1));
  updateSetupVariableOrderInputs();
  updateSetupVariableType(row);
}

function setupVariableRowElements() {
  return [...document.querySelectorAll(".setup-variable-row")];
}

function updateSetupVariableOrderInputs() {
  setupVariableRowElements().forEach((row, index) => {
    row.querySelector(".setup-display-order").value = String(index + 1);
  });
}

function moveSetupVariableRow(row, delta) {
  const rows = setupVariableRowElements();
  const currentIndex = rows.indexOf(row);
  const nextIndex = currentIndex + delta;
  if (currentIndex < 0 || nextIndex < 0 || nextIndex >= rows.length) {
    return;
  }

  if (delta < 0) {
    rows[nextIndex].before(row);
  } else {
    rows[nextIndex].after(row);
  }
  updateSetupVariableOrderInputs();
}

function moveSetupVariableRowToPosition(row, requestedPosition) {
  const rows = setupVariableRowElements().filter((item) => item !== row);
  const boundedIndex = Math.max(0, Math.min(rows.length, Math.trunc(requestedPosition || rows.length + 1) - 1));
  if (boundedIndex >= rows.length) {
    $("setupVariableRows").appendChild(row);
  } else {
    rows[boundedIndex].before(row);
  }
  updateSetupVariableOrderInputs();
}

function phaseSettingsFromPlan(plan) {
  if (!plan.inspectionPhase) {
    return [];
  }

  return [{
    inspectionPhase: plan.inspectionPhase,
    sampleSize: plan.sampleSize,
    samplesPerSection: setupSamplingFromPlan(plan).samplesPerSection,
    frequencyType: plan.frequencyType,
    frequencyValue: plan.frequencyValue,
    firstDueValue: plan.firstDueValue,
    frequencyUnit: plan.frequencyUnit,
    alertRuleSet: plan.alertRuleSet
  }];
}

function populatePhaseRows(row, phaseSettings = []) {
  const byPhase = new Map(phaseSettings.map((phase) => [normalizeInspectionPhase(phase.inspectionPhase), phase]));
  row.querySelectorAll(".setup-phase-row").forEach((phaseRow) => {
    const phase = phaseRow.dataset.phase;
    const setting = byPhase.get(normalizeInspectionPhase(phase));
    phaseRow.querySelector(".setup-phase-required").checked = Boolean(setting);
    phaseRow.dataset.originalSampleSize = setting?.sampleSize ?? "";
    phaseRow.querySelector(".setup-phase-sample-size").value = setting?.samplesPerSection ?? "";
    phaseRow.querySelector(".setup-phase-frequency-type").value = setting?.frequencyType || "";
    phaseRow.querySelector(".setup-phase-frequency-value").value = setting?.frequencyValue ?? "";
    phaseRow.querySelector(".setup-phase-first-due-value").value = setting?.firstDueValue ?? "";
    phaseRow.querySelector(".setup-phase-alert-rule-set").value = setting?.alertRuleSet || "GlobalDefault";
    updatePhaseFrequencyUnits(phaseRow, setting?.frequencyUnit || "");
  });
  updateSetupSamplingPreview(row);
}

function setupSamplingFromPlan(plan) {
  const layout = plan.sampleLayout || "Standard";
  const sections = ["FrontBack", "LowerUpper"].includes(layout) ? 2 : 1;
  const measurementsPerSample = Number(plan.measurementsPerSample) || Math.max(inspectionMeasuringPlaces(plan).length, 1);
  const physical = plan.physicalSampleSize ?? (plan.characteristicType === "Attribute" ? physicalSampleQuantity(plan) : Number(plan.sampleSize) / measurementsPerSample);
  const inferred = Number(physical) / sections;
  return {layout, measurementsPerSample, samplesPerSection: plan.samplesPerSection ?? (Number.isInteger(inferred) && inferred > 0 ? inferred : null)};
}

function updateSetupSamplingPreview(row) {
  const layout = row.querySelector(".setup-sample-layout").value;
  const isAttribute = row.querySelector(".setup-characteristic-type").value === "Attribute";
  const placesInput = row.querySelector(".setup-measurements-per-sample");
  if (isAttribute) placesInput.value = "1";
  placesInput.disabled = isAttribute;
  const places = Number(placesInput.value);
  const sections = layout === "Standard" ? 1 : 2;
  row.querySelectorAll(".setup-phase-row").forEach(phaseRow => {
    const total = phaseRow.querySelector(".setup-sampling-total");
    const samples = Number(phaseRow.querySelector(".setup-phase-sample-size").value);
    const enabled = phaseRow.querySelector(".setup-phase-required").checked;
    phaseRow.classList.toggle("phase-enabled", enabled);
    const pieces = sections * samples;
    const entries = isAttribute ? sections : pieces * places;
    const sectionSummary = layout === "FrontBack" ? `${samples} Front + ${samples} Back\n`
      : layout === "LowerUpper" ? `${samples} Upper + ${samples} Lower\n` : "";
    total.textContent = enabled && Number.isInteger(samples) && samples > 0 && Number.isInteger(places) && places > 0
      ? `${sectionSummary}${pieces} ${pieces === 1 ? "piece" : "pieces"} total\n${entries} ${isAttribute ? entries === 1 ? "result" : "results" : entries === 1 ? "reading" : "readings"} total` : "-";
  });
}

function updateSetupVariableType(row) {
  const isAttribute = row.querySelector(".setup-characteristic-type").value === "Attribute";
  const unit = row.querySelector(".setup-unit");
  const nominal = row.querySelector(".setup-nominal");
  const lsl = row.querySelector(".setup-lsl");
  const usl = row.querySelector(".setup-usl");
  const lcl = row.querySelector(".setup-lcl");
  const ucl = row.querySelector(".setup-ucl");
  row.classList.toggle("attribute-row", isAttribute);
  unit.required = false;
  nominal.required = false;
  lsl.required = false;
  usl.required = false;
  if (isAttribute) {
    unit.value = "Accept/Reject";
    nominal.value = "1";
    lsl.value = "0";
    usl.value = "1";
    lcl.value = "";
    ucl.value = "";
  }
  updateSetupSamplingPreview(row);
}

function loadSelectedPartSetup() {
  const key = $("setupEditPartSelect").value;
  if (!key) {
    clearInspectionSetupForm();
    return;
  }

  const set = setupInspectionSets().find((item) => item.key === key);
  if (!set) {
    return;
  }

  $("setupPartNum").value = set.partNum;
  $("setupPartDescription").value = set.partDescription;
  $("setupProductGroup").value = set.productGroup || "General";
  $("setupBlankCode").value = set.blankCode || "";
  $("setupHoleSize").value = set.holeSize || "";
  $("setupProcessCode").value = set.processCode;
  $("setupProcessDescription").value = set.processDescription || set.processCode;
  $("setupOperationSeq").value = String(set.operationSeq || 10);
  state.editingSetup = {
    processCode: set.processCode,
    operationSeq: set.operationSeq || 10
  };
  const groupedPlans = setupVariableGroups(set.plans);
  const firstPlan = groupedPlans[0]?.plans[0] || set.plans[0];
  $("setupInspectionPhase").value = "";
  $("setupSampleSize").value = "";
  $("setupFrequencyType").value = "";
  updateSetupFrequencyUnits();
  $("setupFrequencyValue").value = "";
  $("setupFrequencyUnit").value = "";
  $("setupAlertRuleSet").value = "";
  updateRuleDescription();
  $("setupVariableRows").innerHTML = "";
  groupedPlans.forEach((group) => addSetupVariableRow(group.master, group.master.characteristicType));
  $("setupJobDataFieldRows").innerHTML = "";
  const setupJobDataFields = (state.snapshot.partJobDataFields || [])
    .filter((field) =>
      field.partNum.toLowerCase() === set.partNum.toLowerCase() &&
      jobDataFieldAppliesToSelectedSet(field, { ...set, activePhase: firstPlan.inspectionPhase }) &&
      !isBuiltInOrPartStandardJobData(field.fieldName) &&
      !isRedundantJobDataField(field.fieldName))
    .reduce((unique, field) => {
      const key = String(field.fieldName || "").trim().toLowerCase();
      const existing = unique.get(key);
      if (!existing || (field.displayOrder ?? 0) < (existing.displayOrder ?? 0)) {
        unique.set(key, field);
      }
      return unique;
    }, new Map());
  Array.from(setupJobDataFields.values())
    .forEach((field) => addSetupJobDataFieldRow(field));
  $("setupMaterialRows").innerHTML = "";
  (state.snapshot.partMaterialFields || [])
    .filter((field) =>
      field.partNum.toLowerCase() === set.partNum.toLowerCase())
    .forEach((field) => addSetupMaterialRow(field));
  $("inspectionSetupMessage").textContent = `${set.partNum} loaded for editing.`;
  $("inspectionSetupMessage").className = "message ok";
  state.loadedSetupDraft = { base: inspectionSetupBaseRequest(), variables: setupVariableRows(),
    jobDataFields: setupJobDataFieldRows(), materialFields: setupMaterialRows(), plans: structuredClone(set.plans) };
}

function setupVariableGroups(plans) {
  const groups = new Map();
  // Use one phase as the ordering reference, rather than mixing each variable's
  // first returned phase (whose compacted positions can contradict each other).
  const phaseCounts = new Map();
  plans.forEach(plan => {
    const phase = normalizeInspectionPhase(plan.inspectionPhase);
    phaseCounts.set(phase, (phaseCounts.get(phase) || 0) + 1);
  });
  const phasePriority = ["Setup", "Startup", "In Process", "Coil Change", "Spool", "End of Spool"];
  const phases = [...phaseCounts.keys()].sort((a, b) =>
    phaseCounts.get(b) - phaseCounts.get(a) || phasePriority.indexOf(a) - phasePriority.indexOf(b));
  const orderedPlans = [...plans].sort((a, b) =>
    phases.indexOf(normalizeInspectionPhase(a.inspectionPhase)) - phases.indexOf(normalizeInspectionPhase(b.inspectionPhase)));
  orderedPlans.forEach((plan) => {
    const key = `${plan.characteristicName}|${plan.characteristicType}`.toLowerCase();
    if (!groups.has(key)) {
      groups.set(key, {
        master: {
          ...plan,
          phaseSettings: []
        },
        plans: []
      });
    }
    const group = groups.get(key);
    group.plans.push(plan);
    group.master.phaseSettings.push(phaseSettingsFromPlan(plan)[0]);
  });

  return [...groups.values()]
    .map((group) => {
      group.master.phaseSettings = group.master.phaseSettings
        .filter(Boolean)
        .sort((a, b) => INSPECTION_PHASES.indexOf(normalizeInspectionPhase(a.inspectionPhase)) - INSPECTION_PHASES.indexOf(normalizeInspectionPhase(b.inspectionPhase)));
      return group;
    })
    .sort((a, b) => (a.master.displayOrder ?? 0) - (b.master.displayOrder ?? 0) || a.master.characteristicName.localeCompare(b.master.characteristicName));
}

function clearInspectionSetupForm() {
  state.loadedSetupDraft = null;
  $("inspectionSetupForm").reset();
  $("setupEditPartSelect").value = "";
  state.editingSetup = null;
  $("setupOperationSeq").value = "10";
  $("setupProcessDescription").value = "";
  $("setupSampleSize").value = "";
  $("setupProductGroup").value = "";
  $("setupBlankCode").value = "";
  $("setupHoleSize").value = "";
  $("setupFrequencyType").value = "";
  $("setupFrequencyValue").value = "";
  $("setupFrequencyUnit").value = "";
  $("setupAlertRuleSet").value = "";
  $("setupInspectionPhase").value = "";
  updateRuleDescription();
  updateSetupFrequencyUnits();
  $("setupVariableRows").innerHTML = "";
  $("setupJobDataFieldRows").innerHTML = "";
  $("setupMaterialRows").innerHTML = "";
  $("inspectionSetupMessage").textContent = "";
  $("inspectionSetupMessage").className = "message";
}

function updateRuleDescription() {
  const globalRule = $("globalAlertRuleSet").value || state.snapshot?.settings?.globalAlertRuleSet || "WesternElectric";
  const descriptions = {
    GlobalDefault: `Uses the global default rule set: ${chartTypeLabel(globalRule)}. Change the global rule on the Rules tab, or override only this part when it needs different drift behavior.`,
    WesternElectric: "Applies four active checks: one point beyond a control limit, two of three points near a control limit, four of five points approaching a limit, or eight consecutive points on one side of center.",
    NelsonRules: "Includes the Western Electric checks and adds a six-point rising or falling trend signal.",
    Cusum: "Tracks cumulative deviation from center using one-half sigma as the reference value and five sigma as the action limit.",
    Ewma: "Uses an exponentially weighted moving average with lambda 0.20 and a three-sigma EWMA limit.",
    MovingAverageTrend: "Checks the latest five measurements and triggers when their average is at least one sigma from center.",
    LinearTrendSlope: "Checks the latest six measurements and triggers when the slope is strong enough and total movement is at least one sigma.",
    Custom: "Uses the saved custom protocol from the Rules tab. Click Custom Rule in Rules to review or configure the protocol.",
    SpecLimitOnly: "Locks only when a value is outside the lower or upper specification limit.",
    None: "Records measured values without automatic drift locks. Accept/Reject failures still lock."
  };
  $("setupRuleDescription").textContent = descriptions[$("setupAlertRuleSet").value] || "";
}

async function saveGlobalRule(event) {
  event.preventDefault();
  try {
    const settings = await api("/setup/settings", {
      method: "POST",
      body: JSON.stringify({
        globalAlertRuleSet: $("globalAlertRuleSet").value,
        customDriftRule: customRulePayload()
      })
    });
    state.snapshot.settings = settings;
    $("globalRuleMessage").textContent = "Global rule saved.";
    $("globalRuleMessage").className = "message ok";
    updateRuleDescription();
  } catch (error) {
    $("globalRuleMessage").textContent = readableError(error);
    $("globalRuleMessage").className = "message error";
  }
}

function updatePhaseFrequencyUnits(row, requestedUnit = null) {
  const unitsByType = {
    Quantity: [["Pieces", "Pieces"], ["Box", "Box"]],
    Time: [["Minutes", "Minutes"], ["Hours", "Hours"]],
    Event: [["StartOfJob", "Start of job"], ["MaterialChange", "Material change"], ["ToolChange", "Tool change"], ["Restart", "Restart"]]
  };
  const current = requestedUnit || row.querySelector(".setup-phase-frequency-unit").value;
  const frequencyType = row.querySelector(".setup-phase-frequency-type").value;
  const units = frequencyType ? unitsByType[frequencyType] || [] : [];
  fillSelect(row.querySelector(".setup-phase-frequency-unit"), units, (unit) => unit[0], (unit) => unit[1]);
  if (units.some((unit) => unit[0] === current)) {
    row.querySelector(".setup-phase-frequency-unit").value = current;
  }
}

function loadCustomRuleForm() {
  const rule = state.snapshot?.settings?.customDriftRule || defaultCustomRule();
  $("customRuleName").value = rule.name || "Custom Drift Rule";
  $("customWindowSize").value = String(rule.windowSize || 4);
  $("customDirection").value = ["Above", "Below"].includes(rule.direction) ? rule.direction : "SameSide";
  $("customRuleNotes").value = rule.notes || "";
  const options = { ...defaultCustomWatchOptions(), ...rule.options };
  for (const [id, key] of Object.entries(customWatchFields())) {
    const node = $(id);
    if (node.type === "checkbox") node.checked = options[key];
    else node.value = String(options[key]);
  }
  updateCustomRuleSummary();
}

function defaultCustomWatchOptions() {
  return { enabled: true, trendEnabled: true, nearLimitEnabled: true, repeatedNearLimitEnabled: false,
    zoneMode: "PercentSpan", zonePercent: 10, zoneDistance: 0, repeatedCount: 3, repeatedWindow: 5,
    combination: "Any", resetOnEqual: true, resetOnReversal: true, recoveryInspections: 2 };
}

function customWatchFields() {
  return { customEnabled: "enabled", customTrendEnabled: "trendEnabled", customNearLimitEnabled: "nearLimitEnabled",
    customRepeatedEnabled: "repeatedNearLimitEnabled", customZoneMode: "zoneMode", customZonePercent: "zonePercent",
    customZoneDistance: "zoneDistance", customRepeatedCount: "repeatedCount", customRepeatedWindow: "repeatedWindow",
    customCombination: "combination", customResetOnEqual: "resetOnEqual", customResetOnReversal: "resetOnReversal",
    customRecoveryInspections: "recoveryInspections" };
}

function customWatchOptionsPayload() {
  return Object.fromEntries(Object.entries(customWatchFields()).map(([id, key]) => {
    const node = $(id);
    return [key, node.type === "checkbox" ? node.checked : node.type === "number" ? Number(node.value) : node.value];
  }));
}

function updateCustomRuleSummary() {
  const count = Number($("customWindowSize").value);
  const direction = $("customDirection").value === "Above" ? "the upper specification limit" :
    $("customDirection").value === "Below" ? "the lower specification limit" : "either specification limit";
  const o = customWatchOptionsPayload();
  $("customZonePercentLabel").classList.toggle("hidden", o.zoneMode !== "PercentSpan");
  $("customZoneDistanceLabel").classList.toggle("hidden", o.zoneMode !== "Distance");
  const zone = o.zoneMode === "PercentSpan" ? `${o.zonePercent}% of the specification span` : `${o.zoneDistance} measurement units`;
  const conditions = [];
  if (o.trendEnabled) conditions.push(`${count} ${o.resetOnEqual && o.resetOnReversal ? "consecutive " : "qualifying "}saved samples move toward ${direction}`);
  if (o.nearLimitEnabled) conditions.push(`any valid sample is within ${zone} of ${direction}`);
  if (o.repeatedNearLimitEnabled) conditions.push(`${o.repeatedCount} of ${o.repeatedWindow} saved samples are in that warning zone on the same side`);
  $("customRuleSummary").textContent = !o.enabled ? "Custom Watch rules are disabled. Individual out-of-spec lockouts remain active." :
    !conditions.length ? "No Watch conditions are enabled. Individual out-of-spec lockouts remain active." :
    `Watch when ${conditions.join(o.combination === "All" ? " AND " : " OR ")}. Return to OK after ${o.recoveryInspections} consecutive normal samples moving back toward nominal with all enabled conditions clear. Each side and measuring location is tracked separately, across inspections.`;
}

function defaultCustomRule() {
  return {
    name: "Custom Drift Rule",
    windowSize: 4,
    sigmaThreshold: 1,
    minimumPointsBeyondThreshold: 4,
    direction: "SameSide",
    includeWesternElectric: false,
    warningBehavior: "Warning",
    options: defaultCustomWatchOptions(),
    notes: "Uses consecutive saved samples, with separate sequences for each side and measuring location."
  };
}

function customRulePayload() {
  return {
    name: $("customRuleName").value.trim() || "Custom Drift Rule",
    windowSize: Number($("customWindowSize").value),
    sigmaThreshold: 1,
    minimumPointsBeyondThreshold: Number($("customWindowSize").value),
    direction: $("customDirection").value,
    includeWesternElectric: false,
    warningBehavior: "Warning",
    notes: $("customRuleNotes").value.trim(),
    options: customWatchOptionsPayload()
  };
}

function openRuleDetail(ruleKey) {
  const details = RULE_DETAILS[ruleKey] || RULE_DETAILS.WesternElectric;
  $("ruleDetailTitle").textContent = details.title;
  $("ruleDetailSubtitle").textContent = details.subtitle;
  $("ruleDetailBody").innerHTML = details.body;
  $("customRuleForm").classList.toggle("hidden", ruleKey !== "Custom");
  $("customRuleMessage").textContent = "";
  $("customRuleMessage").className = "message";
  if (ruleKey === "Custom") {
    loadCustomRuleForm();
  }
  $("ruleDetailModal").classList.remove("hidden");
}

function closeRuleDetail() {
  $("ruleDetailModal").classList.add("hidden");
}

function openGettingStarted() {
  $("gettingStartedModal").classList.remove("hidden");
}

function closeGettingStarted() {
  $("gettingStartedModal").classList.add("hidden");
}

async function saveCustomRule(event) {
  event.preventDefault();
  try {
    const settings = await api("/setup/settings", {
      method: "POST",
      body: JSON.stringify({
        globalAlertRuleSet: $("globalAlertRuleSet").value,
        customDriftRule: customRulePayload()
      })
    });
    state.snapshot.settings = settings;
    loadCustomRuleForm();
    $("customRuleMessage").textContent = "Custom drift protocol saved.";
    $("customRuleMessage").className = "message ok";
    $("globalRuleMessage").textContent = "Custom drift protocol saved.";
    $("globalRuleMessage").className = "message ok";
  } catch (error) {
    $("customRuleMessage").textContent = readableError(error);
    $("customRuleMessage").className = "message error";
  }
}

function updateSetupFrequencyUnits() {
  const unitsByType = {
    Quantity: [["Pieces", "Pieces"], ["Box", "Box"]],
    Time: [["Minutes", "Minutes"], ["Hours", "Hours"]],
    Event: [["StartOfJob", "Start of job"], ["MaterialChange", "Material change"], ["ToolChange", "Tool change"], ["Restart", "Restart"]]
  };
  const current = $("setupFrequencyUnit").value;
  const frequencyType = $("setupFrequencyType").value;
  const units = frequencyType ? unitsByType[frequencyType] || [] : [];
  fillSelect($("setupFrequencyUnit"), units, (unit) => unit[0], (unit) => unit[1]);
  if (units.some((unit) => unit[0] === current)) {
    $("setupFrequencyUnit").value = current;
  }
}

function setupVariableRows() {
  return [...document.querySelectorAll(".setup-variable-row")].map((row, index) => ({
    originalCharacteristicName: row.dataset.originalCharacteristicName || null,
    characteristicName: row.querySelector(".setup-characteristic-name").value.trim(),
    characteristicType: row.querySelector(".setup-characteristic-type").value,
    unitOfMeasure: row.querySelector(".setup-unit").value.trim(),
    location: row.querySelector(".setup-location").value.trim(),
    inspectionMethod: row.querySelector(".setup-method").value.trim(),
    sampling: row.dataset.samplingConfigured === "true" ? {
      layout: row.querySelector(".setup-sample-layout").value,
      measurementsPerSample: Number(row.querySelector(".setup-measurements-per-sample").value)
    } : null,
    phaseSettings: setupPhaseRows(row),
    nominal: row.querySelector(".setup-nominal").value.trim() || null,
    lsl: row.querySelector(".setup-lsl").value.trim() || null,
    usl: row.querySelector(".setup-usl").value.trim() || null,
    lcl: optionalInputNumber(row.querySelector(".setup-lcl")),
    ucl: optionalInputNumber(row.querySelector(".setup-ucl")),
    displayOrder: Number(row.querySelector(".setup-display-order").value) || index + 1
  }));
}

function setupPhaseRows(row) {
  return [...row.querySelectorAll(".setup-phase-row")]
    .map((phaseRow) => ({
      inspectionPhase: phaseRow.dataset.phase,
      isRequired: phaseRow.querySelector(".setup-phase-required").checked,
      sampleSize: row.dataset.samplingConfigured === "true"
        ? (row.querySelector(".setup-characteristic-type").value === "Attribute" ? 1 :
          Number(phaseRow.querySelector(".setup-phase-sample-size").value) * Number(row.querySelector(".setup-measurements-per-sample").value) *
          (row.querySelector(".setup-sample-layout").value === "Standard" ? 1 : 2))
        : Number(phaseRow.dataset.originalSampleSize || phaseRow.querySelector(".setup-phase-sample-size").value),
      samplesPerSection: Number(phaseRow.querySelector(".setup-phase-sample-size").value),
      frequencyType: phaseRow.querySelector(".setup-phase-frequency-type").value,
      frequencyValue: Number(phaseRow.querySelector(".setup-phase-frequency-value").value),
      firstDueValue: optionalInputNumber(phaseRow.querySelector(".setup-phase-first-due-value")),
      frequencyUnit: phaseRow.querySelector(".setup-phase-frequency-unit").value,
      alertRuleSet: phaseRow.querySelector(".setup-phase-alert-rule-set").value
    }));
}

function setupJobDataFieldRows() {
  return [...document.querySelectorAll(".setup-job-data-field-row")]
    .map((row, index) => ({
      originalFieldName: row.dataset.originalFieldName || null,
      fieldName: row.querySelector(".setup-job-data-field-name").value.trim(),
      isRequired: row.querySelector(".setup-job-data-required").value === "true",
      displayOrder: index
    }))
    .filter((row) => row.fieldName && !isRedundantJobDataField(row.fieldName));
}

function setupMaterialRows() {
  return [...document.querySelectorAll(".setup-material-row")]
    .map((row, index) => ({
      originalMaterialName: row.dataset.originalMaterialName || null,
      materialName: row.querySelector(".setup-material-name").value.trim(),
      materialPartNum: row.querySelector(".setup-material-part-num").value.trim(),
      materialDescription: row.querySelector(".setup-material-description").value.trim(),
      isRequired: row.querySelector(".setup-material-required").value === "true",
      displayOrder: index
    }))
    .filter((row) => row.materialName || row.materialPartNum || row.materialDescription);
}

function optionalInputNumber(input) {
  const value = input.value.trim();
  return value ? Number(value) : null;
}

function inspectionSetupBaseRequest() {
  return {
    partNum: $("setupPartNum").value.trim(), partDescription: $("setupPartDescription").value.trim(),
    productGroup: $("setupProductGroup").value.trim(), blankCode: $("setupBlankCode").value.trim(),
    holeSize: $("setupHoleSize").value.trim(), processCode: $("setupProcessCode").value.trim(),
    processDescription: $("setupProcessCode").value.trim(), operationSeq: Number($("setupOperationSeq").value),
    inspectionPhase: $("setupInspectionPhase").value, alertRuleSet: $("setupAlertRuleSet").value
  };
}

function setupVariableEditFields(variable, original, plan) {
  const fields = ["characteristicName", "characteristicType", "nominal", "lsl", "usl", "unitOfMeasure", "location", "inspectionMethod"];
  const result = {};
  for (const field of fields) {
    result[field] = original && plan && JSON.stringify(variable[field]) === JSON.stringify(original[field])
      ? (plan[`${field}Text`] ?? plan[field]) ?? null : variable[field];
  }
  result.lcl = variable.lcl;
  result.ucl = variable.ucl;
  if (!original || variable.displayOrder !== original.displayOrder) result.displayOrder = variable.displayOrder;
  return result;
}

function setupVariableHasEdits(variable, original) {
  if (!original) return true;
  const { phaseSettings: ignoredNew, originalCharacteristicName: ignoredNewName, displayOrder: ignoredNewOrder, ...current } = variable;
  const { phaseSettings: ignoredOld, originalCharacteristicName: ignoredOldName, displayOrder: ignoredOldOrder, ...previous } = original;
  return JSON.stringify(current) !== JSON.stringify(previous);
}

async function saveInspectionSetup(event) {
  event.preventDefault();
  if (state.setupSaving) return;
  const variables = setupVariableRows();
  const jobDataFields = setupJobDataFieldRows();
  const materialFields = setupMaterialRows();
  if (!variables.length || variables.some((variable) => !variable.characteristicName)) {
    $("inspectionSetupMessage").textContent = "Add at least one measurement name.";
    $("inspectionSetupMessage").className = "message error";
    return;
  }
  const phaseError = validateVariablePhases(variables);
  if (phaseError) {
    $("inspectionSetupMessage").textContent = phaseError;
    $("inspectionSetupMessage").className = "message error";
    return;
  }

  const form = $("inspectionSetupForm");
  const button = form.querySelector('button[type="submit"]');
  const buttonText = button.textContent;
  const baseline = state.loadedSetupDraft;
  const baseRequest = inspectionSetupBaseRequest();
  const baseChanged = !baseline || JSON.stringify(baseRequest) !== JSON.stringify(baseline.base);
  const changeGroup = newRequestId();
  state.setupSaving = true;
  state.setupChangeGroup = changeGroup;
  button.disabled = true;
  button.textContent = "Saving...";
  form.inert = true;
  $("inspectionSetupMessage").textContent = "Saving changes...";
  $("inspectionSetupMessage").className = "message";
  let committed = false;
  try {
    const changes = { partNum: baseRequest.partNum, inspections: [], removedPhases: [], jobDataFields: [], materialFields: [], inspectionOrders: [] };
    const orderChanged = baseline && variables.some(variable => {
      const original = baseline.variables.find(old => old.characteristicName === (variable.originalCharacteristicName || variable.characteristicName));
      return original && original.displayOrder !== variable.displayOrder;
    });
    if (orderChanged) {
      for (const phase of INSPECTION_PHASES) {
        [...variables].sort((a, b) => a.displayOrder - b.displayOrder)
          .filter(variable => variable.phaseSettings.some(setting => setting.inspectionPhase === phase && setting.isRequired))
          .forEach(variable => changes.inspectionOrders.push({
            processCode: baseRequest.processCode, operationSeq: baseRequest.operationSeq,
            characteristicName: variable.characteristicName, inspectionPhase: phase, displayOrder: variable.displayOrder
          }));
      }
    }

    for (const field of jobDataFields) {
      if (!baseChanged && baseline.jobDataFields.some(old => JSON.stringify(old) === JSON.stringify(field))) continue;
      changes.jobDataFields.push({
          partNum: baseRequest.partNum,
          inspectionPhase: baseRequest.inspectionPhase || "In Process",
          fieldName: field.fieldName,
          isRequired: field.isRequired,
          displayOrder: field.displayOrder,
          originalFieldName: field.originalFieldName
      });
    }

    for (const field of materialFields) {
      if (!baseChanged && baseline.materialFields.some(old => JSON.stringify(old) === JSON.stringify(field))) continue;
      changes.materialFields.push({
          partNum: baseRequest.partNum,
          inspectionPhase: baseRequest.inspectionPhase,
          materialName: field.materialName,
          materialPartNum: field.materialPartNum,
          materialDescription: field.materialDescription,
          isRequired: field.isRequired,
          displayOrder: field.displayOrder,
          originalMaterialName: field.originalMaterialName
      });
    }

    for (const variable of variables) {
      const original = baseline?.variables.find(old => old.characteristicName === (variable.originalCharacteristicName || variable.characteristicName));
      const rowChanged = setupVariableHasEdits(variable, original);
      for (const phase of variable.phaseSettings.filter((item) => !item.isRequired)) {
        if (!original?.phaseSettings.some(old => old.inspectionPhase === phase.inspectionPhase && old.isRequired)) continue;
        changes.removedPhases.push({
            partNum: baseRequest.partNum,
            processCode: baseRequest.processCode,
            operationSeq: baseRequest.operationSeq,
            characteristicName: variable.characteristicName,
            inspectionPhase: phase.inspectionPhase,
            originalProcessCode: state.editingSetup?.processCode || null,
            originalOperationSeq: state.editingSetup?.operationSeq || null,
            originalCharacteristicName: variable.originalCharacteristicName
        });
      }

      for (const phase of variable.phaseSettings.filter((item) => item.isRequired)) {
        const oldPhase = original?.phaseSettings.find(old => old.inspectionPhase === phase.inspectionPhase);
        if (!baseChanged && !rowChanged && JSON.stringify(phase) === JSON.stringify(oldPhase)) continue;
        const originalPlan = baseline?.plans.find(plan => plan.characteristicName === original?.characteristicName && plan.inspectionPhase === phase.inspectionPhase);
        changes.inspections.push({
            ...baseRequest,
            inspectionPhase: phase.inspectionPhase,
            alertRuleSet: phase.alertRuleSet,
            ...setupVariableEditFields(variable, original, originalPlan),
            sampleSize: phase.sampleSize,
            ...(variable.sampling ? { sampleLayout: variable.sampling.layout, measurementsPerSample: variable.sampling.measurementsPerSample, samplesPerSection: phase.samplesPerSection } : {}),
            frequencyType: phase.frequencyType,
            frequencyValue: phase.frequencyValue,
            firstDueValue: phase.firstDueValue,
            frequencyUnit: phase.frequencyUnit,
            originalProcessCode: state.editingSetup?.processCode || null,
            originalOperationSeq: state.editingSetup?.operationSeq || null,
            originalCharacteristicName: variable.originalCharacteristicName
        });
      }
    }

    if (changes.inspections.length || changes.removedPhases.length || changes.jobDataFields.length || changes.materialFields.length || changes.inspectionOrders.length) {
      await api("/setup/part-inspection", { method: "POST", body: JSON.stringify(changes) });
    }
    committed = true;
    state.editingSetup = {
      processCode: baseRequest.processCode,
      operationSeq: baseRequest.operationSeq
    };
    await loadSnapshot();
    const savedSet = setupInspectionSets().find(set => set.partNum === baseRequest.partNum && set.processCode === baseRequest.processCode && set.operationSeq === baseRequest.operationSeq);
    if (savedSet) {
      $("setupEditPartSelect").value = savedSet.key;
      loadSelectedPartSetup();
    }
    $("inspectionSetupMessage").textContent = `Changes saved for ${baseRequest.partNum}.`;
    $("inspectionSetupMessage").className = "message ok";
  } catch (error) {
    $("inspectionSetupMessage").textContent = committed
      ? `Changes saved for ${baseRequest.partNum}, but the screen could not refresh. Reload the part to view the saved changes.`
      : readableError(error);
    $("inspectionSetupMessage").className = "message error";
  } finally {
    state.setupSaving = false;
    state.setupChangeGroup = null;
    form.inert = false;
    button.disabled = false;
    button.textContent = buttonText;
  }
}

function validateVariablePhases(variables) {
  for (const variable of variables) {
    const requiredPhases = variable.phaseSettings.filter((phase) => phase.isRequired);
    if (variable.sampling && (!Number.isInteger(variable.sampling.measurementsPerSample) || variable.sampling.measurementsPerSample < 1 ||
        requiredPhases.some(phase => !Number.isInteger(phase.samplesPerSection) || phase.samplesPerSection < 1)))
      return `${variable.characteristicName} needs positive whole-number samples per section and measurements per sample.`;
    if (!requiredPhases.length) {
      return `${variable.characteristicName || "Inspection item"} needs at least one required phase.`;
    }

    const invalidPhase = requiredPhases.find((phase) =>
      !phase.sampleSize ||
      !phase.frequencyType ||
      !phase.frequencyValue ||
      !phase.frequencyUnit ||
      !phase.alertRuleSet);
    if (invalidPhase) {
      return `${variable.characteristicName} is missing timing settings for ${invalidPhase.inspectionPhase}.`;
    }
  }

  return "";
}

async function importPartsXlsx(event) {
  event.preventDefault();
  if (!canImportSetupData()) {
    $("partsImportMessage").textContent = "Import is restricted to System Manager access.";
    $("partsImportMessage").className = "message error";
    return;
  }

  const file = $("partsImportFile").files[0];
  if (!file) {
    $("partsImportMessage").textContent = "Select a parts and inspections workbook to import.";
    $("partsImportMessage").className = "message error";
    return;
  }

  try {
    const formData = new FormData();
    formData.append("file", file);
    await api("/setup/import-xlsx", {
      method: "POST",
      body: formData
    });
    $("partsImportMessage").textContent = "Parts and inspections workbook imported.";
    $("partsImportMessage").className = "message ok";
    $("partsImportFile").value = "";
    await loadSnapshot();
  } catch (error) {
    $("partsImportMessage").textContent = readableError(error);
    $("partsImportMessage").className = "message error";
  }
}

async function importMachinesXlsx(event) {
  event.preventDefault();
  if (!canImportSetupData()) {
    $("machineImportMessage").textContent = "Import is restricted to System Manager access.";
    $("machineImportMessage").className = "message error";
    return;
  }

  const file = $("machineImportFile").files[0];
  if (!file) {
    $("machineImportMessage").textContent = "Select a machine workbook to import.";
    $("machineImportMessage").className = "message error";
    return;
  }

  try {
    const formData = new FormData();
    formData.append("file", file);
    const result = await api("/setup/resources/import-xlsx", {
      method: "POST",
      body: formData
    });
    $("machineImportMessage").textContent = `${result.count} machines imported.`;
    $("machineImportMessage").className = "message ok";
    $("machineImportFile").value = "";
    await refreshMachines(state.selectedResourceId);
  } catch (error) {
    $("machineImportMessage").textContent = readableError(error);
    $("machineImportMessage").className = "message error";
  }
}

async function previewCerts(event) {
  event.preventDefault();
  if ($("certType").value === "weldPin") {
    await previewWeldPinCert();
    return;
  }

  await previewEthiconCerts();
}

async function previewEthiconCerts() {
  if (!canViewHistory()) {
    $("certPreviewMessage").textContent = "COA preview is restricted to QA export access.";
    $("certPreviewMessage").className = "message error";
    return;
  }

  const shipmentFile = $("certShipmentFile").files[0];
  const masterFile = $("certMasterFile").files[0];
  if (!shipmentFile || !masterFile) {
    $("certPreviewMessage").textContent = "Select both the Ethicon shipment workbook and the Bihler shipment master.";
    $("certPreviewMessage").className = "message error";
    return;
  }

  const button = $("certPreviewButton");
  button.disabled = true;
  $("certPreviewMessage").textContent = "Previewing COAs...";
  $("certPreviewMessage").className = "message";
  try {
    const formData = new FormData();
    formData.append("family", $("certFamily").value);
    formData.append("shipmentFile", shipmentFile);
    formData.append("masterFile", masterFile);
    const result = await api("/certs/ethicon/preview", {
      method: "POST",
      body: formData
    });
    renderCertPreview(result);
    const summary = result.summary || {};
    $("certPreviewMessage").textContent = `${summary.certificateGroups || 0} COA group${summary.certificateGroups === 1 ? "" : "s"} previewed. ${summary.readyGroups || 0} ready, ${summary.blockedGroups || 0} blocked.`;
    $("certPreviewMessage").className = summary.blockedGroups ? "message warn" : "message ok";
  } catch (error) {
    $("certPreviewMessage").textContent = readableError(error);
    $("certPreviewMessage").className = "message error";
  } finally {
    button.disabled = false;
  }
}

async function previewWeldPinCert() {
  if (!canViewHistory()) {
    $("certPreviewMessage").textContent = "Cert preview is restricted to QA export access.";
    $("certPreviewMessage").className = "message error";
    return;
  }

  const requestFile = $("weldPinRequestFile").files[0];
  const keyenceFile = $("weldPinKeyenceFile").files[0];
  if (!requestFile || !keyenceFile) {
    $("certPreviewMessage").textContent = "Select both the Weld Pin request workbook and the full-job Keyence CSV.";
    $("certPreviewMessage").className = "message error";
    return;
  }

  const button = $("certPreviewButton");
  button.disabled = true;
  $("certPreviewMessage").textContent = "Previewing Weld Pin cert...";
  $("certPreviewMessage").className = "message";
  try {
    const formData = new FormData();
    formData.append("requestFile", requestFile);
    formData.append("keyenceFile", keyenceFile);
    const result = await api("/certs/weld-pin/preview", {
      method: "POST",
      body: formData
    });
    renderWeldPinPreview(result);
    const summary = result.summary || {};
    $("certPreviewMessage").textContent = `${summary.inventoryBoxes || 0} box${summary.inventoryBoxes === 1 ? "" : "es"} previewed. ${summary.readyBoxes || 0} ready, ${summary.blockedBoxes || 0} blocked.`;
    $("certPreviewMessage").className = summary.blockedBoxes ? "message warn" : "message ok";
  } catch (error) {
    $("certPreviewMessage").textContent = readableError(error);
    $("certPreviewMessage").className = "message error";
  } finally {
    button.disabled = false;
  }
}

function renderCertPreview(result) {
  const summary = result.summary || {};
  const summaryContainer = $("certPreviewSummary");
  summaryContainer.classList.remove("hidden");
  summaryContainer.innerHTML = [
    ["Shipment rows", summary.shipmentRows || 0],
    ["COA groups", summary.certificateGroups || 0],
    ["Ready", summary.readyGroups || 0],
    ["Blocked", summary.blockedGroups || 0]
  ].map(([label, value]) => `
    <div class="cert-summary-card">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </div>`).join("");

  const groups = result.groups || [];
  const list = $("certPreviewList");
  if (!groups.length) {
    list.className = "cert-preview-list empty";
    list.textContent = "No COA groups were found in the shipment.";
    return;
  }

  list.className = "cert-preview-list";
  list.innerHTML = `
    <div class="cert-preview-header">
      <span>Status</span>
      <span>Part / Wire</span>
      <span>Job</span>
      <span>Shipment</span>
      <span>PO / Date</span>
      <span>In Process Data</span>
      <span>Messages</span>
      <span>COA</span>
    </div>
    ${groups.map(renderCertPreviewRow).join("")}`;
  list.querySelectorAll("[data-cert-generate]").forEach((button) => {
    button.addEventListener("click", () => generateEthiconCert(button));
  });
}

function renderCertPreviewRow(group) {
  const ready = group.status === "Ready";
  const messages = group.messages?.length ? group.messages : [ready ? "Ready for COA generation preview." : "Blocked."];
  return `
    <article class="cert-preview-row ${ready ? "cert-ready" : "cert-blocked"}">
      <span><strong class="status-pill ${ready ? "ok" : "danger"}">${escapeHtml(group.status)}</strong><small>${escapeHtml(group.family)}</small></span>
      <span><strong>${escapeHtml(group.partNum)}</strong><small>Wire ${escapeHtml(group.wireShipment)}</small></span>
      <span><strong>${escapeHtml(group.jobNum || "-")}</strong><small>${escapeHtml(group.blankCode || "")}${group.holeSize ? ` / ${escapeHtml(group.holeSize)}` : ""}</small></span>
      <span>${formatNumber(group.totalQuantity)}<small>${escapeHtml(group.shipmentRows)} rows / ${escapeHtml(group.boxCount)} boxes / ${escapeHtml(group.carrierCount)} carriers</small></span>
      <span>${escapeHtml(group.purchaseOrder || "-")}<small>${escapeHtml(group.shipmentDate || "-")}</small></span>
      <span>${escapeHtml(group.inProcessMeasurementCount)} measurements<small>${escapeHtml(group.inProcessVariableCount)} variables</small></span>
      <span>${messages.map((message) => `<small>${escapeHtml(message)}</small>`).join("")}</span>
      <span><button type="button" class="secondary compact-button" data-cert-generate data-part-num="${escapeHtml(group.partNum)}" data-wire-shipment="${escapeHtml(group.wireShipment)}" ${ready ? "" : "disabled"}>Generate</button></span>
    </article>`;
}

function renderWeldPinPreview(result) {
  const summary = result.summary || {};
  const request = result.request || {};
  const summaryContainer = $("certPreviewSummary");
  summaryContainer.classList.remove("hidden");
  summaryContainer.innerHTML = [
    ["Boxes", summary.inventoryBoxes || 0],
    ["Ready", summary.readyBoxes || 0],
    ["Blocked", summary.blockedBoxes || 0],
    ["PO", request.purchaseOrder || "-"]
  ].map(([label, value]) => `
    <div class="cert-summary-card">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </div>`).join("");

  const boxes = result.boxes || [];
  const list = $("certPreviewList");
  if (!boxes.length) {
    list.className = "cert-preview-list empty";
    list.textContent = "No selected Weld Pin boxes were found in the request workbook.";
    return;
  }

  const blocked = boxes.some((box) => box.status !== "Ready");
  list.className = "cert-preview-list";
  list.innerHTML = `
    <div class="cert-preview-header weld-pin-row">
      <span>Status</span>
      <span>Box / Lot</span>
      <span>Quantity</span>
      <span>Keyence Set</span>
      <span>Delta E</span>
      <span>Messages</span>
      <span>Cert</span>
    </div>
    ${boxes.map(renderWeldPinPreviewRow).join("")}
    <div class="cert-generate-row">
      <button type="button" class="primary compact-button" data-weld-pin-generate ${blocked ? "disabled" : ""}>Generate Weld Pin Cert</button>
    </div>`;
  list.querySelector("[data-weld-pin-generate]")?.addEventListener("click", (event) => generateWeldPinCert(event.currentTarget));
}

function renderWeldPinPreviewRow(box) {
  const ready = box.status === "Ready";
  const measurements = box.measurements || [];
  const messages = box.messages?.length ? box.messages : [ready ? "Ready for cert generation preview." : "Blocked."];
  return `
    <article class="cert-preview-row weld-pin-row ${ready ? "cert-ready" : "cert-blocked"}">
      <span><strong class="status-pill ${ready ? "ok" : "danger"}">${escapeHtml(box.status)}</strong><small>Tote ${escapeHtml(box.toteNumber || "-")}</small></span>
      <span><strong>${escapeHtml(box.boxNumber || "-")}</strong><small>${escapeHtml(box.finishedGoodsLotNumber || "-")}</small></span>
      <span><strong>${formatNumber(box.quantity || 0)}</strong><small>FG base ${escapeHtml(box.finishedGoodsBaseLot || "-")}</small></span>
      <span><strong>${escapeHtml(box.keyenceLotNumber || "-")}</strong><small>${escapeHtml(box.measurementTime || "-")}</small></span>
      <span>${measurements.map((measurement) => `<small>Serial ${escapeHtml(measurement.serialCounter)}: ${escapeHtml(measurement.deltaE)} (${escapeHtml(measurement.okNg || "-")})</small>`).join("") || "<small>-</small>"}</span>
      <span>${messages.map((message) => `<small>${escapeHtml(message)}</small>`).join("")}</span>
      <span>${ready ? "<small>Included</small>" : "<small>Blocked</small>"}</span>
    </article>`;
}

async function generateEthiconCert(button) {
  const shipmentFile = $("certShipmentFile").files[0];
  const masterFile = $("certMasterFile").files[0];
  if (!shipmentFile || !masterFile) {
    $("certPreviewMessage").textContent = "Select both the Ethicon shipment workbook and the Bihler shipment master.";
    $("certPreviewMessage").className = "message error";
    return;
  }

  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = "Generating...";
  $("certPreviewMessage").textContent = "Generating COA workbook...";
  $("certPreviewMessage").className = "message";
  try {
    const formData = new FormData();
    formData.append("family", $("certFamily").value);
    formData.append("partNum", button.dataset.partNum || "");
    formData.append("wireShipment", button.dataset.wireShipment || "");
    formData.append("shipmentFile", shipmentFile);
    formData.append("masterFile", masterFile);
    const response = await sessionFetch("/certs/ethicon/generate", {
      method: "POST",
      headers: { "X-SPCStar-User": state.user.userName, "X-SPCStar-Session": state.user.sessionToken },
      body: formData
    });
    if (!response.ok) {
      let detail = `Request failed with status ${response.status}.`;
      try {
        const payload = await response.json();
        detail = readableError(payload);
      } catch {
        detail = await response.text();
      }
      throw new Error(detail);
    }

    const blob = await response.blob();
    const fileName = fileNameFromContentDisposition(response.headers.get("content-disposition")) ||
      `Ethicon-${$("certFamily").value}-COA-${button.dataset.partNum || "part"}-${button.dataset.wireShipment || "wire"}.xlsm`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    $("certPreviewMessage").textContent = `${fileName} generated.`;
    $("certPreviewMessage").className = "message ok";
  } catch (error) {
    $("certPreviewMessage").textContent = readableError(error);
    $("certPreviewMessage").className = "message error";
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

async function generateWeldPinCert(button) {
  const requestFile = $("weldPinRequestFile").files[0];
  const keyenceFile = $("weldPinKeyenceFile").files[0];
  if (!requestFile || !keyenceFile) {
    $("certPreviewMessage").textContent = "Select both the Weld Pin request workbook and the full-job Keyence CSV.";
    $("certPreviewMessage").className = "message error";
    return;
  }

  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = "Generating...";
  $("certPreviewMessage").textContent = "Generating Weld Pin cert workbook...";
  $("certPreviewMessage").className = "message";
  try {
    const formData = new FormData();
    formData.append("requestFile", requestFile);
    formData.append("keyenceFile", keyenceFile);
    const response = await sessionFetch("/certs/weld-pin/generate", {
      method: "POST",
      headers: { "X-SPCStar-User": state.user.userName, "X-SPCStar-Session": state.user.sessionToken },
      body: formData
    });
    if (!response.ok) {
      let detail = `Request failed with status ${response.status}.`;
      try {
        const payload = await response.json();
        detail = readableError(payload);
      } catch {
        detail = await response.text();
      }
      throw new Error(detail);
    }

    const blob = await response.blob();
    const fileName = fileNameFromContentDisposition(response.headers.get("content-disposition")) || "Weld-Pin-Cert.xlsx";
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    $("certPreviewMessage").textContent = `${fileName} generated.`;
    $("certPreviewMessage").className = "message ok";
  } catch (error) {
    $("certPreviewMessage").textContent = readableError(error);
    $("certPreviewMessage").className = "message error";
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

function updateCertTypeFields() {
  const weldPin = $("certType").value === "weldPin";
  $("ethiconCertFields").classList.toggle("hidden", weldPin);
  $("weldPinCertFields").classList.toggle("hidden", !weldPin);
  $("certPreviewButton").textContent = weldPin ? "Preview Weld Pin Cert" : "Preview COAs";
  $("certPreviewMessage").textContent = "";
  $("certPreviewSummary").classList.add("hidden");
  $("certPreviewSummary").innerHTML = "";
  $("certPreviewList").className = "cert-preview-list empty";
  $("certPreviewList").textContent = weldPin
    ? "Load a Weld Pin request workbook and Keyence CSV to preview selected boxes."
    : "Load shipment files to preview required COAs.";
}

function fileNameFromContentDisposition(value) {
  if (!value) return "";
  const utf8 = value.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8) return decodeURIComponent(utf8[1].replace(/"/g, ""));
  const ascii = value.match(/filename="?([^";]+)"?/i);
  return ascii ? ascii[1] : "";
}

function optionalNumber(id) {
  const value = $(id).value.trim();
  return value ? Number(value) : null;
}

function newRequestId() {
  if (typeof window.crypto?.randomUUID === "function") return window.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function newClientRecordId() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }

  const random = window.crypto?.getRandomValues
    ? Array.from(window.crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, "0")).join("")
    : Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);
  return `${Date.now().toString(16)}-${random}`;
}

function exportSetupTemplate() {
  window.open("/setup/export-template.csv", "_blank");
}

function exportMachineTemplate() {
  window.open("/setup/resources/export.xlsx", "_blank");
}

function exportUserTemplate() {
  window.open("/setup/users/export.csv", "_blank");
}

function archiveCutoffIso() {
  const value = $("archiveCutoffDate").value;
  return value ? new Date(`${value}T00:00:00`).toISOString() : "";
}

function archiveCountRows(counts) {
  return [
    ["Measurements", counts.measurements],
    ["Edited measurements", counts.measurementEditAudits],
    ["Job notes", counts.jobNotes],
    ["Inspection completions", counts.jobPhaseCompletions],
    ["Job data tags", counts.jobTags],
    ["Locks", counts.alerts],
    ["Rule violations", counts.ruleViolations],
    ["Lock clear records", counts.alertOverrides],
    ["Material changes", counts.materialChanges]
  ];
}

function renderArchiveCounts(counts) {
  $("archiveCounts").innerHTML = archiveCountRows(counts)
    .map(([label, value]) => `<div class="archive-count-card"><span>${label}</span><strong>${value}</strong></div>`)
    .join("");
}

async function createManualBackup() {
  const button = $("createManualBackupButton");
  button.disabled = true;
  $("manualBackupMessage").textContent = "Creating backup...";
  $("manualBackupMessage").className = "message";
  $("manualBackupResultPanel").classList.add("hidden");
  try {
    const result = await api("/setup/backups/manual", {
      method: "POST",
      body: JSON.stringify({
        userName: $("manualBackupUserName").value.trim(),
        password: $("manualBackupPassword").value
      })
    });
    $("manualBackupPassword").value = "";
    $("manualBackupMessage").textContent = "Backup created.";
    $("manualBackupMessage").className = "message ok";
    $("manualBackupResultPanel").classList.remove("hidden");
    $("manualBackupResultPanel").innerHTML = `
      <h3>Backup File</h3>
      <p><strong>${escapeHtml(result.backupFileName)}</strong></p>
      <p>${escapeHtml(result.backupPath)}</p>
      <a class="secondary archive-download-link" href="${result.downloadPath}" download>Download backup file</a>
    `;
    secureMaintenanceDownload($("manualBackupResultPanel"), $("manualBackupMessage"));
  } catch (error) {
    $("manualBackupMessage").textContent = readableError(error);
    $("manualBackupMessage").className = "message error";
  } finally {
    button.disabled = false;
  }
}

function secureMaintenanceDownload(container, message) {
  container.querySelector(".archive-download-link")?.addEventListener("click", async event => {
    event.preventDefault();
    try {
      const response = await sessionFetch(event.currentTarget.href, { headers: {
        "X-SPCStar-User": state.user.userName, "X-SPCStar-Session": state.user.sessionToken
      }});
      if (!response.ok) throw new Error(await response.text());
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = decodeURIComponent(new URL(response.url).pathname.split("/").pop());
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { message.textContent = readableError(error); message.className = "message error"; }
  });
}

function clearHistoryCredentials() {
  return {
    userName: $("clearHistoryUserName").value.trim(),
    password: $("clearHistoryPassword").value,
    confirmationText: $("clearHistoryConfirmationText").value.trim()
  };
}

function restoreBackupCredentials() {
  return {
    userName: $("restoreBackupUserName").value.trim(),
    password: $("restoreBackupPassword").value,
    confirmationText: $("restoreBackupConfirmationText").value.trim()
  };
}

function showDatabaseActionResult(title, rows) {
  $("databaseActionResultPanel").classList.remove("hidden");
  $("databaseActionResultPanel").innerHTML = `
    <h3>${escapeHtml(title)}</h3>
    ${rows.map(([label, value]) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`).join("")}
  `;
}

async function clearHistoryDataForRestoreTest() {
  const button = $("clearDatabaseButton");
  button.disabled = true;
  $("clearHistoryMessage").textContent = "Clearing history data...";
  $("clearHistoryMessage").className = "message";
  $("databaseActionResultPanel").classList.add("hidden");
  try {
    const result = await api("/setup/database/clear-history", {
      method: "POST",
      body: JSON.stringify(clearHistoryCredentials())
    });
    $("clearHistoryPassword").value = "";
    $("clearHistoryConfirmationText").value = "";
    $("clearHistoryMessage").textContent = "History data cleared. Users, machines, parts, inspections, rules, and setup data were kept.";
    $("clearHistoryMessage").className = "message ok";
    $("restoreBackupMessage").textContent = "";
    $("restoreBackupMessage").className = "message";
    showDatabaseActionResult("History Data Cleared", [
      ["Quarantine file", result.quarantineFileName],
      ["Quarantine path", result.quarantinePath]
    ]);
    await loadSetupAdmin();
    await loadSnapshot();
  } catch (error) {
    $("clearHistoryMessage").textContent = readableError(error);
    $("clearHistoryMessage").className = "message error";
  } finally {
    button.disabled = false;
  }
}

async function restoreLatestBackup() {
  const button = $("restoreLatestBackupButton");
  button.disabled = true;
  $("restoreBackupMessage").textContent = "Restoring latest backup...";
  $("restoreBackupMessage").className = "message";
  $("databaseActionResultPanel").classList.add("hidden");
  try {
    const result = await api("/setup/database/restore-latest", {
      method: "POST",
      body: JSON.stringify(restoreBackupCredentials())
    });
    $("restoreBackupPassword").value = "";
    $("restoreBackupConfirmationText").value = "";
    $("restoreBackupMessage").textContent = "Latest backup restored.";
    $("restoreBackupMessage").className = "message ok";
    $("clearHistoryMessage").textContent = "";
    $("clearHistoryMessage").className = "message";
    showDatabaseActionResult("Database Restored", [
      ["Restored backup", result.restoredBackupFileName],
      ["Backup path", result.restoredBackupPath],
      ["Quarantine file", result.quarantineFileName],
      ["Quarantine path", result.quarantinePath]
    ]);
    await loadSetupAdmin();
    await loadSnapshot();
  } catch (error) {
    $("restoreBackupMessage").textContent = readableError(error);
    $("restoreBackupMessage").className = "message error";
  } finally {
    button.disabled = false;
  }
}

async function previewArchive(event) {
  event.preventDefault();
  $("archiveMessage").textContent = "";
  $("archiveMessage").className = "message";
  $("archiveResultPanel").classList.add("hidden");
  try {
    const cutoffDate = archiveCutoffIso();
    if (!cutoffDate) {
      throw new Error("Archive cutoff date is required.");
    }

    const preview = await api("/setup/archive/preview", {
      method: "POST",
      body: JSON.stringify({ cutoffDate })
    });
    renderArchiveCounts(preview.counts);
    $("archivePreviewPanel").classList.remove("hidden");
    $("archiveWarning").textContent = preview.activeLocksBeforeCutoff > 0
      ? `${preview.activeLocksBeforeCutoff} active lock(s) exist before this cutoff. Clear those locks before archiving.`
      : "Review these counts before creating the archive. This will remove matching records from the live database after the archive file is written.";
    $("archiveWarning").className = preview.activeLocksBeforeCutoff > 0 ? "message error" : "message";
  } catch (error) {
    $("archivePreviewPanel").classList.add("hidden");
    $("archiveMessage").textContent = readableError(error);
    $("archiveMessage").className = "message error";
  }
}

async function createArchive() {
  const button = $("createArchiveButton");
  button.disabled = true;
  $("archiveMessage").textContent = "Creating archive...";
  $("archiveMessage").className = "message";
  try {
    const result = await api("/setup/archive", {
      method: "POST",
      body: JSON.stringify({
        cutoffDate: archiveCutoffIso(),
        archiveUserName: $("archiveUserName").value.trim(),
        archivePassword: $("archivePassword").value,
        confirmationText: $("archiveConfirmationText").value.trim()
      })
    });
    renderArchiveCounts(result.counts);
    $("archiveMessage").textContent = "Archive created and live records were removed.";
    $("archiveMessage").className = "message ok";
    $("archivePassword").value = "";
    $("archiveConfirmationText").value = "";
    $("archiveResultPanel").classList.remove("hidden");
    $("archiveResultPanel").innerHTML = `
      <h3>Archive File</h3>
      <p><strong>${escapeHtml(result.archiveFileName)}</strong></p>
      <p>${escapeHtml(result.archivePath)}</p>
      <a class="secondary archive-download-link" href="${result.downloadPath}" download>Download archive file</a>
    `;
    secureMaintenanceDownload($("archiveResultPanel"), $("archiveMessage"));
    await loadSnapshot();
  } catch (error) {
    $("archiveMessage").textContent = readableError(error);
    $("archiveMessage").className = "message error";
  } finally {
    button.disabled = false;
  }
}

function parseCommaList(value) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function readableError(error) {
  try {
    const parsed = JSON.parse(error.message);
    return parsed.errors?.join(" ") || error.message;
  } catch {
    return error.message;
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatInstructionSpecificationNumbers(plan, instruction) {
  if (plan?.characteristicType !== "Variable") return instruction;
  const limits = ["lsl", "usl", "nominal"].map(field => ({ value: plan?.[field], text: plan?.[`${field}Text`] }))
    .filter(limit => typeof limit.text === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(limit.text.trim()) &&
      limit.value !== null && limit.value !== undefined && Number(limit.text) === Number(limit.value));
  return instruction.replace(/(?<![\w.])[+-]?(?:\d+\.\d+|\.\d+)(?!\w|\.\d)/g, token => {
    const matches = [...new Set(limits.filter(limit => Number(limit.value) === Number(token)).map(limit => limit.text.trim()))];
    if (matches.length !== 1) return token;
    return token.startsWith("+") && !matches[0].startsWith("-") ? `+${matches[0]}` : matches[0];
  });
}

function formatSpecificationNumber(value, plan = null, field = "") {
  if (value === null || value === undefined || value === "") return "-";
  const text = plan?.[`${field}Text`];
  if (typeof text === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim()) && Number(text) === Number(value)) {
    return text.trim();
  }
  return formatNumber(value);
}

function formatMeasurementNumber(value, plan = null) {
  const fixedDecimals = plan ? measurementEntryDecimalPlaces(plan) : null;
  const displayDecimals = Number.isInteger(fixedDecimals) && fixedDecimals > 0
    ? Math.max(fixedDecimals, decimalPlacesForNumber(Number(value))) : null;
  return formatNumber(value, displayDecimals);
}

function requiresFixedFourDecimalDisplay(plan) {
  return isCuttingEdgeNeedleBlankL3(plan) || isCalculatedRemovalPlan(plan);
}

function formatNumber(value, fixedDecimals = null) {
  if (value === null || value === undefined || value === "") {
    return "-";
  }

  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return "-";
  }

  if (Number.isInteger(fixedDecimals) && fixedDecimals >= 0) {
    return numericValue.toFixed(fixedDecimals);
  }

  return expandScientificNotation(String(numericValue));
}

function expandScientificNotation(value) {
  if (!/[eE]/.test(value)) {
    return value;
  }

  const [coefficient, exponentText] = value.toLowerCase().split("e");
  const exponent = Number(exponentText);
  if (!Number.isInteger(exponent)) {
    return value;
  }

  const sign = coefficient.startsWith("-") ? "-" : "";
  const unsigned = sign ? coefficient.slice(1) : coefficient;
  const [whole, fraction = ""] = unsigned.split(".");
  const digits = whole + fraction;
  const decimalPosition = whole.length + exponent;
  if (decimalPosition <= 0) {
    return `${sign}0.${"0".repeat(Math.abs(decimalPosition))}${digits}`.replace(/0+$/, "").replace(/\.$/, "");
  }

  if (decimalPosition >= digits.length) {
    return `${sign}${digits}${"0".repeat(decimalPosition - digits.length)}`;
  }

  return `${sign}${digits.slice(0, decimalPosition)}.${digits.slice(decimalPosition)}`.replace(/0+$/, "").replace(/\.$/, "");
}

function formatTime(value) {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateTime(value) {
  return new Date(value).toLocaleString([], {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatShortDateTime(value) {
  return new Date(value).toLocaleString([], {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function ruleLabel(rule) {
  return {
    OnePointBeyondControlLimit: "One point beyond control limit",
    TwoOfThreeNearControlLimit: "Two of three near control limit",
    FourOfFiveApproachingLimit: "Four of five approaching limit",
    EightConsecutiveOneSideOfCenterline: "Eight consecutive one side of centerline",
    SpecLimitViolation: "Spec limit violation",
    NelsonTrend: "Nelson trend",
    CusumShift: "CUSUM shift",
    EwmaShift: "EWMA shift",
    MovingAverageTrend: "Moving average trend",
    LinearTrendSlope: "Linear trend / slope",
    CustomRuleTriggered: "Custom rule triggered",
    AttributeRejected: "Attribute rejected"
  }[rule] || rule;
}

window.addEventListener("online", async () => {
  setStatus($("syncStatus"), "Online", "ok");
  await syncPendingCompletions();
});
window.addEventListener("offline", () => setStatus($("syncStatus"), "Offline", "warn"));
$("loginForm").addEventListener("submit", login);
$("sessionSignInForm").addEventListener("submit", renewSession);
$("sessionSignInDialog").addEventListener("cancel", event => event.preventDefault());
$("sessionSignOutButton").addEventListener("click", () => {
  if (window.confirm("Sign out and discard unsaved entries?")) logout();
});
$("showChangePasswordButton").addEventListener("click", toggleChangePassword);
$("changePasswordButton").addEventListener("click", changePassword);
$("contextForm").addEventListener("submit", loadContext);
$("jobNum").addEventListener("input", () => {
  updatePartFromJob();
  clearSelectedWorkContext();
});
$("partNum").addEventListener("input", () => {
  updateJobFromPart();
  refreshOperationChoices({ preserve: false });
  refreshMachineDropdowns();
  clearSelectedWorkContext();
});
$("operationCode").addEventListener("change", () => {
  refreshInspectionPhaseChoices({ preserve: false });
  clearSelectedWorkContext();
});
$("inspectionPhase").addEventListener("change", clearSelectedWorkContext);
$("resourceId").addEventListener("change", clearSelectedWorkContext);
$("logoutButton").addEventListener("click", logout);
$("measurementForm").addEventListener("submit", submitMeasurement);
$("endInspectionButton").addEventListener("click", endCurrentInspectionFromPage);
$("machineCounter").addEventListener("input", commitMachineCounterEntry);
$("machineCounter").addEventListener("change", commitMachineCounterEntry);
$("machineCounter").addEventListener("blur", commitMachineCounterEntry);
$("machineCounter").addEventListener("keydown", (event) => {
  if ((event.key !== "Enter" && event.key !== "Tab") || event.shiftKey) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  commitMachineCounterEntry();
  if (!machineCounterComplete()) {
    $("machineCounter").focus();
    return;
  }

  window.setTimeout(() => {
    const nextInput = firstOpenInspectionEntryInput();
    if (nextInput) {
      nextInput.focus();
      nextInput.select?.();
      return;
    }
    showEntryMessage(noDueInspectionEntryMessage(), "warn");
    $("machineCounter").focus();
  }, 0);
});
$("jobTagsForm").addEventListener("submit", saveJobTags);
$("materialChangeForm").addEventListener("submit", saveMaterialChange);
$("jobNoteForm").addEventListener("submit", saveJobNote);
$("overrideForm").addEventListener("submit", clearLock);
$("clearLockButton").addEventListener("pointerdown", clearLock);
$("clearLockButton").addEventListener("click", clearLock);
$("failInspectionButton").addEventListener("click", endFailedInspection);
$("refreshLockStatusButton").addEventListener("click", refreshLockStatus);
$("resetLockFormButton").addEventListener("click", resetLockForm);
$("connectSerialDeviceButton").addEventListener("click", connectSerialDevice);
$("disconnectSerialDeviceButton").addEventListener("click", disconnectSerialDevice);
$("causeCategory").addEventListener("change", updateLockCategoryActions);
$("trendCharacteristic").addEventListener("change", () => {
  state.trendCharacteristic = $("trendCharacteristic").value;
  loadTrend();
});
$("trendChartType").addEventListener("change", () => {
  state.trendChartType = $("trendChartType").value;
  loadTrend();
});
$("inspectionTab").addEventListener("click", () => showPanel("inspect"));
$("setupTab").addEventListener("click", () => showPanel("setup"));
$("dataTab").addEventListener("click", () => showPanel("data"));
$("adminTab").addEventListener("click", () => showPanel("admin"));
$("setupInspectionSectionTab").addEventListener("click", () => showSetupSection("Inspection"));
$("setupMachinesSectionTab").addEventListener("click", async () => {
  showSetupSection("Machines");
  await refreshMachines(state.selectedResourceId);
});
$("setupUsersSectionTab").addEventListener("click", () => showSetupSection("Users"));
$("setupRulesSectionTab").addEventListener("click", () => showSetupSection("Rules"));
$("setupCertSectionTab").addEventListener("click", () => showSetupSection("Cert"));
$("setupArchiveSectionTab").addEventListener("click", () => showSetupSection("Archive"));
$("setupChangeHistorySectionTab").addEventListener("click", () => showSetupSection("ChangeHistory"));
$("setupNotesSectionTab").addEventListener("click", () => showSetupSection("Notes"));
$("adminNotesRows").addEventListener("submit", saveAdminNoteReply);
$("adminNotesFilterForm").addEventListener("submit", event => { event.preventDefault(); loadAdminNotes(1); });
$("adminNotesFilterForm").addEventListener("reset", event => {
  event.preventDefault();
  event.currentTarget.querySelectorAll("input").forEach(input => { input.value = ""; });
  loadAdminNotes(1);
});
$("adminNotesPrevious").addEventListener("click", () => loadAdminNotes((state.adminNotesPage || 1) - 1));
$("adminNotesNext").addEventListener("click", () => loadAdminNotes((state.adminNotesPage || 1) + 1));
$("changeHistoryFilterForm").addEventListener("submit", event=>{event.preventDefault();loadChangeHistory(1);});
$("changeHistoryPrevious").addEventListener("click", ()=>loadChangeHistory((state.changeHistoryPage || 1)-1));
$("changeHistoryNext").addEventListener("click", ()=>loadChangeHistory((state.changeHistoryPage || 1)+1));
$("changeHistoryExport").addEventListener("click", exportChangeHistory);
$("historyLedgerTab").addEventListener("click", () => showHistoryView("Ledger"));
$("historyQualityTab").addEventListener("click", () => {
  showHistoryView("Quality");
  if ($("qualityPart").value.trim()) loadPartQuality();
});
$("qualityForm").addEventListener("submit", loadPartQuality);
$("qualitySearch").addEventListener("input", renderQualityVariables);
$("qualityFailureVariable").addEventListener("change", () => loadQualityFailures($("qualityFailureVariable").value));
$("qualityFailuresPrevious").addEventListener("click", () => loadQualityFailures(state.qualityVariable, (state.qualityResult?.failurePage || 1) - 1));
$("qualityFailuresNext").addEventListener("click", () => loadQualityFailures(state.qualityVariable, (state.qualityResult?.failurePage || 1) + 1));
$("qualityForm").addEventListener("input", () => {
  ++state.qualityRequest; ++state.qualityFailureRequest;
  $("qualityLoad").disabled = false;
  $("qualityResults").classList.add("hidden");
});
$("qualityPart").addEventListener("input", () => {
  const job = partNumForJob($("qualityJob").value.trim());
  const part = $("qualityPart").value.trim().toLowerCase();
  const exact = (state.snapshot?.parts || []).some(row => row.partNum.toLowerCase() === part);
  if (job && part && (exact ? job.toLowerCase() !== part : !job.toLowerCase().startsWith(part))) $("qualityJob").value = "";
  refreshQualityChoices();
});
$("qualityJob").addEventListener("input", () => {
  const part = partNumForJob($("qualityJob").value.trim());
  if (part) $("qualityPart").value = part;
  refreshQualityChoices();
});
$("historyChartsTab").addEventListener("click", () => showHistoryView("Charts"));
$("historyIssuesTab").addEventListener("click", () => showHistoryView("Issues"));
$("machineSetupForm").addEventListener("submit", saveMachine);
$("newMachineButton").addEventListener("click", newMachine);
$("deleteSelectedMachineButton").addEventListener("click", deleteSelectedMachine);
$("machineProductGroupFilter").addEventListener("change", () => {
  state.machineProductGroupFilter = $("machineProductGroupFilter").value;
  renderMachines();
});
$("machineImportForm").addEventListener("submit", importMachinesXlsx);
$("certPreviewForm").addEventListener("submit", previewCerts);
$("certType").addEventListener("change", updateCertTypeFields);
updateCertTypeFields();
$("exportMachineTemplateButton").addEventListener("click", exportMachineTemplate);
$("userSetupForm").addEventListener("submit", saveUser);
$("userImportForm").addEventListener("submit", importUsersXlsx);
$("exportUserTemplateButton").addEventListener("click", exportUserTemplate);
$("createManualBackupButton").addEventListener("click", createManualBackup);
$("clearDatabaseButton").addEventListener("click", clearHistoryDataForRestoreTest);
$("restoreLatestBackupButton").addEventListener("click", restoreLatestBackup);
$("archivePreviewForm").addEventListener("submit", previewArchive);
$("createArchiveButton").addEventListener("click", createArchive);
$("newUserButton").addEventListener("click", newUser);
$("resetSelectedUserPasswordButton").addEventListener("click", () => resetUserPassword(state.selectedUserName));
$("deleteSelectedUserButton").addEventListener("click", () => deleteUser(state.selectedUserName));
$("selectAllUserProductGroups").addEventListener("click", () => setUserProductGroupSelection(productGroups()));
$("clearUserProductGroups").addEventListener("click", () => setUserProductGroupSelection([]));
$("inspectionSetupForm").addEventListener("submit", saveInspectionSetup);
$("addSetupVariableButton").addEventListener("click", () => addSetupVariableRow());
$("addSetupJobDataFieldButton").addEventListener("click", () => addSetupJobDataFieldRow());
$("addSetupMaterialButton").addEventListener("click", () => addSetupMaterialRow());
$("clearInspectionSetupButton").addEventListener("click", clearInspectionSetupForm);
$("loadPartSetupButton").addEventListener("click", loadSelectedPartSetup);
$("setupFrequencyType").addEventListener("change", updateSetupFrequencyUnits);
$("setupAlertRuleSet").addEventListener("change", updateRuleDescription);
$("globalAlertRuleSet").addEventListener("change", updateRuleDescription);
$("globalRuleForm").addEventListener("submit", saveGlobalRule);
document.querySelectorAll(".rule-card[data-rule-key]").forEach((card) => {
  card.addEventListener("click", () => openRuleDetail(card.dataset.ruleKey));
});
$("closeRuleDetailButton").addEventListener("click", closeRuleDetail);
$("ruleDetailModal").addEventListener("click", (event) => {
  if (event.target.id === "ruleDetailModal") {
    closeRuleDetail();
  }
});
$("showGettingStartedButton").addEventListener("click", openGettingStarted);
$("closeGettingStartedButton").addEventListener("click", closeGettingStarted);
$("gettingStartedModal").addEventListener("click", (event) => {
  if (event.target.id === "gettingStartedModal") {
    closeGettingStarted();
  }
});
$("customRuleForm").addEventListener("submit", saveCustomRule);
$("customWindowSize").addEventListener("input", updateCustomRuleSummary);
$("customDirection").addEventListener("change", updateCustomRuleSummary);
Object.keys(customWatchFields()).forEach(id => {
  $(id).addEventListener("input", updateCustomRuleSummary);
  $(id).addEventListener("change", updateCustomRuleSummary);
});
$("partsImportForm").addEventListener("submit", importPartsXlsx);
$("exportSetupTemplateButton").addEventListener("click", exportSetupTemplate);
$("partReviewFilter").addEventListener("input", () => {
  updateReviewJobFromPart();
  syncHistoryFiltersFrom("Ledger");
  applyHistoryFilters();
  refreshReviewOperationChoices();
});
$("reviewJobNum").addEventListener("input", () => {
  updateReviewPartFromJob();
  syncHistoryFiltersFrom("Ledger");
  applyHistoryFilters();
});
$("partReviewFilter").addEventListener("change", loadReview);
$("partReviewFilter").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    loadReview();
  }
});
$("reviewLoadButton").addEventListener("click", loadReview);
$("ledgerExportXlsxButton").addEventListener("click", exportLedgerXlsx);
$("reviewOperationCode").addEventListener("change", loadReview);
$("reviewInspectionPhase").addEventListener("change", loadReview);
$("reviewFrom").addEventListener("change", loadReview);
$("reviewTo").addEventListener("change", loadReview);
$("reviewShift").addEventListener("change", loadReview);
$("reviewMachine").addEventListener("change", loadReview);
$("reviewVariable").addEventListener("change", loadReview);
$("reviewJobNum").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    loadReview();
  }
});
$("reportPartNum").addEventListener("input", () => {
  syncHistoryFiltersFrom("Charts");
  applyHistoryFilters();
});
$("reportJobNum").addEventListener("input", () => {
  syncHistoryFiltersFrom("Charts");
  applyHistoryFilters();
});
$("reportPartNum").addEventListener("change", refreshReportOperationChoices);
$("reportJobNum").addEventListener("change", refreshReportOperationChoices);
$("reportOperationCode").addEventListener("change", refreshReportCharacteristicChoices);
$("reportInspectionPhase").addEventListener("change", refreshReportCharacteristicChoices);
$("topIssuesPartNum").addEventListener("input", () => {
  syncHistoryFiltersFrom("Issues");
  applyHistoryFilters();
});
$("topIssuesJobNum").addEventListener("input", () => {
  syncHistoryFiltersFrom("Issues");
  applyHistoryFilters();
});
$("topIssuesForm").addEventListener("submit", loadTopIssues);
$("reportForm").addEventListener("submit", runReport);
initializePasswordCapsLockWarnings();
initializeDataFilters();
loadApplicationVersion();
setStatus($("syncStatus"), navigator.onLine ? "Online" : "Offline", navigator.onLine ? "ok" : "warn");
clearLoginFields();
resumeRefreshSession();
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    window.location.reload();
  }
});
clearInspectionSetupForm();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations()
    .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
    .then(() => caches?.keys?.())
    .then((keys) => Promise.all((keys || []).map((key) => caches.delete(key))))
    .catch(() => {});
}

