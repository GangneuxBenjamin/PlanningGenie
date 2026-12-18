import { classifyAgentPosition, formatDateFr, todayIsoStr } from "./secretariat-utils.js?v=1";

function getExportRows(state) {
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
      kind,
      fullName,
      todayLabel,
      serviceName: ag.nom_service || "Non affecté",
      n1Label: ag.responsable_n1_nom || "",
    };
  });

  return state.positionFilter ? rows.filter((r) => r.kind === state.positionFilter) : rows;
}

function buildTabExportDataset(state, tabKey) {
  const d = state.data;
  if (!d) return null;

  const positions = d.positions || [];

  switch (tabKey) {
    case "overview": {
      const rows = getExportRows(state);
      return {
        filename: `situation_globale_${state.month}`,
        sheetName: "Situation globale",
        headers: ["Matricule", "Agent", "Service", "Responsable N+1", "Position du jour", "Positions sur le mois"],
        rows: rows.map((row) => {
          const monthText = row.agPositions.length
            ? row.agPositions
                .map((p) => `${p.type_libelle || p.code_type} (${formatDateFr(p.date_debut)} -> ${formatDateFr(p.date_fin)})`)
                .join(" | ")
            : "Aucune";
          return [
            row.agent.matricule || "—",
            row.fullName,
            row.serviceName,
            row.n1Label || "—",
            row.todayLabel,
            monthText,
          ];
        }),
      };
    }

    case "personnel": {
      const personnel = d.personnel || [];
      return {
        filename: `repertoire_personnel_${state.month}`,
        sheetName: "Personnel",
        headers: [
          "Matricule", "Nom", "Prénom", "Grade", "Catégorie",
          "Service", "Rôle", "Responsable N+1", "Login Windows", "Email", "Statut",
        ],
        rows: personnel.map((person) => {
          const gradeLabel = person.code_grade && person.code_grade !== "—" && person.grade !== person.code_grade
            ? `${person.grade} (${person.code_grade})`
            : person.grade || "—";
          const catLabel = person.categorie_spa && person.categorie_spa !== "—" && person.categorie !== person.categorie_spa
            ? `${person.categorie} (${person.categorie_spa})`
            : person.categorie || "—";
          return [
            person.matricule || "—", person.nom || "", person.prenom || "",
            gradeLabel, catLabel, person.service || "—", person.role || "—",
            person.responsable_n1 || "—", person.login_windows || "—", person.email || "—", person.statut || "—",
          ];
        }),
      };
    }

    case "suppleances": {
      const suppleances = d.suppleances || [];
      return {
        filename: `suppleances_${state.month}`,
        sheetName: "Suppléances",
        headers: ["Titulaire", "Suppléant", "Service", "Du", "Au", "Statut", "Motif"],
        rows: suppleances.map((sp) => [
          sp.titulaire || "—", sp.suppleant || "—", sp.service || "—",
          sp.date_debut ? formatDateFr(sp.date_debut) : "—",
          sp.date_fin ? formatDateFr(sp.date_fin) : "—",
          sp.statut || "—", sp.motif || "—",
        ]),
      };
    }

    case "absences": {
      const rows = positions.filter((p) => (p.code_type || "").toUpperCase() !== "PRESENT");
      return {
        filename: `absences_missions_${state.month}`,
        sheetName: "Absences & Missions",
        headers: ["Agent", "Service", "Type", "Du", "Au", "Statut"],
        rows: rows.map((p) => [
          `${p.agent_prenom || ""} ${p.agent_nom || ""}`.trim(),
          p.nom_service || "Non affecté",
          p.type_libelle || p.code_type,
          formatDateFr(p.date_debut),
          formatDateFr(p.date_fin),
          p.statut_global || "—",
        ]),
      };
    }

    case "rationnaires": {
      const rows = d.rationnaire_s1 || [];
      const startLabel = rows[0]?.date || state.month;
      return {
        filename: `rationnaires_S1_${startLabel}`,
        sheetName: "Rationnaires S+1",
        headers: ["Jour", "Date", "Effectif total", "Rationnaires prévus", "Non mangeants", "Absents / Missions"],
        rows: rows.map((r) => {
          const rationnairesVal = r.repas_prevus ?? r.rationnaires ?? 0;
          const absentsVal = Math.max(0, (r.effectif_total ?? 0) - rationnairesVal - (r.non_mangeants ?? 0));
          return [
            r.jour || "", formatDateFr(r.date), r.effectif_total ?? 0,
            rationnairesVal, r.non_mangeants ?? 0, absentsVal,
          ];
        }),
      };
    }

    case "anomalies": {
      const anomalies = d.anomalies || [];
      return {
        filename: `anomalies_${state.month}`,
        sheetName: "Anomalies",
        headers: ["Type", "Agent", "Service", "Détail"],
        rows: anomalies.map((a) => [
          a.type || "ANOMALIE", a.agent || "—", a.service || "Non affecté", a.detail || "—",
        ]),
      };
    }

    default:
      return null;
  }
}

function downloadCsvFile(filename, headers, rows) {
  const escapeCsvCell = (val) => {
    const text = String(val ?? "").replace(/\r?\n/g, " ");
    return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [headers.map(escapeCsvCell).join(";"), ...rows.map((r) => r.map(escapeCsvCell).join(";"))];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `${filename}.csv`);
}

function xmlEscape(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function excelColumnName(colIndex) {
  let idx = colIndex + 1;
  let name = "";
  while (idx > 0) {
    const rem = (idx - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    idx = Math.floor((idx - 1) / 26);
  }
  return name;
}

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRaw(bytes) {
  if (typeof CompressionStream === "undefined") return { data: bytes, method: 0 };
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  return { data, method: 8 };
}

async function buildZipBlob(entries) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const rawBytes = encoder.encode(entry.content);
    const checksum = crc32(rawBytes);
    const { data: compBytes, method } = await deflateRaw(rawBytes);

    const localHeader = new Uint8Array(30);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, method, true);
    lv.setUint16(12, 0x0021, true); lv.setUint32(14, checksum, true);
    lv.setUint32(18, compBytes.length, true); lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localParts.push(localHeader, nameBytes, compBytes);

    const centralHeader = new Uint8Array(46);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true); cv.setUint16(14, 0x0021, true); cv.setUint32(16, checksum, true);
    cv.setUint32(20, compBytes.length, true); cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true); cv.setUint32(42, offset, true);
    centralParts.push(centralHeader, nameBytes);

    offset += localHeader.length + nameBytes.length + compBytes.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);

  return new Blob([...localParts, ...centralParts, eocd], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

async function downloadXlsxFile(filename, sheetName, headers, rows) {
  const safeSheetName = String(sheetName || "Export").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Export";
  const allRows = [headers, ...rows];

  const colsXml = headers.length
    ? `<cols>${headers.map((h, i) => {
        const maxLen = Math.max(String(h ?? "").length, ...rows.map((r) => String(r[i] ?? "").length));
        return `<col min="${i + 1}" max="${i + 1}" width="${Math.min(Math.max(maxLen + 3, 12), 55)}" customWidth="1"/>`;
      }).join("")}</cols>`
    : "";

  const rowsXml = allRows.map((row, rIdx) => {
    const styleAttr = rIdx === 0 ? ` s="1"` : "";
    const cellsXml = row.map((val, cIdx) => {
      const ref = `${excelColumnName(cIdx)}${rIdx + 1}`;
      if (typeof val === "number" && Number.isFinite(val)) return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${xmlEscape(val)}</t></is></c>`;
    }).join("");
    return `<row r="${rIdx + 1}">${cellsXml}</row>`;
  }).join("");

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${colsXml}<sheetData>${rowsXml}</sheetData></worksheet>`;
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEscape(safeSheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`;
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

  const blob = await buildZipBlob([
    { name: "[Content_Types].xml", content: contentTypesXml },
    { name: "_rels/.rels", content: rootRelsXml },
    { name: "xl/workbook.xml", content: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", content: workbookRelsXml },
    { name: "xl/styles.xml", content: stylesXml },
    { name: "xl/worksheets/sheet1.xml", content: sheetXml },
  ]);
  triggerDownload(blob, `${filename}.xlsx`);
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportTabData(state, tabKey, format) {
  const dataset = buildTabExportDataset(state, tabKey);
  if (!dataset) return;
  if (format === "xlsx") {
    await downloadXlsxFile(dataset.filename, dataset.sheetName, dataset.headers, dataset.rows);
  } else {
    downloadCsvFile(dataset.filename, dataset.headers, dataset.rows);
  }
}