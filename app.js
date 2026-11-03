const initialState = { name: "Sprout", pot: "terracotta", moisture: 58, lastReadingMinutes: 43, lastWateredDays: 2, readings: [76, 73, 70, 67, 64, 62, 58] };
const saved = JSON.parse(localStorage.getItem("sprout-demo-state") || "null");
const state = { ...initialState, ...saved };
const elements = {
  card: document.querySelector(".companion-card"), name: document.querySelector("#companion-name"),
  message: document.querySelector("#care-message"), status: document.querySelector("#status-label"),
  moisture: document.querySelector("#moisture-value"), lastReading: document.querySelector("#last-reading"),
  chartLine: document.querySelector("#chart-line"), chartArea: document.querySelector("#chart-area"),
  latestPoint: document.querySelector("#latest-point"), marker: document.querySelector("#water-marker"),
  chartNote: document.querySelector("#chart-note"), dialog: document.querySelector("#settings-dialog"),
  nameInput: document.querySelector("#name-input")
};

function companionState() {
  if (state.lastReadingMinutes > 180) return "offline";
  if (state.moisture <= 32) return "thirsty";
  if (state.moisture >= 62) return "happy";
  return "watching";
}
function copyFor(kind) {
  const name = state.name || "Sprout";
  return {
    happy: ["Happy and hydrated", name + " is feeling fresh. Keep following your plant’s rhythm."],
    watching: ["Watching closely", "I’m learning your pot’s rhythm. Keep logging water with me."],
    thirsty: ["Time to check soil", name + " is low in the range we’ve been learning. Feel the soil before watering."],
    offline: ["I’m out of touch", "I haven’t felt the soil in a while. Check my power, Wi-Fi, and sensor cable."]
  }[kind];
}
function chartPath(values) {
  const left = 8, right = 632, top = 14, bottom = 174, min = 20, max = 90;
  const points = values.map((value, index) => {
    const x = left + ((right - left) * index) / (values.length - 1);
    const y = bottom - ((value - min) / (max - min)) * (bottom - top);
    return [x, Math.max(top, Math.min(bottom, y))];
  });
  return { points, path: points.map((point, index) => (index ? "L " : "M ") + point[0].toFixed(1) + " " + point[1].toFixed(1)).join(" ") };
}
function updateChart() {
  const chart = chartPath(state.readings), latest = chart.points.at(-1), waterPoint = chart.points[Math.max(0, state.readings.length - 3)];
  elements.chartLine.setAttribute("d", chart.path);
  elements.chartArea.setAttribute("d", chart.path + " L 632 174 L 8 174 Z");
  elements.latestPoint.setAttribute("cx", latest[0]); elements.latestPoint.setAttribute("cy", latest[1]);
  elements.marker.setAttribute("x1", waterPoint[0]); elements.marker.setAttribute("x2", waterPoint[0]);
}
function persist() { localStorage.setItem("sprout-demo-state", JSON.stringify(state)); }
function render() {
  const kind = companionState(), copy = copyFor(kind);
  elements.card.dataset.state = kind; elements.card.dataset.pot = state.pot;
  elements.name.textContent = state.name || "Sprout"; elements.message.textContent = copy[1]; elements.status.textContent = copy[0];
  elements.moisture.innerHTML = state.moisture + "<span>%</span>";
  elements.lastReading.textContent = state.lastReadingMinutes < 60 ? state.lastReadingMinutes + "m" : Math.round(state.lastReadingMinutes / 60) + "h";
  elements.chartNote.innerHTML = "<span aria-hidden=\"true\">💧</span> You watered " + (state.lastWateredDays === 0 ? "just now" : state.lastWateredDays + " day" + (state.lastWateredDays === 1 ? "" : "s") + " ago");
  updateChart(); persist();
}
function showToast(message) {
  const toast = document.querySelector("#toast-template").content.firstElementChild.cloneNode(true);
  toast.querySelector("p").textContent = message; document.body.append(toast);
  requestAnimationFrame(() => toast.classList.add("is-visible"));
  window.setTimeout(() => { toast.classList.remove("is-visible"); window.setTimeout(() => toast.remove(), 260); }, 3000);
}
document.querySelector("#water-button").addEventListener("click", () => {
  state.lastWateredDays = 0; state.moisture = Math.min(82, state.moisture + 18); state.readings = [...state.readings.slice(1), state.moisture]; state.lastReadingMinutes = 0;
  render(); showToast((state.name || "Sprout") + " saved your watering moment.");
});
document.querySelector("#settings-button").addEventListener("click", () => { elements.nameInput.value = state.name; elements.dialog.showModal(); });
document.querySelector(".close-button").addEventListener("click", () => elements.dialog.close());
document.querySelectorAll(".swatch").forEach((swatch) => swatch.addEventListener("click", () => {
  document.querySelector(".swatch.is-selected")?.classList.remove("is-selected"); swatch.classList.add("is-selected"); state.pot = swatch.dataset.pot; elements.card.dataset.pot = state.pot;
}));
document.querySelector("#save-settings").addEventListener("click", () => { state.name = elements.nameInput.value.trim() || "Sprout"; render(); showToast("Your companion has a fresh look."); });
render();
