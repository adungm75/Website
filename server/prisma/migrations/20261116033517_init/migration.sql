-- CreateTable
CREATE TABLE `cau_hinh_truong` (
    `id` VARCHAR(191) NOT NULL DEFAULT 'default',
    `ten_truong` VARCHAR(191) NOT NULL,
    `loai_truong` ENUM('dai_hoc', 'pho_thong') NOT NULL,
    `mui_gio` VARCHAR(191) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    `ten_he_thong` VARCHAR(191) NOT NULL DEFAULT 'Thi trắc nghiệm',
    `logo` VARCHAR(191) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `nguoi_dung` (
    `id` VARCHAR(191) NOT NULL,
    `ho_ten` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NULL,
    `email_da_xac_minh` BOOLEAN NOT NULL DEFAULT false,
    `so_dien_thoai` VARCHAR(191) NULL,
    `sdt_da_xac_minh` BOOLEAN NOT NULL DEFAULT false,
    `anh_dai_dien` TEXT NULL,
    `vai_tro` ENUM('nguoi_hoc', 'nguoi_day', 'quan_tri') NOT NULL DEFAULT 'nguoi_hoc',
    `ma_so` VARCHAR(191) NULL,
    `lop_goc` VARCHAR(191) NULL,
    `ngay_sinh` DATE NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cap_nhat_luc` DATETIME(3) NOT NULL,

    UNIQUE INDEX `nguoi_dung_email_key`(`email`),
    UNIQUE INDEX `nguoi_dung_so_dien_thoai_key`(`so_dien_thoai`),
    UNIQUE INDEX `nguoi_dung_ma_so_key`(`ma_so`),
    INDEX `nguoi_dung_lop_goc_idx`(`lop_goc`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tai_khoan_lien_ket` (
    `id` VARCHAR(191) NOT NULL,
    `nguoi_dung_id` VARCHAR(191) NOT NULL,
    `nha_cung_cap` VARCHAR(191) NOT NULL,
    `ma_ngoai` VARCHAR(191) NOT NULL,
    `mat_khau_hash` VARCHAR(191) NULL,
    `access_token` TEXT NULL,
    `refresh_token` TEXT NULL,
    `id_token` TEXT NULL,
    `access_token_het_han` DATETIME(3) NULL,
    `refresh_token_het_han` DATETIME(3) NULL,
    `pham_vi` VARCHAR(191) NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cap_nhat_luc` DATETIME(3) NOT NULL,

    INDEX `tai_khoan_lien_ket_nguoi_dung_id_idx`(`nguoi_dung_id`),
    UNIQUE INDEX `tai_khoan_lien_ket_nha_cung_cap_ma_ngoai_key`(`nha_cung_cap`, `ma_ngoai`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `phien_dang_nhap` (
    `id` VARCHAR(191) NOT NULL,
    `nguoi_dung_id` VARCHAR(191) NOT NULL,
    `token` VARCHAR(191) NOT NULL,
    `het_han_luc` DATETIME(3) NOT NULL,
    `dia_chi_ip` VARCHAR(191) NULL,
    `trinh_duyet` TEXT NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cap_nhat_luc` DATETIME(3) NOT NULL,

    UNIQUE INDEX `phien_dang_nhap_token_key`(`token`),
    INDEX `phien_dang_nhap_nguoi_dung_id_idx`(`nguoi_dung_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ma_xac_minh` (
    `id` VARCHAR(191) NOT NULL,
    `dinh_danh` VARCHAR(191) NOT NULL,
    `gia_tri` TEXT NOT NULL,
    `het_han_luc` DATETIME(3) NOT NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cap_nhat_luc` DATETIME(3) NOT NULL,

    INDEX `ma_xac_minh_dinh_danh_idx`(`dinh_danh`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `dong_y` (
    `id` VARCHAR(191) NOT NULL,
    `nguoi_hoc_id` VARCHAR(191) NOT NULL,
    `nguoi_dong_y` ENUM('ban_than', 'phu_huynh') NOT NULL,
    `ho_ten_nguoi_dong_y` VARCHAR(191) NULL,
    `quan_he` VARCHAR(191) NULL,
    `email_nguoi_dong_y` VARCHAR(191) NULL,
    `cach_xac_nhan` ENUM('man_hinh', 'email') NOT NULL,
    `token_hash` VARCHAR(191) NULL,
    `token_het_han` DATETIME(3) NULL,
    `luc` DATETIME(3) NULL,
    `rut_luc` DATETIME(3) NULL,
    `noi_dung_phien_ban` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `dong_y_token_hash_key`(`token_hash`),
    INDEX `dong_y_nguoi_hoc_id_idx`(`nguoi_hoc_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `nam_hoc` (
    `id` VARCHAR(191) NOT NULL,
    `ten` VARCHAR(191) NOT NULL,
    `bat_dau` DATE NOT NULL,
    `ket_thuc` DATE NOT NULL,

    UNIQUE INDEX `nam_hoc_ten_key`(`ten`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `hoc_ky` (
    `id` VARCHAR(191) NOT NULL,
    `nam_hoc_id` VARCHAR(191) NOT NULL,
    `ten` VARCHAR(191) NOT NULL,
    `bat_dau` DATE NOT NULL,
    `ket_thuc` DATE NOT NULL,
    `trang_thai` ENUM('dang_hoc', 'da_ket_thuc') NOT NULL DEFAULT 'dang_hoc',

    UNIQUE INDEX `hoc_ky_nam_hoc_id_ten_key`(`nam_hoc_id`, `ten`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mon_hoc` (
    `id` VARCHAR(191) NOT NULL,
    `ma_mon` VARCHAR(191) NOT NULL,
    `ten_mon` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `mon_hoc_ma_mon_key`(`ma_mon`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lop_hoc` (
    `id` VARCHAR(191) NOT NULL,
    `hoc_ky_id` VARCHAR(191) NOT NULL,
    `mon_hoc_id` VARCHAR(191) NOT NULL,
    `ten_lop` VARCHAR(191) NOT NULL,
    `nguoi_day_id` VARCHAR(191) NOT NULL,
    `ma_tham_gia` VARCHAR(8) NOT NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `lop_hoc_ma_tham_gia_key`(`ma_tham_gia`),
    INDEX `lop_hoc_hoc_ky_id_idx`(`hoc_ky_id`),
    INDEX `lop_hoc_nguoi_day_id_idx`(`nguoi_day_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `thanh_vien_lop` (
    `lop_id` VARCHAR(191) NOT NULL,
    `nguoi_hoc_id` VARCHAR(191) NOT NULL,
    `them_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `thanh_vien_lop_nguoi_hoc_id_idx`(`nguoi_hoc_id`),
    PRIMARY KEY (`lop_id`, `nguoi_hoc_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cau_hoi` (
    `id` VARCHAR(191) NOT NULL,
    `mon_hoc_id` VARCHAR(191) NOT NULL,
    `loai` ENUM('mot_dap_an', 'nhieu_dap_an', 'keo_tha', 'noi_cap') NOT NULL,
    `noi_dung` JSON NOT NULL,
    `dap_an` JSON NOT NULL,
    `diem_mac_dinh` DOUBLE NOT NULL DEFAULT 1,
    `muc_do` ENUM('de', 'trung_binh', 'kho') NULL,
    `chuong` VARCHAR(191) NULL,
    `nguon` ENUM('soan_tay', 'nhap_file', 'ai') NOT NULL DEFAULT 'soan_tay',
    `nguoi_tao_id` VARCHAR(191) NOT NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `xoa_luc` DATETIME(3) NULL,

    INDEX `cau_hoi_mon_hoc_id_xoa_luc_idx`(`mon_hoc_id`, `xoa_luc`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `de_thi` (
    `id` VARCHAR(191) NOT NULL,
    `mon_hoc_id` VARCHAR(191) NOT NULL,
    `tieu_de` VARCHAR(191) NOT NULL,
    `mo_ta` TEXT NULL,
    `trang_thai` ENUM('nhap', 'san_sang') NOT NULL DEFAULT 'nhap',
    `nguoi_tao_id` VARCHAR(191) NOT NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `de_thi_mon_hoc_id_idx`(`mon_hoc_id`),
    INDEX `de_thi_nguoi_tao_id_idx`(`nguoi_tao_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `de_thi_cau_hoi` (
    `de_thi_id` VARCHAR(191) NOT NULL,
    `cau_hoi_id` VARCHAR(191) NOT NULL,
    `thu_tu` INTEGER NOT NULL,
    `diem` DOUBLE NOT NULL,

    INDEX `de_thi_cau_hoi_cau_hoi_id_idx`(`cau_hoi_id`),
    PRIMARY KEY (`de_thi_id`, `cau_hoi_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ca_thi` (
    `id` VARCHAR(191) NOT NULL,
    `de_thi_id` VARCHAR(191) NOT NULL,
    `lop_id` VARCHAR(191) NOT NULL,
    `tieu_de` VARCHAR(191) NOT NULL,
    `giao_luc` DATETIME(3) NULL,
    `mo_luc` DATETIME(3) NOT NULL,
    `dong_luc` DATETIME(3) NOT NULL,
    `thoi_luong_phut` INTEGER NOT NULL,
    `vao_muon_du_gio` BOOLEAN NOT NULL DEFAULT true,
    `so_lan_lam` INTEGER NOT NULL DEFAULT 1,
    `cau_hinh` JSON NOT NULL,
    `da_thong_bao_giao` BOOLEAN NOT NULL DEFAULT false,
    `da_thong_bao_sap_mo` BOOLEAN NOT NULL DEFAULT false,
    `huy_luc` DATETIME(3) NULL,
    `nguoi_tao_id` VARCHAR(191) NOT NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ca_thi_mo_luc_dong_luc_idx`(`mo_luc`, `dong_luc`),
    INDEX `ca_thi_lop_id_idx`(`lop_id`),
    INDEX `ca_thi_de_thi_id_idx`(`de_thi_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bai_thi` (
    `id` VARCHAR(191) NOT NULL,
    `ca_thi_id` VARCHAR(191) NOT NULL,
    `nguoi_hoc_id` VARCHAR(191) NOT NULL,
    `lan_thu` INTEGER NOT NULL DEFAULT 1,
    `trang_thai` ENUM('dang_lam', 'da_nop', 'bi_dung') NOT NULL DEFAULT 'dang_lam',
    `so_vi_pham` INTEGER NOT NULL DEFAULT 0,
    `hoan_vi` JSON NOT NULL,
    `thiet_bi` ENUM('may_tinh', 'dien_thoai') NOT NULL,
    `camera_bat` BOOLEAN NOT NULL DEFAULT false,
    `bat_dau_luc` DATETIME(3) NOT NULL,
    `han_nop_luc` DATETIME(3) NOT NULL,
    `nop_luc` DATETIME(3) NULL,
    `cach_nop` ENUM('nguoi_hoc', 'het_gio', 'may_chu', 'dung_bai') NULL,
    `dong_y_luc` DATETIME(3) NULL,
    `diem` DOUBLE NULL,
    `diem_toi_da` DOUBLE NULL,
    `phut_cong_them` INTEGER NOT NULL DEFAULT 0,
    `lan_tin_hieu_cuoi` DATETIME(3) NULL,

    INDEX `bai_thi_nguoi_hoc_id_idx`(`nguoi_hoc_id`),
    INDEX `bai_thi_trang_thai_han_nop_luc_idx`(`trang_thai`, `han_nop_luc`),
    UNIQUE INDEX `bai_thi_ca_thi_id_nguoi_hoc_id_lan_thu_key`(`ca_thi_id`, `nguoi_hoc_id`, `lan_thu`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tra_loi` (
    `bai_thi_id` VARCHAR(191) NOT NULL,
    `cau_hoi_id` VARCHAR(191) NOT NULL,
    `tra_loi` JSON NOT NULL,
    `luu_luc` DATETIME(3) NOT NULL,
    `diem` DOUBLE NULL,
    `danh_dau_xem_lai` BOOLEAN NOT NULL DEFAULT false,

    INDEX `tra_loi_cau_hoi_id_idx`(`cau_hoi_id`),
    PRIMARY KEY (`bai_thi_id`, `cau_hoi_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vi_pham` (
    `id` VARCHAR(191) NOT NULL,
    `bai_thi_id` VARCHAR(191) NOT NULL,
    `loai` CHAR(2) NOT NULL,
    `duoc_tinh` BOOLEAN NOT NULL,
    `muc` TINYINT NULL,
    `thoi_diem` DATETIME(3) NOT NULL,
    `chi_tiet` JSON NULL,
    `anh_chup` VARCHAR(191) NULL,
    `xu_ly` ENUM('chua', 'da_go') NOT NULL DEFAULT 'chua',
    `go_boi` VARCHAR(191) NULL,
    `go_luc` DATETIME(3) NULL,
    `ly_do_go` TEXT NULL,

    INDEX `vi_pham_bai_thi_id_thoi_diem_idx`(`bai_thi_id`, `thoi_diem`),
    INDEX `vi_pham_go_boi_idx`(`go_boi`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cau_hinh_giam_sat` (
    `khoa` VARCHAR(191) NOT NULL,
    `gia_tri` JSON NOT NULL,

    PRIMARY KEY (`khoa`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ban_nhap` (
    `id` VARCHAR(191) NOT NULL,
    `nguoi_tao_id` VARCHAR(191) NOT NULL,
    `mon_hoc_id` VARCHAR(191) NOT NULL,
    `nguon` ENUM('dan', 'word', 'excel', 'ai') NOT NULL,
    `du_lieu_goc` MEDIUMTEXT NULL,
    `noi_dung` JSON NOT NULL,
    `loi` JSON NULL,
    `trang_thai` ENUM('nhap', 'da_tao_de', 'huy') NOT NULL DEFAULT 'nhap',
    `de_thi_id` VARCHAR(191) NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ban_nhap_nguoi_tao_id_trang_thai_idx`(`nguoi_tao_id`, `trang_thai`),
    INDEX `ban_nhap_mon_hoc_id_idx`(`mon_hoc_id`),
    INDEX `ban_nhap_de_thi_id_idx`(`de_thi_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `phien_ai` (
    `id` VARCHAR(191) NOT NULL,
    `nguoi_day_id` VARCHAR(191) NOT NULL,
    `tieu_de` VARCHAR(191) NOT NULL,
    `tin_nhan` JSON NOT NULL,
    `so_luot` INTEGER NOT NULL DEFAULT 0,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `cap_nhat_luc` DATETIME(3) NOT NULL,

    INDEX `phien_ai_nguoi_day_id_cap_nhat_luc_idx`(`nguoi_day_id`, `cap_nhat_luc`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `thong_bao` (
    `id` VARCHAR(191) NOT NULL,
    `nguoi_nhan_id` VARCHAR(191) NOT NULL,
    `loai` VARCHAR(191) NOT NULL,
    `tieu_de` VARCHAR(191) NOT NULL,
    `noi_dung` TEXT NOT NULL,
    `lien_ket` VARCHAR(191) NULL,
    `da_doc` BOOLEAN NOT NULL DEFAULT false,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `thong_bao_nguoi_nhan_id_da_doc_tao_luc_idx`(`nguoi_nhan_id`, `da_doc`, `tao_luc`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `dang_ky_day` (
    `id` VARCHAR(191) NOT NULL,
    `nguoi_dung_id` VARCHAR(191) NOT NULL,
    `endpoint` VARCHAR(512) NOT NULL,
    `p256dh` VARCHAR(191) NOT NULL,
    `auth` VARCHAR(191) NOT NULL,
    `thiet_bi` VARCHAR(191) NULL,
    `tao_luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `dang_ky_day_endpoint_key`(`endpoint`),
    INDEX `dang_ky_day_nguoi_dung_id_idx`(`nguoi_dung_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `nhat_ky` (
    `id` VARCHAR(191) NOT NULL,
    `nguoi_thuc_hien_id` VARCHAR(191) NULL,
    `hanh_dong` VARCHAR(191) NOT NULL,
    `doi_tuong` VARCHAR(191) NOT NULL,
    `doi_tuong_id` VARCHAR(191) NULL,
    `chi_tiet` JSON NULL,
    `luc` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `nhat_ky_luc_idx`(`luc`),
    INDEX `nhat_ky_nguoi_thuc_hien_id_luc_idx`(`nguoi_thuc_hien_id`, `luc`),
    INDEX `nhat_ky_hanh_dong_luc_idx`(`hanh_dong`, `luc`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `tai_khoan_lien_ket` ADD CONSTRAINT `tai_khoan_lien_ket_nguoi_dung_id_fkey` FOREIGN KEY (`nguoi_dung_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `phien_dang_nhap` ADD CONSTRAINT `phien_dang_nhap_nguoi_dung_id_fkey` FOREIGN KEY (`nguoi_dung_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dong_y` ADD CONSTRAINT `dong_y_nguoi_hoc_id_fkey` FOREIGN KEY (`nguoi_hoc_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `hoc_ky` ADD CONSTRAINT `hoc_ky_nam_hoc_id_fkey` FOREIGN KEY (`nam_hoc_id`) REFERENCES `nam_hoc`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lop_hoc` ADD CONSTRAINT `lop_hoc_hoc_ky_id_fkey` FOREIGN KEY (`hoc_ky_id`) REFERENCES `hoc_ky`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lop_hoc` ADD CONSTRAINT `lop_hoc_mon_hoc_id_fkey` FOREIGN KEY (`mon_hoc_id`) REFERENCES `mon_hoc`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lop_hoc` ADD CONSTRAINT `lop_hoc_nguoi_day_id_fkey` FOREIGN KEY (`nguoi_day_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `thanh_vien_lop` ADD CONSTRAINT `thanh_vien_lop_lop_id_fkey` FOREIGN KEY (`lop_id`) REFERENCES `lop_hoc`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `thanh_vien_lop` ADD CONSTRAINT `thanh_vien_lop_nguoi_hoc_id_fkey` FOREIGN KEY (`nguoi_hoc_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cau_hoi` ADD CONSTRAINT `cau_hoi_mon_hoc_id_fkey` FOREIGN KEY (`mon_hoc_id`) REFERENCES `mon_hoc`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cau_hoi` ADD CONSTRAINT `cau_hoi_nguoi_tao_id_fkey` FOREIGN KEY (`nguoi_tao_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `de_thi` ADD CONSTRAINT `de_thi_mon_hoc_id_fkey` FOREIGN KEY (`mon_hoc_id`) REFERENCES `mon_hoc`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `de_thi` ADD CONSTRAINT `de_thi_nguoi_tao_id_fkey` FOREIGN KEY (`nguoi_tao_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `de_thi_cau_hoi` ADD CONSTRAINT `de_thi_cau_hoi_de_thi_id_fkey` FOREIGN KEY (`de_thi_id`) REFERENCES `de_thi`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `de_thi_cau_hoi` ADD CONSTRAINT `de_thi_cau_hoi_cau_hoi_id_fkey` FOREIGN KEY (`cau_hoi_id`) REFERENCES `cau_hoi`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ca_thi` ADD CONSTRAINT `ca_thi_de_thi_id_fkey` FOREIGN KEY (`de_thi_id`) REFERENCES `de_thi`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ca_thi` ADD CONSTRAINT `ca_thi_lop_id_fkey` FOREIGN KEY (`lop_id`) REFERENCES `lop_hoc`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ca_thi` ADD CONSTRAINT `ca_thi_nguoi_tao_id_fkey` FOREIGN KEY (`nguoi_tao_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bai_thi` ADD CONSTRAINT `bai_thi_ca_thi_id_fkey` FOREIGN KEY (`ca_thi_id`) REFERENCES `ca_thi`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bai_thi` ADD CONSTRAINT `bai_thi_nguoi_hoc_id_fkey` FOREIGN KEY (`nguoi_hoc_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tra_loi` ADD CONSTRAINT `tra_loi_bai_thi_id_fkey` FOREIGN KEY (`bai_thi_id`) REFERENCES `bai_thi`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tra_loi` ADD CONSTRAINT `tra_loi_cau_hoi_id_fkey` FOREIGN KEY (`cau_hoi_id`) REFERENCES `cau_hoi`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vi_pham` ADD CONSTRAINT `vi_pham_bai_thi_id_fkey` FOREIGN KEY (`bai_thi_id`) REFERENCES `bai_thi`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vi_pham` ADD CONSTRAINT `vi_pham_go_boi_fkey` FOREIGN KEY (`go_boi`) REFERENCES `nguoi_dung`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ban_nhap` ADD CONSTRAINT `ban_nhap_nguoi_tao_id_fkey` FOREIGN KEY (`nguoi_tao_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ban_nhap` ADD CONSTRAINT `ban_nhap_mon_hoc_id_fkey` FOREIGN KEY (`mon_hoc_id`) REFERENCES `mon_hoc`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ban_nhap` ADD CONSTRAINT `ban_nhap_de_thi_id_fkey` FOREIGN KEY (`de_thi_id`) REFERENCES `de_thi`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `phien_ai` ADD CONSTRAINT `phien_ai_nguoi_day_id_fkey` FOREIGN KEY (`nguoi_day_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `thong_bao` ADD CONSTRAINT `thong_bao_nguoi_nhan_id_fkey` FOREIGN KEY (`nguoi_nhan_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dang_ky_day` ADD CONSTRAINT `dang_ky_day_nguoi_dung_id_fkey` FOREIGN KEY (`nguoi_dung_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `nhat_ky` ADD CONSTRAINT `nhat_ky_nguoi_thuc_hien_id_fkey` FOREIGN KEY (`nguoi_thuc_hien_id`) REFERENCES `nguoi_dung`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
