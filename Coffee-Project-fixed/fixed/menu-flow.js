/* =====================================================================
   menu-flow.js (v4) — Gọi món 1 màn hình, KHÔNG cuộn dọc: 15% / 65% / 20%

   15% TRÊN  : "Bàn 05" + thanh tiến trình đơn ("Đang làm · 5 phút nữa").
               Chạm vào chip đơn → pop-up nhỏ đè lên (không rời màn chính).
   65% GIỮA  : cột icon danh mục bên trái + lưới 4–6 ô món bên phải
               (ảnh + tên + giá + nút ＋). Nhiều món hơn → VUỐT NGANG sang trang sau.
   20% DƯỚI  : tổng số món + tiền + nút "Thanh toán" lớn.
               Chạm → (chưa chọn bàn thì chọn bàn ở bước này) → bottom sheet 70% màn hình:
               MoMo · QR · Thẻ · Tiền mặt + Tên - SĐT ở dưới cùng → xác nhận.
               Đặt xong → màn THANH TOÁN (QR / MoMo / tiền mặt) hiện NGAY, kèm trạng thái đơn.

   Thứ tự: bấm MENU → HIỆN NGAY màn chọn Bàn / Mang về → chọn món → Thanh toán
           (bottom sheet có sẵn ô Bàn / Mang về, đổi được ngay tại đó) → nhập tên, SĐT → đặt → trả tiền.

   Cách lấy món: menu vẫn do index.html dựng như cũ (các thẻ .pc trong #drinks,
   #desserts, #toppings…). File này ĐỌC các thẻ đó (ảnh, tên, giá) để vẽ lưới mới,
   và bấm (+) = bấm nút thêm của thẻ gốc → giữ nguyên popup tuỳ chọn, giỏ hàng, giá…

   Không đổi logic đặt món: vẫn dùng state.cart, submitOrder(), updateCartQty(),
   changeTable(), tableLabel(), tqStat(), FLOORS… của index.html.

   ★ QUÉT MÃ TẠI BÀN:  index.html?table=2-7 | ?tang=2&ban=7 | ?table=take

   ★ MỞ RỘNG
     • Thêm danh mục: thêm 1 dòng vào CATS (id của mục trong index.html).
     • Cổng thanh toán thật (MoMo / thẻ): gán hàm trả Promise, resolve(true) = đã xác thực:
         MenuFlow.payHandlers.momo = function (ctx) { … return Promise.resolve(true); };
         ctx = { method, amount, table, cart }
     • Thời gian dự kiến: nếu đơn có o.etaMinutes (phút) thì dùng, không thì mặc định ETA bên dưới.
   ===================================================================== */
(function () {
  'use strict';

  var doc = document, root = doc.documentElement;
  var host = doc.getElementById('customer-view');

  /* Danh mục (cột icon bên trái). Mục nào không có trong index.html sẽ tự bỏ qua. */
  var CATS = [
    { id: 'drinks',   ic: '🥤', label: 'Nước' },
    { id: 'desserts', ic: '🍰', label: 'Bánh' },
    { id: 'mains',    ic: '🍜', label: 'Món chính' },
    { id: 'toppings', ic: '🧋', label: 'Topping' }
  ].filter(function (c) { return doc.getElementById(c.id); });
  if (!host || !CATS.length) return;                                  // thiếu mục → không làm gì, trang chạy như cũ
  CATS.forEach(function (c) { c.sec = doc.getElementById(c.id); });
  var ids = CATS.map(function (c) { return c.id; });

  var PAYS = [
    { id: 'momo',   ic: '<i class="momo">M</i>', n: 'MoMo' },
    { id: 'vietqr', ic: '<i>📱</i>',             n: 'QR' },
    { id: 'card',   ic: '<i>💳</i>',             n: 'Thẻ' },
    { id: 'cash',   ic: '<i>💵</i>',             n: 'Tiền mặt' }
  ];
  var ETA = { pending: 3, processing: 5 };                            // phút, mặc định khi đơn không có etaMinutes

  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var st = 'closed';                                                  // closed | open
  var view = '';                                                      // '' | seat
  var popOpen = false, sheetOpen = false;
  var seatOK = false;                                                 // khách đã xác nhận bàn
  var seatReturn = '';                                                // 'pay' = chọn bàn xong thì mở lại thanh toán
  var seatFi = -1, seatSig = '', lastCur = null;
  var way = 'pick';                                                   // pick = chọn 1 bàn · party = gộp nhiều bàn cho tiệc
  var pty = { people: 8, sel: [] };                                   // sel: [{fi, n, lb}]
  var SEATS = 4;                                                      // số khách ngồi vừa 1 bàn (để gợi ý số bàn)
  var spOpen = false;
  var payMethod = 'vietqr', sending = false;
  var lastTrackId = '', lastStat = '', dismissed = '', trackSig = '';
  var catId = CATS[0].id, pageIdx = 0, perPage = 6, cols = 2, rows = 3, built = '', cache = {};
  var seen = {};                                                      // id|status → thời điểm thấy lần đầu (tính ETA)

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(m, t) { try { showToast(m, t || 'info'); } catch (e) {} }
  function money(n) { return typeof formatMoney === 'function' ? formatMoney(n) : n + ' đ'; }
  function txt(el) { return ((el && el.textContent) || '').replace(/\s+/g, ' ').trim(); }

  /* ===================== DỰNG KHUNG MENU ===================== */
  var sheet = doc.createElement('div');
  sheet.id = 'mf'; sheet.className = 'ch mf'; sheet.tabIndex = -1;
  sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Menu đặt món'); sheet.setAttribute('aria-hidden', 'true');
  sheet.dataset.state = 'closed';
  sheet.innerHTML =
    /* ---- 15%: bàn + trạng thái đơn ---- */
    '<div class="mf-top" id="mf-top">' +
      '<button type="button" class="mf-tbl unset" id="mf-sb" aria-label="Chọn bàn"><small id="mf-floor"></small><b id="mf-tnum">Chọn bàn</b></button>' +
      '<button type="button" class="mf-ord none" id="mf-trk" aria-label="Xem trạng thái đơn" aria-expanded="false">' +
        '<span class="mf-ot" id="mf-ot">Chưa có đơn</span><span class="mf-ob" aria-hidden="true"><i id="mf-of"></i></span></button>' +
      '<button type="button" class="mf-min" id="mf-min" aria-label="Thu Menu xuống">⌄</button>' +
    '</div>' +

    /* ---- 65%: danh mục + lưới vuốt ngang ---- */
    '<div class="mf-mid" id="mf-mid">' +
      '<nav class="mf-rail" id="mf-rail" aria-label="Danh mục"></nav>' +
      '<div class="mf-area first" id="mf-area">' +
        '<div class="mf-pages" id="mf-pages" tabindex="0" aria-label="Danh sách món, vuốt ngang để xem thêm"></div>' +
        '<button type="button" class="mf-nv p" id="mf-prev" aria-label="Trang trước">‹</button>' +
        '<button type="button" class="mf-nv n" id="mf-next" aria-label="Trang sau">›</button>' +
        '<div class="mf-dots" id="mf-dots"></div>' +
      '</div>' +
    '</div>' +

    /* ---- 20%: giỏ + thanh toán nhanh ---- */
    '<div class="mf-dock" id="mf-dock">' +
      '<button type="button" class="mf-dt empty" id="mf-dt" aria-label="Xem giỏ hàng"><span class="c1" id="mf-cart-n">🛒 0 món</span><b id="mf-cart-sum">Chưa chọn món</b></button>' +
      '<button type="button" class="mf-pay" id="mf-pay" aria-disabled="true">Thanh toán</button>' +
    '</div>' +

    /* ---- lớp phủ: chọn bàn (Quét QR · Chọn bàn · Gộp bàn tiệc) ---- */
    '<section class="mf-v" id="mf-v-seat" tabindex="-1" role="group" aria-label="Chọn bàn">' +
      '<div class="mf-vh"><button type="button" class="mf-vb" data-x="close" id="mf-seat-back">‹ Menu</button>' +
        '<div class="mf-vt"><b>📍 Bạn ngồi ở đâu?</b><small id="mf-seat-now"></small></div></div>' +
      '<div class="pt-mine" id="mf-pt-mine" hidden></div>' +
      '<div class="mf-ways" id="mf-ways" role="group" aria-label="Cách chọn bàn">' +
        '<button type="button" data-way="scan"><i>📷</i>Quét mã QR<small>Mã dán trên bàn</small></button>' +
        '<button type="button" data-way="pick" class="on" aria-pressed="true"><i>🪑</i>Chọn bàn<small>Chạm số bàn</small></button>' +
        '<button type="button" data-way="party" aria-pressed="false"><i>🎉</i>Gộp bàn tiệc<small>Nhiều bàn</small></button></div>' +
      '<div class="pt-top" id="mf-pt-top" hidden>' +
        '<div class="pt-row"><b>👥 Số người</b><div class="mf-q"><button type="button" data-pp="-1" aria-label="Giảm">−</button><span id="mf-pt-n">8</span><button type="button" data-pp="1" aria-label="Tăng">+</button></div></div>' +
        '<p class="pt-hint" id="mf-pt-hint"></p>' +
        '<button type="button" class="pt-auto" id="mf-pt-auto">✨ Gợi ý bàn liền kề</button></div>' +
      '<div class="mf-floors" id="mf-floors" role="group" aria-label="Chọn tầng"></div>' +
      '<div class="mf-tables" id="mf-tables" role="group" aria-label="Chọn số bàn"></div>' +
      '<div class="mf-vfoot" id="mf-vfoot"><button type="button" class="mf-take" id="mf-take" aria-pressed="false">🥡 Mang về</button>' +
        '<div class="mf-legend"><span><i></i>Trống</span><span><i class="lg-b"></i>Có khách</span><span><i class="lg-r"></i>Đã đặt</span><span><i class="lg-o"></i>Bàn của bạn</span></div></div>' +
      '<div class="mf-vfoot pt-foot" id="mf-pt-foot" hidden>' +
        '<div class="pt-sumrow"><div class="pt-sum" id="mf-pt-sum"></div><button type="button" class="pt-clear" id="mf-pt-clear" hidden>✕ Bỏ chọn hết</button></div>' +
        '<div class="pt-note" id="mf-pt-note" hidden>' +
          '<div class="pt-rsv">📌 Các bàn này sẽ được ghi rõ: <b>ĐÃ ĐẶT TRƯỚC</b></div>' +
          '<textarea id="mf-pt-txt" rows="2" maxlength="120" placeholder="Ghi chú bắt buộc — VD: Tiệc sinh nhật bé Su, trang trí bóng bay" aria-label="Ghi chú đặt trước" aria-required="true"></textarea>' +
          '<label class="pt-time">⏰ Giờ đến (nếu biết) <input type="time" id="mf-pt-time"></label></div>' +
        '<button type="button" class="mf-send" id="mf-pt-ok" disabled>🎉 Xác nhận đặt trước</button></div>' +
      /* bảng "Mã bàn": hiện ngay khi chạm một bàn */
      '<div class="mf-sp" id="mf-sp" hidden>' +
        '<div class="mf-sp-bd" data-sp="x"></div>' +
        '<div class="mf-sp-c" id="mf-sp-c" role="dialog" aria-label="Mã QR của bàn" tabindex="-1">' +
          '<button type="button" class="mf-x" data-sp="x" aria-label="Đóng">✕</button>' +
          '<small id="mf-sp-f"></small><b id="mf-sp-n"></b>' +
          '<div class="mf-sp-q" id="mf-sp-q"></div>' +
          '<p class="mf-sp-h" id="mf-sp-h"></p>' +
          '<div class="mf-sp-b"><button type="button" data-sp="x">Chọn bàn khác</button><button type="button" class="pri" data-sp="go" id="mf-sp-go">Tiếp tục gọi món ›</button></div>' +
        '</div></div>' +
    '</section>' +

    /* ---- pop-up nhỏ: chi tiết đơn ---- */
    '<div class="mf-pop" id="mf-pop" hidden>' +
      '<div class="mf-pop-bd" data-x="pop"></div>' +
      '<div class="mf-pop-c" id="mf-pop-c" role="dialog" aria-label="Chi tiết đơn" tabindex="-1">' +
        '<button type="button" class="mf-x" data-x="pop" aria-label="Đóng">✕</button>' +
        '<div class="mf-tv" id="mf-tv" aria-live="polite"></div>' +
        '<div class="mf-pop-f"><button type="button" id="mf-tdone">Xong</button><button type="button" class="pri" id="mf-more">＋ Gọi thêm món</button></div>' +
      '</div>' +
    '</div>' +

    /* ---- bottom sheet 50%: thanh toán nhanh ---- */
    '<div class="mf-sh" id="mf-sh" hidden>' +
      '<div class="mf-sh-bd" data-x="sh"></div>' +
      '<div class="mf-sh-p" id="mf-sh-p" role="dialog" aria-modal="true" aria-label="Thanh toán nhanh" tabindex="-1">' +
        '<div class="mf-sh-h" id="mf-sh-h"><span class="mf-grab" aria-hidden="true"></span>' +
          '<div class="mf-sh-r"><div class="tt"><b>Thanh toán nhanh</b></div>' +
          '<button type="button" class="mf-x" data-x="sh" aria-label="Đóng">✕</button></div>' +
          '<div class="mf-where" id="mf-where" role="radiogroup" aria-label="Nơi nhận món">' +
            '<button type="button" role="radio" data-w="dine" id="mf-w-dine" aria-checked="false">🪑 Chọn bàn</button>' +
            '<button type="button" role="radio" data-w="take" id="mf-w-take" aria-checked="false">🥡 Mang về</button></div></div>' +
        '<div class="mf-pv-items" id="mf-pv-items"></div>' +
        '<div class="mf-sh-f">' +
          '<div class="mf-pm" id="mf-pm" role="radiogroup" aria-label="Hình thức thanh toán">' +
            PAYS.map(function (p) {
              var on = p.id === payMethod;
              return '<button type="button" role="radio" data-pm="' + p.id + '" class="' + (on ? 'on' : '') + '" aria-checked="' + on + '">' + p.ic + p.n + '</button>';
            }).join('') +
          '</div>' +
          '<div class="mf-cust"><span class="mf-lb">Tên - Số điện thoại</span><div class="mf-cr">' +
            '<input type="text" id="mf-name" placeholder="Tên của bạn" autocomplete="name" maxlength="40" aria-label="Tên của bạn" aria-required="true">' +
            '<input type="tel" id="mf-phone" placeholder="Số điện thoại" autocomplete="tel" inputmode="tel" maxlength="15" aria-label="Số điện thoại" aria-required="true"></div></div>' +
          '<button type="button" class="mf-send" id="mf-send">Xác nhận</button>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="mf-legacy" id="mf-legacy" hidden></div>';
  doc.body.appendChild(sheet);

  var topz = $('#mf-top', sheet), mid = $('#mf-mid', sheet), dock = $('#mf-dock', sheet);
  var sb = $('#mf-sb', sheet), trk = $('#mf-trk', sheet), rail = $('#mf-rail', sheet);
  var area = $('#mf-area', sheet), pages = $('#mf-pages', sheet), dots = $('#mf-dots', sheet);
  var seatFl = $('#mf-floors', sheet), seatTb = $('#mf-tables', sheet), seatTake = $('#mf-take', sheet);
  var waysEl = $('#mf-ways', sheet), ptTop = $('#mf-pt-top', sheet), ptFoot = $('#mf-pt-foot', sheet), vFoot = $('#mf-vfoot', sheet);
  var ptNote = $('#mf-pt-note', sheet), ptTxt = $('#mf-pt-txt', sheet), ptTime = $('#mf-pt-time', sheet), ptOk = $('#mf-pt-ok', sheet);
  var mineEl = $('#mf-pt-mine', sheet), ptClear = $('#mf-pt-clear', sheet), mineSt = '';
  var spEl = $('#mf-sp', sheet), spC = $('#mf-sp-c', sheet);
  var pop = $('#mf-pop', sheet), popC = $('#mf-pop-c', sheet), trackBox = $('#mf-tv', sheet);
  var sh = $('#mf-sh', sheet), shP = $('#mf-sh-p', sheet), shH = $('#mf-sh-h', sheet);
  var payItems = $('#mf-pv-items', sheet), payName = $('#mf-name', sheet), payPhone = $('#mf-phone', sheet), paySend = $('#mf-send', sheet);
  var legacy = $('#mf-legacy', sheet);

  var tablesSec = doc.getElementById('tables');
  if (tablesSec && tablesSec.parentNode) {                             // giữ (ẩn) mục cũ để renderTables()/changeTable() chạy như cũ
    var anchor = doc.createElement('div'); anchor.id = 'track-anchor';
    tablesSec.parentNode.insertBefore(anchor, tablesSec);
    legacy.appendChild(tablesSec);
  }
  CATS.forEach(function (c) { legacy.appendChild(c.sec); });          // menu gốc nằm ẩn; lưới mới đọc từ đây
  var cmodal = doc.getElementById('customization-modal');             // popup chọn size/topping: phải nằm NGOÀI khung ẩn
  if (cmodal && legacy.contains(cmodal)) doc.body.appendChild(cmodal);

  var fab = doc.createElement('button');
  fab.type = 'button'; fab.className = 'mf-fab'; fab.innerHTML = '🍽 Gọi món';
  fab.setAttribute('aria-label', 'Mở Menu đặt món');
  doc.body.appendChild(fab);

  /* ===================== TRẠNG THÁI KHUNG ===================== */
  function lock() {                                                    // khoá vùng bên dưới khi có lớp phủ (chọn bàn / thanh toán)
    var l = st !== 'open' || !!view || sheetOpen;
    [topz, mid, dock].forEach(function (e) { try { e.inert = l; } catch (x) {} });
  }
  function setState(s) {
    st = s; sheet.dataset.state = s; root.dataset.mf = s;
    sheet.setAttribute('aria-hidden', s === 'closed' ? 'true' : 'false');
    sheet.setAttribute('aria-modal', s === 'open' ? 'true' : 'false');
    lock();
  }
  function measure() {
    var h = $('header.ch'), b = h ? h.getBoundingClientRect().bottom : 64, cb = doc.getElementById('counter-bar');
    if (cb && !cb.hidden && cb.offsetParent !== null) b = Math.max(b, cb.getBoundingClientRect().bottom);
    root.style.setProperty('--mf-top', Math.max(0, Math.round(b)) + 'px');
  }
  function inPOS() { return host.classList.contains('hidden'); }
  function openMenu(opt) {
    opt = opt || {};
    if (inPOS()) return;
    measure();
    var wasClosed = st === 'closed';
    if ((wasClosed && !opt.keep) || opt.top) { pageIdx = 0; pages.scrollLeft = 0; }
    setState('open');
    syncSeat(); updCart(); syncTrack(); build();
    setTimeout(build, 80);                                             // đo lại sau khi khung trượt lên xong
    /* MENU HIỆN TRƯỚC: khách cần món, không cần bàn (bàn đã có mã QR để quét). Chỉ hỏi bàn khi bấm chip Bàn hoặc lúc thanh toán. */
    setTimeout(function () { if (!view && !popOpen && !sheetOpen) { try { sheet.focus({ preventScroll: true }); } catch (e) {} } }, 80);
  }
  function minimize() { closeSheet(true); closePop(); showView(''); if (st !== 'closed') setState('closed'); }

  /* ===================== LỚP PHỦ ===================== */
  function showView(v) {
    view = v || '';
    if (view) { closePop(); closeSheet(true); sheet.dataset.view = view; } else sheet.removeAttribute('data-view');
    lock();
    if (view === 'seat') { seatSig = ''; syncSeat(); }
    if (!view) hidePanel();
    if (view) {
      var el = $('#mf-v-' + view, sheet);
      setTimeout(function () { try { el.focus({ preventScroll: true }); } catch (e) {} }, 40);
    }
  }
  function openSeat() { openMenu({ keep: true, noSeat: true }); showView('seat'); }

  function openPop() {
    if (!activeOrder()) { toast('Bạn chưa có đơn nào đang xử lý.', 'info'); return; }
    openMenu({ keep: true, noSeat: true });
    if (view) showView('');
    closeSheet(true);
    popOpen = true; pop.hidden = false; trk.setAttribute('aria-expanded', 'true');
    trackSig = ''; syncTrack();
    setTimeout(function () { try { popC.focus({ preventScroll: true }); } catch (e) {} }, 40);
  }
  function closePop() {
    if (!popOpen) return;
    popOpen = false; pop.hidden = true; trk.setAttribute('aria-expanded', 'false');
  }

  var shT = 0;
  function openSheet() {
    openMenu({ keep: true, noSeat: true });
    if (view) showView('');
    closePop();
    clearTimeout(shT);
    sheetOpen = true; sh.hidden = false; lock(); renderPay();
    void sh.offsetWidth; sh.classList.add('on');                       // buộc trình duyệt tính layout rồi mới trượt lên
    setTimeout(function () { try { shP.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function closeSheet(now) {
    if (!sheetOpen) return;
    sheetOpen = false; sh.classList.remove('on'); lock();
    clearTimeout(shT);
    if (now) { sh.hidden = true; return; }
    shT = setTimeout(function () { if (!sheetOpen) sh.hidden = true; }, 320);
  }
  function openPay(force) {
    var n = cartList().length;
    if (!n && !force) { toast('Chọn món trước nhé 😊', 'info'); return; }
    if (n && !seatOK && curTable() !== 'Mang Về') {                    // Menu trước, chọn bàn SAU: bước này mới hỏi bàn
      seatReturn = 'pay'; toast('Bạn đang ngồi bàn nào? Chọn bàn để tiếp tục nhé 😊', 'info'); openSeat(); return;
    }
    openSheet();
  }

  sheet.addEventListener('click', function (e) {
    var x = e.target.closest('[data-x]'); if (!x) return;
    var k = x.dataset.x;
    if (k === 'close') { seatReturn = ''; showView(''); }
    else if (k === 'pop') closePop();
    else if (k === 'sh') closeSheet();
  });

  /* vuốt xuống ở tay nắm để đóng bottom sheet */
  var sd = null;
  shH.addEventListener('pointerdown', function (e) {
    if (e.button > 0 || e.target.closest('button')) return;
    sd = { id: e.pointerId, y0: e.clientY, dy: 0 };
    try { shH.setPointerCapture(e.pointerId); } catch (x) {}
  });
  shH.addEventListener('pointermove', function (e) {
    if (!sd || e.pointerId !== sd.id) return;
    sd.dy = Math.max(0, e.clientY - sd.y0);
    shP.style.transition = 'none'; shP.style.transform = 'translate3d(0,' + sd.dy + 'px,0)';
  });
  function endSd(e) {
    if (!sd || e.pointerId !== sd.id) return;
    var d = sd; sd = null; shP.style.transition = ''; shP.style.transform = '';
    if (d.dy > 80) closeSheet();
  }
  shH.addEventListener('pointerup', endSd);
  shH.addEventListener('pointercancel', endSd);

  /* ===================== NÚT BẤM ===================== */
  $('#mf-min', sheet).addEventListener('click', minimize);
  fab.addEventListener('click', function () { openMenu(); });
  sb.addEventListener('click', function () { seatReturn = ''; openSeat(); });
  trk.addEventListener('click', function () { if (popOpen) closePop(); else openPop(); });
  $('#mf-dt', sheet).addEventListener('click', function () { openPay(); });
  $('#mf-pay', sheet).addEventListener('click', function () { openPay(); });
  $('#mf-where', sheet).addEventListener('click', function (e) {      // Bàn / Mang về ngay trong bảng thanh toán
    var b = e.target.closest('[data-w]'); if (!b) return;
    if (b.dataset.w === 'dine') { seatReturn = 'pay'; openSeat(); return; }
    try { changeTable('Mang Về'); } catch (x) {}
    if (curTable() === 'Mang Về') { confirmSeat(); updSeat(); }
  });
  doc.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (modalOpen()) { closeCm(); return; }
    if (st !== 'open') return;
    if (spOpen) { hidePanel(); return; }
    if (popOpen) closePop(); else if (sheetOpen) closeSheet(); else if (view) showView(''); else minimize();
  });

  /* ===================== POPUP CHỌN MÓN (size / topping) =====================
     Popup này do index.html tự vẽ (#customization-modal, nằm ngoài khung Menu).
     Ở đây chỉ đảm bảo: ✕ · bấm nền tối · phím Esc đều ĐÓNG được, và Menu lấy lại thao tác. */
  function cm() {
    var m = doc.getElementById('customization-modal');
    if (m && m.parentNode !== doc.body) doc.body.appendChild(m);       // luôn là con trực tiếp của <body>, không bị khung Menu che / cắt
    return m;
  }
  function cmShown(m) {
    return !!m && !m.classList.contains('hidden') && m.style.display !== 'none' && getComputedStyle(m).display !== 'none';
  }
  function modalOpen() { return cmShown(cm()); }
  function backToMenu() {                                              // popup vừa đóng → trả thao tác cho Menu
    if (doc.body.style.overflow === 'hidden') doc.body.style.overflow = '';
    lock();
    setTimeout(function () { if (st === 'open' && !view && !popOpen && !sheetOpen && !modalOpen()) { try { sheet.focus({ preventScroll: true }); } catch (e) {} } }, 30);
  }
  function closeCm() {                                                 // đóng chắc chắn: gọi hàm gốc, không được thì tự ẩn
    var m = cm(); if (!m || !cmShown(m)) return false;
    try { if (typeof window.closeCustomizationModal === 'function') window.closeCustomizationModal(); } catch (e) {}
    if (cmShown(m)) m.classList.add('hidden');
    if (cmShown(m)) m.style.display = 'none';
    backToMenu();
    return true;
  }
  var cmWas = false;
  function watchCm() {
    var m = cm(); if (!m || m.__mf) return; m.__mf = 1;
    new MutationObserver(function () {
      var on = cmShown(m);
      if (on && m.style.display === 'none') { m.style.display = ''; on = cmShown(m); }   // popup được mở lại → bỏ lớp ẩn do mình thêm
      if (cmWas && !on) backToMenu();                                  // đóng bằng bất kỳ đường nào (kể cả "Thêm vào giỏ")
      cmWas = on;
    }).observe(m, { attributes: true, attributeFilter: ['class', 'style'] });
  }
  var CLOSE_SEL = '[data-close],[data-dismiss],.modal-close,.close,.close-btn,.btn-close,[aria-label*="óng" i],[aria-label*="lose" i]';
  var CLOSE_TXT = /^(?:[✕✖✗×xX]|đóng|hủy|huỷ|bỏ qua|close|cancel)$/i;
  doc.addEventListener('click', function (e) {                         // pha capture: chạy trước mọi handler khác trên trang
    var m = cm(); if (!m || !cmShown(m) || !m.contains(e.target)) return;
    var t = e.target, btn = t.closest('button,[role=button],a');
    var isX = btn && m.contains(btn) && (/closeCustomizationModal/.test(btn.getAttribute('onclick') || '') || btn.matches(CLOSE_SEL) || CLOSE_TXT.test(txt(btn)));
    if (t === m || isX) { e.preventDefault(); e.stopPropagation(); closeCm(); }   // t === m: bấm vào nền tối bên ngoài hộp popup
  }, true);

  /* ===================== LƯỚI MÓN (đọc từ các thẻ .pc gốc) ===================== */
  var PRICE_RE = /\d[\d.,]*\s*(?:₫|đ|vnđ|vnd|k(?![a-zà-ỹ]))/i;
  function curCat() { for (var i = 0; i < CATS.length; i++) if (CATS[i].id === catId) return CATS[i]; return CATS[0]; }

  function readCard(card, cat) {
    var img = card.querySelector('img'), src = '';
    if (img) src = img.getAttribute('src') || img.getAttribute('data-src') || img.currentSrc || '';
    if (!src) {
      var all = card.querySelectorAll('*');
      for (var i = 0; i < all.length && i < 14 && !src; i++) {
        var m = /url\(["']?(.*?)["']?\)/.exec(getComputedStyle(all[i]).backgroundImage || '');
        if (m) src = m[1];
      }
    }
    var name = '', sels = ['[class*=name]', '[class*=title]', '.n', 'h3', 'h4', 'h5', 'strong', 'b'];
    for (var s = 0; s < sels.length && !name; s++) {
      var el = card.querySelector(sels[s]), t = txt(el);
      if (el && t && !PRICE_RE.test(t) && !el.closest('button')) name = t;
    }
    var leaves = [].slice.call(card.querySelectorAll('*')).filter(function (n) { return !n.children.length; });
    if (!name) { var f = leaves.filter(function (n) { var t = txt(n); return t && !PRICE_RE.test(t) && !n.closest('button'); })[0]; name = txt(f); }
    var price = '';
    var pe = leaves.filter(function (n) { var t = txt(n); return t.length <= 24 && PRICE_RE.test(t); })[0];
    if (pe) price = txt(pe);
    else if (card.getAttribute('data-price') && !isNaN(+card.getAttribute('data-price'))) price = money(+card.getAttribute('data-price'));
    else { var pm = PRICE_RE.exec(txt(card)); if (pm) price = pm[0].trim(); }
    var bs = [].slice.call(card.querySelectorAll('button,[role=button],.add,[onclick]'));
    var addEl = bs.filter(function (b) { return /^\s*[+＋]|thêm|chọn|đặt|add/i.test(txt(b) + ' ' + (b.getAttribute('aria-label') || '')); })[0] || bs[bs.length - 1] || card;
    var out = /(^|[\s_-])(out|soldout|sold-out|unavailable|het)([\s_-]|$)/i.test(card.className || '') || card.hasAttribute('disabled') ||
      card.getAttribute('aria-disabled') === 'true' || /hết hàng|hết món|tạm hết/i.test(txt(card));
    return { el: card, addEl: addEl, name: name || 'Món', price: price, src: src, out: out, ic: cat.ic };
  }
  function collect(cat) {
    var cards = [].slice.call(cat.sec.querySelectorAll('.pc'));
    if (!cards.length) cards = [].slice.call(cat.sec.querySelectorAll('.grid-p > *'));
    return cards.map(function (c) { return readCard(c, cat); });
  }

  function layout() {                                                  // 4–6 ô / trang, tuỳ khung đang cao/rộng bao nhiêu
    var w = pages.clientWidth, h = pages.clientHeight;
    if (!w || !h) return;
    perPage = h < 300 ? 4 : 6;
    var wide = w / h > 1.35;
    cols = perPage === 4 ? 2 : (wide ? 3 : 2);
    rows = perPage / cols;
  }
  function build(force) {
    layout();
    var cat = curCat(), items = collect(cat); cache[cat.id] = items;
    var sig = [cat.id, perPage, cols, items.map(function (i) { return i.name + '|' + i.price + '|' + i.src + '|' + (i.out ? 1 : 0); }).join('~')].join('#');
    if (!force && sig === built) return;
    built = sig;
    var keep = pageIdx, html = '';
    if (!items.length) {
      html = '<div class="mf-none"><span aria-hidden="true">' + cat.ic + '</span>Mục này chưa có món.</div>';
    } else {
      for (var p = 0; p < items.length; p += perPage) {
        html += '<div class="mf-pg" style="--c:' + cols + ';--r:' + rows + '">' + items.slice(p, p + perPage).map(function (it, k) {
          var i = p + k;
          return '<article class="mf-tile' + (it.out ? ' out' : '') + '" data-i="' + i + '" data-n="' + esc(it.name) + '">' +
            '<div class="mf-ph"><span aria-hidden="true">' + cat.ic + '</span>' +
              (it.src ? '<img src="' + esc(it.src) + '" alt="" loading="lazy" decoding="async" onerror="this.style.display=\'none\'">' : '') + '</div>' +
            '<div class="mf-tx"><b>' + esc(it.name) + '</b><em>' + esc(it.price) + '</em></div>' +
            '<span class="mf-qty" aria-hidden="true"></span>' +
            '<button type="button" class="mf-add" aria-label="Thêm ' + esc(it.name) + '">＋</button></article>';
        }).join('') + '</div>';
      }
    }
    pages.innerHTML = html;
    var n = Math.max(1, Math.ceil(items.length / perPage));
    pageIdx = Math.min(keep, n - 1);
    pages.scrollLeft = pageIdx * pages.clientWidth;
    dots.innerHTML = n > 1 ? Array.apply(null, Array(n)).map(function (_, i) {
      return '<button type="button" data-p="' + i + '" aria-label="Trang ' + (i + 1) + '"></button>';
    }).join('') : '';
    area.classList.toggle('multi', n > 1);
    updDots(); badges();
  }
  function updDots() {
    var n = dots.children.length;
    [].forEach.call(dots.children, function (b, i) { b.classList.toggle('on', i === pageIdx); });
    area.classList.toggle('first', pageIdx <= 0);
    area.classList.toggle('last', pageIdx >= n - 1);
  }
  pages.addEventListener('scroll', function () {
    var w = pages.clientWidth || 1, i = Math.round(pages.scrollLeft / w);
    if (i !== pageIdx) { pageIdx = i; updDots(); }
  }, { passive: true });
  dots.addEventListener('click', function (e) {
    var b = e.target.closest('[data-p]'); if (b) pages.scrollTo({ left: +b.dataset.p * pages.clientWidth, behavior: 'smooth' });
  });
  $('#mf-prev', sheet).addEventListener('click', function () { pages.scrollBy({ left: -pages.clientWidth, behavior: 'smooth' }); });
  $('#mf-next', sheet).addEventListener('click', function () { pages.scrollBy({ left: pages.clientWidth, behavior: 'smooth' }); });

  function renderRail() {
    rail.innerHTML = CATS.map(function (c) {
      return '<button type="button" class="mf-cat' + (c.id === catId ? ' on' : '') + '" data-cat="' + c.id + '" aria-pressed="' + (c.id === catId) + '" aria-label="' + esc(c.label) + '"><span aria-hidden="true">' + c.ic + '</span>' + esc(c.label) + '</button>';
    }).join('');
  }
  function setCat(id) {
    if (ids.indexOf(id) < 0) return;
    catId = id; pageIdx = 0; pages.scrollLeft = 0; renderRail(); build(true);
  }
  rail.addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat]'); if (b) setCat(b.dataset.cat);
  });

  /* bấm ô món (hoặc nút ＋) = bấm nút thêm của thẻ gốc */
  pages.addEventListener('click', function (e) {
    var t = e.target.closest('.mf-tile'); if (!t) return;
    var cat = curCat(), old = (cache[cat.id] || [])[+t.dataset.i];
    var fresh = collect(cat);
    var it = fresh.filter(function (x) { return old && x.name === old.name && x.price === old.price; })[0] || fresh[+t.dataset.i];
    if (!it) return;
    if (it.out) { toast('Món này tạm hết rồi ạ.', 'info'); return; }
    t.classList.remove('bump'); void t.offsetWidth; t.classList.add('bump');
    try { it.addEl.click(); } catch (x) {}
  });
  function cartQty(name) {
    var q = 0;
    cartList().forEach(function (i) {
      var n = String(i.name || '');
      if (n === name || n.indexOf(name + ' ') === 0 || n.indexOf(name + ' (') === 0) q += i.quantity;
    });
    return q;
  }
  function badges() {
    [].forEach.call(pages.querySelectorAll('.mf-tile'), function (t) {
      var q = cartQty(t.dataset.n), b = t.querySelector('.mf-qty');
      b.textContent = q || ''; t.classList.toggle('has', !!q);
    });
  }
  var bt = 0;
  function schedule() { clearTimeout(bt); bt = setTimeout(function () { build(); }, 140); }
  CATS.forEach(function (c) {                                          // index.html dựng lại menu (tải dữ liệu, hết món…) → vẽ lại lưới
    try { new MutationObserver(function () { if (c.id === catId) schedule(); }).observe(c.sec, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'src', 'style'] }); } catch (e) {}
  });

  /* ===================== CHỌN BÀN ===================== */
  function curTable() { try { return String(state.currentTable || ''); } catch (e) { return ''; } }
  function floorOf(t) {
    try { for (var i = 0; i < FLOORS.length; i++) if (String(t).indexOf(FLOORS[i].name + ' - ') === 0) return i; } catch (e) {}
    return -1;
  }
  function niceTable(cur) { return cur === 'Mang Về' ? '🥡 Mang về' : String(cur).replace(' - ', ' · '); }
  function tableBig(cur) {                                             // "Tầng 1 - Bàn 05" → "Bàn 05"
    if (cur === 'Mang Về') return 'Mang về';
    var rest = String(cur).split(' - ').slice(1).join(' - ') || String(cur), m = /(\d+)/.exec(rest);
    return /bàn/i.test(rest) ? rest : (m ? 'Bàn ' + ('0' + m[1]).slice(-2) : rest);
  }

  function stat(fi, n) { try { return String(tqStat(fi, n) || ''); } catch (e) { return ''; } }
  function pickedIdx(lb) { for (var i = 0; i < pty.sel.length; i++) if (pty.sel[i].lb === lb) return i; return -1; }
  function myParty() { try { return JSON.parse(LSget('mf_party') || 'null'); } catch (e) { return null; } }
  function LSget(k) { try { return window.LS ? LS.get(k) : localStorage.getItem(k); } catch (e) { return null; } }
  function LSset(k, v) { try { if (window.LS) LS.set(k, v); else localStorage.setItem(k, v); } catch (e) {} }
  function inMyParty(lb) { var p = myParty(); return !!(p && p.group && p.group.indexOf(lb) >= 0); }
  function roomNote(fi, n) { try { return window.TQ && TQ.note ? TQ.note(fi, n - 1) : null; } catch (e) { return null; } }

  function syncSeat() {
    var F; try { F = FLOORS; } catch (e) { return; }
    if (!F || !F.length) return;
    var cur = curTable(), moved = false;
    if (cur !== lastCur) { var f0 = floorOf(cur); if (f0 >= 0 && !(way === 'party' && pty.sel.length)) seatFi = f0; lastCur = cur; moved = true; }
    if (seatFi < 0 || seatFi >= F.length) seatFi = 0;
    updSeat(); var mk = updMine();
    var f = F[seatFi], cells = [], party = way === 'party';
    var sig = [mk, cur, seatFi, seatOK ? 1 : 0, way, pty.people, pty.sel.map(function (x) { return x.lb; }).join(',')];
    for (var n = 1; n <= f.n; n++) {
      var lb = '';
      try { lb = tableLabel(seatFi, n); } catch (e) {}
      var s = stat(seatFi, n);
      cells.push({ n: n, lb: lb, s: s }); sig.push(s);
    }
    sig = sig.join('|');
    if (sig === seatSig) return; seatSig = sig;

    var isTake = cur === 'Mang Về';
    seatFl.innerHTML = F.map(function (x, i) {
      var k = 0; pty.sel.forEach(function (q) { if (q.fi === i) k++; });
      return '<button type="button" class="mf-fl' + (i === seatFi ? ' on' : '') + '" data-fi="' + i + '" aria-pressed="' + (i === seatFi) + '">' + esc(x.short || x.name) + (party && k ? ' <b class="pt-k">' + k + '</b>' : '') + '</button>';
    }).join('');
    var keep = seatTb.scrollTop;
    seatTb.innerHTML = cells.map(function (c) {
      var rs = c.s === 'resv', bz = c.s === 'busy', num = ('0' + c.n).slice(-2);
      var on = party ? pickedIdx(c.lb) >= 0 : (seatOK && c.lb === cur);
      var cap = rs ? 'Đã đặt' : party && bz ? 'Có khách' : party && on ? '✓ Đã chọn' : 'Bàn';
      var lock = rs || (party && bz);
      return '<button type="button" class="mf-tb' + (on ? ' on' : '') + (rs ? ' resv' : '') + (bz ? ' busy' : '') + '" data-n="' + c.n + '" aria-pressed="' + on + '"' + (lock ? ' aria-disabled="true"' : '') +
        ' aria-label="Bàn ' + num + (rs ? ' đã đặt trước' : bz ? ' có khách' : '') + (on && party ? ', đã chọn' : '') + '"><small>' + cap + '</small><b>' + num + '</b></button>';
    }).join('');
    seatTb.scrollTop = keep;
    if (moved && !party) { var onb = seatTb.querySelector('.on'); if (onb) seatTb.scrollTop = Math.max(0, onb.offsetTop - seatTb.clientHeight / 2 + onb.offsetHeight / 2); }
    seatTake.classList.toggle('on', isTake); seatTake.setAttribute('aria-pressed', isTake ? 'true' : 'false');
    updParty();
  }
  /* ---- thẻ "Tiệc của bạn": trạng thái + nút HỦY (hủy phải được nhân viên xác nhận) ---- */
  function updMine() {
    var pi = myParty(), live = null;
    if (pi && pi.at && window.TQ && TQ.group) live = TQ.group(pi.at);
    if (pi && pi.at && !live && window.TQ && TQ.group) {                // nhân viên đã trả bàn
      LSset('mf_party', 'null');
      if (mineSt) toast(mineSt === 'cancelreq' ? '✅ Nhân viên đã xác nhận hủy, các bàn tiệc đã được trả.' : 'Nhân viên đã hủy đặt bàn tiệc của bạn.', mineSt === 'cancelreq' ? 'success' : 'error');
      mineSt = ''; pi = null;
    }
    if (!live) { mineEl.hidden = true; mineEl.innerHTML = ''; return '-'; }
    if (mineSt && mineSt !== live.st) toast(live.st === 'confirmed' ? (mineSt === 'cancelreq' ? 'Nhân viên giữ bàn, yêu cầu hủy chưa được chấp nhận.' : '✅ Nhân viên đã xác nhận đặt bàn tiệc của bạn.') : 'Trạng thái đặt bàn đã thay đổi.', 'info');
    mineSt = live.st;
    var cr = live.st === 'cancelreq', ok = live.st === 'confirmed';
    mineEl.hidden = false;
    mineEl.className = 'pt-mine ' + (cr ? 'cr' : ok ? 'ok' : 'wt');
    mineEl.innerHTML = '<b>🎉 Tiệc của bạn · ' + live.labels.length + ' bàn</b><span>' + esc(live.labels.join(', ')) + '</span>' +
      '<span>📌 ' + esc(live.note || '') + (live.time ? ' · ⏰ ' + esc(live.time) : '') + '</span>' +
      '<em>' + (cr ? '⏳ Đã báo nhân viên xin hủy — chờ nhân viên xác nhận' : ok ? '✅ Nhân viên đã xác nhận giữ bàn' : '⏳ Đã báo nhân viên — chờ xác nhận đặt bàn') + '</em>' +
      '<button type="button" data-mine="cancel"' + (cr ? ' disabled' : '') + '>' + (cr ? '⏳ Đang chờ nhân viên xác nhận hủy' : '✕ Hủy đặt bàn tiệc') + '</button>';
    return live.st + live.labels.length;
  }
  mineEl.addEventListener('click', function (e) {
    if (!e.target.closest('[data-mine="cancel"]')) return;
    var pi = myParty(); if (!pi || !pi.at) return;
    if (!confirm('Hủy đặt các bàn tiệc này?\nYêu cầu sẽ gửi tới nhân viên; bàn chỉ được trả sau khi nhân viên xác nhận.')) return;
    try { TQ.setSt(pi.at, 'cancelreq'); } catch (x) { toast('Chưa gửi được yêu cầu, vui lòng gọi nhân viên.', 'error'); return; }
    toast('🔔 Đã báo nhân viên xin hủy bàn tiệc, vui lòng chờ xác nhận.', 'success');
    seatSig = ''; syncSeat();
  });
  ptClear.addEventListener('click', function () { pty.sel = []; ptTxt.value = ''; ptTxt.classList.remove('bad'); seatSig = ''; syncSeat(); toast('Đã bỏ chọn tất cả các bàn.', 'info'); });
  function tableChip(cur) {                                            // "Bàn 01" hoặc "Bàn 01 +2" khi đã gộp bàn tiệc
    var b = tableBig(cur), p = myParty();
    return p && p.group && p.group.length > 1 && p.group.indexOf(cur) >= 0 ? b + ' +' + (p.group.length - 1) : b;
  }
  function updSeat() {
    var cur = curTable(), t = niceTable(cur), p = myParty(), grp = p && p.group && p.group.length > 1 && p.group.indexOf(cur) >= 0;
    $('#mf-tnum', sheet).textContent = seatOK ? tableChip(cur) : 'Chọn bàn';
    $('#mf-floor', sheet).textContent = seatOK ? (cur === 'Mang Về' ? 'Tại quầy' : grp ? 'Tiệc ' + p.group.length + ' bàn' : String(cur).split(' - ')[0]) + ' · Đổi' : 'Bấm để chọn';
    sb.classList.toggle('unset', !seatOK);
    $('#mf-seat-now', sheet).textContent = way === 'party' ? 'Chọn các bàn muốn gộp cho tiệc' : seatOK ? 'Đang chọn: ' + t : 'Chạm số bàn bạn đang ngồi';
    $('#mf-seat-back', sheet).textContent = '‹ Menu';
    var take = cur === 'Mang Về', dine = seatOK && !take, wd = $('#mf-w-dine', sheet), wt = $('#mf-w-take', sheet);
    wd.textContent = dine ? '🪑 ' + tableChip(cur) + ' · Đổi' : '🪑 Chọn bàn';
    wd.classList.toggle('on', dine); wd.setAttribute('aria-checked', dine ? 'true' : 'false');
    wt.classList.toggle('on', seatOK && take); wt.setAttribute('aria-checked', seatOK && take ? 'true' : 'false');
  }
  function afterSeat() {
    setTimeout(function () {
      if (view !== 'seat') return;
      showView('');
      if (seatReturn === 'pay') { seatReturn = ''; openSheet(); }
    }, 260);
  }
  function confirmSeat() { seatOK = true; seatSig = ''; syncSeat(); }
  function selectTable(lb) {                                           // bàn tiệc của chính khách thì được chọn lại dù đang "Đã đặt"
    if (inMyParty(lb)) { try { state.currentTable = lb; renderTables(); renderCartUI(); } catch (e) {} return; }
    try { changeTable(lb); } catch (x) {}
  }

  /* ---- 3 cách chọn: Quét QR · Chọn bàn · Gộp bàn tiệc ---- */
  function setWay(w) {
    way = w; hidePanel();
    [].forEach.call(waysEl.querySelectorAll('[data-way]'), function (b) {
      if (b.dataset.way === 'scan') return;
      var on = b.dataset.way === w; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var party = w === 'party';
    $('#mf-v-seat', sheet).classList.toggle('party', party);
    ptTop.hidden = !party; ptFoot.hidden = !party; vFoot.hidden = party;
    seatSig = ''; syncSeat();
  }
  waysEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-way]'); if (!b) return;
    if (b.dataset.way === 'scan') { try { QRTable.open('cam'); } catch (x) { toast('Chưa tải được bộ quét QR, thử lại sau nhé.', 'error'); } return; }
    setWay(b.dataset.way);
  });

  /* ---- bảng "Mã bàn": chạm một bàn → hiện đúng mã QR của bàn đó (to, dễ nhìn) ---- */
  function showPanel(fi, n, rsv) {
    var lb = ''; try { lb = tableLabel(fi, n); } catch (e) {}
    var num = ('0' + n).slice(-2), q = $('#mf-sp-q', sheet), go = $('#mf-sp-go', sheet), note = rsv ? roomNote(fi, n) : null;
    $('#mf-sp-f', sheet).textContent = FLOORS[fi].name;
    $('#mf-sp-n', sheet).textContent = 'Bàn ' + num;
    spEl.classList.toggle('rsv', !!rsv);
    if (rsv) {
      q.textContent = '🔒';
      var meta = note ? [(note.group || []).length > 1 ? 'Gộp ' + note.group.length + ' bàn' : '', note.people ? note.people + ' người' : '', note.time ? 'lúc ' + note.time : ''].filter(Boolean).join(' · ') : '';
      $('#mf-sp-h', sheet).innerHTML = '<b>Bàn này đã được đặt trước</b>' + (note && note.note ? '<br>📌 ' + esc(note.note) : '') + (meta ? '<br><small>' + esc(meta) + '</small>' : '') + '<br><small>Vui lòng chọn bàn khác.</small>';
      go.hidden = true;
    } else {
      go.hidden = false; go.textContent = seatReturn === 'pay' ? 'Tiếp tục thanh toán ›' : 'Tiếp tục gọi món ›';
      $('#mf-sp-h', sheet).innerHTML = 'Đã chọn <b>' + esc(FLOORS[fi].name) + ' · Bàn ' + num + '</b><br><small>Quét mã này để mở menu đúng bàn.</small>';
      try { QRTable.draw(q, fi + 1, n, 220); } catch (e) { q.textContent = 'QR'; }
    }
    spOpen = true; spEl.hidden = false;
    setTimeout(function () { try { spC.focus({ preventScroll: true }); } catch (e) {} }, 40);
  }
  function hidePanel() { if (!spOpen) return; spOpen = false; spEl.hidden = true; }
  spEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-sp]'); if (!b) return;
    if (b.dataset.sp === 'x') hidePanel();
    else if (b.dataset.sp === 'go') { hidePanel(); afterSeat(); }
  });

  seatFl.addEventListener('click', function (e) {
    var fl = e.target.closest('.mf-fl'); if (!fl) return;
    seatFi = +fl.dataset.fi; seatSig = ''; syncSeat();
  });
  seatTb.addEventListener('click', function (e) {
    var tb = e.target.closest('.mf-tb'); if (!tb) return;
    var n = +tb.dataset.n, lb = ''; try { lb = tableLabel(seatFi, n); } catch (x) {}
    var rs = tb.classList.contains('resv'), bz = tb.classList.contains('busy');
    if (way === 'party') {                                              // gộp bàn: chạm để chọn / bỏ chọn nhiều bàn
      if (rs) { var rn = roomNote(seatFi, n); toast('Bàn ' + ('0' + n).slice(-2) + ' đã đặt trước' + (rn && rn.note ? ': ' + rn.note : '') + '. Hãy chọn bàn khác.', 'error'); return; }
      if (bz) { toast('Bàn này đang có khách, hãy chọn bàn trống để gộp.', 'error'); return; }
      var k = pickedIdx(lb);
      if (k >= 0) pty.sel.splice(k, 1); else pty.sel.push({ fi: seatFi, n: n, lb: lb });
      seatSig = ''; syncSeat(); return;
    }
    if (rs && !inMyParty(lb)) { showPanel(seatFi, n, true); return; }   // bàn đã đặt: hiện ghi chú, không chọn
    selectTable(lb);
    if (curTable() !== lb) return;                                      // bàn không hợp lệ
    confirmSeat();
    showPanel(seatFi, n, false);                                        // hiện ngay Mã Bàn đó
  });
  seatTake.addEventListener('click', function () {
    try { changeTable('Mang Về'); } catch (x) {}
    confirmSeat();
    if (curTable() === 'Mang Về') afterSeat();
  });

  /* ---- gộp bàn tiệc ---- */
  function needTables() { return Math.max(1, Math.ceil(pty.people / SEATS)); }
  function updParty() {
    if (way !== 'party') return;
    var k = pty.sel.length, cap = k * SEATS, need = needTables();
    $('#mf-pt-n', sheet).textContent = pty.people;
    $('#mf-pt-hint', sheet).textContent = 'Khoảng ' + SEATS + ' người / bàn → nên gộp ' + need + ' bàn' + (need > 1 ? ' (VD: Bàn 01 - 0' + Math.min(need, 9) + ')' : '') + '.';
    $('#mf-pt-auto', sheet).textContent = '✨ Gợi ý ' + need + ' bàn liền kề · ' + FLOORS[seatFi].short;
    var names = pty.sel.map(function (x) { return FLOORS[x.fi].short.replace('Tầng ', 'T') + '·' + ('0' + x.n).slice(-2); });
    $('#mf-pt-sum', sheet).innerHTML = !k ? 'Chạm các bàn trống để gộp.'
      : '<b>' + k + ' bàn</b> · ' + esc(names.join(', ')) + '<br><span class="' + (cap >= pty.people ? 'ok' : 'low') + '">Chỗ ngồi ~' + cap + ' / ' + pty.people + ' người' + (cap >= pty.people ? ' ✓' : ' · thiếu ' + Math.ceil((pty.people - cap) / SEATS) + ' bàn') + '</span>';
    ptClear.hidden = k < 1;
    ptNote.hidden = k < 2;                                              // chọn trên 1 bàn → hiện ghi chú "đã đặt trước"
    ptOk.disabled = k < 2;
    ptOk.textContent = k < 2 ? (k ? 'Chọn thêm bàn để gộp' : 'Chọn các bàn cần gộp') : '🎉 Xác nhận đặt trước ' + k + ' bàn';
  }
  $('#mf-pt-top', sheet).addEventListener('click', function (e) {
    var b = e.target.closest('[data-pp]');
    if (b) { pty.people = Math.max(2, Math.min(80, pty.people + (+b.dataset.pp))); seatSig = ''; syncSeat(); return; }
    if (e.target.closest('#mf-pt-auto')) autoPick();
  });
  function autoPick() {                                                 // tìm dãy bàn trống liền nhau trên tầng đang xem
    var need = needTables(), f = FLOORS[seatFi], run = [];
    for (var n = 1; n <= f.n && run.length < need; n++) {
      var s = stat(seatFi, n);
      if (s === 'free') run.push(n); else run = [];
    }
    if (run.length < need) { toast('Tầng này không đủ ' + need + ' bàn trống liền nhau, thử tầng khác hoặc chọn tay nhé.', 'error'); return; }
    pty.sel = run.map(function (n) { return { fi: seatFi, n: n, lb: tableLabel(seatFi, n) }; });
    seatSig = ''; syncSeat();
  }
  ptTxt.addEventListener('input', function () { ptTxt.classList.remove('bad'); });
  ptOk.addEventListener('click', function () {
    var sel = pty.sel.slice();
    if (sel.length < 2) { toast('Chọn ít nhất 2 bàn để gộp nhé.', 'info'); return; }
    var note = (ptTxt.value || '').trim();
    if (!note) { ptTxt.classList.add('bad'); try { ptTxt.focus(); } catch (x) {} toast('Hãy ghi chú rõ (VD: tiệc sinh nhật) để quán biết các bàn này đã đặt trước.', 'error'); return; }
    if (!(window.TQ && TQ.reserve)) { toast('Chưa đặt trước được lúc này, vui lòng gọi nhân viên.', 'error'); return; }
    var taken = sel.filter(function (x) { return stat(x.fi, x.n) !== 'free'; });
    if (taken.length) {
      pty.sel = sel.filter(function (x) { return taken.indexOf(x) < 0; }); seatSig = ''; syncSeat();
      toast('Có bàn vừa được người khác đặt, hãy chọn bàn khác thay thế.', 'error'); return;
    }
    try { changeTable(sel[0].lb); } catch (x) {}                        // bàn đầu = bàn gắn vào đơn (chọn TRƯỚC khi đánh dấu đã đặt)
    if (curTable() !== sel[0].lb) return;
    var info = { note: note, time: ptTime.value || '', people: pty.people, group: sel.map(function (x) { return x.lb; }), at: Date.now() };
    sel.forEach(function (x) { TQ.reserve(x.fi, x.n - 1, info); });
    LSset('mf_party', JSON.stringify(info));
    pty.sel = []; ptTxt.value = ''; ptTime.value = '';
    confirmSeat(); setWay('pick');
    mineSt = 'pending'; seatSig = ''; syncSeat();
    toast('🎉 Đã gửi nhân viên: đặt trước ' + info.group.length + ' bàn. Chờ nhân viên xác nhận nhé!', 'success');
    try { MenuFlow.beepStaff && MenuFlow.beepStaff(); } catch (x) {}
  });
  window.addEventListener('storage', function (e) { if (e.key === 'tq_' || e.key === 'tq__party') { seatSig = ''; try { syncSeat(); } catch (x) {} } });

  ['changeTable', 'renderTables'].forEach(function (n) {              // đổi bàn bằng đường khác (QR…) → tự cập nhật
    var f = window[n];
    if (typeof f === 'function' && !f.__mf) {
      var w = function () { var r = f.apply(this, arguments); try { syncSeat(); } catch (e) {} return r; };
      w.__mf = 1; window[n] = w;
    }
  });

  /* ===================== GIỎ + THANH TOÁN NHANH ===================== */
  function cartList() { try { return state.cart || []; } catch (e) { return []; } }
  function cartTotals() {
    var n = 0, sum = 0;
    cartList().forEach(function (i) { n += i.quantity; sum += i.price * i.quantity; });
    return { n: n, sum: sum };
  }
  function updCart() {
    var c = cartTotals(), dt = $('#mf-dt', sheet);
    $('#mf-cart-n', sheet).textContent = '🛒 ' + c.n + ' món';
    $('#mf-cart-sum', sheet).textContent = c.n ? money(c.sum) : 'Chưa chọn món';
    dt.classList.toggle('empty', !c.n);
    $('#mf-pay', sheet).setAttribute('aria-disabled', c.n ? 'false' : 'true');
    badges();
    if (sheetOpen) renderPay();
  }
  function renderPay() {
    var cart = cartList(), c = cartTotals();
    paySend.textContent = 'Xác nhận · ' + money(c.sum);
    if (!cart.length) {
      payItems.innerHTML = '<div class="mf-empty"><span class="e">🛒</span><p>Giỏ hàng đang trống</p><button type="button" data-x="sh">Chọn món</button></div>';
      paySend.disabled = true; return;
    }
    paySend.disabled = sending;
    payItems.innerHTML = cart.map(function (i, ix) {
      return '<div class="mf-it"><div class="t"><b>' + esc(i.name) + '</b>' + (i.optionsText ? '<small>' + esc(i.optionsText) + '</small>' : '') +
        '<span class="p">' + money(i.price * i.quantity) + '</span></div>' +
        '<div class="mf-q"><button type="button" data-q="-1" data-ix="' + ix + '" aria-label="Giảm">−</button><span>' + i.quantity +
        '</span><button type="button" data-q="1" data-ix="' + ix + '" aria-label="Tăng">＋</button></div></div>';
    }).join('');
  }
  payItems.addEventListener('click', function (e) {
    var b = e.target.closest('[data-q]'); if (!b) return;
    try { updateCartQty(+b.dataset.ix, +b.dataset.q); } catch (x) {}
    updCart();
  });
  $('#mf-pm', sheet).addEventListener('click', function (e) {
    var b = e.target.closest('[data-pm]'); if (!b) return;
    payMethod = b.dataset.pm;
    [].forEach.call(this.querySelectorAll('button'), function (x) {
      var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  });
  function setRadio(v) {                                               // submitOrder() đọc input[name=payment-method] của index.html
    var r = doc.querySelector('input[name="payment-method"][value="' + v + '"]');
    if (!r) { r = doc.createElement('input'); r.type = 'radio'; r.name = 'payment-method'; r.value = v; legacy.appendChild(r); }
    r.checked = true;
    try { r.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
  }
  function readCustomer() {                                            // Tên - SĐT bắt buộc
    var nm = payName.value.trim(), ph = payPhone.value.replace(/[\s.\-()]/g, '');
    var okPh = /^(?:\+?84|0)\d{8,10}$/.test(ph);
    payName.classList.toggle('bad', !nm); payPhone.classList.toggle('bad', !okPh);
    if (!nm) { toast('Bạn nhập tên giúp quán nhé 😊', 'error'); try { payName.focus(); } catch (e) {} return null; }
    if (!okPh) { toast('Số điện thoại chưa đúng, bạn kiểm tra lại nhé.', 'error'); try { payPhone.focus(); } catch (e) {} return null; }
    return { n: nm, p: ph };
  }
  [payName, payPhone].forEach(function (el) {
    el.addEventListener('input', function () { el.classList.remove('bad'); });
    el.addEventListener('focus', function () { setTimeout(function () { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) {} }, 320); });
  });
  try { var cu0 = JSON.parse(localStorage.getItem('mf_cust') || 'null'); if (cu0) { payName.value = cu0.n || ''; payPhone.value = cu0.p || ''; } } catch (e) {}
  if (window.visualViewport) {                                         // bàn phím điện thoại không được che ô nhập
    var vv = window.visualViewport;
    var kbf = function () { var kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)); sheet.style.setProperty('--mf-kb', (kb > 80 ? kb : 0) + 'px'); };
    vv.addEventListener('resize', kbf); vv.addEventListener('scroll', kbf);
  }

  paySend.addEventListener('click', function () {
    if (sending) return;
    var c = cartTotals();
    if (!c.n) { toast('Giỏ hàng chưa có món nào!', 'error'); return; }
    if (!seatOK && curTable() !== 'Mang Về') { seatReturn = 'pay'; toast('Bạn chọn bàn trước khi gửi đơn nhé 😊', 'error'); openSeat(); return; }
    var cu = readCustomer(); if (!cu) return;
    try { localStorage.setItem('mf_cust', JSON.stringify(cu)); } catch (e) {}
    var nmEl = doc.getElementById('customer-name-input'), phEl = doc.getElementById('customer-phone-input');
    if (nmEl) nmEl.value = phEl ? cu.n : cu.n + ' - ' + cu.p;           // chưa có ô SĐT riêng → ghi "Tên - SĐT" vào ô tên để quầy thấy
    if (phEl) phEl.value = cu.p;
    setRadio(payMethod);
    var po = activeOrder(), prevId = po ? po.id : '';
    sending = true; paySend.disabled = true; paySend.textContent = 'Đang xác thực…';
    var h = window.MenuFlow && window.MenuFlow.payHandlers && window.MenuFlow.payHandlers[payMethod], pre;
    try { pre = h ? h({ method: payMethod, amount: c.sum, table: curTable(), name: cu.n, phone: cu.p, cart: cartList() }) : true; } catch (e) { pre = Promise.reject(e); }
    Promise.resolve(pre).then(function (ok) {
      if (ok === false) { var er = new Error('auth'); er.auth = 1; throw er; }
      paySend.textContent = 'Đang gửi…';
      return submitOrder();
    }).then(function () {
      if (cartList().length) return;
      closeSheet(true);                                                // đặt xong → màn THANH TOÁN hiện ngay
      var o = activeOrder();
      if (o && o.id !== prevId) { dismissed = ''; trackSig = ''; lastTrackId = o.id; lastStat = o.status; openPop(); }
    }).catch(function (e) {
      toast(e && e.auth ? 'Thanh toán chưa được xác thực, thử lại nhé.' : 'Không gửi được đơn, thử lại nhé.', 'error');
    }).then(function () {
      sending = false; renderPay();
    });
  });

  /* ===================== THEO DÕI ĐƠN (chip 15% + pop-up nhỏ) ===================== */
  var STAT = {
    pending:    { ic: '⏳', t: 'Đơn đang chờ duyệt', s: 'Quầy đã nhận đơn của bạn', pill: 'Chờ duyệt', step: 0 },
    processing: { ic: '☕', t: 'Đang pha chế', s: 'Barista đang làm món cho bạn', pill: 'Đang làm', step: 1 },
    completed:  { ic: '🎉', t: 'Món đã sẵn sàng!', s: 'Chúc bạn thưởng thức vui vẻ', pill: 'Sẵn sàng', step: 2 },
    cancelled:  { ic: '✖', t: 'Đơn đã bị hủy', s: 'Bạn hỏi nhân viên giúp nhé', pill: 'Đã hủy', step: -1 }
  };
  function activeOrder() {
    var a = null; try { a = state.activeUserOrder; } catch (e) {}
    if (!a) return null;
    var o = null; try { o = (state.orders || []).filter(function (x) { return x.id === a.id; })[0]; } catch (e) {}
    return o || a;
  }
  function since(o) {                                                  // thời điểm đơn vào trạng thái hiện tại
    var ts = o.statusAt || o.updatedAt, t = ts ? new Date(ts).getTime() : NaN;
    if (!isNaN(t)) return t;
    var k = o.id + '|' + o.status;
    if (!seen[k]) seen[k] = Date.now();
    return seen[k];
  }
  function etaInfo(o) {                                                // {pct, txt} cho thanh tiến trình
    var S = STAT[o.status] || STAT.pending;
    if (o.status === 'completed') return { pct: 100, txt: S.pill + '!' };
    if (o.status === 'cancelled') return { pct: 100, txt: S.pill };
    var total = +o.etaMinutes || ETA[o.status] || 5, el = (Date.now() - since(o)) / 60000, frac = Math.min(.95, Math.max(0, el / total));
    if (o.status === 'processing') {
      var left = Math.ceil(total - el);
      return { pct: Math.round(33 + 62 * frac), txt: S.pill + ' · ' + (left >= 1 ? left + ' phút nữa' : 'sắp xong') };
    }
    return { pct: Math.round(33 * frac) + 4, txt: S.pill };
  }
  function pulse() {
    trk.classList.remove('pulse'); void trk.offsetWidth; trk.classList.add('pulse');
    setTimeout(function () { trk.classList.remove('pulse'); }, 3200);
  }
  function payBlock(o, c) {                                            // khối THANH TOÁN (hiện đầu tiên sau khi đặt)
    var h = '<div class="mf-paynow"><h3 class="mf-pn">💳 Thanh toán <b>' + money(o.subtotal) + '</b></h3>';
    if (o.paymentMethod === 'vietqr') {
      var memo = String(o.table).replace(/\s+/g, '') + ' ' + o.id;
      var url = 'https://img.vietqr.io/image/' + c.bankId + '-' + c.accountNo + '-compact2.png?amount=' + o.subtotal + '&addInfo=' + encodeURIComponent(memo) + '&accountName=' + encodeURIComponent(c.accountName);
      h += '<div class="mf-qrbox"><img src="' + esc(url) + '" alt="Mã VietQR thanh toán" onerror="this.style.display=\'none\'">' +
        'STK <strong>' + esc(c.accountNo) + '</strong> (' + esc(c.bankId) + ') · ' + esc(c.accountName) + '<br>Nội dung CK: <strong>' + esc(memo) + '</strong></div>';
    } else if (o.paymentMethod === 'momo' || o.paymentMethod === 'card') {
      h += '<div class="mf-qrbox">' + (o.paymentMethod === 'momo' ? '💗 MoMo' : '💳 Thẻ') + ' · <strong>' + money(o.subtotal) + '</strong><br>Nhân viên sẽ xác nhận khi nhận được thanh toán.</div>';
    } else h += '<div class="mf-qrbox ok">💵 Đưa tiền mặt tại quầy: <strong>' + money(o.subtotal) + '</strong></div>';
    return h + '</div>';
  }
  function renderTrack(o) {
    var S = STAT[o.status] || STAT.pending, E = etaInfo(o), c = state.config || {}, html = '';
    if (o.status !== 'cancelled') html += o.paid === true ? '<div class="mf-qrbox ok">✅ Đã thanh toán</div>' : payBlock(o, c);
    html += '<div class="mf-st"><div class="mf-ti ' + esc(o.status) + '" aria-hidden="true">' + S.ic + '</div>' +
      '<div><h3 class="mf-tt">' + esc(S.t) + '</h3><p class="mf-ts">' + esc(o.status === 'processing' ? E.txt : S.s) + '</p></div></div>';
    if (S.step >= 0) {
      html += '<div class="mf-steps">' + ['Chờ duyệt', 'Đang làm', 'Sẵn sàng'].map(function (n, i) {
        var cl = i < S.step || S.step === 2 ? 'done' : i === S.step ? 'now' : '';
        return '<div class="mf-stp ' + cl + '"><i>' + (cl === 'done' ? '✓' : i + 1) + '</i>' + n + '</div>';
      }).join('') + '</div>';
    }
    html += '<div class="mf-meta"><span>#' + esc(o.id) + '</span><span>📍 ' + esc(niceTable(o.table)) + '</span><span>' + money(o.subtotal) + '</span></div>';
    trackBox.innerHTML = html;
  }
  function syncTrack() {
    var o = activeOrder(), key = o ? o.id + o.status : '';
    var ot = $('#mf-ot', sheet), of = $('#mf-of', sheet), hadPulse = trk.classList.contains('pulse');
    if (!o || dismissed === key) {
      trk.className = 'mf-ord none'; ot.textContent = 'Chưa có đơn'; of.style.width = '0%';
      if (popOpen && !o) closePop();
      lastTrackId = o ? o.id : lastTrackId; lastStat = o ? o.status : lastStat;
      return;
    }
    var S = STAT[o.status] || STAT.pending, E = etaInfo(o);
    trk.className = 'mf-ord ' + (o.status || 'pending') + (hadPulse ? ' pulse' : '');
    ot.textContent = S.ic + ' ' + E.txt; of.style.width = E.pct + '%';
    if (lastTrackId === o.id && lastStat && lastStat !== o.status && !popOpen) pulse();
    lastTrackId = o.id; lastStat = o.status;
    var sig = [o.id, o.status, o.paid, o.paymentMethod, o.subtotal, o.table, E.txt].join('|');
    if (sig !== trackSig) { trackSig = sig; if (popOpen) renderTrack(o); }
  }
  function onStatusShow() {                                           // thay cho popup "Trạng thái đơn" cũ
    var o = activeOrder(); if (!o) return;
    var isNew = o.id !== lastTrackId;
    if (isNew) { lastTrackId = o.id; lastStat = o.status; dismissed = ''; trackSig = ''; }
    syncTrack();
    if (isNew) openPop();
    else if (popOpen) renderTrack(o);
    else pulse();
  }
  $('#mf-tdone', sheet).addEventListener('click', function () {
    var o = activeOrder();
    if (o && (o.status === 'completed' || o.status === 'cancelled')) dismissed = o.id + o.status;
    closePop(); syncTrack();
  });
  $('#mf-more', sheet).addEventListener('click', function () { closePop(); setCat(CATS[0].id); });

  /* ===================== GẮN VÀO CÁC HÀM CÓ SẴN ===================== */
  function replaceFn(name, fn) {
    var cur = window[name];
    if (cur && cur.__mf) return;
    fn.__mf = 1; window[name] = fn;
  }
  function wrapFn(name, after) {
    var f = window[name];
    if (typeof f !== 'function' || f.__mf) return;
    var w = function () { var r = f.apply(this, arguments); try { after(); } catch (e) {} return r; };
    w.__mf = 1; window[name] = w;
  }
  function hook() {
    wrapFn('renderCartUI', updCart);
    replaceFn('openCartDrawer', function () { openPay(true); });
    replaceFn('showOrderStatusModal', function () { onStatusShow(); });
    try {
      if (window.CartFlow && !window.CartFlow.__mf) {                  // cart-flow.js (nếu còn) → dùng khung trong Menu
        window.CartFlow.open = function (w) { if (w === 'track') openPop(); else openPay(true); };
        window.CartFlow.__mf = 1;
      }
    } catch (e) {}
  }
  hook();
  window.addEventListener('load', function () { hook(); setTimeout(hook, 400); schedule(); });
  setInterval(function () {
    try { watchCm(); } catch (e) {}
    if (st === 'closed') return;
    try { syncSeat(); syncTrack(); build(); } catch (e) {}
  }, 1500);

  /* (đã xoá bộ chặn click onclick="go(...)": nó chặn luôn nút ✕ của popup chọn món → không đóng được.
      Các nút cũ gọi go() → đã được thay bằng goTo() bên dưới.) */

  if (typeof window.sigPick === 'function') {
    var sp = window.sigPick;
    window.sigPick = function () {
      var a = arguments, self = this;
      if (st !== 'open' || view || sheetOpen || popOpen) { closeSheet(true); closePop(); showView(''); openMenu({ keep: true, noSeat: true }); setTimeout(function () { sp.apply(self, a); }, 380); }
      else sp.apply(self, a);
    };
  }
  function goTo(id) {                                                 // window.go (poster khuyến mãi, thanh trên…)
    if (id === 'tables') { openSeat(); return; }
    if (ids.indexOf(id) >= 0) { closeSheet(true); closePop(); showView(''); openMenu({ keep: true }); setCat(id); return; }
    var el = doc.getElementById(id); if (!el) return;
    if (st === 'open') { minimize(); setTimeout(function () { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 420); }
    else el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  window.go = goTo;

  /* ===================== QUÉT MÃ QR TẠI BÀN ===================== */
  function fromUrl() {
    var q = new URLSearchParams(location.search), h = new URLSearchParams((location.hash || '').replace(/^#/, ''));
    var get = function (k) { return q.get(k) || h.get(k); };
    var v = get('table') || get('ban') || get('t');
    var fl = get('tang') || get('floor') || get('f');
    if (!v && !fl) return null;
    if (/^(take|takeaway|mang-?ve|mang về)$/i.test((v || '').trim())) return 'Mang Về';
    var f, n, m;
    if (fl && v && /^\d+$/.test(v)) { f = +fl; n = +v; }
    else if ((m = /^(\d+)\D+(\d+)$/.exec((v || '').trim()))) { f = +m[1]; n = +m[2]; }
    else if (v && /^\d+$/.test(v) && !fl) { f = 1; n = +v; }
    else return null;
    var fi = f - 1;
    if (fi < 0 || fi >= FLOORS.length || n < 1 || n > FLOORS[fi].n) return null;
    return tableLabel(fi, n);
  }
  function fromQR() {
    var label = null; try { label = fromUrl(); } catch (e) {}
    if (!label) { openMenu({ top: true }); return; }                  // chưa biết bàn → Menu mở, màn Chọn bàn hiện trước
    changeTable(label);
    var ok = false; try { ok = state.currentTable === label; } catch (e) {}
    if (ok) { seatOK = true; seatSig = ''; openMenu({ top: true }); }
    else openMenu({ top: true });                                      // bàn QR không hợp lệ/đã đặt → chọn lại
  }

  /* ===================== ĐỒNG BỘ VỚI CHẾ ĐỘ NHÂN VIÊN (POS) ===================== */
  function syncMode() {
    var pos = inPOS();
    sheet.classList.toggle('off', pos); fab.classList.toggle('off', pos);
    if (pos && st === 'open') minimize();
  }
  new MutationObserver(syncMode).observe(host, { attributes: true, attributeFilter: ['class'] });
  var rsT = 0;
  function onResize() { clearTimeout(rsT); rsT = setTimeout(function () { if (st !== 'closed') { measure(); build(true); } }, 120); }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  /* ===================== KHỞI ĐỘNG ===================== */
  setState('closed'); measure(); syncMode(); updSeat(); renderRail(); watchCm();
  function boot() {
    measure(); build(true); updCart(); syncSeat(); syncTrack();
    setTimeout(fromQR, 60);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();

  window.MenuFlow = {
    go: goTo, seat: function (v) { if (v !== false) openSeat(); },
    open: openMenu, minimize: minimize, state: function () { return st; },
    seatOK: function () { return seatOK; }, confirm: confirmSeat, seatDone: afterSeat,
    pay: function () { openPay(true); }, track: openPop,
    cat: setCat, payHandlers: {}
  };
})();

/* =====================================================================
   QUÉT MÃ QR BÀN — card bàn đang chọn, lưới bàn có QR, khung quét camera/ảnh,
   banner "đã nhận bàn". Chạy SAU khối menu-flow phía trên (cần MenuFlow, FLOORS,
   changeTable, tableLabel, state của index.html).
   Link QR: index.html?table=tầng-bàn (khớp qr-tables.html và Danh_sach_URL.csv).
   Đổi địa chỉ web trong mã demo: sửa DEFAULT_BASE bên dưới.
   ===================================================================== */
(function() {
    'use strict';
    // Khung quét QR + banner "đã nhận bàn" (thêm vào cuối trang)
    document.body.insertAdjacentHTML('beforeend', "<div id=\"qs-banner\" class=\"qs-bn\" hidden role=\"status\" aria-live=\"polite\">\n<div id=\"qs-bn-i\">✓</div>\n<span><small id=\"qs-bn-s\"></small><b id=\"qs-bn-t\"></b></span>\n<button type=\"button\" id=\"qs-bn-go\">Xem menu</button>\n<button type=\"button\" class=\"x\" id=\"qs-bn-x\" aria-label=\"Đóng\">✕</button>\n</div>\n<div id=\"qs-modal\" class=\"qs-ov\" hidden role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"qs-title\">\n<div class=\"qs-box\">\n<button type=\"button\" class=\"qs-x\" id=\"qs-close\" aria-label=\"Đóng\">✕</button>\n<h3 id=\"qs-title\">📷 Quét mã QR tại bàn</h3>\n<p class=\"qs-sub\">Quét mã dán trên bàn, quán sẽ chọn đúng tầng và bàn ngay lập tức. Bản demo chưa có mã in sẵn nên mã QR hiện luôn ở tab bên dưới.</p>\n<div class=\"qs-tabs\">\n<button type=\"button\" data-tab=\"demo\" class=\"on\">🧪 Mã QR demo</button>\n<button type=\"button\" data-tab=\"cam\">📷 Quét bằng camera</button>\n</div>\n<div class=\"qs-pane\" data-pane=\"demo\">\n<div class=\"qs-pv\">\n<div class=\"qs-q\" id=\"qs-pv-q\"></div>\n<div class=\"qs-pt\">\n<b id=\"qs-pv-l\"></b>\n<small id=\"qs-pv-u\"></small>\n<div class=\"qs-row\" style=\"justify-content:flex-start\">\n<button type=\"button\" class=\"qs-btn pri\" id=\"qs-test\">▶ Quét thử mã này</button>\n</div>\n</div>\n</div>\n<p class=\"qs-sub\" style=\"margin-top:10px\">Có thể dùng điện thoại quét thẳng mã trên màn hình này, hoặc bấm “Quét thử” để mô phỏng. Chọn bàn khác để xem mã của bàn đó:</p>\n<div class=\"qs-fl\" id=\"qs-fl\"></div>\n<div class=\"qs-gr\" id=\"qs-gr\"></div>\n</div>\n<div class=\"qs-pane\" data-pane=\"cam\" hidden>\n<div class=\"qs-cam\" id=\"qs-cam\"><video id=\"qs-video\" playsinline muted></video><i></i><span>Camera chưa bật</span></div>\n<p class=\"qs-st\" id=\"qs-st\" role=\"status\" aria-live=\"polite\"></p>\n<div class=\"qs-row\">\n<button type=\"button\" class=\"qs-btn pri\" id=\"qs-start\">Bật camera</button>\n<label class=\"qs-btn\">Chọn ảnh QR<input type=\"file\" id=\"qs-file\" accept=\"image/*\" hidden></label>\n</div>\n</div>\n</div>\n</div>");
    var $ = function(id) { return document.getElementById(id); };
    var DEFAULT_BASE = 'https://coffeecmu.netlify.app/index.html';
    var pv = { f: 1, n: 1 }, tab = 'demo', lastFocus = null, bnTimer = 0, inlineKey = '';
    var cam = { stream: null, raf: 0, last: 0, bad: 0, det: null, jsqr: null, cv: document.createElement('canvas') };

    function baseUrl() {
        var h = location.hostname;
        if (/^https?:$/.test(location.protocol) && h && h !== 'localhost' && !/^(127\.|192\.168\.|10\.)/.test(h)) return location.origin + location.pathname;
        return DEFAULT_BASE;
    }
    // Cùng định dạng với qr-tables.html và file Danh_sach_URL.csv: ?table=tầng-bàn
    function tableUrl(f, n) {
        var u; try { u = new URL(baseUrl()); } catch (e) { u = new URL(DEFAULT_BASE); }
        u.searchParams.delete('tang'); u.searchParams.delete('ban');
        u.searchParams.set('table', f + '-' + n); u.hash = '';
        return u.href;
    }
    // Nhận: link đầy đủ, "1-5", "table:2-3", hoặc "Tầng 2 - Bàn 05"
    function parseTable(raw) {
        raw = String(raw || '').trim();
        if (/^https?:/i.test(raw)) {
            try {
                var u = new URL(raw), q = u.searchParams.get('table');
                if (!q && u.searchParams.get('tang') && u.searchParams.get('ban')) q = u.searchParams.get('tang') + '-' + u.searchParams.get('ban');
                raw = q || '';
            } catch (e) { return null; }
        }
        var m = raw.match(/^(?:table\s*[:=]?\s*)?(\d{1,2})\s*[-_\/.]\s*(\d{1,2})$/i) || raw.match(/t[aầ]ng\s*(\d)\D+b[aà]n\s*(\d{1,2})/i);
        if (!m) return null;
        var f = +m[1], n = +m[2];
        return (f >= 1 && f <= FLOORS.length && n >= 1 && n <= FLOORS[f - 1].n) ? { f: f, n: n } : null;
    }
    function niceLabel(f, n) { return FLOORS[f - 1].short + ' · Bàn ' + String(n).padStart(2, '0'); }

    // ---------- banner: hiện bàn ngay lập tức ----------
    function banner(ok, title, small) {
        var b = $('qs-banner');
        b.className = 'qs-bn' + (ok ? '' : ' err');
        $('qs-bn-i').textContent = ok ? '✓' : '!';
        $('qs-bn-s').textContent = small;
        $('qs-bn-t').textContent = title;
        $('qs-bn-go').hidden = !ok;
        b.hidden = false;
        clearTimeout(bnTimer);
        bnTimer = setTimeout(function() { b.hidden = true; }, ok ? 8000 : 6000);
    }
    function applyTable(f, n, fromScan) {
        var label = tableLabel(f - 1, n);
        changeTable(label);
        if (state.currentTable !== label) {
            banner(false, niceLabel(f, n), 'Bàn này đã được đặt trước, vui lòng chọn bàn khác');
            return false;
        }
        banner(true, niceLabel(f, n), 'Đã nhận mã QR · bạn đang ngồi tại');
        try { MenuFlow.confirm(); if (fromScan) { MenuFlow.open({ top: true }); MenuFlow.seatDone(); } } catch (e) {}
        if (fromScan) { try { history.replaceState(null, '', '?table=' + f + '-' + n); } catch (e) {} }
        return true;
    }
    function handleScan(text) {
        var t = parseTable(text);
        if (!t) return false;
        closeModal();
        applyTable(t.f, t.n, true);
        return true;
    }

    // ---------- vẽ QR ----------
    function whenQR(ok, fail) {
        if (typeof QRCode !== 'undefined') return ok();
        var tries = 0, iv = setInterval(function() {
            if (typeof QRCode !== 'undefined') { clearInterval(iv); ok(); }
            else if (++tries > 40) { clearInterval(iv); fail(); }
        }, 250);
    }
    function drawQR(el, text, size) {
        el.textContent = 'Đang tạo mã QR…';
        whenQR(function() {
            el.textContent = '';
            new QRCode(el, { text: text, width: size, height: size, colorDark: '#1d1713', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
        }, function() { el.textContent = 'Không tải được thư viện QR. Kiểm tra kết nối mạng.'; });
    }

    // ---------- tab demo ----------
    function renderDemo() {
        $('qs-pv-l').textContent = niceLabel(pv.f, pv.n);
        var url = tableUrl(pv.f, pv.n);
        $('qs-pv-u').textContent = url;
        drawQR($('qs-pv-q'), url, 160);
        $('qs-fl').innerHTML = FLOORS.map(function(f, i) {
            return '<button type="button" data-f="' + (i + 1) + '" class="' + (pv.f === i + 1 ? 'on' : '') + '">' + f.short + '</button>';
        }).join('');
        var html = '';
        for (var n = 1; n <= FLOORS[pv.f - 1].n; n++) {
            var st = window.TQ ? TQ.status(pv.f - 1, n - 1) : 'free';
            html += '<button type="button" data-n="' + n + '" class="' + (pv.n === n ? 'on ' : '') + (st === 'resv' ? 'resv' : '') + '">' + String(n).padStart(2, '0') + '</button>';
        }
        $('qs-gr').innerHTML = html;
    }
    function currentPos() {
        var t = state.currentTable, fi = FLOORS.findIndex(function(f) { return t.indexOf(f.name + ' - ') === 0; });
        return fi < 0 ? null : { f: fi + 1, n: parseInt(t.slice(-2), 10) };
    }

    // ---------- camera ----------
    function status(msg, err) { var s = $('qs-st'); s.textContent = msg; s.className = 'qs-st' + (err ? ' err' : ''); }
    function loadJsQR() {
        if (window.jsQR) return Promise.resolve();
        if (!cam.jsqr) cam.jsqr = new Promise(function(res, rej) {
            var s = document.createElement('script');
            s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js';
            s.onload = res; s.onerror = function() { cam.jsqr = null; rej(new Error('jsQR')); };
            document.head.appendChild(s);
        });
        return cam.jsqr;
    }
    // Trả về Promise<string|null>
    function decode(src, w, h) {
        if (window.BarcodeDetector) {
            try {
                cam.det = cam.det || new BarcodeDetector({ formats: ['qr_code'] });
                return cam.det.detect(src).then(function(r) { return r.length ? r[0].rawValue : null; }, function() { return viaJsQR(src, w, h); });
            } catch (e) {}
        }
        return viaJsQR(src, w, h);
    }
    function viaJsQR(src, w, h) {
        return loadJsQR().then(function() {
            var k = Math.min(1, 1000 / Math.max(w, h)), cw = Math.round(w * k), ch = Math.round(h * k);
            cam.cv.width = cw; cam.cv.height = ch;
            var c = cam.cv.getContext('2d', { willReadFrequently: true });
            c.drawImage(src, 0, 0, cw, ch);
            var r = jsQR(c.getImageData(0, 0, cw, ch).data, cw, ch, { inversionAttempts: 'attemptBoth' });
            return r ? r.data : null;
        });
    }
    function tick(ts) {
        var v = $('qs-video');
        if (!cam.stream) return;
        cam.raf = requestAnimationFrame(tick);
        if (ts - cam.last < 150 || v.readyState < 2 || !v.videoWidth) return;
        cam.last = ts;
        decode(v, v.videoWidth, v.videoHeight).then(function(text) {
            if (!text || !cam.stream) return;
            if (!handleScan(text) && Date.now() > cam.bad) {
                cam.bad = Date.now() + 2000;
                status('Mã này không phải QR bàn của quán. Hãy quét mã dán trên bàn.', true);
            }
        }).catch(function() { status('Không tải được bộ đọc QR. Hãy dùng tab “Mã QR demo”.', true); stopCam(); });
    }
    function stopCam() {
        cancelAnimationFrame(cam.raf);
        if (cam.stream) cam.stream.getTracks().forEach(function(t) { t.stop(); });
        cam.stream = null;
        $('qs-video').srcObject = null;
        $('qs-cam').classList.remove('live');
        $('qs-start').textContent = 'Bật camera';
    }
    function startCam() {
        stopCam();
        if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            status('Camera chỉ hoạt động khi mở trang bằng https://. Hãy dùng “Chọn ảnh QR” hoặc tab “Mã QR demo”.', true);
            return;
        }
        status('Đang bật camera…');
        navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(function(s) {
            cam.stream = s;
            var v = $('qs-video'); v.srcObject = s; v.play();
            $('qs-cam').classList.add('live');
            $('qs-start').textContent = 'Tắt camera';
            status('Đưa mã QR vào khung vàng…');
            cam.raf = requestAnimationFrame(tick);
        }).catch(function(e) {
            var n = e && e.name;
            status(n === 'NotAllowedError' || n === 'SecurityError' ? 'Chưa được cấp quyền camera. Hãy cho phép camera trong trình duyệt rồi thử lại.'
                : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'Không tìm thấy camera trên thiết bị này. Hãy dùng “Chọn ảnh QR”.'
                : 'Không bật được camera. Hãy thử “Chọn ảnh QR”.', true);
        });
    }
    function scanFile(file) {
        if (!file) return;
        status('Đang đọc ảnh…');
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function() {
            decode(img, img.naturalWidth, img.naturalHeight).then(function(text) {
                URL.revokeObjectURL(url);
                if (!text) status('Không tìm thấy mã QR trong ảnh. Thử ảnh rõ và gần hơn.', true);
                else if (!handleScan(text)) status('Ảnh có mã QR nhưng không phải QR bàn của quán.', true);
            }).catch(function() { status('Không đọc được ảnh (thiếu bộ đọc QR, kiểm tra mạng).', true); });
        };
        img.onerror = function() { URL.revokeObjectURL(url); status('Không mở được ảnh này.', true); };
        img.src = url;
    }

    // ---------- modal ----------
    function setTab(t) {
        tab = t;
        document.querySelectorAll('#qs-modal .qs-tabs button').forEach(function(b) { b.classList.toggle('on', b.dataset.tab === t); });
        document.querySelectorAll('#qs-modal .qs-pane').forEach(function(p) { p.hidden = p.dataset.pane !== t; });
        if (t === 'cam') { status(''); startCam(); } else stopCam();
    }
    function openModal(t) {
        lastFocus = document.activeElement;
        var c = currentPos(); if (c) pv = c;
        $('qs-modal').hidden = false;
        renderDemo();
        setTab(t || 'demo');
        $('qs-close').focus();
    }
    function closeModal() {
        stopCam();
        $('qs-modal').hidden = true;
        if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
    }

    // ---------- vẽ mã QR của một bàn vào phần tử el (dùng cho bảng "Mã bàn") ----------
    function drawTable(el, f, n, size) { drawQR(el, tableUrl(f, n), size); }
    function mount() {
        ['table-selector-wrapper', 'mobile-table-bar'].forEach(function(id) {
            var host = $(id);
            if (!host || host.querySelector('.qs-chip')) return;
            var b = document.createElement('button');
            b.type = 'button'; b.className = 'qs-chip'; b.textContent = '📷 Quét QR';
            b.onclick = function() { openModal('demo'); };
            host.appendChild(b);
        });
    }
    function fromUrl() {
        var p; try { p = new URLSearchParams(location.search); } catch (e) { return; }
        var raw = p.get('table') || (p.get('tang') && p.get('ban') ? p.get('tang') + '-' + p.get('ban') : '');
        if (!raw || /^(take|takeaway|mang-?ve)/i.test(raw)) return;
        var t = parseTable(raw);
        if (!t) { banner(false, 'Mã QR không hợp lệ', 'Không đọc được số bàn từ liên kết này'); return; }
        if (state.currentTable === tableLabel(t.f - 1, t.n)) {   // menu-flow.js đã chọn bàn → chỉ hiện banner
            banner(true, niceLabel(t.f, t.n), 'Đã nhận mã QR · bạn đang ngồi tại');
            try { MenuFlow.confirm(); } catch (e) {}
        } else applyTable(t.f, t.n, false);
    }

    // ---------- gắn sự kiện ----------
    $('qs-close').onclick = closeModal;
    $('qs-modal').addEventListener('click', function(e) { if (e.target === this) closeModal(); });
    document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && !$('qs-modal').hidden) closeModal(); });
    document.addEventListener('visibilitychange', function() { if (document.hidden) stopCam(); });
    document.querySelector('#qs-modal .qs-tabs').addEventListener('click', function(e) { var b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });
    $('qs-fl').addEventListener('click', function(e) { var b = e.target.closest('button'); if (b) { pv = { f: +b.dataset.f, n: 1 }; renderDemo(); } });
    $('qs-gr').addEventListener('click', function(e) { var b = e.target.closest('button'); if (b) { pv.n = +b.dataset.n; renderDemo(); } });
    $('qs-test').onclick = function() { handleScan(tableUrl(pv.f, pv.n)) || banner(false, 'Lỗi', 'Không đọc được mã'); };
    $('qs-start').onclick = function() { cam.stream ? (stopCam(), status('')) : startCam(); };
    $('qs-file').onchange = function() { scanFile(this.files[0]); this.value = ''; };
    $('qs-bn-x').onclick = function() { $('qs-banner').hidden = true; };
    $('qs-bn-go').onclick = function() { $('qs-banner').hidden = true; try { go('drinks'); } catch (e) {} };

    function init() { mount(); setTimeout(fromUrl, 300); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
    window.QRTable = { open: openModal, parse: parseTable, apply: applyTable, scan: handleScan, draw: drawTable, url: tableUrl };
})();
