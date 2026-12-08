/* =====================================================================
   cart-flow.js — Giỏ hàng GỘP cho khách: Chọn bàn + Menu + Thanh toán + Bill + Theo dõi đơn
   Nạp SAU order-flow.js và menu-flow.js. Không cần đăng nhập/đăng ký.
   - Khách: bấm giỏ → khung "Giỏ hàng" (đổi bàn ngay trong đó) → Thanh toán → QR / Tiền mặt
            → chờ nhân viên xác nhận → hiện Bill có mã (chỉ TẢI VỀ, không in).
   - Mục "Theo dõi đơn" nằm ngay dưới "Bạn ngồi ở đâu?": tầng/bàn, đã xong chưa, báo nhân viên, hủy đơn.
   - Nhân viên/Chủ quán (chế độ POS): giữ nguyên giỏ cũ; thêm bảng "Khách đang gọi" + thông tin thu tiền trên mỗi đơn.
   ★ THANH TOÁN NHANH: khách chọn món → thêm vào giỏ là bảng Thanh toán nhanh TỰ BẬT ngay (chọn QR/Tiền mặt, bấm 1 lần).
   ★ BILL HIỆN NGAY: bấm "đã chuyển khoản"/"gọi thu tiền mặt" → Bill tạm hiện liền; nhân viên xác nhận → tự thành
     Bill "ĐÃ THANH TOÁN" (tự bật lên, có nút tải về).
   Trường mới trên đơn (tùy chọn): callAt, callNote, payClaim  → muốn đồng bộ nhiều thiết bị qua Supabase,
   hãy thêm 3 cột này vào bảng orders (callAt bigint, callNote text, payClaim bigint).
   ===================================================================== */
(function () {
  'use strict';
  var doc = document, root = doc.documentElement, KEY = 'cf_my_orders';
  var $ = function (i) { return doc.getElementById(i); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var M = function (n) { try { return formatMoney(n || 0); } catch (e) { return (n || 0) + ' đ'; } };
  var S = { open: false, mode: 'cart', id: null, picking: false, fi: -1, pm: 'vietqr', name: '', sig: '' };
  var busy = false, seen = {}, lastCall = 0, popT = 0, lastQty = null, userActed = false, qpT = 0;

  /* ---------- tiện ích ---------- */
  function mine() { try { return JSON.parse(LS.get(KEY) || '[]'); } catch (e) { return []; } }
  function addMine(id) { var a = mine(); if (a.indexOf(id) < 0) { a.unshift(id); LS.set(KEY, JSON.stringify(a.slice(0, 30))); } }
  function ord(id) { return state.orders.filter(function (o) { return o.id === id; })[0]; }
  function mineOrders() { var a = mine(); return state.orders.filter(function (o) { return a.indexOf(o.id) >= 0; }); }
  function paid(o) { return o.paid === undefined ? o.status === 'completed' : !!o.paid; }
  function claimed(o) { return o.paymentMethod === 'vietqr' ? !!o.payClaim : (o.callAt > 0 && /tiền mặt/i.test(o.callNote || '')); }   // khách đã báo "đã trả" nhưng quầy chưa xác nhận
  function cartQty() { var n = 0; try { state.cart.forEach(function (i) { n += i.quantity; }); } catch (e) {} return n; }
  function mins(t) { return Math.max(0, Math.round((Date.now() - t) / 60000)); }
  function ago(t) { var m = mins(t); return m < 1 ? 'vừa xong' : m < 60 ? m + ' phút trước' : Math.floor(m / 60) + ' giờ trước'; }
  function hhmm(t) { return new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); }
  function whereTxt(t) { if (t === 'Mang Về') return 'Mang về'; var m = String(t || '').split(' - '); return m[0] + (m[1] ? ' · ' + m[1] : ''); }
  function memo(o) { return String(o.table || '').replace(/\s+/g, '') + ' ' + o.id; }
  function pmName(o) { return o.paymentMethod === 'vietqr' ? 'Chuyển khoản QR' : 'Tiền mặt'; }
  function billCode(o) { var d = new Date(o.createdAt), p = function (n) { return ('0' + n).slice(-2); }; return 'HD' + String(o.id).replace(/^DH/, '') + '-' + p(d.getDate()) + p(d.getMonth() + 1) + p(d.getFullYear() % 100); }
  function toast(m, t) { try { showToast(m, t || 'info'); } catch (e) {} }
  function beep() { try { playNotificationSound(); } catch (e) {} try { navigator.vibrate && navigator.vibrate([120, 60, 120]); } catch (e) {} }
  function save() { try { saveOrdersToLocalStorage(); } catch (e) {} }
  function cloud(id, p) { try { if (supabaseClient) supabaseClient.from('orders').update(p).eq('id', id).then(function (r) { if (r && r.error) console.warn(r.error.message); }); } catch (e) { console.warn(e); } }

  /* ---------- dựng khung giỏ hàng ---------- */
  var cf = doc.createElement('div');
  cf.id = 'cf'; cf.className = 'ch cf'; cf.setAttribute('role', 'dialog'); cf.setAttribute('aria-modal', 'true'); cf.setAttribute('aria-label', 'Giỏ hàng và thanh toán');
  cf.innerHTML = '<div class="cf-sheet"><div class="cf-head"><h3 id="cf-ttl"></h3><button type="button" class="cf-x" data-a="close" aria-label="Đóng">✕</button></div><div class="cf-main" id="cf-main"></div><div class="cf-foot" id="cf-foot"></div></div>';
  doc.body.appendChild(cf);
  var pop = doc.createElement('div'); pop.className = 'ch cf-pop'; pop.setAttribute('role', 'status'); doc.body.appendChild(pop);

  /* ---------- mục "Theo dõi đơn" dưới "Bạn ngồi ở đâu?" ---------- */
  var tables = $('track-anchor') || $('tables'), track = doc.createElement('section');
  track.id = 'cf-track'; track.className = 'sec'; track.style.paddingTop = '20px';
  track.innerHTML = '<div class="duo"><div class="dk"><h2 class="sec-h">Theo Dõi Đơn Của Bạn</h2><p class="sec-p">Xem đơn đã xong chưa, báo nhân viên nếu bạn đang chờ lâu, hoặc hủy khi đơn chưa được nhận.</p></div><div class="li"><div id="cf-track-list"></div></div></div>';
  if (tables && tables.parentNode) tables.parentNode.insertBefore(track, tables.nextSibling); else (($('customer-view') || doc.body)).appendChild(track);

  /* ---------- HIỂN THỊ KHUNG ---------- */
  function openSheet(mode, id) {
    if (mode) { S.mode = mode; S.id = id || null; }
    S.open = true; cf.classList.add('on'); root.classList.add('cf-lock'); render();
    setTimeout(function () { var x = cf.querySelector('.cf-x'); if (x) try { x.focus({ preventScroll: true }); } catch (e) {} }, 120);
  }
  function closeSheet() { S.open = false; S.picking = false; cf.classList.remove('on'); root.classList.remove('cf-lock'); }
  function render() {
    if (!S.open) return;
    var main = $('cf-main'), foot = $('cf-foot'), o = S.id && ord(S.id), top = main.scrollTop;
    if (S.mode !== 'cart' && !o) { S.mode = 'cart'; }
    if (S.mode === 'cart') { $('cf-ttl').textContent = '⚡ Thanh toán nhanh'; cartView(main, foot); }
    else if (S.mode === 'pay') { $('cf-ttl').textContent = 'Thanh toán'; payView(main, foot, o); }
    else { $('cf-ttl').textContent = 'Bill của bạn'; billView(main, foot, o); }
    main.scrollTop = top;
  }

  /* ---- Giỏ hàng ---- */
  function cartView(main, foot) {
    var t = state.currentTable, items = state.cart, sub = 0;
    var h = '<div class="cf-table"><div><small>Bạn đang ngồi ở</small><b>📍 ' + esc(whereTxt(t)) + '</b></div><button type="button" class="cf-lnk" data-a="pick">' + (S.picking ? 'Xong' : 'Đổi bàn') + '</button></div>';
    if (S.picking) h += picker(t);
    else if (items.length && window.MenuFlow && MenuFlow.seatOK && !MenuFlow.seatOK()) h += '<div class="cf-note cf-warn"><span>⚠ Bạn chưa xác nhận bàn. Kiểm tra đúng vị trí trước khi thanh toán.</span><button type="button" data-a="seatok">Đúng bàn này</button></div>';
    if (!items.length) {
      h += '<div class="cf-card cf-empty"><b>Giỏ hàng đang trống</b>Quay lại Menu để chọn món nhé.</div>';
      foot.innerHTML = '<button type="button" class="cf-btn" data-a="close">← Quay lại Menu</button>';
    } else {
      h += '<div class="cf-card"><h4>Món đã chọn</h4>' + items.map(function (it, i) {
        var line = it.price * it.quantity; sub += line;
        return '<div class="cf-it"><div><b>' + esc(it.name) + '</b><small>' + esc(it.optionsText || '') + '</small></div><strong>' + M(line) + '</strong>' +
          '<div class="cf-q"><button type="button" data-a="qty" data-i="' + i + '" data-d="-1" aria-label="Giảm">−</button><span>' + it.quantity + '</span><button type="button" data-a="qty" data-i="' + i + '" data-d="1" aria-label="Tăng">+</button></div></div>';
      }).join('') + '</div>';
      h += '<div class="cf-card"><h4>Tên của bạn (không bắt buộc)</h4><input class="cf-name" id="cf-name" maxlength="40" placeholder="Ví dụ: Anh Minh, Chị Hoa…" value="' + esc(S.name) + '"><p class="cf-hint">Không cần đăng nhập hay tạo tài khoản.</p></div>';
      h += '<div class="cf-card"><h4>Hình thức thanh toán</h4><div class="cf-pm">' +
        '<label><input type="radio" name="cf-pm" value="vietqr"' + (S.pm === 'vietqr' ? ' checked' : '') + '><span>📲 Chuyển khoản QR<small>Quét mã, thanh toán ngay</small></span></label>' +
        '<label><input type="radio" name="cf-pm" value="cash"' + (S.pm === 'cash' ? ' checked' : '') + '><span>💵 Tiền mặt<small>Đưa nhân viên tại bàn/quầy</small></span></label></div></div>';
      foot.innerHTML = '<div class="cf-tot"><span>Tổng cộng</span><b>' + M(sub) + '</b></div><button type="button" class="cf-btn" data-a="submit">Thanh toán · ' + M(sub) + '</button><button type="button" class="cf-btn ghost" data-a="close">＋ Thêm món khác</button>';
    }
    main.innerHTML = h;
  }
  function picker(t) {
    var fi = FLOORS.findIndex(function (f) { return String(t).indexOf(f.name + ' - ') === 0; });
    if (S.fi == null || S.fi < 0) S.fi = fi >= 0 ? fi : 0;
    var f = FLOORS[S.fi], opts = '<option value="">Chọn bàn…</option>';
    for (var n = 1; n <= f.n; n++) {
      var lb = tableLabel(S.fi, n), rs = false; try { rs = tqStat(S.fi, n) === 'resv'; } catch (e) {}
      opts += '<option value="' + n + '"' + (lb === t ? ' selected' : '') + (rs ? ' disabled' : '') + '>Bàn ' + ('0' + n).slice(-2) + (rs ? ' (đã đặt)' : '') + '</option>';
    }
    return '<div class="cf-card"><div class="cf-pick"><select id="cf-fl" aria-label="Chọn tầng">' + FLOORS.map(function (x, i) { return '<option value="' + i + '"' + (i === S.fi ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select>' +
      '<select id="cf-tb" aria-label="Chọn bàn">' + opts + '</select>' +
      '<button type="button" class="cf-take" data-a="take">' + (t === 'Mang Về' ? '🥡 Mang về: ĐANG BẬT · bấm để hủy' : '🥡 Chọn Mang về') + '</button></div></div>';
  }

  /* ---- Thanh toán: QR hoặc tiền mặt + thông tin cụ thể ---- */
  function payView(main, foot, o) {
    var vq = o.paymentMethod === 'vietqr', c = state.config || {}, h;
    h = '<div class="cf-ok"><i>✓</i><div><b>Đã gửi đơn #' + esc(o.id) + '</b><small>' + esc(whereTxt(o.table)) + ' · ' + esc(o.customerName) + '</small></div></div>';
    if (paid(o)) { S.mode = 'bill'; return render(); }
    if (vq) {
      var url = 'https://img.vietqr.io/image/' + c.bankId + '-' + c.accountNo + '-compact2.png?amount=' + o.subtotal + '&addInfo=' + encodeURIComponent(memo(o)) + '&accountName=' + encodeURIComponent(c.accountName || '');
      h += '<div class="cf-card cf-pay"><h4>Quét mã để chuyển khoản</h4>' + (c.accountNo ? '<img src="' + esc(url) + '" alt="Mã VietQR" onerror="this.style.display=\'none\'">' : '<div class="cf-note">Quán chưa cài tài khoản nhận tiền — vui lòng hỏi nhân viên.</div>') +
        '<div class="cf-amt">' + M(o.subtotal) + '</div><dl><dt>Ngân hàng</dt><dd>' + esc(c.bankId || '--') + '</dd><dt>Số tài khoản</dt><dd>' + esc(c.accountNo || '--') + '</dd><dt>Chủ tài khoản</dt><dd>' + esc(c.accountName || '--') + '</dd><dt>Nội dung CK</dt><dd>' + esc(memo(o)) + '</dd></dl>' +
        '<button type="button" class="cf-btn ghost" data-a="copy" data-v="' + esc(memo(o)) + '">📋 Sao chép nội dung chuyển khoản</button></div>';
    } else {
      h += '<div class="cf-card cf-pay"><h4>Thanh toán tiền mặt</h4><div class="cf-amt">' + M(o.subtotal) + '</div><p>Đưa tiền cho nhân viên tại <b>' + esc(whereTxt(o.table)) + '</b> hoặc quầy.<br>Báo mã đơn: <span class="cf-code">#' + esc(o.id) + '</span></p></div>';
    }
    h += '<div class="cf-card"><h4>Chi tiết đơn</h4>' + (o.items || []).map(function (i) { return '<div class="cf-it"><div><b>' + i.quantity + '× ' + esc(i.name) + '</b><small>' + esc(i.options || '') + '</small></div><strong>' + M(i.price * i.quantity) + '</strong></div>'; }).join('') + '</div>';
    h += '<div class="cf-note">Nhân viên xác nhận đã nhận tiền xong, <b>Bill có mã</b> sẽ tự hiện ở đây để bạn tải về.</div>';
    main.innerHTML = h;
    var claimed = vq ? o.payClaim : (o.callAt > 0 && /tiền mặt/i.test(o.callNote || ''));
    foot.innerHTML = (claimed ? '<button type="button" class="cf-btn wait" disabled>⏳ Đã báo nhân viên · đang chờ xác nhận…</button>'
      : vq ? '<button type="button" class="cf-btn" data-a="claim" data-id="' + o.id + '">✅ Tôi đã chuyển khoản — báo nhân viên</button>'
           : '<button type="button" class="cf-btn" data-a="callcash" data-id="' + o.id + '">🔔 Gọi nhân viên thu tiền mặt</button>') +
      '<button type="button" class="cf-btn ghost" data-a="track">Theo dõi đơn của tôi</button>';
  }

  /* ---- Bill: hiện NGAY khi khách báo đã trả (Bill tạm) → tự thành "ĐÃ THANH TOÁN" khi nhân viên xác nhận ---- */
  function billView(main, foot, o) {
    var pd = paid(o);
    if (!pd && !claimed(o)) { S.mode = 'pay'; return render(); }
    $('cf-ttl').textContent = pd ? 'Bill của bạn' : 'Bill tạm · chờ xác nhận';
    main.innerHTML = '<div class="cf-bill"><div class="bl-b">' + esc(typeof BRAND_NAME !== 'undefined' ? BRAND_NAME : 'Caffeteria Box') + '</div><div class="bl-t">HÓA ĐƠN' + (pd ? '' : ' TẠM') + '</div>' +
      '<div class="bl-c"><small>Mã bill</small><b>' + esc(billCode(o)) + '</b></div>' +
      '<dl><dt>Thời gian</dt><dd>' + new Date(o.createdAt).toLocaleString('vi-VN') + '</dd><dt>Vị trí</dt><dd>' + esc(whereTxt(o.table)) + '</dd><dt>Khách</dt><dd>' + esc(o.customerName) + '</dd><dt>Thanh toán</dt><dd>' + pmName(o) + '</dd><dt>Mã đơn</dt><dd>#' + esc(o.id) + '</dd></dl>' +
      '<ul>' + (o.items || []).map(function (i) { return '<li><span>' + i.quantity + '× ' + esc(i.name) + (i.options ? '<small>' + esc(i.options) + '</small>' : '') + '</span><b>' + M(i.price * i.quantity) + '</b></li>'; }).join('') + '</ul>' +
      '<div class="bl-s"><span>TỔNG CỘNG</span><b>' + M(o.subtotal) + '</b></div>' +
      (pd ? '<div class="bl-p">ĐÃ THANH TOÁN</div><p>Cảm ơn bạn! Hẹn gặp lại ☕</p>'
          : '<div class="bl-p wait">CHỜ NHÂN VIÊN XÁC NHẬN</div><p>Bill này sẽ tự chuyển thành “ĐÃ THANH TOÁN” ngay khi nhân viên nhận tiền.</p>') + '</div>';
    foot.innerHTML = pd
      ? '<button type="button" class="cf-btn" data-a="dl" data-id="' + o.id + '">⬇ Tải Bill về máy</button><button type="button" class="cf-btn ghost" data-a="more">☕ Gọi thêm món</button><button type="button" class="cf-btn ghost" data-a="track">Đóng</button>'
      : '<button type="button" class="cf-btn wait" disabled>⏳ Đang chờ nhân viên xác nhận…</button><button type="button" class="cf-btn ghost" data-a="track">Theo dõi đơn của tôi</button>';
  }
  function download(o) {
    var W = 600, P = 40, items = o.items || [], code = billCode(o), c = doc.createElement('canvas');
    function draw(x) {
      var y = 70, F = 'Josefin Sans,system-ui,sans-serif';
      x.fillStyle = '#fff'; x.fillRect(0, 0, W, 4000); x.fillStyle = '#2a1c15'; x.textAlign = 'center';
      x.font = '700 38px Cormorant Garamond,serif'; x.fillText(typeof BRAND_NAME !== 'undefined' ? BRAND_NAME : 'Caffeteria Box', W / 2, y); y += 30;
      x.font = '600 18px ' + F; x.fillStyle = '#7b6552'; x.fillText('H Ó A   Đ Ơ N', W / 2, y); y += 44;
      x.fillStyle = '#2a1c15'; x.font = '700 30px ' + F; x.fillText(code, W / 2, y); y += 40;
      var rows = [['Thời gian', new Date(o.createdAt).toLocaleString('vi-VN')], ['Vị trí', whereTxt(o.table)], ['Khách', o.customerName], ['Thanh toán', pmName(o)], ['Mã đơn', '#' + o.id]];
      x.font = '500 20px ' + F; rows.forEach(function (r) { x.textAlign = 'left'; x.fillStyle = '#7b6552'; x.fillText(r[0], P, y); x.textAlign = 'right'; x.fillStyle = '#2a1c15'; x.fillText(String(r[1]), W - P, y); y += 32; });
      y += 6; x.fillStyle = '#b9a07a'; x.fillRect(P, y, W - 2 * P, 2); y += 36;
      items.forEach(function (i) {
        x.textAlign = 'left'; x.fillStyle = '#2a1c15'; x.font = '600 21px ' + F; x.fillText(i.quantity + '× ' + String(i.name).slice(0, 30), P, y);
        x.textAlign = 'right'; x.fillText(M(i.price * i.quantity), W - P, y); y += 26;
        if (i.options) { x.textAlign = 'left'; x.fillStyle = '#7b6552'; x.font = '400 16px ' + F; x.fillText(String(i.options).slice(0, 52), P, y); y += 26; }
        y += 8;
      });
      x.fillStyle = '#b9a07a'; x.fillRect(P, y, W - 2 * P, 2); y += 46;
      x.textAlign = 'left'; x.fillStyle = '#2a1c15'; x.font = '700 24px ' + F; x.fillText('TỔNG CỘNG', P, y); x.textAlign = 'right'; x.font = '800 32px ' + F; x.fillText(M(o.subtotal), W - P, y); y += 60;
      x.textAlign = 'center'; x.strokeStyle = '#1f8a43'; x.lineWidth = 4; x.strokeRect(W / 2 - 130, y - 34, 260, 50); x.fillStyle = '#1f8a43'; x.font = '800 24px ' + F; x.fillText('ĐÃ THANH TOÁN', W / 2, y); y += 56;
      x.fillStyle = '#7b6552'; x.font = '400 18px ' + F; x.fillText('Cảm ơn bạn! Hẹn gặp lại', W / 2, y); return y + 40;
    }
    c.width = W; c.height = 4000; var H = draw(c.getContext('2d')); c.height = H; draw(c.getContext('2d'));
    c.toBlob(function (b) { if (!b) return; var a = doc.createElement('a'); a.href = URL.createObjectURL(b); a.download = code + '.png'; doc.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500); toast('Đã tải Bill ' + code, 'success'); }, 'image/png');
  }

  /* ---------- gửi đơn: dùng lại submitOrder() gốc ---------- */
  async function submit() {
    if (!state.cart.length) return toast('Giỏ hàng chưa có món nào!', 'error');
    var ni = $('customer-name-input'), r = doc.querySelector('input[name="payment-method"][value="' + S.pm + '"]');
    if (ni) ni.value = S.name.trim(); if (r) r.checked = true;
    busy = true; try { await submitOrder(); } finally { busy = false; }
  }
  window.showOrderStatusModal = function () {                     // thay cho cửa sổ trạng thái cũ
    var o = state.activeUserOrder; if (!o || state.appMode === 'pos') return;
    if (busy) { addMine(o.id); seen[o.id] = { s: o.status, p: paid(o), c: 0 }; S.name = ''; openSheet('pay', o.id); S.sig = ''; }
    tick();
  };
  var _cart = window.openCartDrawer;
  window.openCartDrawer = function () { if (state.appMode === 'pos' && _cart) return _cart.apply(this, arguments); S.picking = false; openSheet('cart'); };
  var _rc = window.renderCartUI;
  window.renderCartUI = function () { var r = typeof _rc === 'function' ? _rc.apply(this, arguments) : undefined; if (S.open && S.mode === 'cart') render(); try { quickCheck(); } catch (e) {} return r; };

  /* ---------- THANH TOÁN NHANH: thêm món vào giỏ → bảng thanh toán tự bật ---------- */
  ['pointerdown', 'keydown'].forEach(function (ev) { doc.addEventListener(ev, function () { userActed = true; }, true); });   // bỏ qua giỏ khôi phục lúc mở trang
  function quickCheck() {
    var n = cartQty(), prev = lastQty; lastQty = n;
    if (prev === null || n <= prev || !userActed) return;           // chỉ khi số món TĂNG do khách thao tác
    if (state.appMode === 'pos' || S.open) return;
    clearTimeout(qpT); qpT = setTimeout(function () { quickOpen(0); }, 200);
  }
  function quickOpen(k) {
    if (S.open || state.appMode === 'pos' || !cartQty()) return;
    var m = $('customization-modal');                                // đợi cửa sổ chọn size/topping đóng hẳn rồi mới bật
    if (m && !m.classList.contains('hidden') && k < 12) { qpT = setTimeout(function () { quickOpen(k + 1); }, 150); return; }
    S.picking = false; openSheet('cart');
  }

  /* ---------- gọi nhân viên / hủy ---------- */
  function call(id, why) {
    var o = ord(id); if (!o) return;
    o.callAt = Date.now(); o.callNote = why || 'Khách đang chờ món'; save(); cloud(id, { callAt: o.callAt, callNote: o.callNote });
    toast('Đã báo nhân viên tại quầy ✔', 'success'); tick(); render();
  }
  window.cfCallDone = function (id) { var o = ord(id); if (!o) return; o.callAt = 0; save(); cloud(id, { callAt: 0 }); try { renderPOSView(); } catch (e) {} };
  function cancel(id) {
    var o = ord(id); if (!o || o.status !== 'pending') return toast('Đơn đã được nhận, hãy bấm "Báo nhân viên" để hủy.', 'error');
    if (!confirm('Hủy đơn #' + id + '?')) return;
    seen[id] = { s: 'cancelled', p: paid(o), c: 0 }; updateOrderStatus(id, 'cancelled');
  }

  /* ---------- THEO DÕI ĐƠN ---------- */
  var STEP = ['Chờ nhận', 'Đang pha', 'Đã xong'];
  function renderTrack(force) {
    var box = $('cf-track-list'); if (!box) return;
    var L = mineOrders().slice(0, 6), sig = JSON.stringify(L.map(function (o) { return [o.id, o.status, paid(o), o.callAt, o.payClaim, Math.floor(Date.now() / 60000)]; }));
    if (!force && sig === track.dataset.sig) return; track.dataset.sig = sig;
    if (!L.length) { box.innerHTML = '<div class="cf-none">Bạn chưa gọi món nào.<br>Chọn bàn và gọi món — đơn sẽ hiện ở đây.<br><button type="button" data-a="menu">🍽 Mở Menu gọi món</button></div>'; return; }
    box.innerHTML = L.map(function (o) {
      var s = o.status, k = s === 'completed' ? 2 : s === 'processing' ? 1 : 0, pd = paid(o), called = o.callAt > 0 && Date.now() - o.callAt < 90000;
      var big = s === 'completed' ? '✅ Món của bạn đã xong! Nhân viên mang ra ' + esc(whereTxt(o.table)) : s === 'processing' ? '☕ Barista đang pha chế — chưa xong' : s === 'cancelled' ? 'Đơn đã hủy' : '⏳ Đã gửi, chờ quầy nhận đơn — chưa xong';
      var acts = '';
      if (s !== 'cancelled') acts += pd ? '<button type="button" class="pri" data-a="bill" data-id="' + o.id + '">🧾 Xem Bill</button>' : claimed(o) ? '<button type="button" class="pri" data-a="bill" data-id="' + o.id + '">🧾 Xem Bill tạm</button>' : '<button type="button" class="pri" data-a="pay" data-id="' + o.id + '">💳 Thanh toán</button>';
      if (s === 'pending' || s === 'processing') acts += '<button type="button" data-a="call" data-id="' + o.id + '"' + (called ? ' disabled' : '') + '>' + (called ? '✔ Đã báo nhân viên' : (o.callAt > 0 ? '🔔 Báo lại nhân viên' : '🔔 Báo nhân viên')) + '</button>';
      if (s === 'pending') acts += '<button type="button" class="danger" data-a="cancel" data-id="' + o.id + '">✕ Hủy đơn</button>';
      return '<article class="cf-oc s-' + s + '" id="cf-o-' + o.id + '"><div class="cf-oc-h"><div><b class="cf-where">📍 ' + esc(whereTxt(o.table)) + '</b><small>#' + esc(o.id) + ' · ' + ago(new Date(o.createdAt).getTime()) + '</small></div><span class="cf-st">' + (s === 'completed' ? 'Đã xong' : s === 'processing' ? 'Đang pha chế' : s === 'cancelled' ? 'Đã hủy' : 'Chờ nhận') + '</span></div>' +
        (s === 'cancelled' ? '' : '<ol class="cf-steps">' + STEP.map(function (n, i) { return '<li data-n="' + (i + 1) + '" class="' + (i < k || (i === k && s === 'completed') ? 'done' : i === k ? 'on' : '') + '">' + n + '</li>'; }).join('') + '</ol>') +
        '<div class="cf-big">' + big + '</div><ul>' + (o.items || []).map(function (i) { return '<li><b>' + i.quantity + '×</b> ' + esc(i.name) + (i.options ? '<small>' + esc(i.options) + '</small>' : '') + '</li>'; }).join('') + '</ul>' +
        '<div class="cf-line"><b>' + M(o.subtotal) + '</b><span class="cf-tag ' + (pd ? 'ok' : 'no') + '">' + (pd ? 'Đã thanh toán' : 'Chưa thanh toán') + ' · ' + pmName(o) + '</span></div><div class="cf-acts">' + acts + '</div></article>';
    }).join('');
  }

  /* ---------- thông báo nổi + theo dõi thay đổi ---------- */
  function showPop(icon, title, sub, id, act) {
    pop.innerHTML = '<i>' + icon + '</i><div><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></div><button type="button" data-a="' + (act || 'popgo') + '" data-id="' + id + '">Xem</button>';
    pop.classList.add('on'); clearTimeout(popT); popT = setTimeout(function () { pop.classList.remove('on'); }, 14000); beep();
  }
  function tick() {
    if (state.appMode === 'pos') {                                 // phía nhân viên: có khách gọi mới → kêu
      var mx = lastCall; state.orders.forEach(function (o) { if (o.callAt > mx && o.status !== 'cancelled') { mx = o.callAt; toast('🔔 ' + whereTxt(o.table) + ' đang gọi: ' + (o.callNote || ''), 'error'); } });
      if (mx > lastCall) { lastCall = mx; beep(); } renderCalls(); return;
    }
    mineOrders().forEach(function (o) {
      var p = seen[o.id], k = { s: o.status, p: paid(o), c: o.callAt > 0 };
      if (p) {
        if (p.s !== 'completed' && o.status === 'completed') { showPop('☕', 'Món của bạn đã xong!', whereTxt(o.table) + ' · #' + o.id, o.id); setTimeout(function () { var e = $('cf-o-' + o.id); if (e) { e.classList.add('pop'); } }, 60); }
        else if (p.s !== 'cancelled' && o.status === 'cancelled') toast('Đơn #' + o.id + ' đã được hủy', 'info');
        if (!p.p && k.p) {                                                // nhân viên vừa xác nhận tiền → Bill "ĐÃ THANH TOÁN" hiện lên NGAY
          if (S.open && S.mode === 'cart') showPop('🧾', 'Đã nhận thanh toán', 'Bill của bạn đã sẵn sàng · #' + o.id, o.id, 'bill');
          else { beep(); toast('Đã nhận thanh toán ✔ — Bill của bạn đây', 'success'); S.sig = ''; openSheet('bill', o.id); }
        }
        if (p.c && !k.c && o.status !== 'completed' && o.status !== 'cancelled') toast('Nhân viên đã nhận yêu cầu của bạn', 'success');
      }
      seen[o.id] = k;
    });
    renderTrack();
    var sig = S.id && ord(S.id) ? JSON.stringify([ord(S.id).status, paid(ord(S.id)), ord(S.id).callAt, ord(S.id).payClaim]) : '';
    if (S.open && S.mode !== 'cart' && sig !== S.sig) { S.sig = sig; render(); }
    else if (S.open && S.mode === 'pay' && paid(ord(S.id) || {})) render();
  }

  /* ---------- phía nhân viên ---------- */
  function renderCalls() {
    var host = $('pv-stats'); if (!host) return; var b = $('cf-calls');
    if (!b) { b = doc.createElement('div'); b.id = 'cf-calls'; host.parentNode.insertBefore(b, host); }
    b.innerHTML = state.orders.filter(function (o) { return o.callAt > 0 && o.status !== 'cancelled'; }).map(function (o) {
      return '<div class="cf-call" role="alert"><div>🔔 ' + esc(whereTxt(o.table)) + ' · #' + esc(o.id) + '<small>' + esc(o.callNote || 'Khách đang chờ') + ' · ' + ago(o.callAt) + '</small></div><button type="button" onclick="cfCallDone(\'' + o.id + '\')">Đã đến bàn</button></div>';
    }).join('');
  }
  window.cfBadges = function (o) {                                  // chèn vào thẻ đơn ở màn nhân viên
    var h = '<div class="cf-sb"><span class="cf-sb-w">📍 ' + esc(whereTxt(o.table)) + '</span>';
    if (o.status !== 'cancelled' && !paid(o)) {
      h += o.paymentMethod === 'vietqr'
        ? '<span class="cf-sb-p">📲 Chuyển khoản QR · ' + M(o.subtotal) + (o.payClaim ? ' · <b>khách báo đã chuyển lúc ' + hhmm(o.payClaim) + '</b>' : ' · chờ khách chuyển') + '</span><small>Đối soát nội dung CK: ' + esc(memo(o)) + '</small>'
        : '<span class="cf-sb-p cash">💵 Thu tiền mặt ' + M(o.subtotal) + ' tại ' + esc(whereTxt(o.table)) + '</span>';
    }
    if (o.callAt > 0 && o.status !== 'cancelled') h += '<span class="cf-sb-c">🔔 ' + esc(o.callNote || 'Khách gọi') + ' · ' + ago(o.callAt) + '<button type="button" onclick="cfCallDone(\'' + o.id + '\')">Đã xử lý</button></span>';
    return h + '</div>';
  };
  ['renderPOSOrdersFeed'].forEach(function (n) { var f = window[n]; if (typeof f === 'function') window[n] = function () { var r = f.apply(this, arguments); try { renderCalls(); } catch (e) {} return r; }; });
  ['updateOrderStatus', 'markPaid'].forEach(function (n) { var f = window[n]; if (typeof f === 'function') window[n] = function () { var r = f.apply(this, arguments); try { tick(); } catch (e) {} return r; }; });

  /* ---------- sự kiện ---------- */
  function onAct(e) {
    var b = e.target.closest && e.target.closest('[data-a]'); if (!b) return;
    var a = b.dataset.a, id = b.dataset.id;
    if (a === 'close') closeSheet();
    else if (a === 'pick') { S.picking = !S.picking; if (S.picking) S.fi = -1; render(); }
    else if (a === 'take') { changeTable('Mang Về'); try { MenuFlow.confirm(); } catch (x) {} render(); }
    else if (a === 'qty') { updateCartQty(+b.dataset.i, +b.dataset.d); }
    else if (a === 'submit') submit();
    else if (a === 'copy') { try { navigator.clipboard.writeText(b.dataset.v); toast('Đã sao chép nội dung chuyển khoản', 'success'); } catch (x) { toast(b.dataset.v, 'info'); } }
    else if (a === 'claim') { var o = ord(id); if (o) { o.payClaim = Date.now(); S.mode = 'bill'; S.id = id; call(id, 'Khách báo đã chuyển khoản ' + M(o.subtotal) + ' — đối soát'); cloud(id, { payClaim: o.payClaim }); } }
    else if (a === 'callcash') { var c = ord(id); if (c) { S.mode = 'bill'; S.id = id; call(id, 'Khách chờ thu tiền mặt ' + M(c.subtotal)); } }
    else if (a === 'call') call(id, 'Khách đang chờ món — nhờ kiểm tra');
    else if (a === 'cancel') cancel(id);
    else if (a === 'pay') openSheet('pay', id);
    else if (a === 'bill') { pop.classList.remove('on'); var q = ord(id); if (q) openSheet(paid(q) || claimed(q) ? 'bill' : 'pay', id); }
    else if (a === 'popgo') { pop.classList.remove('on'); closeSheet(); goTrack(); }
    else if (a === 'seatok') { if (window.MenuFlow && MenuFlow.confirm) MenuFlow.confirm(); render(); }
    else if (a === 'more') { closeSheet(); if (window.MenuFlow) MenuFlow.open(); }
    else if (a === 'dl') { var d = ord(id); if (d) download(d); }
    else if (a === 'track') { closeSheet(); goTrack(); }
    else if (a === 'menu') { if (window.MenuFlow) MenuFlow.open(); }
  }
  function goTrack() { try { if (window.MenuFlow && MenuFlow.state() !== 'closed') MenuFlow.minimize(); } catch (e) {} setTimeout(function () { track.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 420); }
  cf.addEventListener('click', function (e) { if (e.target === cf) closeSheet(); else onAct(e); });
  track.addEventListener('click', onAct); pop.addEventListener('click', onAct);
  cf.addEventListener('input', function (e) { if (e.target.id === 'cf-name') S.name = e.target.value; });
  cf.addEventListener('change', function (e) {
    var t = e.target;
    if (t.name === 'cf-pm') S.pm = t.value;
    else if (t.id === 'cf-fl') { S.fi = +t.value; render(); }
    else if (t.id === 'cf-tb' && t.value) { changeTable(tableLabel(S.fi, +t.value)); try { MenuFlow.confirm(); } catch (x) {} render(); }
  });
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.open) { e.stopImmediatePropagation(); closeSheet(); } }, true);

  /* đồng bộ giữa các tab/thiết bị dùng chung localStorage (demo) */
  window.addEventListener('storage', function (e) {
    if (e.key !== 'coffee_app_orders' || !e.newValue) return;
    try { var a = JSON.parse(e.newValue); if (!Array.isArray(a)) return; state.orders = a; if (state.appMode === 'pos') { try { renderPOSView(); } catch (x) {} } tick(); } catch (x) {}
  });
  new MutationObserver(function () { var pos = state.appMode === 'pos'; cf.style.display = pos ? 'none' : ''; track.style.display = pos ? 'none' : ''; if (pos) closeSheet(); else tick(); })
    .observe($('customer-view') || doc.body, { attributes: true, attributeFilter: ['class'] });

  /* ---------- khởi động ---------- */
  function boot() {
    mineOrders().forEach(function (o) { seen[o.id] = { s: o.status, p: paid(o), c: o.callAt > 0 }; });
    state.orders.forEach(function (o) { if (o.callAt > lastCall) lastCall = o.callAt; });
    lastQty = cartQty(); renderTrack(true); setInterval(tick, 1200);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
  window.CartFlow = { open: openSheet, close: closeSheet, call: call, track: goTrack, quick: function () { S.picking = false; openSheet('cart'); } };
})();
