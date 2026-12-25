-- Supabase SQL Editor, role quản trị. Chỉ đọc. Kỳ vọng 56 bảng public và 11 bảng lưu trữ.
BEGIN READ ONLY;
SELECT version_num FROM public.alembic_version;
SELECT n.nspname AS schema_name, count(*) AS tables,
       pg_size_pretty(sum(pg_total_relation_size(c.oid))::bigint) AS size_with_indexes
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','lms_archive_0051') AND c.relkind IN ('r','p')
GROUP BY 1;
SELECT count(*) AS decks_with_retired_org FROM public.card_sets WHERE org_id IS NOT NULL;
SELECT rolname, has_schema_privilege(rolname, 'lms_archive_0051', 'USAGE') AS archive_access
FROM pg_roles WHERE rolname IN ('anon','authenticated');
SELECT n.nspname AS schema_name, c.relname AS table_name,
       s.n_live_tup AS estimated_rows, pg_size_pretty(pg_total_relation_size(c.oid)) AS size_with_indexes,
       (SELECT count(*) FROM pg_constraint f WHERE f.contype='f' AND f.confrelid=c.oid) AS incoming_fks
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
LEFT JOIN pg_stat_user_tables s ON s.relid=c.oid
WHERE n.nspname IN ('public','lms_archive_0051') AND c.relkind IN ('r','p')
ORDER BY 1,2;
COMMIT;
