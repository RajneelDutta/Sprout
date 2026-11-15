import { estimateNextCheck } from "./lib/prediction.js";

const calibration = { dryAdc: 2800, wetAdc: 1735 };
const initialState = {
  name: "Sprout",
  pot: "terracotta",
  moisture: null,
  lastReadingMinutes: Infinity,
  lastWateredAt: null,
  readings: [],
  observedAt: [],
  latestObservedAt: null,
  connection: "loading",
  hasLiveData: false,
  interactionDates: {},
  discoveredInteractions: [],
  dailyStreak: 0,
  lastDailyCheckIn: null,
  holidayUntil: null,
  sawDrySoil: false,
  completedDryDown: false,
  wateringEvents: [],
};

let saved = null;
try {
  saved = JSON.parse(
    localStorage.getItem("sprout-preferences") ||
      localStorage.getItem("sprout-demo-state") ||
      "null",
  );
} catch {
  localStorage.removeItem("sprout-preferences");
  localStorage.removeItem("sprout-demo-state");
}

const state = {
  ...initialState,
  name: saved?.name || initialState.name,
  pot: saved?.pot || initialState.pot,
  lastWateredAt:
    saved?.lastWateredAt ||
    (Number.isInteger(saved?.lastWateredDays)
      ? new Date(Date.now() - saved.lastWateredDays * 86400000).toISOString()
      : null),
  interactionDates:
    saved?.interactionDates && typeof saved.interactionDates === "object"
      ? saved.interactionDates
      : {},
  discoveredInteractions: Array.isArray(saved?.discoveredInteractions)
    ? saved.discoveredInteractions.filter((action) => ["hello", "leaves", "dust", "rotate"].includes(action))
    : [],
  dailyStreak: Number.isInteger(saved?.dailyStreak) ? Math.max(0, saved.dailyStreak) : 0,
  lastDailyCheckIn:
    typeof saved?.lastDailyCheckIn === "string" ? saved.lastDailyCheckIn : null,
  holidayUntil:
    typeof saved?.holidayUntil === "string" ? saved.holidayUntil : null,
  sawDrySoil: saved?.sawDrySoil === true,
  completedDryDown: saved?.completedDryDown === true,
};

const elements = {
  card: document.querySelector(".companion-card"),
  name: document.querySelector("#companion-name"),
  message: document.querySelector("#care-message"),
  status: document.querySelector("#status-label"),
  screenTitle: document.querySelector("#screen-title"),
  finding: document.querySelector("#screen-finding"),
  moisture: document.querySelector("#moisture-value"),
  lastReading: document.querySelector("#last-reading"),
  calibrationCaption: document.querySelector("#calibration-caption"),
  chartLine: document.querySelector("#chart-line"),
  chartArea: document.querySelector("#chart-area"),
  latestPoint: document.querySelector("#latest-point"),
  marker: document.querySelector("#water-marker"),
  chartNote: document.querySelector("#chart-note span"),
  chartSummary: document.querySelector("#chart-summary"),
  rangePin: document.querySelector("#range-pin"),
  dialog: document.querySelector("#settings-dialog"),
  nameInput: document.querySelector("#name-input"),
  waterButton: document.querySelector("#water-button"),
  sensorState: document.querySelector("#sensor-state"),
  sensorLabel: document.querySelector("#sensor-label"),
  connectionNote: document.querySelector("#connection-note"),
  connectionText: document.querySelector("#connection-text"),
  historySubtitle: document.querySelector("#history-subtitle"),
  historyChip: document.querySelector("#history-chip"),
  appShell: document.querySelector("#app-shell"),
  retryButton: document.querySelector("#retry-button"),
  notificationButton: document.querySelector("#notification-button"),
  notificationCopy: document.querySelector("#alert-setting-copy"),
  helloButton: document.querySelector("#hello-button"),
  roomProgressLabel: document.querySelector("#room-progress-label"),
  roomNextHint: document.querySelector("#room-next-hint"),
  helloButtonLabel: document.querySelector("#hello-button span"),
  dailyActions: document.querySelectorAll("[data-interaction]"),
  nextCheck: document.querySelector("#next-check"),
  holidayBanner: document.querySelector("#holiday-banner"),
  holidayStatus: document.querySelector("#holiday-status"),
  holidayTiming: document.querySelector("#holiday-timing"),
  holidayReadiness: document.querySelector("#holiday-readiness"),
  holidayReviewButton: document.querySelector("#holiday-review-button"),
  holidayReturn: document.querySelector("#holiday-return"),
  holidayReturnDisplay: document.querySelector("#holiday-return-display"),
  holidayButton: document.querySelector("#holiday-button"),
  holidaySettingCopy: document.querySelector("#holiday-setting-copy"),
};

let helloTimer = null;

let serviceWorkerRegistration = null;

function urlBase64ToUint8Array(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}

function pushIsSupported() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function updateNotificationSetting() {
  if (!elements.notificationButton) return;
  if (!pushIsSupported()) {
    elements.notificationButton.disabled = true;
    elements.notificationButton.textContent = "Not available";
    elements.notificationCopy.textContent =
      "Open Sprout from your iPhone Home Screen on iOS 16.4 or newer.";
    return;
  }

  serviceWorkerRegistration ||= await navigator.serviceWorker.ready;
  const subscription = await serviceWorkerRegistration.pushManager.getSubscription();
  if (Notification.permission === "denied") {
    elements.notificationButton.disabled = true;
    elements.notificationButton.textContent = "Blocked";
    elements.notificationCopy.textContent =
      "Notifications are blocked. You can allow them in iPhone Settings.";
  } else if (subscription) {
    elements.notificationButton.disabled = false;
    elements.notificationButton.textContent = "Alerts on";
    elements.notificationButton.dataset.enabled = "true";
    elements.notificationCopy.textContent =
      "Smart nudges use the drying trend, recent watering, and sensor health.";
  } else {
    elements.notificationButton.disabled = false;
    elements.notificationButton.textContent = "Enable alerts";
    elements.notificationButton.dataset.enabled = "false";
    elements.notificationCopy.textContent =
      "Get personalized nudges before a soil check and when the sensor needs attention.";
  }
}

async function toggleNotifications() {
  elements.notificationButton.disabled = true;
  try {
    serviceWorkerRegistration ||= await navigator.serviceWorker.ready;
    const existing = await serviceWorkerRegistration.pushManager.getSubscription();
    if (existing) {
      await fetch("/api/notifications", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: existing.toJSON(), deviceId: "monstera-01" }),
      });
      await existing.unsubscribe();
      showToast("Thirsty alerts are off on this phone.");
      await updateNotificationSetting();
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      await updateNotificationSetting();
      showToast("Sprout can’t send alerts without notification permission.");
      return;
    }

    const configResponse = await fetch("/api/notifications", { cache: "no-store" });
    if (!configResponse.ok) throw new Error("Notification service is not configured");
    const { publicKey } = await configResponse.json();
    const subscription = await serviceWorkerRegistration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
    const saveResponse = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        deviceId: "monstera-01",
        plantName: state.name || "Sprout",
        holidayUntil: state.holidayUntil,
        sendWelcome: true,
      }),
    });
    if (!saveResponse.ok) {
      await subscription.unsubscribe();
      throw new Error("Notification subscription could not be saved");
    }
    await updateNotificationSetting();
    showToast("Thirsty alerts are on. A test notification is on its way.");
  } catch (error) {
    console.error("Notification setup failed", error);
    elements.notificationButton.disabled = false;
    showToast("Sprout couldn’t turn alerts on yet. Please try again.");
  }
}

async function syncNotificationPreferences() {
  if (!pushIsSupported() || Notification.permission !== "granted") return;
  serviceWorkerRegistration ||= await navigator.serviceWorker.ready;
  const subscription = await serviceWorkerRegistration.pushManager.getSubscription();
  if (!subscription) return;
  await fetch("/api/notifications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subscription: subscription.toJSON(),
      deviceId: "monstera-01",
      plantName: state.name || "Sprout",
      holidayUntil: state.holidayUntil,
    }),
  });
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function rawToPercent(rawAdc) {
  const percentage =
    ((calibration.dryAdc - rawAdc) /
      (calibration.dryAdc - calibration.wetAdc)) *
    100;
  return Math.round(clamp(percentage, 0, 100));
}

function readingAgeMinutes(observedAt) {
  const timestamp = Date.parse(observedAt);
  if (!Number.isFinite(timestamp)) return Infinity;
  return Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
}

function companionState() {
  if (!state.hasLiveData || state.lastReadingMinutes > 180) return "offline";
  if (state.moisture <= 32) return "thirsty";
  if (state.moisture >= 62) return "happy";
  return "watching";
}

function copyFor(kind) {
  const name = state.name || "Sprout";
  return {
    happy: [
      "Happy and hydrated",
      name + " is feeling fresh. Let the soil settle before the next check.",
      name + " is feeling fresh.",
      "The latest reading is comfortably hydrated. No more water for now.",
    ],
    watching: [
      "Watching closely",
      "I’m learning your pot’s rhythm. Keep checking in with me.",
      name + " is listening.",
      "The soil is in its learning range. No rush, your Monstera is doing fine.",
    ],
    thirsty: [
      "Time to check the soil",
      name + " is low in the range we’ve been learning. Feel the soil before watering.",
      name + " may be thirsty.",
      "Moisture is running low. Feel the top layer before deciding to water.",
    ],
    offline: [
      state.connection === "loading" ? "Finding the sensor" : "Out of touch",
      state.connection === "loading"
        ? "I’m checking for the latest message from the pot."
        : "I haven’t felt the soil in a while. Check my power, Wi-Fi, and sensor cable.",
      state.connection === "loading" ? name + " is waking up." : name + " lost the signal.",
      state.connection === "loading"
        ? "Connecting to the live soil sensor now."
        : "The last reading is stale, so check the sensor before trusting the moisture level.",
    ],
  }[kind];
}

function chartPath(values) {
  if (!Array.isArray(values) || values.length < 2) {
    const fallback = Number.isFinite(state.moisture) ? state.moisture : 50;
    values = [fallback, fallback];
  }
  const left = 8;
  const right = 632;
  const top = 14;
  const bottom = 174;
  const min = 0;
  const max = 100;
  const points = values.map((value, index) => {
    const x = left + ((right - left) * index) / (values.length - 1);
    const y = bottom - ((value - min) / (max - min)) * (bottom - top);
    return [x, clamp(y, top, bottom)];
  });
  return {
    points,
    path: points
      .map(
        (point, index) =>
          (index ? "L " : "M ") +
          point[0].toFixed(1) +
          " " +
          point[1].toFixed(1),
      )
      .join(" "),
  };
}

function updateChart() {
  const chart = chartPath(state.readings);
  const latest = chart.points.at(-1);
  elements.chartLine.setAttribute("d", chart.path);
  elements.chartArea.setAttribute("d", chart.path + " L 632 174 L 8 174 Z");
  elements.latestPoint.setAttribute("cx", latest[0]);
  elements.latestPoint.setAttribute("cy", latest[1]);

  const wateredAt = state.lastWateredAt ? Date.parse(state.lastWateredAt) : NaN;
  const readingTimes = state.observedAt.map(Date.parse);
  if (Number.isFinite(wateredAt) && readingTimes.length) {
    let nearestIndex = 0;
    readingTimes.forEach((time, index) => {
      if (
        Math.abs(time - wateredAt) <
        Math.abs(readingTimes[nearestIndex] - wateredAt)
      ) {
        nearestIndex = index;
      }
    });
    const markerPoint =
      chart.points[
        Math.round(
          (nearestIndex / Math.max(1, readingTimes.length - 1)) *
            (chart.points.length - 1),
        )
      ];
    elements.marker.hidden = false;
    elements.marker.setAttribute("x1", markerPoint[0]);
    elements.marker.setAttribute("x2", markerPoint[0]);
  } else {
    elements.marker.hidden = true;
  }
}

function persistPreferences() {
  localStorage.setItem(
    "sprout-preferences",
    JSON.stringify({
      name: state.name,
      pot: state.pot,
      lastWateredAt: state.lastWateredAt,
      interactionDates: state.interactionDates,
      discoveredInteractions: state.discoveredInteractions,
      dailyStreak: state.dailyStreak,
      lastDailyCheckIn: state.lastDailyCheckIn,
      holidayUntil: state.holidayUntil,
      sawDrySoil: state.sawDrySoil,
      completedDryDown: state.completedDryDown,
    }),
  );
  localStorage.removeItem("sprout-demo-state");
}

function formatAge(minutes) {
  if (!Number.isFinite(minutes)) return "—";
  if (minutes < 1) return "now";
  if (minutes < 60) return minutes + "m";
  if (minutes < 1440) return Math.floor(minutes / 60) + "h";
  return Math.floor(minutes / 1440) + "d";
}

function wateringCopy() {
  if (!state.lastWateredAt) return "No watering moment logged yet";
  const days = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(state.lastWateredAt)) / 86400000),
  );
  if (days === 0) return "You watered today";
  return "You watered " + days + " day" + (days === 1 ? "" : "s") + " ago";
}

function nextCheckCopy() {
  if (!state.hasLiveData || state.lastReadingMinutes > 180) {
    return "Reconnect Sprout before trusting an estimate.";
  }
  const prediction = estimateNextCheck(
    state.readings.map((moisture, index) => ({
      moisture,
      observedAt: state.observedAt[index],
    })),
  );
  if (prediction.status === "check_now") {
    return "The soil is low. Feel the top 3–5 cm now before deciding to water.";
  }
  if (prediction.status === "estimate") {
    const hours = prediction.hoursUntilThreshold;
    if (hours < 24) return "Likely next soil check in about " + Math.max(1, Math.round(hours)) + " hours.";
    const days = Math.max(1, Math.round(hours / 24));
    return "Likely next soil check in about " + days + " day" + (days === 1 ? "" : "s") + ".";
  }
  if (prediction.status === "no_decline") {
    return "The soil is not drying consistently yet, so there’s no useful estimate.";
  }
  return "I need at least 6 readings over 4 hours before I can estimate.";
}

function localDay(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function checkedInToday() {
  return state.lastDailyCheckIn === localDay();
}

function holidayIsActive() {
  return Boolean(state.holidayUntil && state.holidayUntil > localDay());
}

function holidayDaysLeft() {
  if (!holidayIsActive()) return 0;
  const today = new Date(localDay() + "T12:00:00");
  const until = new Date(state.holidayUntil + "T12:00:00");
  return Math.max(0, Math.ceil((until - today) / 86400000));
}

function formatHolidayDate(value) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(
    new Date(value + "T12:00:00"),
  );
}

function formatHolidayInputDate(value) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value + "T12:00:00"));
}

function updateHolidayDateDisplay() {
  if (elements.holidayReturn.value) {
    elements.holidayReturnDisplay.textContent = formatHolidayInputDate(elements.holidayReturn.value);
  }
}

function holidayReadinessCopy() {
  if (!state.hasLiveData || state.lastReadingMinutes > 180) {
    return "Check the ESP32 power and Wi-Fi before you leave.";
  }
  if (state.moisture < 35) {
    return "Soil is reading low. Feel the top 3–5 cm before deciding whether to water.";
  }
  if (state.moisture < 45) {
    return "Soil is approaching the check line. Keep the plant in cooler indirect light.";
  }
  return `${state.moisture}% moisture. No extra water needed.`;
}

function interactionDoneToday(action) {
  return state.interactionDates[action] === localDay();
}

function roomState() {
  const cushion = state.discoveredInteractions.length >= 4;
  const note = Boolean(state.lastWateredAt);
  const charm = state.readings.length >= 12;
  const pebble = state.completedDryDown;
  const count = 1 + [cushion, note, charm, pebble].filter(Boolean).length;
  let next = "Keep checking in while Sprout learns this pot.";
  if (!cushion) {
    const left = 4 - state.discoveredInteractions.length;
    next = "Try " + left + " more daily interaction" + (left === 1 ? "" : "s") + " to wake the cushion.";
  } else if (!charm) {
    next = Math.max(0, 12 - state.readings.length) + " more real readings will wake the sun charm.";
  } else if (!pebble) {
    next = "A healthy dry-down and recovery will reveal the pebble.";
  } else {
    next = "The windowsill is awake. More tiny room things can come later.";
  }
  return { cushion, note, charm, pebble, count, next };
}

function updateConnection() {
  const stale = state.hasLiveData && state.lastReadingMinutes > 180;
  const status =
    state.connection === "error" || stale
      ? "offline"
      : state.connection === "loading"
        ? "loading"
        : "live";
  elements.sensorState.dataset.status = status;
  elements.connectionNote.dataset.status = status;
  elements.retryButton.hidden = status !== "offline";

  if (status === "live") {
    elements.sensorLabel.textContent = "Sensor online";
    elements.connectionText.innerHTML =
      "<strong>Live readings are on.</strong> Sprout last heard from the pot " +
      formatAge(state.lastReadingMinutes) +
      " ago.";
    elements.historyChip.textContent = "Live";
  } else if (status === "loading") {
    elements.sensorLabel.textContent = "Connecting…";
    elements.connectionText.innerHTML =
      "<strong>Connecting to Sprout…</strong> Looking for the latest soil reading.";
    elements.historyChip.textContent = "Connecting";
  } else {
    elements.sensorLabel.textContent = stale ? "Reading stale" : "Sensor offline";
    elements.connectionText.innerHTML = state.hasLiveData
      ? "<strong>The latest reading is stale.</strong> Check the ESP32’s power and Wi-Fi."
      : "<strong>Sprout cannot reach the sensor.</strong> The last known reading will stay visible while it reconnects.";
    elements.historyChip.textContent = "Offline";
  }
}

function render() {
  if (state.latestObservedAt) {
    state.lastReadingMinutes = readingAgeMinutes(state.latestObservedAt);
  }
  const kind = companionState();
  const copy = copyFor(kind);
  elements.card.dataset.state = kind;
  elements.card.dataset.pot = state.pot;
  elements.name.textContent = state.name || "Sprout";
  elements.helloButtonLabel.textContent =
    "Say hi to " + (state.name || "Sprout");
  elements.message.textContent = copy[1];
  elements.status.textContent = copy[0];
  elements.screenTitle.textContent = copy[2];
  elements.finding.textContent = copy[3];

  elements.moisture.innerHTML = Number.isFinite(state.moisture)
    ? state.moisture + "<span>%</span>"
    : "—<span>%</span>";
  elements.lastReading.textContent = formatAge(state.lastReadingMinutes);
  elements.calibrationCaption.textContent = state.hasLiveData
    ? "Calibrated for this Monstera"
    : "Waiting for a live reading";
  elements.chartNote.textContent = wateringCopy();
  elements.rangePin.style.left =
    clamp(Number.isFinite(state.moisture) ? state.moisture : 50, 5, 95) + "%";
  elements.historySubtitle.textContent =
    state.readings.length > 1
      ? state.readings.length + " recent sensor readings."
      : "Waiting for more readings to draw the soil rhythm.";

  if (state.readings.length) {
    elements.chartSummary.textContent =
      "Moisture moved from " +
      state.readings[0] +
      " percent to " +
      state.moisture +
      " percent across " +
      state.readings.length +
      " live readings. The current companion state is " +
      copy[0].toLowerCase() +
      ".";
  } else {
    elements.chartSummary.textContent =
      "No live moisture readings are available yet.";
  }

  document.querySelectorAll(".swatch").forEach((swatch) => {
    const selected = swatch.dataset.pot === state.pot;
    swatch.classList.toggle("is-selected", selected);
    swatch.setAttribute("aria-pressed", String(selected));
  });

  const room = roomState();
  elements.card.classList.toggle("has-cushion", room.cushion);
  elements.card.classList.toggle("has-note", room.note);
  elements.card.classList.toggle("has-charm", room.charm);
  elements.card.classList.toggle("has-pebble", room.pebble);
  elements.roomProgressLabel.textContent =
    room.count + " of 5 care achievements";
  elements.roomNextHint.textContent = room.next;
  elements.helloButtonLabel.textContent = "Say hello";
  elements.dailyActions.forEach((button) => {
    const done = interactionDoneToday(button.dataset.interaction);
    button.classList.toggle("is-done", done);
    button.setAttribute("aria-pressed", String(done));
  });
  elements.nextCheck.textContent = nextCheckCopy();
  const onHoliday = holidayIsActive();
  elements.holidayBanner.hidden = !onHoliday;
  if (onHoliday) {
    const days = holidayDaysLeft();
    elements.holidayStatus.textContent = "Holiday mode";
    elements.holidayTiming.textContent =
      "Back on " + formatHolidayDate(state.holidayUntil) +
      (days ? ` · ${days} day${days === 1 ? "" : "s"}` : "");
    elements.holidayReadiness.textContent = holidayReadinessCopy();
  }
  elements.holidayButton.textContent = onHoliday ? "End holiday mode" : "Start holiday mode";
  elements.holidaySettingCopy.textContent = onHoliday
    ? "Monitoring only. There is no automatic watering and alerts are for awareness."
    : "Monitor moisture and sensor health while you’re away. There is no automatic watering.";

  updateConnection();
  updateChart();
  persistPreferences();
}

function showToast(message) {
  document.querySelector(".toast")?.remove();
  const toast = document
    .querySelector("#toast-template")
    .content.firstElementChild.cloneNode(true);
  toast.querySelector("p").textContent = message;
  document.body.append(toast);
  requestAnimationFrame(() => toast.classList.add("is-visible"));
  window.setTimeout(() => {
    toast.classList.remove("is-visible");
    window.setTimeout(() => toast.remove(), 260);
  }, 3000);
}

async function loadLiveReadings({ announceFailure = false } = {}) {
  elements.appShell.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/readings?deviceId=monstera-01&limit=168", {
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Reading request failed");
    const payload = await response.json();
    if (!payload.latest || !Array.isArray(payload.readings)) {
      state.connection = "error";
      state.hasLiveData = false;
      render();
      elements.appShell.setAttribute("aria-busy", "false");
      return;
    }

    state.readings = payload.readings.map((reading) =>
      rawToPercent(reading.rawAdc),
    );
    state.observedAt = payload.readings.map((reading) => reading.observedAt);
    state.moisture = rawToPercent(payload.latest.rawAdc);
    state.latestObservedAt = payload.latest.observedAt;
    state.lastReadingMinutes = readingAgeMinutes(state.latestObservedAt);
    state.hasLiveData = true;
    if (state.moisture < 35) state.sawDrySoil = true;
    if (state.sawDrySoil && state.moisture >= 45) {
      state.completedDryDown = true;
    }
    state.connection =
      state.lastReadingMinutes > 180 ? "error" : "live";
    render();
  } catch {
    state.connection = "error";
    render();
    if (announceFailure) {
      showToast("Sprout couldn’t refresh, so the last reading is still showing.");
    }
  } finally {
    elements.appShell.setAttribute("aria-busy", "false");
  }
}

async function loadWateringEvents() {
  try {
    const response = await fetch("/api/watering-events?deviceId=monstera-01&limit=12", {
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Watering-event request failed");
    const payload = await response.json();
    state.wateringEvents = Array.isArray(payload.events) ? payload.events : [];
    if (state.wateringEvents[0]?.wateredAt) {
      state.lastWateredAt = state.wateringEvents[0].wateredAt;
    }
    render();
  } catch (error) {
    console.error("Watering journal load failed", error);
  }
}

elements.waterButton.addEventListener("click", async () => {
  elements.waterButton.disabled = true;
  const wateredAt = new Date().toISOString();
  state.lastWateredAt = wateredAt;
  render();
  elements.card.classList.remove("is-celebrating");
  requestAnimationFrame(() =>
    elements.card.classList.add("is-celebrating"),
  );
  window.setTimeout(() => {
    elements.card.classList.remove("is-celebrating");
  }, 720);
  if (
    navigator.vibrate &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    navigator.vibrate(10);
  }
  try {
    const response = await fetch("/api/watering-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "monstera-01", wateredAt }),
    });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 409 && payload.latest) {
      state.lastWateredAt = payload.latest.wateredAt;
      showToast("Watering was already logged recently, so I kept one entry.");
    } else if (!response.ok || !payload.event) {
      throw new Error("Watering event could not be synced");
    } else {
      state.wateringEvents = [payload.event, ...state.wateringEvents];
      showToast(
        (state.name || "Sprout") +
          " saved the watering moment. The sensor will confirm the change.",
      );
    }
  } catch (error) {
    console.error("Watering journal save failed", error);
    showToast("Watering is saved on this phone; cloud sync can retry later.");
  } finally {
    elements.waterButton.disabled = false;
    render();
  }
});

function playInteraction(action) {
  const cushionWasLocked = state.discoveredInteractions.length < 4;
  if (!state.discoveredInteractions.includes(action)) state.discoveredInteractions.push(action);
  if (!checkedInToday()) {
    state.dailyStreak = state.lastDailyCheckIn === localDay(-1) ? state.dailyStreak + 1 : 1;
    state.lastDailyCheckIn = localDay();
  }
  state.interactionDates[action] = localDay();
  elements.card.classList.remove("is-greeting", "is-tapping-leaves", "is-dusting", "is-rotating");
  window.clearTimeout(helloTimer);
  const animationClass = {
    hello: "is-greeting",
    leaves: "is-tapping-leaves",
    dust: "is-dusting",
    rotate: "is-rotating",
  }[action];
  requestAnimationFrame(() => elements.card.classList.add(animationClass));
  render();
  if (
    navigator.vibrate &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    navigator.vibrate(8);
  }
  showToast(
    cushionWasLocked && state.discoveredInteractions.length === 4
      ? "You discovered every daily interaction. A tiny cushion woke up!"
      : {
          hello: (state.name || "Sprout") + " rustled a hello back.",
          leaves: "The leaves did a tiny happy wiggle.",
          dust: "Sparkly clean. Monstera leaves love a gentle dusting.",
          rotate: "A quarter turn toward even light—wheee!",
        }[action],
  );
  helloTimer = window.setTimeout(() => {
    elements.card.classList.remove("is-greeting", "is-tapping-leaves", "is-dusting", "is-rotating");
  }, 760);
}

elements.dailyActions.forEach((button) =>
  button.addEventListener("click", () => playInteraction(button.dataset.interaction)),
);

document
  .querySelector("#settings-button")
  .addEventListener("click", () => {
    elements.nameInput.value = state.name;
    elements.holidayReturn.min = localDay(1);
    elements.holidayReturn.value = holidayIsActive() ? state.holidayUntil : localDay(11);
    updateHolidayDateDisplay();
    elements.dialog.showModal();
  });
document
  .querySelector(".close-button")
  .addEventListener("click", () => elements.dialog.close());
document.querySelectorAll(".swatch").forEach((swatch) =>
  swatch.addEventListener("click", () => {
    state.pot = swatch.dataset.pot;
    render();
  }),
);
document
  .querySelector("#save-settings")
  .addEventListener("click", () => {
    state.name = elements.nameInput.value.trim() || "Sprout";
    render();
    syncNotificationPreferences().catch((error) =>
      console.error("Notification name sync failed", error),
    );
    showToast("Your companion has a fresh look.");
  });
elements.holidayReviewButton.addEventListener("click", () => {
  elements.nameInput.value = state.name;
  elements.holidayReturn.min = localDay(1);
  elements.holidayReturn.value = state.holidayUntil || localDay(11);
  updateHolidayDateDisplay();
  elements.dialog.showModal();
});
elements.holidayButton.addEventListener("click", () => {
  if (holidayIsActive()) {
    state.holidayUntil = null;
    showToast("Holiday mode is off. Welcome back.");
  } else if (!elements.holidayReturn.value) {
    elements.holidayReturn.focus();
    showToast("Choose when you expect to return.");
    return;
  } else {
    state.holidayUntil = elements.holidayReturn.value;
    showToast("Holiday mode is on. Sprout will keep watch while you’re away.");
  }
  render();
  syncNotificationPreferences().catch((error) =>
    console.error("Holiday notification sync failed", error),
  );
});
elements.holidayReturn.addEventListener("input", updateHolidayDateDisplay);
elements.holidayReturn.addEventListener("change", updateHolidayDateDisplay);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    loadLiveReadings({ announceFailure: true });
  }
});
elements.retryButton.addEventListener("click", () => {
  state.connection = "loading";
  render();
  loadLiveReadings({ announceFailure: true });
});
elements.notificationButton?.addEventListener("click", toggleNotifications);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("/sw.js")
    .then((registration) => {
      serviceWorkerRegistration = registration;
      return updateNotificationSetting();
    })
    .catch((error) => console.error("Service worker registration failed", error));
}

render();
loadLiveReadings();
loadWateringEvents();
window.setInterval(loadLiveReadings, 60000);
