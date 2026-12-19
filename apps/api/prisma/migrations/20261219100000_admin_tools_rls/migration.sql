-- Viết tay: bật Row Level Security cho ba bảng của migration admin_tools.
--
-- Trên Supabase, bảng trong schema `public` có thể được đọc và ghi qua Data API bằng
-- publishable key, mà key này ai cũng lấy được. `admin_audit_logs` chứa IP và thao tác của
-- Admin nên càng không được để lộ. Backend kết nối bằng role sở hữu bảng nên RLS không chặn
-- nó; không tạo policy nào thì Data API không đọc hay ghi được gì.
--
-- Là migration riêng, không sửa admin_tools, vì database đã chạy admin_tools sẽ không
-- chạy lại file đó. Trên PostgreSQL thường, migration này không đổi hành vi của ứng dụng.

ALTER TABLE "admin_audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "announcements"    ENABLE ROW LEVEL SECURITY;
ALTER TABLE "banners"          ENABLE ROW LEVEL SECURITY;

-- Lớp thứ hai: thu hồi quyền của hai role mà Data API sử dụng, nếu chúng tồn tại
-- (chỉ có trên Supabase).
DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE admin_audit_logs, announcements, banners FROM %I',
        api_role
      );
    END IF;
  END LOOP;
END
$$;
