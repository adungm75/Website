import { z } from 'zod';

/** `CAU_HINH_TRUONG.loai_truong`: chosen once per installation, drives the wording of the UI. */
export const SCHOOL_TYPES = ['dai_hoc', 'pho_thong'] as const;
export const schoolTypeSchema = z.enum(SCHOOL_TYPES);
export type SchoolType = z.infer<typeof schoolTypeSchema>;

/** `NGUOI_DUNG.vai_tro`: new accounts are learners; an administrator grants the teacher role. */
export const ROLES = ['nguoi_hoc', 'nguoi_day', 'quan_tri'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const DEFAULT_SYSTEM_NAME = 'Thi trắc nghiệm';
export const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';
