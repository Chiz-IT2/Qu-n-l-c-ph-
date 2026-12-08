/* Cấu hình dùng chung cho MỌI thiết bị (điện thoại khách quét QR cũng đọc file này).
   Anon Key là khóa công khai, được phép để ở đây. TUYỆT ĐỐI không dán service-role key.
   Để trống = chạy chế độ demo trong trình duyệt (không đồng bộ giữa các máy). */
window.CAFF_CONFIG = {
  supabaseUrl: '',   // ví dụ: 'https://xxxx.supabase.co'
  supabaseKey: ''    // Anon / publishable key
};
