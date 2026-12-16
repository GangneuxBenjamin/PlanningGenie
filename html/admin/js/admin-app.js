import { adminApiUrl, adminFetch } from "./admin-api.js";
import { setupAdminTabsAndPreferences } from "./admin-preferences.js";
import { setupAdminUsers } from "./admin-users.js";
import { setupAdminPositions } from "./admin-positions.js";
import { setupAdminAudit } from "./admin-audit.js";
import { setupAdminPlaces } from "./admin-places.js";
import { setupAdminData } from "./admin-data.js";
import { setupAdminCsvImport } from "./admin-csv-import.js";
import { setupAdminSpa } from "./admin-spa.js";
import { setupAdminRationnaireExchange } from "./admin-rationnaire.js";
import { setupAdminNotifications } from "./admin-notifications.js";

function escapeHtml(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const adminState = {
  agents: [],
  grades: [],
  services: [],
  typesPositions: [],
  lieux: [],
  absenceRequests: [],
  audit: [],
  selectedAgentId: null,
  selectedSectionId: null,
  tilesConfig: [],
  selectedSection: "",
  usersPage: 1,
};

function getAgentSectionCode(agent) {
  if (!agent) return "";

  const directCode =
    agent.code_section ??
    agent.section ??
    agent.section_code ??
    agent.service?.code_section ??
    agent.section?.code_section ??
    "";
  if (String(directCode).trim()) {
    return String(directCode).trim();
  }

  const idService = agent.id_service ?? agent.service_id ?? agent.service?.id_service;
  if (idService !== null && idService !== undefined && idService !== "") {
    const match = adminState.services.find(
      (s) => Number(s.id_service ?? s.id) === Number(idService)
    );
    if (match?.code_section) {
      return String(match.code_section).trim();
    }
  }

  return "";
}

let loadAdminData;
const reloadAdminData = (...args) => loadAdminData(...args);

const adminUsers = setupAdminUsers({
  adminState,
  escapeHtml,
  getAgentSectionCode,
  adminApiUrl,
  adminFetch,
  loadAdminData: reloadAdminData,
});

const adminPositions = setupAdminPositions({
  adminApiUrl,
  adminFetch,
  setPosFeedback,
  loadAdminData: reloadAdminData,
});

function setCityFeedback(msg, isError = false) {
  const el = document.getElementById("admin-city-feedback");
  if (!el) return;
  el.textContent = msg || "";
  el.className = `text-xs font-medium min-h-[1rem] mb-2 ${
    isError ? "text-rose-700" : "text-emerald-700"
  }`;
}

function setPosFeedback(msg, isError = false) {
  const el = document.getElementById("admin-pos-feedback");
  if (!el) return;
  el.textContent = msg || "";
  el.className = `text-[11px] font-medium min-h-[1rem] ${
    isError ? "text-rose-700" : "text-emerald-700"
  }`;
}

function setPrefsFeedback(msg, isError = false) {
  const fb = document.getElementById("admin-prefs-feedback");
  if (!fb) return;
  fb.textContent = msg || "";
  fb.className = `text-xs font-medium ${isError ? "text-rose-700" : "text-emerald-700"}`;
}

const adminAudit = setupAdminAudit({ adminState, escapeHtml });
const adminPlaces = setupAdminPlaces({
  escapeHtml,
  adminApiUrl,
  adminFetch,
  setCityFeedback,
  loadAdminData: reloadAdminData,
});
const adminData = setupAdminData({
  adminState,
  adminApiUrl,
  adminFetch,
  escapeHtml,
  setCityFeedback,
  adminUsers,
  adminPositions,
  adminAudit,
  adminPlaces,
});
loadAdminData = adminData.loadAdminData;

const adminCsvImport = setupAdminCsvImport({
  adminApiUrl,
  adminFetch,
  loadAdminData: reloadAdminData,
});
const adminSpa = setupAdminSpa({
  adminApiUrl,
  adminFetch,
  loadAdminData: reloadAdminData,
});
const adminRationnaireExchange = setupAdminRationnaireExchange({
  adminApiUrl,
  adminFetch,
});
const adminNotifications = setupAdminNotifications({
  adminApiUrl,
  adminFetch,
  escapeHtml,
});

function bindAddPositionTypeModal() {
  const openBtn = document.getElementById("btn-add-pos-type");
  const modal = document.getElementById("admin-pos-type-modal");
  const form = document.getElementById("admin-pos-type-form");
  const closeBtn = document.getElementById("admin-pos-type-close");
  const cancelBtn = document.getElementById("admin-pos-type-cancel");
  const saveBtn = document.getElementById("admin-pos-type-save");
  const fb = document.getElementById("admin-pos-type-feedback");

  const codeInput = document.getElementById("admin-pos-type-code");
  const libelleInput = document.getElementById("admin-pos-type-libelle");
  const categorieSelect = document.getElementById("admin-pos-type-categorie");
  const couleurInput = document.getElementById("admin-pos-type-couleur");
  const rationnaireCb = document.getElementById("admin-pos-type-rationnaire");
  const validationCb = document.getElementById("admin-pos-type-validation");

  if (!openBtn || !modal || !form) return;

  const setModalFeedback = (msg, isError = true) => {
    if (!fb) return;
    fb.textContent = msg || "";
    fb.className = `text-[11px] font-medium min-h-[1rem] ${
      isError ? "text-rose-700" : "text-emerald-700"
    }`;
  };

  const openModal = () => {
    form.reset();
    if (couleurInput) couleurInput.value = "#0369a1";
    if (validationCb) validationCb.checked = true;
    setModalFeedback("", false);
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    codeInput?.focus();
  };

  const closeModal = () => {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    setModalFeedback("", false);
  };

  openBtn.addEventListener("click", openModal);
  closeBtn?.addEventListener("click", closeModal);
  cancelBtn?.addEventListener("click", closeModal);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const codeType = (codeInput?.value || "").trim().toUpperCase();
    const libelle = (libelleInput?.value || "").trim();
    const categorie = (categorieSelect?.value || "").trim();
    const couleurHex = (couleurInput?.value || "#0369a1").trim();
    const compteRationnaire = rationnaireCb?.checked ? 1 : 0;
    const necessiteValidation = validationCb?.checked ? 1 : 0;

    if (!codeType || !libelle || !categorie) {
      setModalFeedback("Renseignez le code, le libellé et la catégorie.", true);
      return;
    }

    if (saveBtn) saveBtn.disabled = true;
    setModalFeedback("", false);

    try {
      const resp = await adminFetch(adminApiUrl("/api/admin/types-positions"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code_type: codeType,
          libelle,
          categorie,
          couleur_hex: couleurHex,
          compte_rationnaire: compteRationnaire,
          necessite_validation: necessiteValidation,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setModalFeedback(data.detail || `Erreur (${resp.status}).`, true);
        return;
      }

      closeModal();
      setPosFeedback(`Type de position « ${libelle} » ajouté.`);
      await loadAdminData();
    } catch (err) {
      setModalFeedback(`Erreur réseau : ${err.message}`, true);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });
}

async function initAdminPage() {
  const statusBadge = document.getElementById("admin-status-badge");
  const sessionLoginEl = document.getElementById("admin-session-login");
  const sessionRoleEl = document.getElementById("admin-session-role");

  setupAdminTabsAndPreferences({ adminState, escapeHtml, setPrefsFeedback });
  adminUsers.bindUsersFilterAndPagination();

  adminPositions.bindForcePositionForm();
  if (typeof adminPositions.bindAbsExcepHoursForm === "function") {
    adminPositions.bindAbsExcepHoursForm();
  }
  bindAddPositionTypeModal();

  try {
    const resp = await adminFetch(adminApiUrl("/api/auth/session"));
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = await resp.json();
    const user = data.user || {};

    if (sessionLoginEl) {
      sessionLoginEl.textContent = `Session Windows : ${user.login_windows || "INCONNU"}`;
    }
    if (sessionRoleEl) {
      sessionRoleEl.textContent = `Profil : ${user.role?.libelle || user.role?.code_role || "Administrateur"}`;
    }
    if (statusBadge) {
      statusBadge.textContent = "Connecté";
    }
  } catch (err) {
    if (statusBadge) {
      statusBadge.textContent = "Session non vérifiée";
    }
    console.warn("Session admin non chargée :", err);
  }

  adminAudit.bindAuditFilter();

  adminCsvImport.bindImportAgentsCsv();
  adminCsvImport.bindExportAgentsCsv();
  adminSpa.bind();
  adminRationnaireExchange.bind();
  adminNotifications.bind();
  adminUsers.bindAgentModal();
  adminUsers.bindSectionModal();

  await loadAdminData();
}

document.addEventListener("DOMContentLoaded", initAdminPage);