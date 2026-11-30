(() => {
  const readJson = (el, key) => {
    if (!el || !el.dataset[key]) return [];
    try {
      const parsed = JSON.parse(el.dataset[key]);
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  };

  const activateGroup = (root, itemSel) => {
    if (!root) return;
    const items = root.querySelectorAll(itemSel);
    items.forEach((btn) => {
      btn.addEventListener("click", (e) => {
        if (
          btn.tagName === "A" &&
          btn.getAttribute("href") &&
          btn.getAttribute("href") !== "#"
        ) {
          return;
        }
        e.preventDefault();
        items.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      });
    });
  };

  const renderChart = (chart) => {
    const weekData = readJson(chart, "chart");
    if (!weekData.length) {
      chart.innerHTML = `<p class="sz-panel-sub mb-0">Chưa có doanh thu trong kỳ này.</p>`;
      return;
    }

    const isMini = chart.classList.contains("sz-chart-mini");
    const isDense = chart.classList.contains("is-dense") || weekData.length > 10;
    const width = isMini ? 360 : 720;
    const height = isMini ? 195 : 275;
    const pad = isMini
      ? { l: 34, r: 10, t: 22, b: 36 }
      : { l: 44, r: 16, t: 26, b: isDense ? 42 : 48 };
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const ticks = isMini ? 3 : 4;

    const values = weekData.map((d) => Number(d.value) || 0);
    const peak = Math.max(0, ...values);
    const padded = peak <= 0 ? 1 : peak * 1.12;
    const rawStep = padded / ticks;
    const pow = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
    const step =
      [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10]
        .map((n) => n * pow)
        .find((n) => n * ticks >= padded) || pow * 2;
    const max = Math.max(0.4, Number((step * ticks).toFixed(2)));

    const slot = innerW / weekData.length;
    const barW = isDense
      ? Math.max(8, Math.min(18, slot * 0.58))
      : Math.max(18, Math.min(isMini ? 26 : 46, slot * 0.48));
    const xAt = (idx) => pad.l + slot * idx + slot / 2;
    const yAt = (val) => pad.t + innerH - (Math.min(max, Math.max(0, val)) / max) * innerH;

    const tickLabel = (val) => {
      if (!val || val <= 0) return "0";
      if (val >= 10) return String(Math.round(val));
      return String(Number(val.toFixed(2)));
    };

    const formatRawVnd = (d) => {
      const raw = d.raw != null ? Number(d.raw) : Math.round((Number(d.value) || 0) * 1_000_000);
      return `${raw.toLocaleString("vi-VN")} ₫`;
    };

    const formatShortBarValue = (d) => {
      const val = Number(d.value) || 0;
      const raw = d.raw != null ? Number(d.raw) : Math.round(val * 1_000_000);
      if (raw <= 0) return "";
      if (raw < 1_000_000) return `${Math.round(raw / 1000)}k`;
      return `${Number(val.toFixed(2))}tr`;
    };

    const columnPath = (x, y, w, h) => {
      if (h <= 0) return "";
      const r = Math.min(7, w / 2, h / 2);
      if (h < r * 2) return `M${x},${y} h${w} v${h} h${-w} Z`;
      return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
    };

    const gradId = isMini ? "szDrinkColGrad" : "szMainColGrad";
    const gradTop = isMini ? "#0ea5e9" : "#10b981";
    const gradBottom = isMini ? "#0284c7" : "#059669";

    const gridLines = Array.from({ length: ticks + 1 }, (_, idx) => {
      const val = (max / ticks) * (ticks - idx);
      const y = yAt(val);
      return `
        <line x1="${pad.l}" y1="${y}" x2="${width - pad.r}" y2="${y}" stroke="${idx === ticks ? "#cbd5e1" : "#e2e8f0"}" stroke-width="1" ${idx === ticks ? "" : 'stroke-dasharray="4 4"'}></line>
        <text x="${pad.l - 8}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="11" font-weight="600">${tickLabel(val)}</text>
      `;
    }).join("");

    const columns = weekData
      .map((d, idx) => {
        const val = Number(d.value) || 0;
        const cx = xAt(idx);
        const x = cx - barW / 2;
        const baseY = yAt(0);
        const h = val > 0 ? Math.max(6, (val / max) * innerH) : 0;
        const y = baseY - h;
        const valText = formatShortBarValue(d);
        const showEveryLabel = (!isMini && weekData.length <= 12) || !isDense || idx % 2 === 0 || idx === weekData.length - 1;

        const bgTrack = `<rect x="${x}" y="${pad.t}" width="${barW}" height="${innerH}" rx="${Math.min(6, barW / 2)}" fill="#f1f5f9" opacity="0.55"></rect>`;
        const barEl =
          h > 0
            ? `<path d="${columnPath(x, y, barW, h)}" fill="url(#${gradId})">
                 <title>${d.day}${d.dateLabel ? ` (${d.dateLabel})` : ""}: ${formatRawVnd(d)}</title>
               </path>`
            : `<rect x="${x}" y="${baseY - 3}" width="${barW}" height="3" rx="1.5" fill="#cbd5e1">
                 <title>${d.day}${d.dateLabel ? ` (${d.dateLabel})` : ""}: 0 ₫</title>
               </rect>`;

        const topLabel =
          valText && (!isDense || val === peak)
            ? `<text x="${cx}" y="${Math.max(13, y - 6)}" text-anchor="middle" fill="${isMini ? "#0369a1" : "#047857"}" font-size="${isMini ? "10" : "11"}" font-weight="800">${valText}</text>`
            : "";

        const xDayLabel = showEveryLabel
          ? `<text x="${cx}" y="${height - (isMini || isDense || !d.dateLabel ? 12 : 20)}" text-anchor="middle" fill="#334155" font-size="${isDense ? "10" : "11.5"}" font-weight="700">${d.day}</text>`
          : "";
        const xDateSub =
          !isMini && !isDense && d.dateLabel && weekData.length <= 7
            ? `<text x="${cx}" y="${height - 6}" text-anchor="middle" fill="#94a3b8" font-size="10" font-weight="600">${d.dateLabel}</text>`
            : "";

        return `<g class="sz-svg-col">${bgTrack}${barEl}${topLabel}${xDayLabel}${xDateSub}</g>`;
      })
      .join("");

    chart.innerHTML = `
      <div class="sz-line-plot" style="margin-top:8px;">
        <svg class="sz-line-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" style="width:100%;height:auto;display:block;overflow:visible;">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${gradTop}" />
              <stop offset="100%" stop-color="${gradBottom}" />
            </linearGradient>
          </defs>
          ${gridLines}
          ${columns}
        </svg>
      </div>
    `;
  };

  document.querySelectorAll(".sz-chart[data-chart]").forEach(renderChart);

  const renderCourtChart = (chart) => {
    const rows = readJson(chart, "courts");
    const colors = ["#059669", "#0ea5e9", "#f59e0b", "#8b5cf6"];
    const esc = (value) =>
      String(value ?? "").replace(/[&<>"']/g, (char) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
      );
    const bars = rows.map((row, index) => ({
      name: String(row.name || "Sân"),
      color: colors[index % colors.length],
      value: Number((Number(row.value || 0) / 1_000_000).toFixed(2)),
    }));
    if (!bars.length) {
      chart.innerHTML = `<p class="sz-panel-sub mb-0">Chưa có doanh thu trong kỳ này.</p>`;
      return;
    }

    const width = 640;
    const height = 280;
    const pad = { l: 36, r: 16, t: 26, b: 40 };
    const innerW = width - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const ticks = 4;
    const peak = Math.max(0, ...bars.map((bar) => bar.value));
    const padded = peak <= 0 ? 1 : peak * 1.08;
    const raw = padded / ticks;
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 3, 4, 5, 10].map((n) => n * pow).find((n) => n * ticks >= padded);
    const max = (step || pow * 10) * ticks;
    const slot = innerW / bars.length;
    const barW = Math.max(22, Math.min(72, slot * 0.42));
    const xAt = (index) => pad.l + slot * index + slot / 2;
    const yAt = (value) => pad.t + innerH - (Number(value) || 0) / max * innerH;
    const tickLabel = (value) => {
      if (!value) return "0";
      const rounded = Math.round(Number(value) * 10) / 10;
      return String(rounded);
    };
    const maxChars = Math.max(8, Math.floor(slot / 7.4));
    const fit = (name) => (name.length <= maxChars ? name : `${name.slice(0, maxChars - 1)}…`);
    const columnPath = (x, y, w, h) => {
      if (h < 8) return `M${x},${y} h${w} v${h} h${-w} Z`;
      const r = Math.min(8, w / 2, h / 2);
      return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
    };

    const grid = Array.from({ length: ticks + 1 }, (_, index) => {
      const value = (max / ticks) * (ticks - index);
      const y = yAt(value);
      return `
        <line x1="${pad.l}" y1="${y}" x2="${width - pad.r}" y2="${y}" class="sz-line-grid"></line>
        <text x="${pad.l - 8}" y="${y + 4}" text-anchor="end" class="sz-line-axis">${tickLabel(value)}</text>`;
    }).join("");
    const columns = bars
      .map((bar, index) => {
        const h = bar.value > 0 ? Math.max(4, (bar.value / max) * innerH) : 0;
        const y = yAt(0) - h;
        const x = xAt(index) - barW / 2;
        const barPath = h
          ? `<path d="${columnPath(x, y, barW, h)}" fill="${esc(bar.color)}"><title>${esc(bar.name)}: ${bar.value} triệu</title></path>`
          : "";
        const valueY = Math.max(12, y - 8);
        return `
          ${barPath}
          <text x="${xAt(index)}" y="${valueY}" text-anchor="middle" class="sz-line-value">${tickLabel(bar.value)}</text>
          <text x="${xAt(index)}" y="${height - 14}" text-anchor="middle" class="sz-line-axis">
            <title>${esc(bar.name)}</title>${esc(fit(bar.name))}
          </text>`;
      })
      .join("");

    chart.innerHTML = `
      <div class="sz-line-plot">
        <svg class="sz-line-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img">
          ${grid}
          ${columns}
        </svg>
      </div>
      <p class="sz-line-unit">Đơn vị: triệu đồng</p>`;
  };

  document.querySelectorAll(".sz-court-chart[data-courts]").forEach(renderCourtChart);

  const peakList = document.getElementById("peakList");
  if (peakList) {
    const peakData = readJson(peakList, "peak");
    peakList.innerHTML = peakData
      .map(
        (p) => `
      <div class="sz-peak">
        <div class="d-flex justify-content-between">
          <span class="sz-peak-label">
            <i class="sz-peak-dot" style="background:${p.color}"></i>${p.label}
          </span>
          <b class="sz-peak-pct" style="color:${p.color}">${p.pct}%</b>
        </div>
        <div class="sz-peak-track">
          <div class="sz-peak-fill" style="width:${p.pct}%;background:${p.color}"></div>
        </div>
      </div>`,
      )
      .join("");
  }

  activateGroup(document.getElementById("roleSwitch"), ".sz-switch-btn");
  activateGroup(document.getElementById("viewToggle"), ".sz-seg-btn");
  activateGroup(document.getElementById("facilityTabs"), ".sz-tab");
  activateGroup(document.getElementById("financeTabs"), ".sz-tab");

  const userSearch = document.getElementById("userSearch");
  const usersTable = document.getElementById("usersTable");
  if (userSearch && usersTable) {
    userSearch.addEventListener("input", () => {
      const q = userSearch.value.trim().toLowerCase();
      usersTable.querySelectorAll("tbody tr").forEach((row) => {
        row.style.display = row.textContent.toLowerCase().includes(q)
          ? ""
          : "none";
      });
    });
  }
})();
