export function currentMonthStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function todayIsoStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function csrfCookie() {
  const item = document.cookie.split("; ").find((part) => part.startsWith("planning_genie_csrf="));
  return item ? decodeURIComponent(item.slice("planning_genie_csrf=".length)) : "";
}

export function authFetch(url, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && !headers.has("X-CSRF-Token")) {
    const token = csrfCookie();
    if (token) headers.set("X-CSRF-Token", token);
  }
  return fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers,
  });
}

export function formatMonthFr(monthStr) {
  const [y, m] = monthStr.split("-").map(Number);
  return new Date(y, (m || 1) - 1, 1).toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
  });
}

export function formatDateFr(iso) {
  if (!iso) return "—";
  const parts = String(iso).slice(0, 10).split("-");
  if (parts.length !== 3) return String(iso);
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function classifyAgentPosition(todayPos) {
  if (!todayPos || !todayPos.length) return "PRESENT";
  const last = todayPos[todayPos.length - 1];
  const code = String(last.code_type || "").toUpperCase();
  const label = String(last.type_libelle || "").toLowerCase();
  if (code === "PRESENT") return "PRESENT";
  if (code.includes("MISSION") || label.includes("mission")) return "MISSION";
  return "ABSENT";
}

export function getOverviewBadge(kind, labelText) {
  const cls =
    kind === "MISSION"
      ? "sec-badge sec-badge--mission"
      : kind === "ABSENT"
      ? "sec-badge sec-badge--absent"
      : "sec-badge sec-badge--present";
  return `<span class="${cls}">${escapeHtml(labelText)}</span>`;
}

export function getOverviewRows(state) {
  const d = state.data || {};
  const agents = d.agents || [];
  const positions = d.positions || [];
  const todayStr = todayIsoStr();

  const rows = agents.map((ag) => {
    const agPositions = positions.filter((p) => Number(p.id_agent) === Number(ag.id_agent));
    const todayPos = agPositions.filter((p) => p.date_debut <= todayStr && p.date_fin >= todayStr);
    const kind = classifyAgentPosition(todayPos);
    const fullName = `${ag.libelle_grade ? `${ag.libelle_grade} ` : ""}${ag.prenom || ""} ${ag.nom || ""}`.trim();
    const todayLabel = todayPos.length
      ? todayPos[todayPos.length - 1].type_libelle || todayPos[todayPos.length - 1].code_type
      : "Présent (défaut)";

    return {
      agent: ag,
      agPositions,
      todayPos,
      kind,
      fullName,
      todayLabel,
      serviceName: ag.nom_service || "Non affecté",
      n1Label: ag.responsable_n1_nom || "",
    };
  });

  const filtered = state.positionFilter
    ? rows.filter((r) => r.kind === state.positionFilter)
    : rows;

  const dir = state.sortDir === "desc" ? -1 : 1;
  filtered.sort((a, b) => {
    let va = "";
    let vb = "";
    switch (state.sortBy) {
      case "service":
        va = a.serviceName;
        vb = b.serviceName;
        break;
      case "n1":
        va = a.n1Label || "zzz";
        vb = b.n1Label || "zzz";
        break;
      case "position":
        va = a.todayLabel;
        vb = b.todayLabel;
        break;
      default:
        va = a.fullName;
        vb = b.fullName;
    }
    return va.localeCompare(vb, "fr", { sensitivity: "base" }) * dir;
  });

  return { allRows: rows, filteredRows: filtered };
}