-- Copy of `noi_dung.stem`, so that searching the bank ignores case and accents
-- (the table collation is utf8mb4_unicode_ci; a JSON value is compared byte by byte).
-- Added nullable, filled from the questions that exist, then made required.
ALTER TABLE `cau_hoi` ADD COLUMN `de_bai` TEXT NULL;

UPDATE `cau_hoi` SET `de_bai` = JSON_UNQUOTE(JSON_EXTRACT(`noi_dung`, '$.stem'));

ALTER TABLE `cau_hoi` MODIFY `de_bai` TEXT NOT NULL;
