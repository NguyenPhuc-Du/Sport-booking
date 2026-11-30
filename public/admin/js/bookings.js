(function () {
  var IDLE_HINT = "Có thể chọn nhiều sân, nhiều cơ sở. Các sân được gộp thành 1 bill. Trên mỗi sân, các ô phải liền nhau.";
  var modal = document.getElementById("bookingModal");
  var walkIn = document.getElementById("walkInModal");
  var pickBar = document.getElementById("pickBar");
  if (!modal || !pickBar) return;

  var fields = {};
  modal.querySelectorAll("[data-field]").forEach(function (el) {
    fields[el.getAttribute("data-field")] = el;
  });

  var lastFocus = null;
  var checkInForm = document.getElementById("checkInForm");
  var checkInCode = checkInForm.querySelector("[name=code]");
  var checkInHint = document.getElementById("checkInHint");
  var openSlot = null;
  var cancelCode = document.querySelector("#cancelForm [name=code]");
  var walkInForm = document.getElementById("walkInForm");
  var openWalkInBtn = document.getElementById("openWalkIn");
  var pickTitle = document.getElementById("pickTitle");
  var pickHint = document.getElementById("pickHint");
  var pickBook = document.getElementById("pickBook");
  var pickClear = document.getElementById("pickClear");
  var allowed = pickBar.dataset.allowed === "true";
  var priceRules = [];
  var priceNode = document.getElementById("walkInPriceRules");
  if (priceNode) {
    try { priceRules = JSON.parse(priceNode.textContent || "[]"); } catch (e) { priceRules = []; }
  }
  var vouchers = [];
  var voucherNode = document.getElementById("walkInVouchers");
  if (voucherNode) {
    try { vouchers = JSON.parse(voucherNode.textContent || "[]"); } catch (e) { vouchers = []; }
  }
  var grossAmount = 0;

  var selected = [];
  var pickedVoucher = {};
  var hintLock = false;
  var drag = null;
  var suppressClick = false;
  var originX = 0;
  var originY = 0;
  var lastX = 0;
  var lastY = 0;

  function show(value) {
    return value ? value : "—";
  }

  function pad(hour) {
    return String(hour).padStart(2, "0");
  }

  function toMin(value) {
    var parts = String(value || "").slice(0, 5).split(":");
    return Number(parts[0]) * 60 + Number(parts[1] || 0);
  }

  function formatMoney(amount) {
    return Number(amount || 0).toLocaleString("vi-VN") + "đ";
  }

  function lockBody() {
    var open = modal.classList.contains("is-open") || (walkIn && walkIn.classList.contains("is-open"));
    document.body.classList.toggle("bk-modal-open", open);
  }

  function isContiguous(hours) {
    for (var i = 1; i < hours.length; i += 1) {
      if (hours[i] !== hours[i - 1] + 1) return false;
    }
    return true;
  }

  function hoursOf(court) {
    return selected
      .filter(function (item) { return item.court === court; })
      .map(function (item) { return item.hour; })
      .sort(function (a, b) { return a - b; });
  }

  function selectionRanges() {
    if (!selected.length) return [];
    var order = [];
    var byCourt = {};
    selected.forEach(function (item) {
      if (!byCourt[item.court]) {
        byCourt[item.court] = item;
        order.push(item.court);
      }
    });
    var ranges = [];
    for (var i = 0; i < order.length; i += 1) {
      var court = order[i];
      var hours = hoursOf(court);
      if (!isContiguous(hours)) return null;
      var sample = byCourt[court];
      ranges.push({
        court: court,
        label: sample.label,
        venue: sample.venue || "",
        start: pad(hours[0]) + ":00",
        end: pad(hours[hours.length - 1] + 1) + ":00",
        count: hours.length,
      });
    }
    return ranges;
  }

  function hourCovered(courtId, hour) {
    var minute = hour * 60;
    return priceRules.some(function (rule) {
      return rule.courtId === courtId && minute >= toMin(rule.timeStart) && minute < toMin(rule.timeEnd);
    });
  }

  function quoteSelection(range) {
    var rules = priceRules.filter(function (rule) { return rule.courtId === range.court; });
    if (!rules.length) return { ok: false, total: 0, message: "Sân chưa có bảng giá cho ngày này" };
    var total = 0;
    for (var minute = toMin(range.start); minute < toMin(range.end); minute += 60) {
      var matched = null;
      for (var i = 0; i < rules.length; i += 1) {
        if (minute >= toMin(rules[i].timeStart) && minute < toMin(rules[i].timeEnd)) {
          matched = rules[i];
          break;
        }
      }
      if (!matched) return { ok: false, total: 0, message: "Khung giờ chưa có bảng giá" };
      total += Number(matched.pricePerHour) || 0;
    }
    return { ok: true, total: total, message: "Theo bảng giá: " + formatMoney(total) };
  }

  function setError(message) {
    hintLock = true;
    pickBar.classList.add("is-bad");
    pickBar.classList.remove("is-warn");
    if (pickHint) pickHint.textContent = message;
  }

  function paint() {
    var on = {};
    selected.forEach(function (item) {
      on[item.court + ":" + pad(item.hour)] = true;
    });
    document.querySelectorAll(".sz-hour-pick").forEach(function (btn) {
      var active = !!on[btn.dataset.court + ":" + btn.dataset.hour];
      btn.classList.toggle("is-on", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function refreshBar() {
    paint();
    var ranges = selectionRanges();
    var quotes = ranges ? ranges.map(quoteSelection) : [];
    var pricedOk = ranges && ranges.length && quotes.every(function (quote) { return quote.ok; });
    if (pickBook) pickBook.disabled = !pricedOk;
    if (!ranges || !ranges.length) {
      if (pickTitle) pickTitle.textContent = "Chọn ô giờ trên sơ đồ";
      if (!hintLock && pickHint) {
        pickBar.classList.remove("is-bad");
        pickHint.textContent = !ranges
          ? "Trên mỗi sân, các ô phải liền nhau."
          : (allowed ? IDLE_HINT : (pickBar.dataset.reason || "Không thể đặt sân cho ngày này."));
      }
      return;
    }
    if (pickTitle) {
      pickTitle.textContent = ranges.length === 1
        ? ranges[0].label + " · " + ranges[0].start + " – " + ranges[0].end
        : "Đã chọn " + ranges.length + " sân";
    }
    if (hintLock) return;
    var failed = quotes.find(function (quote) { return !quote.ok; });
    pickBar.classList.toggle("is-bad", !!failed);
    if (pickHint) {
      if (failed) {
        pickHint.textContent = failed.message;
        return;
      }
      var total = quotes.reduce(function (sum, quote) { return sum + quote.total; }, 0);
      pickHint.textContent = ranges.length === 1
        ? "Đã chọn " + ranges[0].count + " giờ liên tiếp (" + ranges[0].start + "–" + ranges[0].end + ")."
        : "Đã chọn " + ranges.length + " sân, gộp thành 1 bill. Tổng tiền sân " + formatMoney(total) + ".";
    }
  }

  function flash(btn) {
    if (!btn) return;
    btn.classList.remove("is-reject");
    void btn.offsetWidth;
    btn.classList.add("is-reject");
    setTimeout(function () { btn.classList.remove("is-reject"); }, 450);
  }

  function vietnamNow() {
    var parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date());
    var get = function (type) {
      var found = parts.find(function (part) { return part.type === type; });
      return found ? found.value : "";
    };
    return {
      date: get("year") + "-" + get("month") + "-" + get("day"),
      time: get("hour") + ":" + get("minute"),
    };
  }

  function earliestHour() {
    var dateInput = document.getElementById("bookingDate");
    var date = dateInput ? dateInput.value : "";
    var now = vietnamNow();
    if (date > now.date) return 6;
    if (date < now.date) return 24;
    var hour = Number(now.time.slice(0, 2));
    if (!Number.isFinite(hour) || hour < 6) return 6;
    return hour + 1;
  }

  function hourHasStarted(hour) {
    return hour < earliestHour();
  }

  function pastSlotMessage() {
    var next = earliestHour();
    if (next > 21) return "Đã hết khung giờ có thể đặt trong hôm nay.";
    return "Khung giờ đã qua. Chỉ được đặt từ " + pad(next) + ":00 trở đi.";
  }

  function lockStartedSlots() {
    var minHour = earliestHour();
    document.querySelectorAll(".sz-hour-pick").forEach(function (btn) {
      if (Number(btn.dataset.hour) >= minHour) return;
      btn.disabled = true;
      btn.classList.remove("is-on");
      btn.title = "Đã qua giờ";
      var cell = btn.closest(".sz-timeline-cell");
      if (!cell) return;
      cell.classList.remove("is-free");
      cell.classList.add("is-closed");
      cell.title = "Đã qua giờ";
    });
    var before = selected.length;
    selected = selected.filter(function (item) { return !hourHasStarted(item.hour); });
    if (selected.length !== before) setError(pastSlotMessage());
    refreshBar();
  }

  function addHour(court, label, hour, venue) {
    if (hourHasStarted(hour)) {
      setError(pastSlotMessage());
      return false;
    }
    var hours = hoursOf(court);
    if (hours.indexOf(hour) !== -1) return true;
    if (hours.length) {
      var min = hours[0];
      var max = hours[hours.length - 1];
      if (hour !== min - 1 && hour !== max + 1) {
        refreshBar();
        setError("Trên mỗi sân, các ô phải liền nhau, không được ngắt khoảng.");
        return false;
      }
    }
    selected.push({ court: court, label: label, hour: hour, venue: venue || "" });
    hintLock = false;
    refreshBar();
    return true;
  }

  function removeEndpoint(court, hour) {
    var hours = hoursOf(court);
    if (hour !== hours[0] && hour !== hours[hours.length - 1]) {
      refreshBar();
      setError("Không bỏ ô ở giữa khoảng đã chọn. Bỏ từ hai đầu hoặc bấm Bỏ chọn.");
      return false;
    }
    selected = selected.filter(function (item) {
      return !(item.court === court && item.hour === hour);
    });
    hintLock = false;
    refreshBar();
    return true;
  }

  function toggleCell(btn) {
    if (btn.disabled) return;
    var court = btn.dataset.court;
    var label = btn.dataset.label;
    var hour = Number(btn.dataset.hour);
    if (selected.some(function (item) { return item.court === court && item.hour === hour; })) {
      if (!removeEndpoint(court, hour)) flash(btn);
      return;
    }
    if (!addHour(court, label, hour, btn.dataset.venue)) flash(btn);
  }

  function commitStart(btn) {
    if (btn.disabled) return false;
    var court = btn.dataset.court;
    var hour = Number(btn.dataset.hour);
    if (selected.some(function (item) { return item.court === court && item.hour === hour; })) return true;
    var ok = addHour(court, btn.dataset.label, hour, btn.dataset.venue);
    if (!ok) flash(btn);
    return ok;
  }

  function buttonsAlong(x1, y1, x2, y2) {
    var found = [];
    var last = null;
    var dist = Math.hypot(x2 - x1, y2 - y1);
    var steps = Math.max(1, Math.ceil(dist / 6));
    for (var i = 0; i <= steps; i += 1) {
      var x = x1 + ((x2 - x1) * i) / steps;
      var y = y1 + ((y2 - y1) * i) / steps;
      var el = document.elementFromPoint(x, y);
      var btn = el && el.closest ? (el.closest(".sz-hour-pick") || el.closest(".sz-slot")) : null;
      if (btn && btn !== last) {
        found.push(btn);
        last = btn;
      }
    }
    return found;
  }

  function rawDiscount(voucher, base) {
    var discount = voucher.discountType === "fixed"
      ? Number(voucher.discountValue) || 0
      : Math.round((base * (Number(voucher.discountValue) || 0)) / 100);
    if (voucher.discountType !== "fixed" && voucher.maxDiscount != null) {
      discount = Math.min(discount, Number(voucher.maxDiscount) || 0);
    }
    return Math.min(Math.max(discount, 0), base);
  }

  function dayKind(date) {
    var day = new Date(date + "T00:00:00Z").getUTCDay();
    return day === 0 || day === 6 ? "weekend" : "weekday";
  }

  function courtFits(voucher, courtId) {
    if (!Array.isArray(voucher.courtIds) || !voucher.courtIds.length) return true;
    return voucher.courtIds.indexOf(String(courtId)) !== -1;
  }

  function voucherFits(voucher, venueId, date, timeStart, scope, courtId) {
    if (!voucher || voucher.applyScope !== scope) return false;
    var hasVenue = Array.isArray(voucher.venueIds) && voucher.venueIds.length
      ? voucher.venueIds.indexOf(String(venueId)) !== -1
      : voucher.venueId === venueId;
    if (!hasVenue) return false;
    if (!courtFits(voucher, courtId)) return false;
    if (voucher.dayType && voucher.dayType !== "all" && voucher.dayType !== dayKind(date)) return false;
    if (voucher.timeStart || voucher.timeEnd) {
      if (!voucher.timeStart || !voucher.timeEnd) return false;
      var minute = toMin(timeStart);
      if (minute < toMin(voucher.timeStart) || minute >= toMin(voucher.timeEnd)) return false;
    }
    return true;
  }

  function fillVoucherSelect(select, scope, ranges, date) {
    if (!select) return;
    var current = select.value;
    select.replaceChildren();
    var none = document.createElement("option");
    none.value = "";
    none.textContent = "Không dùng";
    select.appendChild(none);
    vouchers.forEach(function (voucher) {
      var matched = ranges.filter(function (range) {
        return voucherFits(voucher, range.venue, date, range.start, scope, range.court);
      });
      if (!matched.length) return;
      var option = document.createElement("option");
      option.value = voucher.code;
      option.textContent = voucher.code + " · " + voucher.name
        + (matched.length < ranges.length ? " · giảm trên tổng bill" : "");
      select.appendChild(option);
    });
    var still = Array.prototype.some.call(select.options, function (option) {
      return option.value === current;
    });
    select.value = still ? current : "";
  }

  function selectedVoucher(id) {
    var select = document.getElementById(id);
    if (!select || !select.value) return null;
    for (var i = 0; i < vouchers.length; i += 1) {
      if (vouchers[i].code === select.value) return vouchers[i];
    }
    return null;
  }

  function bookingDate() {
    var dateInput = document.getElementById("bookingDate");
    return dateInput ? dateInput.value : "";
  }

  function voucherByCode(code) {
    if (!code) return null;
    for (var i = 0; i < vouchers.length; i += 1) {
      if (vouchers[i].code === code) return vouchers[i];
    }
    return null;
  }

  function sharedVouchers() {
    var courtV = selectedVoucher("walkInVoucherCourt");
    var orderV = selectedVoucher("walkInVoucherOrder");
    var accountV = selectedVoucher("walkInVoucherAccount");
    if (orderV && (courtV || accountV)) {
      return { error: "Voucher hoá đơn phải dùng riêng, không cộng với sân / tài khoản." };
    }
    return { vouchers: [courtV, accountV, orderV].filter(Boolean) };
  }

  function rangeVoucher(range, multi) {
    if (!multi) {
      var shared = sharedVouchers();
      if (shared.error) return shared;
      return { voucher: (shared.vouchers || [])[0] || null };
    }
    var code = pickedVoucher[range.court] || "";
    if (!code) return { voucher: null };
    var voucher = voucherByCode(code);
    if (!voucher) return { error: "Mã " + code + " không còn dùng được" };
    return { voucher: voucher };
  }

  function stackCourtQuote(ranges) {
    var shared = sharedVouchers();
    if (shared.error) return { ok: false, message: shared.error };
    var list = shared.vouchers || [];
    var date = bookingDate();
    var gross = 0;
    var courtBase = 0;
    for (var i = 0; i < ranges.length; i += 1) {
      var priced = quoteSelection(ranges[i]);
      if (!priced.ok) return priced;
      gross += priced.total;
    }
    var courtV = list.find(function (v) { return v.applyScope === "court"; });
    var orderV = list.find(function (v) { return v.applyScope === "order"; });
    var accountV = list.find(function (v) { return v.applyScope === "account"; });

    function anyMatch(voucher) {
      return ranges.some(function (range) {
        return voucherFits(voucher, range.venue, date, range.start, voucher.applyScope, range.court);
      });
    }

    if (courtV) {
      if (!anyMatch(courtV)) {
        return { ok: false, message: "Mã " + courtV.code + " không áp dụng cho sân nào trong bill" };
      }
      for (var c = 0; c < ranges.length; c += 1) {
        if (voucherFits(courtV, ranges[c].venue, date, ranges[c].start, "court", ranges[c].court)) {
          courtBase += quoteSelection(ranges[c]).total;
        }
      }
      if (courtBase < (Number(courtV.minOrderAmount) || 0)) {
        return { ok: false, message: "Tổng sân chưa đủ điều kiện áp dụng mã " + courtV.code };
      }
    }
    if (orderV) {
      if (!anyMatch(orderV)) {
        return { ok: false, message: "Mã " + orderV.code + " không áp dụng cho sân nào trong bill" };
      }
      if (gross < (Number(orderV.minOrderAmount) || 0)) {
        return { ok: false, message: "Tổng bill chưa đủ điều kiện áp dụng mã " + orderV.code };
      }
    }
    if (accountV) {
      if (!anyMatch(accountV)) {
        return { ok: false, message: "Mã " + accountV.code + " không áp dụng cho sân nào trong bill" };
      }
    }

    var courtDiscount = courtV ? rawDiscount(courtV, courtBase || 0) : 0;
    var orderDiscount = orderV ? rawDiscount(orderV, gross) : 0;
    var afterCourt = Math.max(gross - courtDiscount, 0);
    if (accountV && afterCourt < (Number(accountV.minOrderAmount) || 0)) {
      return { ok: false, message: "Tổng bill chưa đủ điều kiện áp dụng mã " + accountV.code };
    }
    var accountDiscount = accountV && !orderV ? rawDiscount(accountV, afterCourt) : 0;
    var discount = courtDiscount + orderDiscount + accountDiscount;
    return {
      ok: true,
      discount: discount,
      payable: Math.max(gross - discount, 0),
      gross: gross,
      applied: [courtV, accountV, orderV].filter(Boolean).length,
    };
  }

  function lockOtherVoucher(chosenId) {
    var court = document.getElementById("walkInVoucherCourt");
    var order = document.getElementById("walkInVoucherOrder");
    var account = document.getElementById("walkInVoucherAccount");
    var chosen = document.getElementById(chosenId);
    if (!chosen || !chosen.value) return;
    if (chosenId === "walkInVoucherOrder") {
      if (court) court.value = "";
      if (account) account.value = "";
      return;
    }
    if (order) order.value = "";
  }

  function splitLabel(label) {
    var parts = String(label || "").split(" — ");
    if (parts.length < 2) return { venue: "", court: label || "Sân" };
    return { venue: parts[0], court: parts.slice(1).join(" — ") };
  }

  function paintSummary(ranges) {
    var summary = document.getElementById("walkInSummary");
    if (!summary) return;
    summary.replaceChildren();
    summary.classList.add("is-list");
    ranges.forEach(function (range, index) {
      var priced = quoteSelection(range);
      var parts = splitLabel(range.label);
      var row = document.createElement("div");
      row.className = "bk-bill";
      var no = document.createElement("span");
      no.className = "bk-bill-no";
      no.textContent = String(index + 1);
      var body = document.createElement("div");
      var name = document.createElement("strong");
      name.className = "bk-bill-name";
      name.textContent = parts.court;
      var meta = document.createElement("span");
      meta.className = "bk-bill-meta";
      meta.textContent = (parts.venue ? parts.venue + " · " : "") + range.start + " – " + range.end;
      body.appendChild(name);
      body.appendChild(meta);
      var price = document.createElement("div");
      price.className = "bk-bill-price";
      var amount = document.createElement("b");
      amount.textContent = priced.ok ? formatMoney(priced.total) : priced.message;
      price.appendChild(amount);
      row.appendChild(no);
      row.appendChild(body);
      row.appendChild(price);
      summary.appendChild(row);
    });
  }

  function writeSlots(ranges) {
    var slotsInput = document.getElementById("walkInSlots");
    if (!slotsInput) return;
    slotsInput.value = JSON.stringify(ranges.map(function (range) {
      return { court: range.court, timeStart: range.start, timeEnd: range.end };
    }));
  }

  function syncVoucherBox() {
    var box = document.getElementById("walkInVoucherBox");
    if (box) box.hidden = false;
  }

  function paintVoucherQuote(ranges) {
    syncVoucherBox();
    var hint = document.getElementById("walkInVoucherHint");
    var amount = document.getElementById("walkInAmount");
    var quote = stackCourtQuote(ranges);
    if (!quote.ok) {
      if (amount) amount.value = "";
      if (hint) {
        hint.textContent = quote.message;
        hint.classList.add("is-warn");
      }
      setError(quote.message);
      return false;
    }
    grossAmount = quote.gross;
    syncVoucherBox(ranges);
    paintSummary(ranges);
    writeSlots(ranges);
    if (amount) amount.value = String(quote.payable);
    if (hint) {
      hint.classList.remove("is-warn");
      if (ranges.length > 1) {
        hint.textContent = quote.discount
          ? ranges.length + " sân gộp 1 bill. Voucher tính trên tổng, giảm " + formatMoney(quote.discount) + ". Khách thanh toán " + formatMoney(quote.payable) + "."
          : ranges.length + " sân được gộp thành 1 bill. Có thể cộng sân + tài khoản (1 lần); hoá đơn dùng riêng.";
      } else if (quote.discount) {
        hint.textContent = "Giảm " + formatMoney(quote.discount) + ". Khách thanh toán " + formatMoney(quote.payable) + ".";
      } else {
        hint.textContent = "Sân + tài khoản (1 lần) có thể cộng. Hoá đơn dùng riêng.";
      }
    }
    return true;
  }

  function applyRanges(ranges) {
    if (!ranges || !ranges.length) return false;
    if (ranges.some(function (range) { return hourHasStarted(Number(String(range.start).slice(0, 2))); })) {
      setError(pastSlotMessage());
      return false;
    }
    var slotsInput = document.getElementById("walkInSlots");
    var court = document.getElementById("walkInCourt");
    var start = document.getElementById("walkInStart");
    var end = document.getElementById("walkInEnd");
    var hint = document.getElementById("walkInPriceHint");
    if (slotsInput) writeSlots(ranges);
    if (court) court.value = ranges[0].court;
    if (start) start.value = ranges[0].start;
    if (end) end.value = ranges[0].end;
    paintSummary(ranges);
    var failed = ranges.map(quoteSelection).find(function (priced) { return !priced.ok; });
    if (failed) {
      if (hint) hint.textContent = failed.message;
      setError(failed.message);
      return false;
    }
    var total = ranges.reduce(function (sum, range) { return sum + quoteSelection(range).total; }, 0);
    if (hint) {
        hint.textContent = ranges.length > 1
          ? "Tổng " + formatMoney(total) + ", gộp thành 1 bill."
          : "Theo bảng giá: " + formatMoney(total);
    }
    var dateInput = document.getElementById("bookingDate");
    var date = dateInput ? dateInput.value : "";
    fillVoucherSelect(document.getElementById("walkInVoucherCourt"), "court", ranges, date);
    fillVoucherSelect(document.getElementById("walkInVoucherAccount"), "account", ranges, date);
    fillVoucherSelect(document.getElementById("walkInVoucherOrder"), "order", ranges, date);
    if (document.getElementById("walkInVoucherOrder") && document.getElementById("walkInVoucherOrder").value) {
      lockOtherVoucher("walkInVoucherOrder");
    } else if (document.getElementById("walkInVoucherCourt") && document.getElementById("walkInVoucherCourt").value) {
      lockOtherVoucher("walkInVoucherCourt");
    } else if (document.getElementById("walkInVoucherAccount") && document.getElementById("walkInVoucherAccount").value) {
      lockOtherVoucher("walkInVoucherAccount");
    }
    return paintVoucherQuote(ranges);
  }

  function formatViDate(iso) {
    var parts = String(iso || "").split("-");
    return parts.length === 3 ? parts[2] + "/" + parts[1] + "/" + parts[0] : (iso || "");
  }

  function canCheckInNow(date, timeStart) {
    if (!date || !timeStart) return false;
    var now = vietnamNow();
    if (date > now.date) return false;
    if (date < now.date) return true;
    return String(timeStart).slice(0, 5) <= now.time;
  }

  function syncCheckIn(slot) {
    if (!slot || !checkInForm) return;
    var done = slot.dataset.status === "completed";
    var ready = canCheckInNow(slot.dataset.date, slot.dataset.start);
    var hideForm = done || !ready;
    checkInForm.hidden = hideForm;
    checkInForm.style.display = hideForm ? "none" : "";
    var btn = checkInForm.querySelector("button[type=submit]");
    if (btn) btn.disabled = hideForm;
    if (!checkInHint) return;
    if (!done && !ready) {
      checkInHint.hidden = false;
      checkInHint.style.display = "block";
      checkInHint.textContent =
        "Chưa tới thời gian của lịch đặt. Chỉ được Check-in từ " +
        (slot.dataset.start || "") +
        " ngày " +
        formatViDate(slot.dataset.date) +
        ".";
    } else {
      checkInHint.hidden = true;
      checkInHint.style.display = "none";
      checkInHint.textContent = "";
    }
  }

  if (checkInForm) {
    checkInForm.addEventListener("submit", function (event) {
      if (openSlot && !canCheckInNow(openSlot.dataset.date, openSlot.dataset.start)) {
        event.preventDefault();
        syncCheckIn(openSlot);
      }
    });
  }

  function openModal(slot) {
    openSlot = slot;
    fields.code.textContent = show(slot.dataset.code);
    fields.customer.textContent = show(slot.dataset.customer);
    fields.phone.textContent = show(slot.dataset.phone);
    fields.court.textContent = show(slot.dataset.court);
    fields.time.textContent = show(slot.dataset.time);
    fields.amount.textContent = Number(slot.dataset.billCount) > 1
      ? show(slot.dataset.billAmount)
      : show(slot.dataset.amount);
    fields.court.textContent = Number(slot.dataset.billCount) > 1
      ? show(slot.dataset.court) + " · chung 1 bill " + slot.dataset.billCount + " sân"
      : show(slot.dataset.court);
    if (Number(slot.dataset.billCount) > 1) fields.code.textContent = show(slot.dataset.billCode);
    var pdf = document.getElementById("bookingPdf");
    if (pdf) {
      pdf.href = (modal.dataset.pdfBase || "") + encodeURIComponent(slot.dataset.code || "") + "/pdf";
    }
    checkInCode.value = slot.dataset.code || "";
    cancelCode.value = slot.dataset.code || "";
    syncCheckIn(slot);
    lastFocus = document.activeElement;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    lockBody();
    var closeBtn = modal.querySelector(".bk-modal-close");
    if (closeBtn) closeBtn.focus();
  }

  function closeModal() {
    openSlot = null;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    lockBody();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function openWalkIn() {
    if (!walkIn || !allowed) return;
    var ranges = selectionRanges();
    if (!ranges || !ranges.length) {
      setError(ranges ? "Hãy chọn các ô giờ trống trên sơ đồ." : "Trên mỗi sân, các ô phải liền nhau.");
      var wrap = document.querySelector(".sz-timeline-wrap");
      if (wrap && wrap.scrollIntoView) wrap.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return;
    }
    if (!applyRanges(ranges)) return;
    if (modal.classList.contains("is-open")) closeModal();
    walkIn.classList.add("is-open");
    walkIn.setAttribute("aria-hidden", "false");
    lockBody();
    var name = document.getElementById("walkInName");
    if (name) name.focus();
  }

  function closeWalkIn() {
    if (!walkIn) return;
    walkIn.classList.remove("is-open");
    walkIn.setAttribute("aria-hidden", "true");
    if (walkInForm) walkInForm.reset();
    var summary = document.getElementById("walkInSummary");
    if (summary) {
      summary.classList.remove("is-list");
      summary.replaceChildren();
      summary.textContent = "Chọn ô giờ trên sơ đồ trước khi đặt.";
    }
    var hint = document.getElementById("walkInPriceHint");
    if (hint) hint.textContent = "";
    lockBody();
    if (openWalkInBtn) openWalkInBtn.focus();
  }

  document.querySelectorAll(".sz-hour-pick").forEach(function (btn) {
    var hour = Number(btn.dataset.hour);
    if (!hourCovered(btn.dataset.court, hour)) {
      btn.disabled = true;
      btn.classList.add("is-unpriced");
      btn.title = "Chưa có bảng giá";
    }
  });

  if (!allowed) {
    pickBar.classList.add("is-warn");
    if (pickHint) pickHint.textContent = pickBar.dataset.reason || "Không thể đặt sân cho ngày này.";
  }

  document.querySelectorAll(".sz-slot, .bk-manage").forEach(function (slot) {
    slot.addEventListener("click", function () { openModal(slot); });
  });

  modal.querySelectorAll("[data-close]").forEach(function (el) {
    el.addEventListener("click", closeModal);
  });

  if (openWalkInBtn) openWalkInBtn.addEventListener("click", openWalkIn);
  if (pickBook) pickBook.addEventListener("click", openWalkIn);
  if (pickClear) {
    pickClear.addEventListener("click", function () {
      selected = [];
      hintLock = false;
      refreshBar();
    });
  }

  if (walkIn) {
    walkIn.querySelectorAll("[data-close-walkin]").forEach(function (el) {
      el.addEventListener("click", closeWalkIn);
    });
  }

  ["walkInVoucherCourt", "walkInVoucherAccount", "walkInVoucherOrder"].forEach(function (id) {
    var select = document.getElementById(id);
    if (!select) return;
    select.addEventListener("change", function () {
      lockOtherVoucher(id);
      if (!grossAmount) return;
      var ranges = selectionRanges();
      if (!ranges || !ranges.length) return;
      if (paintVoucherQuote(ranges)) {
        hintLock = false;
        refreshBar();
      }
    });
  });

  if (walkInForm) {
    walkInForm.addEventListener("submit", function (event) {
      var ranges = selectionRanges();
      if (!ranges || !ranges.length || !applyRanges(ranges)) event.preventDefault();
    });
  }

  document.addEventListener("click", function (event) {
    var btn = event.target.closest && event.target.closest(".sz-hour-pick");
    if (!btn) return;
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    toggleCell(btn);
  });

  document.addEventListener("pointerdown", function (event) {
    var btn = event.target.closest && event.target.closest(".sz-hour-pick");
    if (!btn || btn.disabled || event.button !== 0) return;
    drag = { startBtn: btn, moved: false, blocked: false };
    originX = lastX = event.clientX;
    originY = lastY = event.clientY;
  });

  document.addEventListener("pointermove", function (event) {
    if (!drag) return;
    var dist = Math.hypot(event.clientX - originX, event.clientY - originY);
    var path = buttonsAlong(lastX, lastY, event.clientX, event.clientY);
    lastX = event.clientX;
    lastY = event.clientY;
    var enteredOther = path.some(function (btn) { return btn !== drag.startBtn; });
    if (!drag.moved) {
      if (dist < 6 && !enteredOther) return;
      drag.moved = true;
      document.body.classList.add("is-slot-drag");
      if (!commitStart(drag.startBtn)) {
        drag.blocked = true;
        return;
      }
    }
    if (drag.blocked) return;
    event.preventDefault();
    for (var i = 0; i < path.length; i += 1) {
      var btn = path[i];
      if (btn === drag.startBtn) continue;
      if (btn.classList.contains("sz-slot")) {
        flash(btn);
        setError("Ô này đã có người đặt, không đặt chồng được.");
        drag.blocked = true;
        return;
      }
      if (btn.disabled) {
        flash(btn);
        setError("Ô này chưa có bảng giá, không chọn nhảy qua được.");
        drag.blocked = true;
        return;
      }
      if (btn.dataset.court !== drag.startBtn.dataset.court) {
        flash(btn);
        setError("Kéo chọn trên cùng một sân. Bấm sân khác để chọn thêm.");
        drag.blocked = true;
        return;
      }
      if (!addHour(btn.dataset.court, btn.dataset.label, Number(btn.dataset.hour))) {
        flash(btn);
        drag.blocked = true;
        return;
      }
    }
  }, { passive: false });

  function endDrag() {
    if (drag && drag.moved) {
      suppressClick = true;
      setTimeout(function () { suppressClick = false; }, 0);
    }
    drag = null;
    document.body.classList.remove("is-slot-drag");
  }

  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    if (walkIn && walkIn.classList.contains("is-open")) closeWalkIn();
    else if (modal.classList.contains("is-open")) closeModal();
  });

  lockStartedSlots();
  setInterval(function () {
    lockStartedSlots();
    if (modal.classList.contains("is-open")) syncCheckIn(openSlot);
  }, 30000);
  refreshBar();
})();
