import { AgentApiClient } from "./agent-api.js";
import { MonthCalendarView } from "./agent-calendar.js";
import { PositionFormController } from "./agent-form.js";
import { PositionsTableView } from "./agent-positions-table.js";
import { TabNavigator } from "./agent-tabs.js";
import { TileManager } from "./agent-tiles.js";

const PARTIALS = [
  "/html/agent/partials/tab-infos.html",
  "/html/agent/partials/tab-planning.html",
  "/html/agent/partials/tab-demandes.html",
  "/html/agent/partials/tab-parametres.html"
];

const storedSession = JSON.parse(sessionStorage.getItem("planning_genie_session") || "null");
const overrideLogin = storedSession?.auth_mode === "override_dev" ? storedSession.user?.login_windows : null;

const apiClient = new AgentApiClient(overrideLogin);
const calendarView = new MonthCalendarView();
const tableView = new PositionsTableView();
const tileManager = new TileManager(overrideLogin || storedSession?.user?.login_windows);

const tabNavigator = new TabNavigator((tabName) => {
  if (tabName === "infos") {
    tileManager.applyLayout();
  } else if (tabName === "parametres") {
    tileManager.renderSettings("tiles-settings-list");
  }
});

const formController = new PositionFormController(apiClient, async () => {
  await loadDashboard();
});

let currentYearMonth = new Date().toISOString().slice(0, 7);

async function stepMonth(delta) {
  const [y, m] = currentYearMonth.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  currentYearMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  await loadDashboard();
}

function renderTileDemandesList(positions) {
  const countEl = document.getElementById("tile-demandes-count");
  const listEl = document.getElementById("tile-demandes-list");
  if (!listEl) return;

  if (countEl) countEl.textContent = String(positions.length);

  if (!positions.length) {
    listEl.innerHTML = `<p class="text-marianne-muted py-2">Aucune demande enregistrée.</p>`;
    return;
  }

  listEl.innerHTML = "";
  for (const pos of positions.slice(0, 5)) {
    const item = document.createElement("div");
    item.className = "flex items-center justify-between gap-2 p-2 rounded bg-marianne-bg border border-slate-100";
    item.innerHTML = `
      <div class="min-w-0">
        <div class="font-medium truncate">${pos.type_libelle}</div>
        <div class="font-mono text-[11px] text-marianne-muted">${pos.date_debut} → ${pos.date_fin}</div>
      </div>
      <span class="shrink-0 px-2 py-0.5 rounded text-[11px] font-semibold bg-white border border-marianne-border">
        ${pos.statut_global}
      </span>
    `;
    listEl.appendChild(item);
  }
}

async function loadDashboard() {
  let data;
  try {
    data = await apiClient.fetchDashboard(currentYearMonth);
  } catch {
    window.location.href = "/";
    return;
  }

  const u = data.user;
  tileManager.setLoginKey(u.login_windows);

  const conges = u.soldes?.conges ?? u.solde_conges ?? 0;
  const rtt = u.soldes?.rtt ?? u.solde_rtt ?? 0;
  const serviceName = u.service?.nom_service || u.nom_service || "Non affecté";
  const roleLabel = u.role?.libelle || u.libelle_role || "";

  document.getElementById("agent-identity").textContent =
    `${u.prenom} ${u.nom} (${u.login_windows}) — ${roleLabel}`;

  document.getElementById("tile-solde-conges").textContent = `${conges} j`;
  document.getElementById("tile-solde-rtt").textContent = `${rtt} j`;
  document.getElementById("tile-service").textContent = serviceName;
  document.getElementById("tile-role").textContent = roleLabel;
  document.getElementById("info-nom-complet").textContent = `${u.prenom} ${u.nom}`;
  document.getElementById("info-matricule").textContent = u.matricule || "—";
  document.getElementById("info-login").textContent = u.login_windows || "—";
  document.getElementById("info-email").textContent = u.email || "—";

  renderTileDemandesList(data.positions);

  formController.populateTypes(data.types_positions);
  calendarView.renderAllLegends(data.types_positions);
  calendarView.renderAllCalendars(data.month, data.planning);
  tableView.render(data.positions);

  tileManager.applyLayout();
}

function bindControls() {
  document.getElementById("prev-month")?.addEventListener("click", () => stepMonth(-1));
  document.getElementById("next-month")?.addEventListener("click", () => stepMonth(1));

  document.querySelectorAll("[data-month-step]").forEach((btn) => {
    btn.addEventListener("click", () => stepMonth(Number(btn.dataset.monthStep)));
  });

  document.getElementById("btn-reset-tiles")?.addEventListener("click", () => {
    tileManager.resetAll();
    tileManager.renderSettings("tiles-settings-list");
  });
}

async function init() {
  const container = document.getElementById("agent-tabs-container");
  const fragments = await Promise.all(
    PARTIALS.map((url) => fetch(url).then((r) => r.text()))
  );
  container.innerHTML = fragments.join("\n");

  tabNavigator.bind();
  formController.bind();
  bindControls();

  tileManager.applyLayout();
  tabNavigator.switchTo("infos");
  await loadDashboard();
}

init();