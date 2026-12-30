const CSV_FILE = "abkuerzungen.csv";
const MAX_RESULTS = 40;

const SUP_SUB_MAP = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
  "⁺": "+", "⁻": "-", "⁼": "=", "⁽": "(", "⁾": ")",
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
  "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
  "₊": "+", "₋": "-", "₌": "=", "₍": "(", "₎": ")",
  "ₐ": "a", "ₑ": "e", "ₕ": "h", "ᵢ": "i", "ⱼ": "j",
  "ₖ": "k", "ₗ": "l", "ₘ": "m", "ₙ": "n", "ₒ": "o",
  "ₚ": "p", "ᵣ": "r", "ₛ": "s", "ₜ": "t", "ᵤ": "u",
  "ᵥ": "v", "ₓ": "x", "ⁿ": "n"
};

function normalizeText(value) {
  let text = String(value || "");

  // Hoch- und tiefgestellte Unicode-Zeichen auf Normalzeichen abbilden
  text = Array.from(text, (ch) => SUP_SUB_MAP[ch] || ch).join("");

  // Unicode-Kompatibilitätsformen auflösen (z. B. hoch-/tiefgestellte Buchstaben)
  text = text.normalize("NFKC").toLowerCase();

  // Bindestriche, Minus- und Pluszeichen (inkl. hoch-/tiefgestellt & Unicode-Striche) entfernen
  text = text.replace(/[\-\u2010-\u2015\u2212+⁺⁻₊₋]/g, "");

  // Mehrfache Leerzeichen glätten
  return text.replace(/\s+/g, " ").trim();
}

function parseDelimitedLine(line, delimiter) {
  const fields = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function parseCsv(rawText) {
  const cleaned = rawText.replace(/^\uFEFF/, "");
  const lines = cleaned.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return [];

  const firstLine = lines[0];
  const delimiter = firstLine.includes(";") ? ";" : ",";
  const firstCols = parseDelimitedLine(firstLine, delimiter).map((c) => normalizeText(c));
  const startIndex =
    firstCols[0]?.includes("abkurz") || firstCols[0]?.includes("abkürz") ? 1 : 0;

  const seenExact = new Set();
  const entries = [];

  for (let i = startIndex; i < lines.length; i += 1) {
    const cols = parseDelimitedLine(lines[i], delimiter);
    const abbr = (cols[0] || "").trim();
    const full = cols.slice(1).join(delimiter).trim();
    if (!abbr && !full) continue;

    const exactKey = `${abbr}\u0000${full}`;
    if (seenExact.has(exactKey)) continue;
    seenExact.add(exactKey);

    entries.push({
      abbr,
      full,
      normAbbr: normalizeText(abbr),
      normFull: normalizeText(full)
    });
  }

  return entries;
}

async function fetchCsvText() {
  const response = await fetch(CSV_FILE, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const buffer = await response.arrayBuffer();
  const utf8Text = new TextDecoder("utf-8").decode(buffer);
  // Falls Excel im Windows-1252-Zeichensatz gespeichert hat, sauber neu dekodieren
  if (utf8Text.includes("\uFFFD")) {
    return new TextDecoder("windows-1252").decode(buffer);
  }
  return utf8Text;
}

const searchInput = document.getElementById("search-input");
const clearBtn = document.getElementById("clear-btn");
const statusLine = document.getElementById("status-line");
const resultsList = document.getElementById("results-list");
const detailCard = document.getElementById("detail-card");
const detailAbbr = document.getElementById("detail-abbr");
const detailFull = document.getElementById("detail-full");
const detailRelated = document.getElementById("detail-related");
const detailRelatedList = document.getElementById("detail-related-list");
const closeDetailBtn = document.getElementById("close-detail-btn");

let dictionary = [];

function rankEntry(entry, normQuery) {
  if (entry.normAbbr === normQuery) return 0;
  if (entry.normAbbr.startsWith(normQuery)) return 1;
  if (entry.normAbbr.includes(normQuery)) return 2;
  if (entry.normFull.startsWith(normQuery)) return 3;
  if (entry.normFull.includes(normQuery)) return 4;
  return 99;
}

function showDetail(entry) {
  detailAbbr.textContent = entry.abbr;
  detailFull.textContent = entry.full;

  const related = dictionary.filter(
    (item) => item !== entry && item.normAbbr === entry.normAbbr
  );

  detailRelatedList.innerHTML = "";
  if (related.length > 0) {
    related.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = `${item.abbr}: ${item.full}`;
      detailRelatedList.appendChild(li);
    });
    detailRelated.hidden = false;
  } else {
    detailRelated.hidden = true;
  }

  detailCard.hidden = false;

  // Suchfeld und Trefferliste nach Auswahl leeren
  searchInput.value = "";
  clearBtn.hidden = true;
  resultsList.innerHTML = "";
  statusLine.textContent = `${dictionary.length} Einträge durchsuchbar.`;
}

function renderResults() {
  const rawQuery = searchInput.value;
  clearBtn.hidden = rawQuery.length === 0;
  resultsList.innerHTML = "";

  const normQuery = normalizeText(rawQuery);
  if (!normQuery) {
    statusLine.textContent = `${dictionary.length} Einträge durchsuchbar.`;
    return;
  }

  const matches = dictionary
    .map((entry) => ({ entry, score: rankEntry(entry, normQuery) }))
    .filter((item) => item.score < 99)
    .sort((a, b) => a.score - b.score || a.entry.abbr.localeCompare(b.entry.abbr, "de"));

  if (matches.length === 0) {
    statusLine.textContent = "Keine passenden Einträge gefunden.";
    return;
  }

  const visible = matches.slice(0, MAX_RESULTS);
  statusLine.textContent =
    matches.length > MAX_RESULTS
      ? `${matches.length} Treffer gefunden (erste ${MAX_RESULTS} angezeigt).`
      : `${matches.length} Treffer gefunden.`;

  visible.forEach(({ entry }) => {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "result-item";

    const abbrSpan = document.createElement("span");
    abbrSpan.className = "result-abbr";
    abbrSpan.textContent = entry.abbr;

    const fullSpan = document.createElement("span");
    fullSpan.className = "result-full";
    fullSpan.textContent = entry.full;

    button.append(abbrSpan, fullSpan);
    button.addEventListener("click", () => showDetail(entry));
    li.appendChild(button);
    resultsList.appendChild(li);
  });
}

searchInput.addEventListener("input", renderResults);

clearBtn.addEventListener("click", () => {
  searchInput.value = "";
  renderResults();
  searchInput.focus();
});

closeDetailBtn.addEventListener("click", () => {
  detailCard.hidden = true;
  searchInput.focus();
});

fetchCsvText()
  .then((text) => {
    dictionary = parseCsv(text);
    statusLine.textContent = `${dictionary.length} Einträge geladen und durchsuchbar.`;
  })
  .catch(() => {
    statusLine.textContent =
      "Die Datei abkuerzungen.csv konnte nicht geladen werden. Prüfe Dateinamen und Aufruf über GitHub Pages.";
  });
