/* ============================================================
   TÀI KHOẢN v2 — tách riêng KHÁCH HÀNG / NHÂN VIÊN / QUẢN LÝ
   - Khách hàng: đăng ký bằng SĐT, KHÔNG BAO GIỜ vào được POS/Cài đặt.
   - Nhân viên: "Xin việc" -> trạng thái chờ duyệt -> quản lý duyệt mới đăng nhập được.
   - Quản lý: tạo 1 lần bằng OWNER_SETUP_CODE; duyệt/khóa/xóa/đặt lại mật khẩu nhân viên.
   ★ ĐỔI OWNER_SETUP_CODE TRƯỚC KHI ĐƯA LÊN WEB THẬT ★
   LƯU Ý: bản này lưu tài khoản trong trình duyệt (demo). Muốn bảo mật thật phải
   chuyển bước kiểm tra tài khoản lên máy chủ (vd. Supabase Auth + Row Level Security).
   ============================================================ */
(function(){
  var OWNER_SETUP_CODE='CAFF-E9BF6C9D';
  var SESSION_HOURS=8, MAX_TRIES=5, LOCK_SECONDS=60, DB_VER='2';
  var K_DB='caff_auth_v2', K_SES='caff_auth_ses_v2', K_LOCK='caff_auth_lock_v2', K_VER='caff_auth_ver';
  var POSITIONS=['Pha chế','Thu ngân','Phục vụ bàn','Giao hàng'];

  var mem={};
  function lget(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return k in mem?mem[k]:d}}
  function lset(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){mem[k]=v}}
  function ldel(k){try{localStorage.removeItem(k)}catch(e){delete mem[k]}}

  /* --- RESET: xóa toàn bộ tài khoản & phiên đăng nhập cũ (chạy 1 lần) --- */
  try{
    if(localStorage.getItem(K_VER)!==DB_VER){
      ['caff_staff_users','caff_staff_session','caff_staff_lock',K_DB,K_SES,K_LOCK].forEach(ldel);
      localStorage.setItem(K_VER,DB_VER);
    }
  }catch(e){}

  var $=function(s,r){return (r||document).querySelector(s)};
  var gate=$('#sg'), card=$('#sg-card'), v='choose', next=null, lastFocus=null;
  var PAGE=!!gate, DEMO_STAFF_CODE=(/^(localhost|127\.0\.0\.1|)$/.test(location.hostname)?'NV-DEMO':'__DISABLED__');
  var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
  var pad2=function(n){return String(n).padStart(2,'0')};
  var norm=function(e){return String(e||'').trim().toLowerCase()};
  var normPhone=function(p){p=String(p||'').replace(/[\s.\-()]/g,'');if(/^\+84/.test(p))p='0'+p.slice(3);else if(/^84\d{9}$/.test(p))p='0'+p.slice(2);return p};
  var okPhone=function(p){return /^0\d{9}$/.test(p)};
  var isStaffRole=function(r){return r==='staff'||r==='manager'};
  function toast(t,k){try{showToast(t,k||'success')}catch(e){}}
  function rnd(n){var a=new Uint8Array(n||16);try{crypto.getRandomValues(a)}catch(e){for(var i=0;i<a.length;i++)a[i]=Math.random()*256}return Array.from(a,function(b){return b.toString(16).padStart(2,'0')}).join('')}
  async function hash(pw,salt){
    var data=new TextEncoder().encode(salt+':'+pw);
    try{var d=await crypto.subtle.digest('SHA-256',data);return Array.from(new Uint8Array(d),function(b){return b.toString(16).padStart(2,'0')}).join('')}
    catch(e){var h=5381;for(var i=0;i<data.length;i++)h=((h<<5)+h+data[i])>>>0;return 'f'+h}
  }

  /* --- dữ liệu --- */
  var DB=function(){var d=lget(K_DB,null);if(!d||!d.users)d={users:{}};return d};
  var save=function(d){lset(K_DB,d)};
  function all(){var u=DB().users;return Object.keys(u).map(function(k){return u[k]})}
  function hasManager(){return all().some(function(u){return u.role==='manager'&&u.status==='active'})}
  function activeManagers(){return all().filter(function(u){return u.role==='manager'&&u.status==='active'})}
  function findLogin(id,staff){
    id=norm(id);var ph=normPhone(id);
    return all().filter(function(u){return staff?(isStaffRole(u.role)&&(u.username===id||u.phone===ph)):(u.role==='customer'&&u.phone===ph)})[0];
  }

  /* --- phiên --- */
  function current(){
    var s=lget(K_SES,null);if(!s)return null;
    if(Date.now()-s.at>(s.h||SESSION_HOURS)*3600*1000){ldel(K_SES);return null}
    var u=DB().users[s.id];                       // tài khoản bị xóa -> phiên mất hiệu lực ngay
    if(!u||u.status!=='active'){ldel(K_SES);return null}
    return u;
  }
  var isStaff=function(){var u=current();return !!u&&isStaffRole(u.role)};
  var isManager=function(){var u=current();return !!u&&u.role==='manager'};
  var customer=function(){var u=current();return u&&u.role==='customer'?u:null};
  function login(u,rm){lset(K_SES,{id:u.id,at:Date.now(),h:rm?720:SESSION_HOURS});refresh()}
  var lastSig=null;
  function refresh(){
    var u=current(),c=$('#staff-chip'),sig=u?u.id+u.role+u.name:'';
    if(c){if(u){c.textContent=(u.role==='manager'?'★ ':u.role==='staff'?'👤 ':'☕ ')+u.name;c.classList.remove('hidden')}else c.classList.add('hidden')}
    document.body.classList.toggle('is-staff',!!u&&isStaffRole(u.role));
    if(sig!==lastSig){lastSig=sig;window.dispatchEvent(new CustomEvent('caff:auth'))}
  }
  function lockLeft(){var l=lget(K_LOCK,null);if(!l||!l.until)return 0;var r=Math.ceil((l.until-Date.now())/1000);if(r<=0){ldel(K_LOCK);return 0}return r}
  function fail(){var l=lget(K_LOCK,{n:0});l.n=(l.n||0)+1;if(l.n>=MAX_TRIES){l.until=Date.now()+LOCK_SECONDS*1000;l.n=0}lset(K_LOCK,l)}

  /* --- giao diện --- */
  function F(id,l,o){o=o||{};
    return '<div class="field"><label for="'+id+'">'+l+'</label>'+(o.pw
      ?'<div class="inp"><input id="'+id+'" type="password" autocomplete="'+(o.ac||'current-password')+'"><button type="button" class="eye" data-eye="'+id+'">Hiện</button></div>'
      :'<input id="'+id+'" type="'+(o.t||'text')+'"'+(o.ac?' autocomplete="'+o.ac+'"':'')+(o.ph?' placeholder="'+o.ph+'"':'')+(o.im?' inputmode="'+o.im+'"':'')+' autocapitalize="none" spellcheck="false">')+'</div>'}
  function tabs(list,cur){return '<div class="sg-tabs" role="tablist">'+list.map(function(t){return '<button type="button" role="tab" aria-selected="'+(t[0]===cur)+'" class="'+(t[0]===cur?'on':'')+'" data-go="'+t[0]+'">'+t[1]+'</button>'}).join('')+'</div>'}
  var back='<div class="row"><a class="lnk" data-go="choose" role="button" tabindex="0">← Chọn loại tài khoản khác</a></div>';
  var MSG='<p class="msg" role="alert" aria-live="polite"></p>';
  var RM='<label class="ck"><input type="checkbox" id="f-rm"> Ghi nhớ đăng nhập 30 ngày trên thiết bị này</label>';
  var CT=[['c-login','Đăng nhập'],['c-reg','Đăng ký']];
  function ST(){var t=[['s-login','Đăng nhập'],['s-reg','Đăng ký']];if(!hasManager())t.push(['s-owner','Chủ quán']);return t}

  var V={
    'choose':function(){return '<h2>Chào mừng bạn</h2><p class="sub">Chọn loại tài khoản để tiếp tục.</p><div class="pick">'
      +'<button class="pk" type="button" data-go="c-login"><span>☕</span><b>Khách hàng</b><small>Đặt món, xem lại đơn, lưu thông tin</small></button>'
      +'<button class="pk" type="button" data-go="s-login"><span>🧑‍🍳</span><b>Nhân viên</b><small>Quầy POS, đơn hàng, quản lý quán</small></button></div>'
      +'<a class="skip" href="index.html">Tiếp tục không cần tài khoản →</a><p class="fine">Khách hàng không cần tài khoản vẫn đặt món được. Tài khoản khách không thể vào POS hay cài đặt quán.</p>'},
    'c-login':function(){return tabs(CT,'c-login')+'<h2>Đăng nhập khách hàng</h2><p class="sub">Dùng số điện thoại đã đăng ký.</p><form data-f="c-login" novalidate>'
      +F('f-ph','Số điện thoại',{t:'tel',ac:'tel',ph:'0901234567',im:'tel'})+F('f-pw','Mật khẩu',{pw:1})+RM+MSG+'<button class="btn pri" type="submit">Đăng nhập</button></form>'
      +'<p class="fine">Quên mật khẩu? Bản demo chưa có SMS/OTP nên chưa tự đặt lại được. Bạn vẫn đặt món bình thường không cần tài khoản.</p>'+back},
    'c-reg':function(){return tabs(CT,'c-reg')+'<h2>Đăng ký khách hàng</h2><p class="sub">Để lưu thông tin và xem lại đơn đã đặt.</p><form data-f="c-reg" novalidate>'
      +F('f-nm','Họ và tên',{ac:'name'})+F('f-ph','Số điện thoại',{t:'tel',ac:'tel',ph:'0901234567',im:'tel'})+F('f-pw','Mật khẩu (ít nhất 8 ký tự)',{pw:1,ac:'new-password'})+F('f-pw2','Nhập lại mật khẩu',{t:'password',ac:'new-password'})
      +MSG+'<button class="btn pri" type="submit">Tạo tài khoản khách hàng</button></form>'+back},
    's-login':function(){return tabs(ST(),'s-login')+'<h2>Đăng nhập nhân viên</h2><p class="sub">Dùng tên đăng nhập (nhanvien01…) hoặc số điện thoại.</p><form data-f="s-login" novalidate>'
      +F('f-id','Tên đăng nhập / SĐT',{ph:'nhanvien01',ac:'username'})+F('f-pw','Mật khẩu',{pw:1})+RM+MSG+'<button class="btn pri" type="submit">Đăng nhập</button></form>'
      +'<p class="fine">Quên mật khẩu? Nhờ quản lý đặt lại trong mục “Quản lý nhân sự”. Chưa có tài khoản? Chọn tab “Xin việc”.</p>'+back},
    's-reg':function(){return tabs(ST(),'s-reg')+'<h2>Đăng ký nhân viên</h2><p class="sub">Có <b>mã nhân viên</b> do quản trị viên cấp thì kích hoạt ngay. Không có mã, hồ sơ sẽ <b>chờ quản lý duyệt</b>.</p><form data-f="s-reg" novalidate>'
      +F('f-nm','Họ và tên',{ac:'name'})+F('f-ph','Số điện thoại',{t:'tel',ac:'tel',ph:'0901234567',im:'tel'})
      +'<div class="field"><label for="f-pos">Vị trí ứng tuyển</label><select id="f-pos">'+POSITIONS.map(function(p){return '<option>'+p+'</option>'}).join('')+'</select></div>'
      +F('f-sc','Mã nhân viên (nếu có)',{ac:'off',ph:'NV-XXXXXX'})+F('f-nt','Kinh nghiệm / ghi chú (không bắt buộc)')+F('f-pw','Mật khẩu (ít nhất 8 ký tự)',{pw:1,ac:'new-password'})+F('f-pw2','Nhập lại mật khẩu',{t:'password',ac:'new-password'})
      +MSG+'<button class="btn pri" type="submit">Gửi hồ sơ</button></form>'+back},
    's-owner':function(){return tabs(ST(),'s-owner')+'<h2>Thiết lập chủ quán</h2><p class="sub">Chỉ dùng 1 lần khi quán chưa có quản lý. Cần mã thiết lập do chủ quán giữ.</p><form data-f="s-owner" novalidate>'
      +F('f-code','Mã thiết lập',{ac:'off'})+F('f-nm','Họ và tên chủ quán',{ac:'name'})+F('f-pw','Mật khẩu (ít nhất 8 ký tự)',{pw:1,ac:'new-password'})+F('f-pw2','Nhập lại mật khẩu',{t:'password',ac:'new-password'})
      +MSG+'<button class="btn pri" type="submit">Tạo tài khoản quản lý</button></form>'+back},
    'chg':function(u){return '<h2>Đổi mật khẩu</h2><p class="sub">Quản lý vừa đặt lại mật khẩu cho bạn. Hãy đặt mật khẩu mới trước khi tiếp tục.</p><form data-f="chg" novalidate>'
      +F('f-pw','Mật khẩu mới (ít nhất 8 ký tự)',{pw:1,ac:'new-password'})+F('f-pw2','Nhập lại mật khẩu mới',{t:'password',ac:'new-password'})+MSG+'<button class="btn pri" type="submit">Lưu mật khẩu</button></form>'},
    'home':function(u){
      var staff=isStaffRole(u.role),role={manager:'Quản lý',staff:'Nhân viên · '+(u.position||''),customer:'Khách hàng'}[u.role];
      return '<h2>Xin chào, '+esc(u.name)+'!</h2><p class="sub">Bạn đã đăng nhập.</p><div class="info">'
        +'<div><span>Loại tài khoản</span><b>'+esc(role)+'</b></div>'
        +(staff?'<div><span>Tên đăng nhập</span><b>'+esc(u.username)+'</b></div>':'<div><span>Số điện thoại</span><b>'+esc(u.phone)+'</b></div>')
        +'<div><span>Ngày tạo</span><b>'+new Date(u.created).toLocaleDateString('vi-VN')+'</b></div></div>'
        +(staff?'<button class="btn pri" type="button" data-act="pos">Vào quầy POS</button><button class="btn ghost" type="button" data-act="counter">Order hộ khách tại quầy</button>'
          +(u.role==='manager'?'<button class="btn ghost" type="button" data-act="settings">Cài đặt quán &amp; thanh toán</button><button class="btn ghost" type="button" data-go="mgr">Quản lý nhân sự'+(pendingCount()?' ('+pendingCount()+' hồ sơ mới)':'')+'</button>':'')
          :'<button class="btn pri" type="button" data-act="menu">Tiếp tục đặt món</button><button class="btn ghost" type="button" data-act="track">Xem đơn của tôi</button><p class="fine">Tài khoản khách hàng không có quyền vào quầy POS hoặc cài đặt quán.</p>')
        +'<button class="btn ghost" type="button" data-act="logout">Đăng xuất</button>'},
    'mgr':function(u){
      var L=all(),pend=L.filter(function(x){return x.status==='pending'}),staff=L.filter(function(x){return isStaffRole(x.role)&&x.status!=='pending'});
      var row=function(x,btns){return '<li><div><b>'+esc(x.name)+'</b><small>'+esc(x.username||'chưa cấp')+' · '+esc(x.phone)+' · '+esc(x.position||'')+(x.note?' · '+esc(x.note):'')+(x.status==='suspended'?' · <em>đang khóa</em>':'')+'</small></div><div class="mb">'+btns+'</div></li>'};
      var B=function(a,id,t,c){return '<button type="button" class="'+(c||'')+'" data-m="'+a+':'+id+'">'+t+'</button>'};
      var codes=(DB().codes||[]);
      return '<a class="lnk" data-go="home" role="button" tabindex="0">← Quay lại</a><h2>Quản lý nhân sự</h2>'+MSG+'<div id="sg-tmp"></div>'
        +'<h3 class="sg-h3">Mã nhân viên ('+codes.length+')</h3><ul class="sg-list">'+(codes.map(function(c){return '<li><div><b>'+esc(c)+'</b><small>Dùng 1 lần · đưa cho nhân viên mới</small></div><div class="mb">'+B('rmc',c,'Xóa','danger')+'</div></li>'}).join('')||'<li class="none">Chưa có mã nào.</li>')+'</ul><button class="btn ghost" type="button" data-m="gen:x">+ Tạo mã nhân viên mới</button>'
        +'<h3 class="sg-h3">Hồ sơ chờ duyệt ('+pend.length+')</h3><ul class="sg-list">'+(pend.map(function(x){return row(x,B('ok',x.id,'Duyệt','pri')+B('no',x.id,'Từ chối'))}).join('')||'<li class="none">Không có hồ sơ mới.</li>')+'</ul>'
        +'<h3 class="sg-h3">Tài khoản đang có ('+staff.length+')</h3><ul class="sg-list">'+staff.map(function(x){var me=x.id===u.id;
          return row(x,me?'<small>(bạn)</small>':B('pw',x.id,'Đặt lại MK')+B('lock',x.id,x.status==='suspended'?'Mở khóa':'Khóa')+B('del',x.id,'Xóa','danger'))}).join('')+'</ul>'
        +'<p class="fine">Quy tắc: không tự xóa/khóa chính mình, luôn còn ít nhất 1 quản lý. Tài khoản bị xóa/khóa mất quyền ngay lập tức.</p>'}
  };
  function pendingCount(){return all().filter(function(x){return x.status==='pending'}).length}
  function nextUser(){var n=0;all().forEach(function(x){var m=/^nhanvien(\d+)$/.exec(x.username||'');if(m)n=Math.max(n,+m[1])});return 'nhanvien'+pad2(n+1)}

  function render(){
    var u=current();
    if(u&&u.mustChange)v='chg';
    else if(u&&/^(choose|c-|s-)/.test(v))v='home';
    else if(!u&&/^(home|mgr|chg)$/.test(v))v='choose';
    if(v==='mgr'&&!(u&&u.role==='manager'))v='home';
    card.innerHTML=V[v](u);
    var st=/^s-/.test(v)||(u&&isStaffRole(u.role));
    $('.sg-side h1').textContent=st?'Cổng nhân viên':'Tài khoản khách hàng';
    $('.sg-side p:not(.sg-logo)').textContent=st?'Xin việc, đăng nhập và quản lý quầy POS dành riêng cho nhân viên đã được quản lý duyệt.':'Đăng ký để lưu thông tin và xem lại đơn. Không đăng ký vẫn đặt món được.';
    var f=card.querySelector('input,select');if(f)setTimeout(function(){f.focus()},60);
  }
  function go(x){v=x;render()}
  function say(t,ok){var m=$('.msg',card);if(m){m.textContent=t;m.className='msg '+(ok?'ok':'err')}}

  function openGate(n,start){
    if(!PAGE){location.href='login.html?next='+(n||'')+(start?'&v='+start:'');return}
    next=n||null;lastFocus=document.activeElement;
    gate.classList.add('on');gate.setAttribute('aria-hidden','false');
    v=start||(n==='pos'||n==='settings'||n==='counter'?'s-login':'choose');render();
    if(n==='pos')say('Cần đăng nhập tài khoản nhân viên để vào quầy POS.');
    if(n==='settings')say('Chỉ quản lý mới mở được cài đặt quán.');
    if(n==='counter')say('Đăng nhập nhân viên để order hộ khách.');
  }
  function closeGate(){
    if(PAGE){location.href='index.html';return}if(!gate)return;
    gate.classList.remove('on');gate.setAttribute('aria-hidden','true');
    next=null;if(lastFocus&&lastFocus.focus)try{lastFocus.focus()}catch(e){}
    if(location.hash==='#staff')history.replaceState(null,'',location.pathname+location.search);
  }

  /* --- nối với POS / Cài đặt --- */
  var _toggle=window.toggleAppMode,_settings=window.openSettingsModal;
  function leavePos(){if(window.state&&_toggle&&state.appMode==='pos')_toggle()}
  window.toggleAppMode=function(){
    if(state.appMode==='pos'){_toggle();return}
    if(isStaff())_toggle();else openGate('pos');
  };
  window.openSettingsModal=function(){
    if(isManager())_settings();
    else if(isStaff())toast('Chỉ quản lý mới mở được cài đặt quán.','error');
    else openGate('settings');
  };
  function proceed(){
    var n=next,u=current();
    if(PAGE){if(u)location.href='index.html'+(n?'#go-'+n:'');return}
    closeGate();
    if(!u)return;
    if(n==='pos'&&isStaffRole(u.role)&&state.appMode!=='pos')_toggle();
    else if(n==='settings'&&u.role==='manager')_settings();
    else if(n==='counter'&&isStaffRole(u.role)){toast('Đang ở chế độ order hộ khách. Chọn món rồi mở giỏ hàng.','info');try{go2('drinks')}catch(e){}}
  }
  function go2(id){document.getElementById(id).scrollIntoView({behavior:'smooth',block:'start'})}
  function logout(){
    ldel(K_SES);leavePos();var s=$('#settings-modal');if(s)s.classList.add('hidden');
    refresh();if(PAGE)go('choose');else closeGate();toast('Đã đăng xuất.');
  }

  /* --- sự kiện --- */
  gate&&gate.addEventListener('click',function(e){
    var g=e.target.closest('[data-go]');if(g){go(g.dataset.go);return}
    var eye=e.target.closest('[data-eye]');
    if(eye){var i=document.getElementById(eye.dataset.eye),h=i.type==='password';i.type=h?'text':'password';eye.textContent=h?'Ẩn':'Hiện';return}
    if(e.target.closest('[data-close]')){closeGate();return}
    var a=e.target.closest('[data-act]');
    if(a){var t=a.dataset.act,u=current();
      if(t==='logout')logout();
      else if(t==='pos'||t==='settings'||t==='counter'){next=t;proceed()}
      else if(t==='menu'){closeGate();try{go2('drinks')}catch(x){}}
      else if(t==='track'){closeGate();if(window.OrderFlow)OrderFlow.track('')}
      return}
    var m=e.target.closest('[data-m]');if(m)manage(m.dataset.m.split(':'));
  });
  gate&&gate.addEventListener('keydown',function(e){
    if(e.key==='Escape'){closeGate();return}
    if((e.key==='Enter'||e.key===' ')&&e.target.matches('a.lnk[data-go]')){e.preventDefault();go(e.target.dataset.go);return}
    if(e.key==='Tab'){
      var f=Array.from(gate.querySelectorAll('button,input,select,a[tabindex]')).filter(function(x){return x.offsetParent!==null&&!x.disabled});
      if(!f.length)return;var first=f[0],last=f[f.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
    }
  });

  /* --- quản lý nhân sự (chỉ quản lý) --- */
  async function manage(p){
    var me=current();if(!me||me.role!=='manager'){go('home');return}      // kiểm tra lại quyền mỗi lần thao tác
    if(p[0]==='gen'){var d0=DB();d0.codes=(d0.codes||[]).concat('NV-'+rnd(3).toUpperCase());save(d0);toast('Đã tạo mã nhân viên mới.');return render()}
    if(p[0]==='rmc'){var d1=DB();d1.codes=(d1.codes||[]).filter(function(c){return c!==p[1]});save(d1);return render()}
    var d=DB(),u=d.users[p[1]];if(!u)return render();
    var last=function(){return u.role==='manager'&&u.status==='active'&&activeManagers().length<=1};
    if(u.id===me.id&&p[0]!=='ok'){say('Không thể tự thao tác trên chính tài khoản của mình.');return}
    if(p[0]==='ok'){
      var n=0;all().forEach(function(x){var m=/^nhanvien(\d+)$/.exec(x.username||'');if(m)n=Math.max(n,+m[1])});
      u.role='staff';u.status='active';u.username='nhanvien'+pad2(n+1);save(d);toast('Đã duyệt: '+u.name+' → '+u.username)}
    else if(p[0]==='no'){delete d.users[u.id];save(d);toast('Đã từ chối hồ sơ.','info')}
    else if(p[0]==='lock'){if(last())return say('Phải còn ít nhất 1 quản lý đang hoạt động.');u.status=u.status==='suspended'?'active':'suspended';save(d)}
    else if(p[0]==='del'){if(last())return say('Phải còn ít nhất 1 quản lý đang hoạt động.');if(!confirm('Xóa vĩnh viễn tài khoản '+u.name+'?'))return;delete d.users[u.id];save(d);toast('Đã xóa tài khoản.','info')}
    else if(p[0]==='pw'){
      var tmp=rnd(4),salt=rnd();u.salt=salt;u.hash=await hash(tmp,salt);u.mustChange=true;save(d);render();
      $('#sg-tmp').innerHTML='<div class="info tmpbox">Mật khẩu tạm của <b>'+esc(u.name)+'</b>: <code>'+tmp+'</code><br><small>Chỉ hiện 1 lần. Họ sẽ phải đổi mật khẩu khi đăng nhập.</small></div>';return}
    render();
  }

  /* --- gửi biểu mẫu --- */
  gate&&gate.addEventListener('submit',async function(e){
    var f=e.target.closest('[data-f]');if(!f)return;e.preventDefault();
    var t=f.dataset.f,g=function(id){var el=document.getElementById(id);return el?el.value:''},btn=$('button[type=submit]',f);
    btn.disabled=true;
    try{
      if(t==='c-reg'||t==='s-reg'||t==='s-owner'){
        var name=g('f-nm').trim().replace(/\s+/g,' '),pw=g('f-pw'),pw2=g('f-pw2'),ph=normPhone(g('f-ph'));
        if(name.length<2)return say('Vui lòng nhập họ và tên.');
        if(t!=='s-owner'&&!okPhone(ph))return say('Số điện thoại chưa đúng (10 số, bắt đầu bằng 0).');
        if(pw.length<8)return say('Mật khẩu cần ít nhất 8 ký tự.');
        if(pw!==pw2)return say('Hai mật khẩu chưa khớp nhau.');
        var d=DB(),group=t==='c-reg'?'c':'s',salt=rnd(),id=rnd(8);
        if(t!=='s-owner'&&all().some(function(x){return (x.role==='customer')===(group==='c')&&x.phone===ph}))return say(group==='c'?'Số điện thoại này đã đăng ký. Hãy đăng nhập.':'Số điện thoại này đã có hồ sơ hoặc tài khoản nhân viên.');
        var u={id:id,name:name,phone:ph,salt:salt,hash:await hash(pw,salt),created:Date.now()};
        if(t==='c-reg'){u.role='customer';u.status='active';d.users[id]=u;save(d);login(u);toast('Đã tạo tài khoản khách hàng.');closeGate();return}
        if(t==='s-reg'){u.role='staff';u.position=g('f-pos');u.note=g('f-nt').trim().slice(0,120);var sc=g('f-sc').trim().toUpperCase();
          if(sc){var ci=(d.codes||[]).indexOf(sc);if(sc!==DEMO_STAFF_CODE&&ci<0)return say('Mã nhân viên không đúng hoặc đã được dùng.');if(ci>-1)d.codes.splice(ci,1);
            u.status='active';u.username=nextUser();d.users[id]=u;save(d);go('s-login');return say('Mã hợp lệ, tài khoản đã kích hoạt. Tên đăng nhập của bạn: '+u.username,true)}
          u.status='pending';d.users[id]=u;save(d);
          go('s-login');return say('Đã gửi hồ sơ. Quản lý duyệt xong bạn đăng nhập bằng SĐT + mật khẩu này.',true)}
        if(hasManager())return say('Quán đã có quản lý. Hãy xin việc ở tab “Xin việc”.');
        if(norm(g('f-code'))!==OWNER_SETUP_CODE.toLowerCase())return say('Mã thiết lập chưa đúng.');
        u.role='manager';u.status='active';u.username='quanly01';u.position='Quản lý';u.phone='';d.users[id]=u;save(d);login(u);v='home';render();return}
      if(t==='c-login'||t==='s-login'){
        var left=lockLeft();if(left)return say('Nhập sai quá nhiều lần. Thử lại sau '+left+' giây.');
        var pwd=g('f-pw'),acc=findLogin(t==='c-login'?g('f-ph'):g('f-id'),t==='s-login');
        if(!acc||acc.hash!==await hash(pwd,acc.salt)){fail();var l2=lockLeft();return say(l2?'Nhập sai quá nhiều lần. Thử lại sau '+l2+' giây.':'Tài khoản hoặc mật khẩu không đúng.')}
        if(acc.status==='pending')return say('Hồ sơ của bạn đang chờ quản lý duyệt.');
        if(acc.status==='suspended')return say('Tài khoản đang bị khóa. Vui lòng liên hệ quản lý.');
        ldel(K_LOCK);var rmEl=document.getElementById('f-rm');login(acc,!!(rmEl&&rmEl.checked));
        if(acc.mustChange){v='chg';render();return}
        if(next&&isStaffRole(acc.role))proceed();else if(acc.role==='customer'){closeGate();toast('Xin chào '+acc.name+'!')}else{v='home';render()}return}
      if(t==='chg'){
        var a=g('f-pw'),b=g('f-pw2'),me=current();if(!me)return go('choose');
        if(a.length<8)return say('Mật khẩu cần ít nhất 8 ký tự.');if(a!==b)return say('Hai mật khẩu chưa khớp nhau.');
        var d2=DB(),x=d2.users[me.id],s2=rnd();x.salt=s2;x.hash=await hash(a,s2);delete x.mustChange;save(d2);v='home';render();toast('Đã đổi mật khẩu.')}
    }finally{btn.disabled=false}
  });

  window.Staff={open:openGate,close:closeGate,logout:logout,isStaff:isStaff,isManager:isManager,isLoggedIn:function(){return !!current()},user:current,customer:customer};
  refresh();
  setInterval(function(){if(window.state&&!isStaff()&&state.appMode==='pos'){leavePos();toast('Phiên đăng nhập đã hết hạn hoặc tài khoản bị thu hồi.','info')}refresh()},30000);
  function applyGo(){var m=/^#go-(pos|settings|counter)$/.exec(location.hash);if(!m)return;history.replaceState(null,'',location.pathname+location.search);next=m[1];if(isStaff())proceed()}
  if(PAGE){var Q=new URLSearchParams(location.search);openGate(Q.get('next')||null,Q.get('v')||null)}
  else{if(location.hash==='#staff')openGate(null,'s-login');setTimeout(applyGo,400)}
  window.addEventListener('hashchange',function(){if(location.hash==='#staff')openGate(null,'s-login');else if(!PAGE)applyGo()});
})();
