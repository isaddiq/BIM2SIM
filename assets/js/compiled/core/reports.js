(() => {
  const REPORT_SECTIONS = [
    { id: "project", label: "Project and source model" },
    { id: "quantities", label: "Quantities", has: (c) => !!c.inventory },
    { id: "schedule", label: "Schedule", has: (c) => hasPlan(c) },
    { id: "critical", label: "Critical path", has: (c) => hasPlan(c) && c.plan.critical.length > 0 },
    { id: "levelling", label: "Effect of the available crews", has: (c) => hasPlan(c) && !!c.plan.level },
    { id: "chart", label: "Gantt chart", has: (c) => hasPlan(c) },
    { id: "cost", label: "Cost", has: (c) => hasPlan(c) && !!c.costs },
    { id: "pictures", label: "Pictures of the simulation", has: (c) => hasPlan(c) && !!(c.simulation && c.simulation.pictures.length) },
    { id: "site", label: "Address and site", has: (c) => hasPlan(c) && !!(c.simulation && c.simulation.site.place) },
    { id: "assumptions", label: "Assumptions and warnings", has: (c) => hasPlan(c) },
    { id: "provenance", label: "Where the values come from", has: (c) => hasPlan(c) },
    { id: "limitations", label: "Limitations" }
  ];
  const hasPlan = (c) => !!(c.schedule && c.plan && c.plan.total != null);
  const reportSections = (ctx) => REPORT_SECTIONS.filter((s) => !s.has || s.has(ctx));
  const rf = (v, d = 1) => v == null || Number.isNaN(v) ? "\u2014" : Number(v).toLocaleString("en-GB", { maximumFractionDigits: d });
  function workflowStats(ctx) {
    const out = {};
    const inv = ctx.inventory;
    if (inv) {
      const t = inv.summary.total;
      out.quantities = { state: "done", figures: [[t.rows.toLocaleString(), "quantity rows"], [t.massRows ? `${rf(t.mass / 1e3)} t` : "\u2014", `mass known (${t.massRows.toLocaleString()} rows)`]], note: inv.summary.missingMass ? `${inv.summary.missingMass.toLocaleString()} rows without mass` : "Every row has a mass" };
    } else out.quantities = { state: "empty", figures: [], note: "Reading quantities and materials\u2026" };
    const { schedule, plan } = ctx;
    if (!hasPlan(ctx)) {
      const note = schedule ? "The links form a loop, so there are no dates." : "Generate a schedule, or import one";
      ["activities", "sequencing", "gantt", "simulation"].forEach((id) => {
        out[id] = { state: schedule && id !== "simulation" ? "started" : "empty", figures: [], note };
      });
      return out;
    }
    const defaults = plan.checks.filter((c) => c.id === "example-rates" || c.id === "default-duration").reduce((n, c) => n + c.ids.length, 0);
    const active = schedule.links.filter((l) => l.status !== "rejected").length;
    out.activities = { state: "done", figures: [[schedule.activities.length.toLocaleString(), "activities"], [schedule.activities.reduce((n, a) => n + a.elements.length, 0).toLocaleString(), "elements"]], note: defaults ? `${defaults} durations use example values` : "Every duration comes from project data" };
    out.sequencing = { state: plan.review ? "started" : "done", figures: [[active.toLocaleString(), "links"], [plan.review.toLocaleString(), "not reviewed"]], note: plan.review ? "Review the automatic links" : "Every link is reviewed" };
    out.gantt = { state: "done", figures: [[rf(plan.total), "working days"], [plan.finish, "finish"]], note: `${plan.critical.length} critical activities` };
    out.simulation = { state: "done", figures: ctx.costs ? [[formatMoney(ctx.costs.total, ctx.costs.currency), "indicative cost"]] : [[plan.start, "start"]], note: ctx.costs ? COST_CAVEAT : "Ready to play" };
    return out;
  }
  function sectionHtml(id, ctx) {
    const { project, model, summary } = ctx;
    const h = (title, body) => `<section id="${id}"><h2>${escHtml(title)}</h2>${body}</section>`;
    const missingList = (list) => list.length ? `<h3>Missing information</h3><ul class="warn">${list.map((x) => `<li>${escHtml(x)}</li>`).join("")}</ul>` : "";
    const table = (head, rows) => `<table><tr>${head.map((x) => `<th>${escHtml(x)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c == null ? "\u2014" : escHtml(String(c))}</td>`).join("")}</tr>`).join("")}</table>`;
    switch (id) {
      case "project": {
        const src = project.models[0] || {};
        const miss = [];
        if (summary) {
          const t = summary.physicalCount;
          if (summary.withMaterial && summary.withMaterial.length < t) miss.push(`${t - summary.withMaterial.length} of ${t} physical elements have no material association.`);
          if (summary.withClassification && summary.withClassification.length < t) miss.push(`${t - summary.withClassification.length} of ${t} physical elements have no classification reference.`);
          if (summary.duplicateGlobalIds.length) miss.push(`${summary.duplicateGlobalIds.length} elements share a GlobalId; their records cannot be traced uniquely.`);
        }
        return h("Project and source model", table(["Item", "Value"], [
          ["Project", project.name],
          ["Created", project.createdAt],
          ["Last changed", project.updatedAt],
          ["Source model", model.fileName],
          ["IFC schema", model.schemaVersion],
          ["File size (bytes)", model.fileSize],
          ["SHA-256", ctx.sha256 || src.sha256],
          ["IFC project name", model.project && model.project.name],
          ["Physical elements", summary ? summary.physicalCount : null],
          ["Storeys", model.storeys.length],
          ["Generated with", `${APP_INFO.name} ${APP_INFO.version}, project format v${PROJECT_VERSION}, web-ifc 0.0.35`]
        ]) + `<p class="note">Every record in this report refers to IFC elements by GlobalId. The source file is identified by its SHA-256 hash.</p>` + missingList(miss));
      }
      case "quantities": {
        const inv = ctx.inventory;
        if (!inv) return h("Quantities", '<p class="note">The quantities were not ready when the report was generated.</p>');
        const s = inv.summary;
        return h("Quantities", `<p>Quantities from IfcElementQuantity, converted with the project units, or from closed mesh geometry. Materials are resolved per IfcRelAssociatesMaterial (instance before type) and split into layers, constituents and profiles. Mass = volume \xD7 density, with the density's source recorded.</p>` + table(["Category", "Rows", "Elements", "Volume known m\xB3", "Mass known t", "Rows with mass"], s.categories.map((c) => [c.label, c.rows, c.elements, rf(c.volume, 2), c.massRows ? rf(c.mass / 1e3, 2) : null, `${c.massRows} of ${c.rows}`])) + `<p>Total: ${s.total.rows} rows for ${inv.elementCount} elements; ${rf(s.total.volume, 2)} m\xB3 and ${rf(s.total.mass / 1e3, 2)} t where known.</p>` + missingList([s.missingVolume && `${s.missingVolume} rows without a volume.`, s.missingDensity && `${s.missingDensity} rows without a density.`, s.noMaterial && `${s.noMaterial} elements without a material.`, s.unclassified && `${s.unclassified} rows with an unclassified material.`].filter(Boolean)));
      }
      case "schedule": {
        const { schedule, plan } = ctx, c = schedule.calendar;
        const origin = { generated: "Generated from the model", "ifc-file": "From the IFC file", csv: "From a CSV file", mspdi: "From a Project XML file" }[schedule.source] || schedule.source;
        return h("Schedule", `<p>${escHtml(origin)}. Elements are grouped into activities by storey${schedule.settings.zoning ? ", zone" : ""} and trade. Links come from the rules listed under \u201CWhere the values come from\u201D. Durations are quantity \xF7 production rate \xF7 crews. Dates follow from the critical path method on the working calendar.</p>` + table(["Item", "Value"], [
          ["Start", plan.start],
          ["Finish", plan.finish],
          ["Working days", rf(plan.total)],
          ["Activities", schedule.activities.length],
          ["Links", schedule.links.filter((l) => l.status !== "rejected").length],
          ["Automatic links not reviewed", plan.review],
          ["Working week", c.workingDays.map((d) => WEEKDAYS[d - 1]).join(", ")],
          ["Hours per day", c.hoursPerDay],
          ["Days off", c.holidays.length || "none entered"]
        ]) + `<h3>Activities</h3>${table(["No.", "Activity", "Days", "Start", "Finish", "Float", "Duration from", "Elements"], [...schedule.activities].map((a) => ({ a, r: plan.rows.get(a.id) })).sort((x, y) => x.r.es - y.r.es).map(({ a, r }) => [a.code, a.name, a.milestone ? "milestone" : rf(r.days, 2), r.start, r.finish, r.critical ? "critical" : rf(r.slack), a.milestone ? "" : PROVENANCE_LABEL[r.duration.source] || r.duration.source, a.elements.length]))}`);
      }
      case "critical": {
        const { schedule, plan } = ctx;
        const list = schedule.activities.filter((a) => plan.rows.get(a.id).critical).map((a) => ({ a, r: plan.rows.get(a.id) })).sort((x, y) => x.r.es - y.r.es);
        return h("Critical path", `<p>A delay of one of these ${list.length} activities delays the finish${plan.level ? ", with the crews that are available" : ""}.</p>${table(["No.", "Activity", "Days", "Start", "Finish"], list.map(({ a, r }) => [a.code, a.name, rf(r.days, 2), r.start, r.finish]))}`);
      }
      case "levelling": {
        const { schedule, plan } = ctx, l = plan.level;
        return h("Effect of the available crews", `<p>${l.total > l.base + 1e-6 ? `With enough crews the critical path is ${rf(l.base)} working days. The available crews make it ${rf(l.total)} days.` : `The available crews do not make the schedule longer: ${rf(l.total)} working days.`}</p>` + table(["Trade", "Crews", "Source", "Days of waiting for a crew"], schedule.settings.trades.filter((t) => schedule.activities.some((a) => a.trade === t.id)).map((t) => [t.label, t.crews, PROVENANCE_LABEL[t.source || "auto-default"], rf((l.causes.find((x) => x.trade === t.id) || { days: 0 }).days)])));
      }
      case "chart": {
        const { schedule, plan } = ctx, big = schedule.activities.length > 80;
        return h("Gantt chart", `<div class="figure">${ganttSvg(schedule, plan, { title: schedule.name, width: 1300, links: false, collapsed: big ? summaryGroups(schedule, plan) : null })}</div>${big ? '<p class="note">Storeys and trades only, because the schedule has many activities. Print the full chart from Export.</p>' : ""}`);
      }
      case "cost": {
        const { schedule, plan, costs, costSettings, costData } = ctx;
        const money = (v) => formatMoney(v, costs.currency);
        const trades = [...schedule.settings.trades, SITE_TRADE, UNASSIGNED].map((t) => [t.label, schedule.activities.filter((a) => a.trade === t.id).reduce((n, a) => n + ((costs.byId.get(a.id) || {}).value || 0), 0)]).filter((x) => x[1]);
        const factors = /* @__PURE__ */ new Map();
        costs.byId.forEach((c) => c.lines.forEach((l) => l.factors.forEach((p) => factors.set(p.label, p))));
        return h("Cost", `<p class="warn">${escHtml(COST_CAVEAT)}</p><p>Quantity \xD7 unit rate \xD7 country factor \xD7 price development \xD7 exchange rate. ${costs.priced} of ${costs.of} activities have a rate. Total: <b>${escHtml(money(costs.total))}</b>${costSettings.country ? `, country ${escHtml(costData && costData.countries[costSettings.country] ? costData.countries[costSettings.country].name : costSettings.country)}` : ""}.</p>${table(["Trade", "Cost"], trades.map(([t, v]) => [t, money(v)]))}<h3>Planned cost per month</h3>${table(["Month", "Cost"], costPerMonth(schedule, plan, costs).map((m) => [m.month, money(m.value)]))}` + (factors.size ? `<h3>Factors</h3>${table(["Factor", "Value", "Calculation", "Source", "Date"], [...factors.values()].map((p) => [p.label, rf(p.value, 4), p.detail, p.source, p.date]))}` : "") + missingList(costs.missing.slice(0, 20).concat(costs.example ? ["Some rates are examples: replace them with project data."] : [])));
      }
      case "pictures":
        return h("Pictures of the simulation", `<div class="pictures">${ctx.simulation.pictures.map((p) => `<figure><img src="${p.url}" alt="Simulation on ${escHtml(p.date)}"><figcaption>${escHtml(p.date)}${p.label !== p.date ? `: ${escHtml(p.label)}` : ""}</figcaption></figure>`).join("")}</div><p class="note">The order of elements inside an activity, the site and the crane are illustrations.</p>`);
      case "site": {
        const p = ctx.simulation.site.place;
        return h("Address and site", table(["Item", "Value"], [["Address", p.label], ["Coordinates", `${rf(p.lat, 6)}, ${rf(p.lon, 6)}`], ["Chosen by", PROVENANCE_LABEL[p.source] || p.source], ["Map of", p.date], ["Map data", placeCredit(p)]]) + '<p class="note">Roads and neighbouring buildings are drawn from the map for orientation. They are not a site or traffic plan.</p>');
      }
      case "assumptions": {
        const notes = [...ctx.plan.checks, ...ctx.schedule.notes];
        return h("Assumptions and warnings", notes.length ? `<ul>${notes.map((n) => `<li${n.level === "warn" ? ' class="warn"' : ""}>${escHtml(n.text)}</li>`).join("")}</ul>` : "<p>None.</p>");
      }
      case "provenance": {
        const { schedule, plan, takeoff, costs, costSettings } = ctx;
        const count = (list) => {
          const m = /* @__PURE__ */ new Map();
          list.forEach((k) => m.set(k, (m.get(k) || 0) + 1));
          return [...m].sort((a, b) => b[1] - a[1]);
        };
        const label = (s) => PROVENANCE_LABEL[s] || s;
        const rows = [];
        const push = (what, list) => {
          const n = list.length;
          count(list).forEach(([k, v]) => rows.push([what, label(k), v, `${rf(100 * v / n, 0)}%`]));
        };
        if (takeoff) push("Quantities of elements", [...takeoff.byGid.values()].map((i) => i.source));
        push("Durations", schedule.activities.filter((a) => !a.milestone).map((a) => plan.rows.get(a.id).duration.source));
        push("Trades of activities", schedule.activities.map((a) => a.src && a.src.trade || "rule"));
        if (costs && costSettings) push("Unit rates", Object.values(costSettings.rates).map((r) => r.source));
        const links = /* @__PURE__ */ new Map();
        schedule.links.forEach((l) => {
          const r = links.get(l.rule) || { auto: 0, confirmed: 0, rejected: 0 };
          r[l.status]++;
          links.set(l.rule, r);
        });
        return h("Where the values come from", `${table(["Values", "Source", "Number", "Share"], rows)}<h3>Links by rule</h3>${table(["Rule", "Not reviewed", "Confirmed", "Rejected"], [...links].map(([r, n]) => [RULE_BY_ID[r] && RULE_BY_ID[r].label || { file: "Imported file", user: "Entered by hand" }[r] || r, n.auto, n.confirmed, n.rejected]))}`);
      }
      case "limitations":
        return h("Limitations", `<ul>
        <li>All results depend on the IFC model and on the data entered; missing values are reported as missing, never assumed.</li>
        <li>Quantities derived from tessellated geometry are valid only for closed meshes and are labelled as calculated.</li>
        <li>Schedules made with BIM2SIM are planning aids. They do not replace the judgement of a planner or a structural engineer. Temporary works, site logistics and safety are out of scope.</li></ul>`);
      default:
        return "";
    }
  }
  function combinedReportHtml(ctx, sectionIds, generatedAt = (/* @__PURE__ */ new Date()).toISOString()) {
    const ids = reportSections(ctx).map((s) => s.id).filter((id) => sectionIds.includes(id));
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escHtml(projectTitle(ctx.project, ctx.model))} \xB7 BIM2SIM report</title><style>
    body{font:12px/1.5 'IBM Plex Sans',system-ui,sans-serif;color:#1b1b1b;margin:28px auto;max-width:900px;padding:0 24px}
    h1{font-size:22px;margin:0 0 2px}h2{font-size:15px;margin:26px 0 8px;padding-bottom:4px;border-bottom:2px solid #1f5fbf}h3{font-size:12.5px;margin:12px 0 4px}
    table{width:100%;border-collapse:collapse;margin:8px 0}th,td{text-align:left;vertical-align:top;padding:4px 6px;border-bottom:1px solid #e5e5e5}th{background:#f5f5f5;font-weight:600}
    .note{color:#6b6b6b}.warn{color:#a4600f}.toc{columns:2;padding-left:18px}section{break-inside:auto}h2{break-after:avoid}
    .figure svg{width:100%;height:auto}.pictures{display:grid;grid-template-columns:1fr 1fr;gap:12px}figure{margin:0;break-inside:avoid}figure img{width:100%;border:1px solid #e5e5e5}figcaption{color:#5f5f5f}
    tr{break-inside:avoid}@media print{body{margin:0;max-width:none}a{color:inherit;text-decoration:none}}</style></head><body>
    <h1>${escHtml(projectTitle(ctx.project, ctx.model))}</h1>
    <p class="note">BIM2SIM project report \xB7 source model ${escHtml(ctx.model.fileName)} \xB7 generated ${escHtml(new Date(generatedAt).toLocaleString("en-GB"))}</p>
    <ol class="toc">${ids.map((id) => `<li><a href="#${id}">${escHtml(REPORT_SECTIONS.find((s) => s.id === id).label)}</a></li>`).join("")}</ol>
    ${ids.map((id) => sectionHtml(id, ctx)).join("\n")}
    </body></html>`;
  }
  Object.assign(window, { REPORT_SECTIONS, reportSections, workflowStats, combinedReportHtml });
})();
