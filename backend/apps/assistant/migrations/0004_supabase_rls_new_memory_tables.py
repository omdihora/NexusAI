from django.db import migrations


NEW_MEMORY_TABLES = [
    'memory_versions',
    'memory_embeddings',
    'memory_sources',
    'memory_operation_logs',
]


def apply_new_memory_tables_rls_and_pgvec(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    with schema_editor.connection.cursor() as cur:
        for tbl in NEW_MEMORY_TABLES:
            cur.execute(
                f"""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = '{tbl}') THEN
                        EXECUTE 'ALTER TABLE public."{tbl}" ENABLE ROW LEVEL SECURITY';
                        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                            EXECUTE 'REVOKE ALL ON TABLE public."{tbl}" FROM anon';
                        END IF;
                        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                            EXECUTE 'REVOKE ALL ON TABLE public."{tbl}" FROM authenticated';
                        END IF;
                    END IF;
                END
                $$;
                """
            )
        cur.execute(
            """
            DO $$
            BEGIN
                CREATE EXTENSION IF NOT EXISTS vector;
                IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector')
                   AND EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'memory_embeddings') THEN
                    EXECUTE 'ALTER TABLE public.memory_embeddings ADD COLUMN IF NOT EXISTS embedding_pgvec vector(512)';
                END IF;
            EXCEPTION WHEN OTHERS THEN
                NULL;
            END
            $$;
            """
        )


def noop_reverse(apps, schema_editor):
    return


class Migration(migrations.Migration):
    dependencies = [
        ('assistant', '0003_memoryembedding_memoryoperationlog_memorysource_and_more'),
    ]

    operations = [
        migrations.RunPython(apply_new_memory_tables_rls_and_pgvec, noop_reverse),
    ]
