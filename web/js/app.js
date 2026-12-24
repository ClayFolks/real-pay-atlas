import {
  WORK_HOURS_PER_MONTH,
  compareOffers,
  evaluateOffer,
  formatMoney,
  formatUsd,
  formatPct,
  buildWaterfallSteps,
  formatComparisonSummary,
} from "./calc.js";
import { fetchLiveRates } from "./fx.js";

const STORAGE_KEY = "real-pay-atlas-saved-v1";

/* ---------- Free vs Pro ----------
 * Free: compare two cities and salaries with USD conversion, monthly breakdown, 9 of 36 cities, 2 of 8 starter scenarios.
 * Pro (license key): the other 27 cities, the other 6 scenarios, equivalent salary and rent-hours charts,
 * lifestyle and savings controls, the 36-city explorer, and saved comparisons.
 */
const FREE_CITY_IDS = ["nyc", "austin", "dc", "lisbon", "london", "tokyo", "toronto", "chicago", "berlin"];
const FREE_PRESET_COUNT = 2;
const gate = window.ClayFolksGate;
let pro = null;
function isPro() { return !!(pro && pro.isUnlocked()); }
function cityLocked(id) { return !isPro() && !FREE_CITY_IDS.includes(id); }
function unlock(feature) { if (pro) pro.requirePro(feature); }

const state = {
  cities: [],
  presets: [],
  fallbackRates: null,
  fx: null,
  tab: "compare",
  cityA: "nyc",
  salaryA: 125000,
  cityB: "austin",
  salaryB: 105000,
  lifestyle: {
    housing: "oneBed",
    commute: "transit",
    dining: "balanced",
    savingsTargetUsd: 1500,
  },
  explorer: {
    search: "",
    region: "ALL",
    sort: "leftoverDesc",
  },
  saved: [],
};

const $ = (id) => document.getElementById(id);

function esc(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2600);
}

function renderWaterfallSvg(offer, accent) {
  const steps = buildWaterfallSteps(offer);
  const W = 440, H = 185, padL = 16, padR = 16, padT = 22, padB = 34;
  const maxV = Math.max(1000, offer.monthlyGrossUsd * 1.08);
  const barW = (W - padL - padR) / steps.length;
  const yOf = (v) => padT + (1 - Math.max(0, v) / maxV) * (H - padT - padB);
  const baseY = yOf(0);
  let running = 0;
  const elems = steps.map((s, i) => {
    const x = padL + i * barW + 8;
    const w = Math.max(20, barW - 16);
    let y, h, fill, valTxt;
    if (s.kind === "start") {
      running = s.value;
      y = yOf(s.value); h = Math.max(2, baseY - y); fill = accent; valTxt = formatUsd(s.value);
    } else if (s.kind === "drop") {
      const top = running;
      running = Math.max(0, running + s.value);
      y = yOf(top); h = Math.max(2, yOf(running) - y);
      fill = s.label === "Taxes" ? "#ef4444" : s.label === "Housing" ? "#f59e0b" : "#64748b";
      valTxt = s.value === 0 ? "$0" : "-" + formatUsd(Math.abs(s.value));
    } else {
      const v = Math.max(0, s.value);
      y = yOf(v); h = Math.max(2, baseY - y);
      fill = s.kind === "end-pos" ? "#059669" : "#dc2626";
      valTxt = formatUsd(s.value);
    }
    return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="5" fill="' + fill + '"/>' +
      '<text x="' + (x + w / 2).toFixed(1) + '" y="' + Math.max(12, y - 5).toFixed(1) + '" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--ink)">' + esc(valTxt) + '</text>' +
      '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="10" fill="var(--ink-muted)">' + esc(s.label) + '</text>';
  }).join("");
  return '<svg class="wf-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Paycheck waterfall for ' + esc(offer.cityName) + '">' +
    '<line x1="' + padL + '" y1="' + baseY.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + baseY.toFixed(1) + '" stroke="var(--border-strong)"/>' +
    elems + '</svg>';
}

function renderWaterfalls(cmp) {
  const wrap = $("waterfall-wrap");
  if (!wrap) return;
  wrap.innerHTML =
    '<div class="wf-box"><h3><span>Offer A · ' + esc(cmp.offerA.cityName) + '</span><span class="num" style="color:var(--accent-a)">' + esc(formatUsd(cmp.offerA.monthlyLeftoverUsd)) + '/mo</span></h3>' + renderWaterfallSvg(cmp.offerA, "#0d9488") + '</div>' +
    '<div class="wf-box"><h3><span>Offer B · ' + esc(cmp.offerB.cityName) + '</span><span class="num" style="color:var(--accent-b)">' + esc(formatUsd(cmp.offerB.monthlyLeftoverUsd)) + '/mo</span></h3>' + renderWaterfallSvg(cmp.offerB, "#2563eb") + '</div>';
}

function getCity(id) {
  return state.cities.find((c) => c.id === id) || state.cities[0];
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    state.saved = Array.isArray(parsed) ? parsed : [];
  } catch {
    state.saved = [];
  }
}

function persistSaved() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.saved));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
  $("saved-count-pill").textContent = String(state.saved.length);
}

function updateFxBadge() {
  const badge = $("fx-badge");
  if (!state.fx) return;
  badge.classList.remove("fx-loading", "fx-live", "fx-fallback");
  if (state.fx.status === "live") {
    badge.classList.add("fx-live");
    badge.textContent = "Live FX · ECB " + state.fx.date;
    badge.title = "Live rates from api.frankfurter.app (updated " + state.fx.date + ")";
  } else {
    badge.classList.add("fx-fallback");
    badge.textContent = "Offline FX · " + state.fx.date;
    badge.title = "Using bundled fallback rates (" + (state.fx.error || "offline") + ")";
  }
}

async function refreshFx(notify) {
  const badge = $("fx-badge");
  badge.className = "fx-badge fx-loading";
  badge.textContent = "Updating FX…";
  state.fx = await fetchLiveRates(state.fallbackRates);
  updateFxBadge();
  renderAll();
  if (notify) {
    showToast(state.fx.status === "live" ? "Live FX rates updated (" + state.fx.date + ")" : "Using offline fallback FX rates");
  }
}

function populateCitySelects() {
  const regions = ["US", "Europe", "Asia-Pacific", "Americas"];
  const html = regions
    .map((reg) => {
      const opts = state.cities
        .filter((c) => c.region === reg)
        .map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.currency)})${cityLocked(c.id) ? " · 🔒 Pro" : ""}</option>`)
        .join("");
      return `<optgroup label="${esc(reg)}">${opts}</optgroup>`;
    })
    .join("");
  $("city-a").innerHTML = html;
  $("city-b").innerHTML = html;
  $("city-a").value = state.cityA;
  $("city-b").value = state.cityB;
  $("city-count-pill").textContent = String(state.cities.length);
}

function syncLifestyleUI() {
  document.querySelectorAll(".segmented[data-control]").forEach((group) => {
    const key = group.getAttribute("data-control");
    const activeVal = state.lifestyle[key];
    group.querySelectorAll("button").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-value") === activeVal);
    });
  });
  $("savings-target-slider").value = String(state.lifestyle.savingsTargetUsd);
  $("savings-target-readout").textContent = formatUsd(state.lifestyle.savingsTargetUsd) + " / mo";
}

function renderOfferKpis(targetId, ev) {
  const surplusClass = ev.monthlyLeftoverUsd < 0 ? "highlight-deficit" : ev.passesTarget ? "highlight-pass" : "highlight-warn";
  const goalLabel = ev.passesTarget
    ? "Meets goal (+" + formatUsd(ev.targetGapUsd) + ")"
    : formatUsd(Math.abs(ev.targetGapUsd)) + " below goal";

  $(targetId).innerHTML = `
    <div class="kpi-box ${surplusClass}">
      <span class="kpi-label">Monthly Leftover</span>
      <strong class="kpi-val num">${esc(formatUsd(ev.monthlyLeftoverUsd))}</strong>
      <span class="kpi-sub num">${esc(formatMoney(ev.monthlyLeftoverLocal, ev.currency, ev.symbol))} · ${esc(goalLabel)}</span>
    </div>
    <div class="kpi-box">
      <span class="kpi-label">Net Take-Home</span>
      <strong class="kpi-val num">${esc(formatUsd(ev.monthlyNetUsd))}/mo</strong>
      <span class="kpi-sub num">${esc(formatPct(ev.effectiveTaxRate))} est. eff. tax</span>
    </div>
    <div class="kpi-box">
      <span class="kpi-label">Hours to Pay Rent</span>
      <strong class="kpi-val num">${ev.hoursToPayRent.toFixed(1)} hrs</strong>
      <span class="kpi-sub num">${esc(formatPct(ev.rentShareOfNet))} of net pay</span>
    </div>
    <div class="kpi-box">
      <span class="kpi-label">Monthly Expenses</span>
      <strong class="kpi-val num">${esc(formatUsd(ev.expensesUsd.total))}</strong>
      <span class="kpi-sub num">${esc(formatMoney(ev.expensesLocal.total, ev.currency, ev.symbol))} local</span>
    </div>
  `;
}

function renderCompare(cmp) {
  const cityA = getCity(state.cityA);
  const cityB = getCity(state.cityB);

  $("meta-a").textContent = cityA.currency + " · " + cityA.country;
  $("meta-b").textContent = cityB.currency + " · " + cityB.country;
  $("cur-a").textContent = cityA.currency;
  $("cur-b").textContent = cityB.currency;
  $("tagline-a").textContent = cityA.tagline;
  $("tagline-b").textContent = cityB.tagline;
  $("salary-a").value = String(state.salaryA);
  $("salary-b").value = String(state.salaryB);

  renderOfferKpis("kpis-a", cmp.offerA);
  renderOfferKpis("kpis-b", cmp.offerB);

  // Verdict card
  const diffMo = Math.abs(cmp.summary.monthlyDiffUsd);
  const diffYr = Math.abs(cmp.summary.annualDiffUsd);
  let headline = "";
  let detail = "";
  if (cmp.summary.winner === "tie") {
    headline = cityA.name + " and " + cityB.name + " are virtually tied in real purchasing power.";
    detail = "Both offers leave nearly the same monthly surplus after local taxes, rent, and everyday living costs.";
  } else {
    const win = cmp.summary.winner === "A" ? cmp.offerA : cmp.offerB;
    const lose = cmp.summary.winner === "A" ? cmp.offerB : cmp.offerA;
    headline = win.cityName + " leaves " + formatUsd(diffMo) + "/mo more in your pocket (" + formatUsd(diffYr) + "/yr).";
    detail =
      win.cityName +
      " yields " +
      formatUsd(win.monthlyLeftoverUsd) +
      "/mo leftover (" +
      win.hoursToPayRent.toFixed(1) +
      " hrs to pay rent) vs. " +
      formatUsd(lose.monthlyLeftoverUsd) +
      "/mo in " +
      lose.cityName +
      " (" +
      lose.hoursToPayRent.toFixed(1) +
      " hrs to pay rent).";
  }

  const eq = cmp.equivalentAInB;
  $("verdict-card").innerHTML = `
    <div>
      <span class="verdict-kicker">Purchasing-Power Verdict</span>
      <h2 class="verdict-headline">${esc(headline)}</h2>
      <p class="verdict-detail">${esc(detail)}</p>
    </div>
    <div class="verdict-equiv-box">
      <div class="small-label">Equivalent Salary in ${esc(cityB.name)}</div>
      <div class="equiv-big num">${esc(formatMoney(eq.targetSalaryLocal, cityB.currency, cityB.symbol))} / yr</div>
      <div class="equiv-sub num">≈ ${esc(formatUsd(eq.targetSalaryUsd))} USD needed to match ${esc(cityA.name)}'s ${esc(formatUsd(cmp.offerA.monthlyLeftoverUsd))}/mo leftover</div>
    </div>
  `;

  // Breakdown table
  $("th-a").textContent = cityA.name + " (A)";
  $("th-b").textContent = cityB.name + " (B)";

  const rows = [
    {
      label: "Gross Monthly Pay",
      aLocal: formatMoney(cmp.offerA.monthlyGrossLocal, cityA.currency, cityA.symbol),
      aUsd: cmp.offerA.monthlyGrossUsd,
      bLocal: formatMoney(cmp.offerB.monthlyGrossLocal, cityB.currency, cityB.symbol),
      bUsd: cmp.offerB.monthlyGrossUsd,
      higherBetter: true,
    },
    {
      label: "Estimated Taxes & Payroll",
      aLocal: "-" + formatMoney(cmp.offerA.monthlyTaxLocal, cityA.currency, cityA.symbol) + " (" + formatPct(cmp.offerA.effectiveTaxRate) + ")",
      aUsd: cmp.offerA.monthlyTaxUsd,
      bLocal: "-" + formatMoney(cmp.offerB.monthlyTaxLocal, cityB.currency, cityB.symbol) + " (" + formatPct(cmp.offerB.effectiveTaxRate) + ")",
      bUsd: cmp.offerB.monthlyTaxUsd,
      higherBetter: false,
    },
    {
      label: "Net Monthly Take-Home",
      aLocal: formatMoney(cmp.offerA.monthlyNetLocal, cityA.currency, cityA.symbol),
      aUsd: cmp.offerA.monthlyNetUsd,
      bLocal: formatMoney(cmp.offerB.monthlyNetLocal, cityB.currency, cityB.symbol),
      bUsd: cmp.offerB.monthlyNetUsd,
      higherBetter: true,
      rowClass: "row-total",
    },
    {
      label: "Housing (" + ({ roommate: "Roommate", studio: "Studio", oneBed: "1-Bedroom" }[state.lifestyle.housing]) + ")",
      aLocal: formatMoney(cmp.offerA.expensesLocal.housing, cityA.currency, cityA.symbol),
      aUsd: cmp.offerA.expensesUsd.housing,
      bLocal: formatMoney(cmp.offerB.expensesLocal.housing, cityB.currency, cityB.symbol),
      bUsd: cmp.offerB.expensesUsd.housing,
      higherBetter: false,
    },
    {
      label: "Groceries",
      aLocal: formatMoney(cmp.offerA.expensesLocal.groceries, cityA.currency, cityA.symbol),
      aUsd: cmp.offerA.expensesUsd.groceries,
      bLocal: formatMoney(cmp.offerB.expensesLocal.groceries, cityB.currency, cityB.symbol),
      bUsd: cmp.offerB.expensesUsd.groceries,
      higherBetter: false,
    },
    {
      label: state.lifestyle.commute === "car" ? "Commute (Car)" : "Commute (Public Transit)",
      aLocal: formatMoney(cmp.offerA.expensesLocal.transport, cityA.currency, cityA.symbol),
      aUsd: cmp.offerA.expensesUsd.transport,
      bLocal: formatMoney(cmp.offerB.expensesLocal.transport, cityB.currency, cityB.symbol),
      bUsd: cmp.offerB.expensesUsd.transport,
      higherBetter: false,
    },
    {
      label: "Utilities & Internet",
      aLocal: formatMoney(cmp.offerA.expensesLocal.utilities, cityA.currency, cityA.symbol),
      aUsd: cmp.offerA.expensesUsd.utilities,
      bLocal: formatMoney(cmp.offerB.expensesLocal.utilities, cityB.currency, cityB.symbol),
      bUsd: cmp.offerB.expensesUsd.utilities,
      higherBetter: false,
    },
    {
      label: "Dining & Lifestyle",
      aLocal: formatMoney(cmp.offerA.expensesLocal.dining, cityA.currency, cityA.symbol),
      aUsd: cmp.offerA.expensesUsd.dining,
      bLocal: formatMoney(cmp.offerB.expensesLocal.dining, cityB.currency, cityB.symbol),
      bUsd: cmp.offerB.expensesUsd.dining,
      higherBetter: false,
    },
    {
      label: "Total Monthly Expenses",
      aLocal: formatMoney(cmp.offerA.expensesLocal.total, cityA.currency, cityA.symbol),
      aUsd: cmp.offerA.expensesUsd.total,
      bLocal: formatMoney(cmp.offerB.expensesLocal.total, cityB.currency, cityB.symbol),
      bUsd: cmp.offerB.expensesUsd.total,
      higherBetter: false,
      rowClass: "row-total",
    },
    {
      label: "True Monthly Leftover Savings",
      aLocal: formatMoney(cmp.offerA.monthlyLeftoverLocal, cityA.currency, cityA.symbol),
      aUsd: cmp.offerA.monthlyLeftoverUsd,
      bLocal: formatMoney(cmp.offerB.monthlyLeftoverLocal, cityB.currency, cityB.symbol),
      bUsd: cmp.offerB.monthlyLeftoverUsd,
      higherBetter: true,
      rowClass: "row-leftover",
    },
  ];

  $("breakdown-tbody").innerHTML = rows
    .map((r) => {
      const diff = r.aUsd - r.bUsd;
      const sign = diff > 0 ? "+" : "";
      const cls = Math.abs(diff) < 1 ? "" : (r.higherBetter ? diff > 0 : diff < 0) ? "diff-pos" : "diff-neg";
      const subA = cityA.currency !== "USD" ? `<span class="sub-usd">${esc(formatUsd(r.aUsd))} USD</span>` : "";
      const subB = cityB.currency !== "USD" ? `<span class="sub-usd">${esc(formatUsd(r.bUsd))} USD</span>` : "";
      return `
        <tr class="${r.rowClass || ""}">
          <td>${esc(r.label)}</td>
          <td class="num">${esc(r.aLocal)}${subA}</td>
          <td class="num">${esc(r.bLocal)}${subB}</td>
          <td class="num ${cls}">${sign}${esc(formatUsd(diff))}</td>
        </tr>
      `;
    })
    .join("");
}

function renderCharts(cmp) {
  const cityA = getCity(state.cityA);
  const cityB = getCity(state.cityB);
  const eqAB = cmp.equivalentAInB;
  const eqBA = cmp.equivalentBInA;

  $("equiv-grid").innerHTML = `
    <div class="card equiv-card">
      <h3>Match ${esc(cityA.name)} (${esc(formatMoney(state.salaryA, cityA.currency, cityA.symbol))}) in ${esc(cityB.name)}</h3>
      <div class="equiv-figure num">${esc(formatMoney(eqAB.targetSalaryLocal, cityB.currency, cityB.symbol))} <span style="font-size:0.9rem;color:#64748b;">/ yr</span></div>
      <p class="equiv-caption num">≈ ${esc(formatUsd(eqAB.targetSalaryUsd))} USD (${eqAB.diffUsd >= 0 ? "+" : ""}${esc(formatPct(eqAB.diffPct))} vs. Offer A) to keep the same ${esc(formatUsd(cmp.offerA.monthlyLeftoverUsd))}/mo leftover.</p>
    </div>
    <div class="card equiv-card b-to-a">
      <h3>Match ${esc(cityB.name)} (${esc(formatMoney(state.salaryB, cityB.currency, cityB.symbol))}) in ${esc(cityA.name)}</h3>
      <div class="equiv-figure num">${esc(formatMoney(eqBA.targetSalaryLocal, cityA.currency, cityA.symbol))} <span style="font-size:0.9rem;color:#64748b;">/ yr</span></div>
      <p class="equiv-caption num">≈ ${esc(formatUsd(eqBA.targetSalaryUsd))} USD (${eqBA.diffUsd >= 0 ? "+" : ""}${esc(formatPct(eqBA.diffPct))} vs. Offer B) to keep the same ${esc(formatUsd(cmp.offerB.monthlyLeftoverUsd))}/mo leftover.</p>
    </div>
  `;

  // Stacked Horizontal Paycheck Allocation SVG
  const segments = [
    { key: "tax", label: "Taxes & Payroll", color: "#64748b" },
    { key: "housing", label: "Housing", color: "#f59e0b" },
    { key: "food", label: "Groceries & Dining", color: "#3b82f6" },
    { key: "other", label: "Transit & Utilities", color: "#8b5cf6" },
    { key: "leftover", label: "Leftover Savings", color: "#10b981" },
  ];

  const barData = [cmp.offerA, cmp.offerB].map((o) => ({
    name: o.cityName,
    gross: Math.max(1, o.monthlyGrossUsd),
    tax: o.monthlyTaxUsd,
    housing: o.expensesUsd.housing,
    food: o.expensesUsd.groceries + o.expensesUsd.dining,
    other: o.expensesUsd.transport + o.expensesUsd.utilities,
    leftover: Math.max(0, o.monthlyLeftoverUsd),
    rawLeftover: o.monthlyLeftoverUsd,
  }));

  const maxGross = Math.max(barData[0].gross, barData[1].gross, 1000);
  const svgW = 560;
  const svgH = 185;
  const barX = 115;
  const barMaxW = 365;

  const barsSvg = barData
    .map((d, idx) => {
      const y = 26 + idx * 78;
      let cursor = barX;
      const rects = segments
        .map((s) => {
          const w = (d[s.key] / maxGross) * barMaxW;
          if (w <= 0.5) return "";
          const rect = `<rect x="${cursor.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="36" fill="${s.color}" rx="3"><title>${esc(s.label)}: ${esc(formatUsd(d[s.key]))}/mo</title></rect>`;
          cursor += w;
          return rect;
        })
        .join("");
      const totalLabel = formatUsd(d.gross) + "/mo";
      const leftText = d.rawLeftover >= 0 ? formatUsd(d.rawLeftover) + " saved" : formatUsd(d.rawLeftover) + " deficit";
      return `
        <text x="0" y="${y + 15}" font-size="13" font-weight="700" fill="#0f172a">${esc(d.name)}</text>
        <text x="0" y="${y + 32}" font-size="11" fill="#64748b">${esc(totalLabel)} gross</text>
        <rect x="${barX}" y="${y}" width="${barMaxW}" height="36" fill="#f1f5f9" rx="5"/>
        ${rects}
        <text x="${barX + barMaxW + 8}" y="${y + 22}" font-size="11.5" font-weight="700" fill="${d.rawLeftover >= 0 ? "#059669" : "#dc2626"}">${esc(leftText)}</text>
      `;
    })
    .join("");

  $("stacked-chart-wrap").innerHTML = `<svg viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Monthly paycheck allocation stacked bar chart">${barsSvg}</svg>`;
  $("stacked-legend").innerHTML = segments
    .map((s) => `<span class="legend-item"><span class="legend-dot" style="background:${s.color}"></span>${esc(s.label)}</span>`)
    .join("");

  // Hours to Pay Rent SVG
  const rentW = 480;
  const rentH = 185;
  const trackX = 110;
  const trackW = 290;
  const guide48 = trackX + (48 / WORK_HOURS_PER_MONTH) * trackW;

  const rentRows = [
    { o: cmp.offerA, color: "#0d9488", y: 34 },
    { o: cmp.offerB, color: "#2563eb", y: 106 },
  ]
    .map(({ o, color, y }) => {
      const clamped = Math.min(WORK_HOURS_PER_MONTH, Math.max(0, o.hoursToPayRent));
      const fillW = (clamped / WORK_HOURS_PER_MONTH) * trackW;
      const barColor = o.hoursToPayRent > 56 ? "#dc2626" : o.hoursToPayRent > 48 ? "#d97706" : color;
      return `
        <text x="0" y="${y + 16}" font-size="13" font-weight="700" fill="#0f172a">${esc(o.cityName)}</text>
        <text x="0" y="${y + 32}" font-size="11" fill="#64748b">${esc(formatUsd(o.expensesUsd.housing))}/mo rent</text>
        <rect x="${trackX}" y="${y + 4}" width="${trackW}" height="28" rx="6" fill="#e2e8f0"/>
        <rect x="${trackX}" y="${y + 4}" width="${fillW.toFixed(1)}" height="28" rx="6" fill="${barColor}"/>
        <text x="${trackX + trackW + 10}" y="${y + 23}" font-size="13" font-weight="700" fill="#0f172a">${o.hoursToPayRent.toFixed(1)} hrs</text>
      `;
    })
    .join("");

  $("rent-hours-wrap").innerHTML = `
    <svg viewBox="0 0 ${rentW} ${rentH}" role="img" aria-label="Work hours required each month to pay rent">
      ${rentRows}
      <line x1="${guide48.toFixed(1)}" y1="20" x2="${guide48.toFixed(1)}" y2="152" stroke="#d97706" stroke-width="1.5" stroke-dasharray="4 3"/>
      <text x="${guide48.toFixed(1)}" y="168" font-size="10.5" font-weight="600" fill="#b45309" text-anchor="middle">48 hrs (30% net guideline)</text>
      <text x="${trackX}" y="168" font-size="10.5" fill="#64748b">0h</text>
      <text x="${trackX + trackW}" y="168" font-size="10.5" fill="#64748b" text-anchor="end">160h</text>
    </svg>
  `;

  const faster = cmp.offerA.hoursToPayRent <= cmp.offerB.hoursToPayRent ? cmp.offerA : cmp.offerB;
  const slower = faster === cmp.offerA ? cmp.offerB : cmp.offerA;
  const hrDiff = Math.abs(cmp.offerA.hoursToPayRent - cmp.offerB.hoursToPayRent);
  $("rent-hours-notes").textContent =
    "Rent takes " +
    hrDiff.toFixed(1) +
    " fewer net work hours per month in " +
    faster.cityName +
    " (" +
    faster.hoursToPayRent.toFixed(1) +
    " hrs) than in " +
    slower.cityName +
    " (" +
    slower.hoursToPayRent.toFixed(1) +
    " hrs).";

  // Savings goal bars
  const target = Math.max(100, state.lifestyle.savingsTargetUsd);
  const maxScale = Math.max(target * 1.35, cmp.offerA.monthlyLeftoverUsd, cmp.offerB.monthlyLeftoverUsd, 1000);
  $("goal-bars-wrap").innerHTML = [
    { o: cmp.offerA, color: "#0d9488" },
    { o: cmp.offerB, color: "#2563eb" },
  ]
    .map(({ o, color }) => {
      const pct = Math.max(0, Math.min(100, (o.monthlyLeftoverUsd / maxScale) * 100));
      const badge = o.passesTarget
        ? `<span class="goal-status status-pass">PASS · +${esc(formatUsd(o.targetGapUsd))}/mo</span>`
        : `<span class="goal-status status-gap">GAP · ${esc(formatUsd(o.targetGapUsd))}/mo</span>`;
      return `
        <div class="goal-row">
          <div class="goal-row-head">
            <span>${esc(o.cityName)} ${badge}</span>
            <span class="num">${esc(formatUsd(o.monthlyLeftoverUsd))} / ${esc(formatUsd(state.lifestyle.savingsTargetUsd))} goal</span>
          </div>
          <div class="goal-track">
            <div class="goal-fill" style="width:${pct.toFixed(1)}%;background:${o.passesTarget ? color : "#dc2626"}"></div>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderExplorer() {
  const q = state.explorer.search.trim().toLowerCase();
  const reg = state.explorer.region;
  const rates = state.fx.rates;

  let items = state.cities
    .filter((c) => reg === "ALL" || c.region === reg)
    .filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.country.toLowerCase().includes(q) ||
        c.currency.toLowerCase().includes(q)
    )
    .map((c) => ({ city: c, ev: evaluateOffer(c, c.medianSalary, state.lifestyle, rates) }));

  const sort = state.explorer.sort;
  items.sort((x, y) => {
    if (sort === "leftoverDesc") return y.ev.monthlyLeftoverUsd - x.ev.monthlyLeftoverUsd;
    if (sort === "rentHoursAsc") return x.ev.hoursToPayRent - y.ev.hoursToPayRent;
    if (sort === "taxAsc") return x.ev.effectiveTaxRate - y.ev.effectiveTaxRate;
    if (sort === "rentAsc") return x.ev.expensesUsd.housing - y.ev.expensesUsd.housing;
    return x.city.name.localeCompare(y.city.name);
  });

  $("explorer-summary").textContent =
    "Showing " +
    items.length +
    " of " +
    state.cities.length +
    " cities at local median salary (" +
    ({ roommate: "Roommate", studio: "Studio", oneBed: "1-Bedroom" }[state.lifestyle.housing]) +
    ", " +
    (state.lifestyle.commute === "car" ? "Car" : "Transit") +
    ").";

  if (!items.length) {
    $("explorer-grid").innerHTML = `<div class="empty-state">No cities match "${esc(state.explorer.search)}".</div>`;
    return;
  }

  $("explorer-grid").innerHTML = items
    .map(({ city, ev }) => {
      const leftColor = ev.monthlyLeftoverUsd >= state.lifestyle.savingsTargetUsd ? "#059669" : ev.monthlyLeftoverUsd >= 0 ? "#0f172a" : "#dc2626";
      return `
        <article class="city-card">
          <div class="city-card-head">
            <div>
              <h3 class="city-card-title">${esc(city.name)}</h3>
              <div class="city-card-sub">${esc(city.country)} · ${esc(city.currency)}</div>
            </div>
            <span class="region-pill">${esc(city.region)}</span>
          </div>
          <div class="city-metrics">
            <div class="city-metric">
              <span>Median Pay</span>
              <strong class="num">${esc(formatMoney(city.medianSalary, city.currency, city.symbol))}</strong>
            </div>
            <div class="city-metric">
              <span>Est. Eff. Tax</span>
              <strong class="num">${esc(formatPct(ev.effectiveTaxRate))}</strong>
            </div>
            <div class="city-metric">
              <span>Rent (USD)</span>
              <strong class="num">${esc(formatUsd(ev.expensesUsd.housing))}/mo · ${ev.hoursToPayRent.toFixed(0)}h</strong>
            </div>
            <div class="city-metric">
              <span>Leftover (USD)</span>
              <strong class="num" style="color:${leftColor}">${esc(formatUsd(ev.monthlyLeftoverUsd))}/mo</strong>
            </div>
          </div>
          <div class="city-card-actions">
            <button type="button" class="btn-set-a" data-pick-a="${esc(city.id)}">Set as Offer A</button>
            <button type="button" class="btn-set-b" data-pick-b="${esc(city.id)}">Set as Offer B</button>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderSaved() {
  $("presets-grid").innerHTML = state.presets
    .map((p, i) => {
      const cA = getCity(p.offerA.cityId);
      const cB = getCity(p.offerB.cityId);
      const locked = !isPro() && i >= FREE_PRESET_COUNT;
      return `
        <button type="button" class="preset-card${locked ? " cf-locked-item" : ""}" data-preset="${esc(p.id)}"${locked ? ' data-cf-locked="1" data-cf-feature="More starter scenarios"' : ""}>
          <span class="preset-title">${esc(p.title)}${locked ? " " + gate.pill : ""}</span>
          <span class="preset-sub">${esc(p.subtitle)}</span>
          <span class="preset-meta num">${esc(cA.name)} ${esc(formatMoney(p.offerA.salary, cA.currency, cA.symbol))} vs. ${esc(cB.name)} ${esc(formatMoney(p.offerB.salary, cB.currency, cB.symbol))}</span>
        </button>
      `;
    })
    .join("");

  $("saved-count-pill").textContent = String(state.saved.length);
  if (!state.saved.length) {
    $("saved-list").innerHTML = `<div class="empty-state">No saved comparisons yet. Use "Save Comparison" on the Compare tab to bookmark any offer matchup.</div>`;
    return;
  }

  $("saved-list").innerHTML = state.saved
    .map((item) => {
      const cA = getCity(item.cityA);
      const cB = getCity(item.cityB);
      return `
        <div class="saved-row">
          <div class="saved-info">
            <strong>${esc(item.label)}</strong>
            <span class="num">${esc(cA.name)} (${esc(formatMoney(item.salaryA, cA.currency, cA.symbol))}) vs. ${esc(cB.name)} (${esc(formatMoney(item.salaryB, cB.currency, cB.symbol))}) · ${esc(item.lifestyle.housing)}, ${esc(item.lifestyle.commute)}</span>
          </div>
          <div class="saved-actions">
            <button type="button" class="btn-primary btn-sm" data-load-saved="${esc(item.id)}">Load</button>
            <button type="button" class="btn-ghost btn-sm" data-del-saved="${esc(item.id)}">Delete</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function setTab(tabName) {
  const valid = ["compare", "charts", "explorer", "saved"];
  state.tab = valid.includes(tabName) ? tabName : "compare";
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-tab") === state.tab);
  });
  document.querySelectorAll(".view").forEach((v) => {
    v.classList.toggle("active", v.id === "view-" + state.tab);
  });
  $("lifestyle-bar").style.display = state.tab === "saved" ? "none" : "";
  if (location.hash !== "#" + state.tab) {
    history.replaceState(null, "", "#" + state.tab);
  }
}

function applyGating() {
  const locked = !isPro();
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    const tab = btn.getAttribute("data-tab");
    if (gate) gate.markTab(btn, locked && (tab === "charts" || tab === "explorer"));
  });
  const bar = $("lifestyle-bar");
  if (bar && gate) {
    let note = bar.querySelector(":scope > .cf-lifestyle-lock");
    if (locked && !note) {
      note = document.createElement("div");
      note.className = "cf-lifestyle-lock cf-lock-note";
      note.innerHTML = '<span data-cf-locked="1" data-cf-feature="Lifestyle and savings controls" role="button" tabindex="0" style="cursor:pointer">Lifestyle &amp; savings controls ' +
        gate.pill + ' · using the default 1-bedroom, transit, balanced lifestyle</span>';
      bar.appendChild(note);
    }
    if (!locked && note) note.remove();
    if (locked) gate.overlay(bar, "Lifestyle and savings controls", "Housing, commute, dining and monthly savings-goal controls.");
    else gate.removeOverlay(bar);
  }
  const saveBtn = $("save-compare-btn");
  if (saveBtn && gate) {
    saveBtn.toggleAttribute("data-cf-locked", locked);
    if (locked) saveBtn.setAttribute("data-cf-feature", "Saved comparisons");
    gate.markTab(saveBtn, locked);
  }
  const savedSection = $("saved-list") && $("saved-list").closest("section.card");
  if (savedSection && gate) {
    let panel = savedSection.querySelector(":scope > .cf-saved-lock");
    if (locked && !panel) {
      panel = document.createElement("div");
      panel.className = "cf-saved-lock";
      panel.innerHTML = gate.panel("Saved comparisons are part of Pro", "Bookmark offer matchups and reload them later.");
      savedSection.appendChild(panel);
    }
    if (!locked && panel) panel.remove();
    $("saved-list").hidden = locked;
    const clearBtn = $("clear-saved-btn");
    if (clearBtn) clearBtn.hidden = locked;
  }
  if (locked && (state.tab === "charts" || state.tab === "explorer")) setTab("compare");
  if (locked && (cityLocked(state.cityA) || cityLocked(state.cityB))) {
    if (cityLocked(state.cityA)) state.cityA = "nyc";
    if (cityLocked(state.cityB)) state.cityB = "austin";
    $("city-a").value = state.cityA;
    $("city-b").value = state.cityB;
  }
}

function renderAll() {
  if (!state.cities.length || !state.fx) return;
  applyGating();
  const cityA = getCity(state.cityA);
  const cityB = getCity(state.cityB);
  const cmp = compareOffers(cityA, state.salaryA, cityB, state.salaryB, state.lifestyle, state.fx.rates);
  renderCompare(cmp);
  renderCharts(cmp);
  renderExplorer();
  renderSaved();
}

function bindEvents() {
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.getAttribute("data-tab");
      if (!isPro() && (tab === "charts" || tab === "explorer")) {
        unlock(tab === "charts" ? "Equivalent salary and charts" : "The 36-city explorer");
        return;
      }
      setTab(tab);
    });
  });

  // Locked Pro controls and items open the Unlock Pro modal.
  document.addEventListener("click", (e) => {
    const el = e.target.closest && e.target.closest("[data-cf-locked]");
    if (el && !isPro()) {
      e.preventDefault();
      e.stopPropagation();
      unlock(el.getAttribute("data-cf-feature") || "This");
    }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const el = e.target.closest && e.target.closest('[data-cf-locked][role="button"]');
    if (el && !isPro()) { e.preventDefault(); unlock(el.getAttribute("data-cf-feature") || "This"); }
  });

  $("fx-refresh-btn").addEventListener("click", () => refreshFx(true));

  $("city-a").addEventListener("change", (e) => {
    if (cityLocked(e.target.value)) {
      e.target.value = state.cityA;
      unlock("More cities");
      return;
    }
    state.cityA = e.target.value;
    state.salaryA = getCity(state.cityA).medianSalary;
    renderAll();
  });

  $("city-b").addEventListener("change", (e) => {
    if (cityLocked(e.target.value)) {
      e.target.value = state.cityB;
      unlock("More cities");
      return;
    }
    state.cityB = e.target.value;
    state.salaryB = getCity(state.cityB).medianSalary;
    renderAll();
  });

  $("salary-a").addEventListener("input", (e) => {
    const val = Number(e.target.value);
    if (Number.isFinite(val) && val >= 0) {
      state.salaryA = val;
      renderAll();
    }
  });

  $("salary-b").addEventListener("input", (e) => {
    const val = Number(e.target.value);
    if (Number.isFinite(val) && val >= 0) {
      state.salaryB = val;
      renderAll();
    }
  });

  $("swap-btn").addEventListener("click", () => {
    [state.cityA, state.cityB] = [state.cityB, state.cityA];
    [state.salaryA, state.salaryB] = [state.salaryB, state.salaryA];
    $("city-a").value = state.cityA;
    $("city-b").value = state.cityB;
    renderAll();
  });

  document.querySelectorAll(".segmented[data-control]").forEach((group) => {
    const key = group.getAttribute("data-control");
    group.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-value]");
      if (!btn) return;
      state.lifestyle[key] = btn.getAttribute("data-value");
      syncLifestyleUI();
      renderAll();
    });
  });

  $("savings-target-slider").addEventListener("input", (e) => {
    state.lifestyle.savingsTargetUsd = Number(e.target.value) || 0;
    $("savings-target-readout").textContent = formatUsd(state.lifestyle.savingsTargetUsd) + " / mo";
    renderAll();
  });

  $("save-compare-btn").addEventListener("click", () => {
    if (!isPro()) { unlock("Saved comparisons"); return; }
    const cA = getCity(state.cityA);
    const cB = getCity(state.cityB);
    const rawLabel = $("save-name-input").value.trim();
    const label = rawLabel || cA.name + " vs. " + cB.name;
    state.saved.unshift({
      id: "cmp-" + Date.now(),
      label,
      cityA: state.cityA,
      salaryA: state.salaryA,
      cityB: state.cityB,
      salaryB: state.salaryB,
      lifestyle: { ...state.lifestyle },
      createdAt: new Date().toISOString(),
    });
    $("save-name-input").value = "";
    persistSaved();
    renderSaved();
    showToast("Saved: " + label);
  });

  $("explorer-search").addEventListener("input", (e) => {
    state.explorer.search = e.target.value;
    renderExplorer();
  });

  $("region-filters").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-region]");
    if (!btn) return;
    state.explorer.region = btn.getAttribute("data-region");
    $("region-filters").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
    renderExplorer();
  });

  $("explorer-sort").addEventListener("change", (e) => {
    state.explorer.sort = e.target.value;
    renderExplorer();
  });

  $("explorer-grid").addEventListener("click", (e) => {
    const aBtn = e.target.closest("button[data-pick-a]");
    const bBtn = e.target.closest("button[data-pick-b]");
    if (aBtn) {
      const id = aBtn.getAttribute("data-pick-a");
      state.cityA = id;
      state.salaryA = getCity(id).medianSalary;
      $("city-a").value = id;
      renderAll();
      setTab("compare");
      showToast("Set Offer A to " + getCity(id).name);
    } else if (bBtn) {
      const id = bBtn.getAttribute("data-pick-b");
      state.cityB = id;
      state.salaryB = getCity(id).medianSalary;
      $("city-b").value = id;
      renderAll();
      setTab("compare");
      showToast("Set Offer B to " + getCity(id).name);
    }
  });

  $("presets-grid").addEventListener("click", (e) => {
    const card = e.target.closest("button[data-preset]");
    if (!card) return;
    const preset = state.presets.find((p) => p.id === card.getAttribute("data-preset"));
    if (!preset) return;
    if (!isPro() && state.presets.indexOf(preset) >= FREE_PRESET_COUNT) { unlock("More starter scenarios"); return; }
    state.cityA = preset.offerA.cityId;
    state.salaryA = preset.offerA.salary;
    state.cityB = preset.offerB.cityId;
    state.salaryB = preset.offerB.salary;
    state.lifestyle = { ...preset.lifestyle };
    $("city-a").value = state.cityA;
    $("city-b").value = state.cityB;
    syncLifestyleUI();
    renderAll();
    setTab("compare");
    showToast("Loaded preset: " + preset.title);
  });

  $("saved-list").addEventListener("click", (e) => {
    const loadBtn = e.target.closest("button[data-load-saved]");
    const delBtn = e.target.closest("button[data-del-saved]");
    if (loadBtn) {
      const item = state.saved.find((s) => s.id === loadBtn.getAttribute("data-load-saved"));
      if (!item) return;
      state.cityA = item.cityA;
      state.salaryA = item.salaryA;
      state.cityB = item.cityB;
      state.salaryB = item.salaryB;
      state.lifestyle = { ...item.lifestyle };
      $("city-a").value = state.cityA;
      $("city-b").value = state.cityB;
      syncLifestyleUI();
      renderAll();
      setTab("compare");
      showToast("Loaded: " + item.label);
    } else if (delBtn) {
      const id = delBtn.getAttribute("data-del-saved");
      state.saved = state.saved.filter((s) => s.id !== id);
      persistSaved();
      renderSaved();
      showToast("Comparison deleted");
    }
  });

  $("clear-saved-btn").addEventListener("click", () => {
    if (!state.saved.length) return;
    state.saved = [];
    persistSaved();
    renderSaved();
    showToast("Cleared saved comparisons");
  });

  window.addEventListener("hashchange", () => {
    const hash = location.hash.replace("#", "");
    if (!hash) return;
    if (!isPro() && (hash === "charts" || hash === "explorer")) {
      setTab("compare");
      unlock(hash === "charts" ? "Equivalent salary and charts" : "The 36-city explorer");
      return;
    }
    setTab(hash);
  });
}

async function init() {
  if (window.ClayFolksPro && window.ClayFolksProConfig) {
    const cfg = window.ClayFolksProConfig;
    pro = window.ClayFolksPro.init({
      app: cfg.slug, buyAppUrl: cfg.buyAppUrl, buyAllUrl: cfg.buyAllUrl,
      freeLabel: "Free · 9 of 36 cities",
      onChange: function () {
        populateCitySelects();
        renderAll();
      }
    });
  }
  loadSaved();
  const [citiesRes, presetsRes, ratesRes] = await Promise.all([
    fetch("data/cities.json"),
    fetch("data/presets.json"),
    fetch("data/fallback-rates.json"),
  ]);
  state.cities = await citiesRes.json();
  state.presets = await presetsRes.json();
  state.fallbackRates = await ratesRes.json();

  // Seed initial state with bundled fallback rates immediately for zero-flicker render
  state.fx = {
    status: "fallback",
    source: state.fallbackRates.source,
    date: state.fallbackRates.date,
    rates: Object.assign({ USD: 1 }, state.fallbackRates.rates),
  };

  populateCitySelects();
  syncLifestyleUI();
  bindEvents();
  const themeBtn = $("theme-toggle");
  try {
    const t = localStorage.getItem("rpa.theme");
    if (t === "dark" || t === "light") document.documentElement.setAttribute("data-theme", t);
  } catch {}
  if (themeBtn) themeBtn.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("rpa.theme", next); } catch {}
    showToast("Theme: " + next);
  });
  const copyBtn = $("copy-summary-btn");
  if (copyBtn) copyBtn.addEventListener("click", async () => {
    if (!state._lastCmp) return;
    const text = formatComparisonSummary(state._lastCmp);
    try { await navigator.clipboard.writeText(text); showToast("Copied comparison summary!"); }
    catch { showToast("Summary ready"); }
  });
  const csvBtn = $("export-csv-btn");
  if (csvBtn) csvBtn.addEventListener("click", () => {
    if (!state._lastCmp) return;
    const c = state._lastCmp, a = c.offerA, b = c.offerB;
    const rows = [
      ["Metric", a.cityName + " (USD/mo)", b.cityName + " (USD/mo)"],
      ["Gross Pay", Math.round(a.monthlyGrossUsd), Math.round(b.monthlyGrossUsd)],
      ["Taxes", Math.round(a.monthlyTaxUsd), Math.round(b.monthlyTaxUsd)],
      ["Housing", Math.round(a.expensesUsd.housing), Math.round(b.expensesUsd.housing)],
      ["Commute", Math.round(a.expensesUsd.transport), Math.round(b.expensesUsd.transport)],
      ["Groceries + Dining + Utilities", Math.round(a.expensesUsd.groceries + a.expensesUsd.dining + a.expensesUsd.utilities), Math.round(b.expensesUsd.groceries + b.expensesUsd.dining + b.expensesUsd.utilities)],
      ["Monthly Leftover", Math.round(a.monthlyLeftoverUsd), Math.round(b.monthlyLeftoverUsd)],
    ].map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(",")).join("\n");
    const blob = new Blob([rows], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "real-pay-comparison.csv";
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Exported comparison CSV");
  });
  updateFxBadge();

  const initialHash = location.hash.replace("#", "");
  if (initialHash && !(!isPro() && (initialHash === "charts" || initialHash === "explorer"))) setTab(initialHash);

  renderAll();
  refreshFx(false);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

init();
