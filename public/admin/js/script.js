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
    const max = Math.max(0.01, ...weekData.map((d) => Number(d.value) || 0));
    const monthGroups = [];
    weekData.forEach((d) => {
      const month = Number(d.month) || 0;
      if (!month) return;
      const last = monthGroups[monthGroups.length - 1];
      if (last && last.month === month) last.span += 1;
      else monthGroups.push({ month, span: 1 });
    });
    const bars = weekData
      .map(
        (d) => `
      <div class="sz-bar-col" title="${Number(d.value || 0).toFixed(2)} triệu đ">
        <div class="sz-bar-track">
          <div class="sz-bar" style="height:${((Number(d.value) || 0) / max) * 100}%"></div>
        </div>
        <span class="sz-bar-day">${d.day}</span>
      </div>`,
      )
      .join("");
    const monthRow = monthGroups.length
      ? `<div class="sz-chart-months">${monthGroups
          .map(
            (item) =>
              `<span class="sz-chart-month" style="flex:${item.span}">Tháng ${item.month}</span>`,
          )
          .join("")}</div>`
      : "";
    chart.innerHTML = weekData.length
      ? `<div class="sz-chart-bars">${bars}</div>${monthRow}`
      : `<p class="sz-panel-sub mb-0">Chưa có doanh thu trong kỳ này.</p>`;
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
