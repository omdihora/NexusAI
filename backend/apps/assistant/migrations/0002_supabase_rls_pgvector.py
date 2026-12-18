from django.db import migrations


ASSISTANT_TABLES = [
    'assistant_profiles',
    'user_preferences',
    'consent_preferences',
    'user_memories',
    'conversation_summaries',
    'user_goals',
    'goal_milestones',
    'user_habits',
    'habit_logs',
    'user_routines',
    'routine_tasks',
    'daily_activities',
    'reminders',
    'reminder_deliveries',
    'journal_entries',
    'productivity_summaries',
    'notifications_notification',
]


def apply_assistant_postgres_rls_and_indexes(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    with schema_editor.connection.cursor() as cur:
        for tbl in ASSISTANT_TABLES:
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
        # Optional pgvector column & GIN full-text index on user_memories when Supabase supports vector extension
        cur.execute(
            """
            DO $$
            BEGIN
                CREATE EXTENSION IF NOT EXISTS vector;
                IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector') THEN
                    EXECUTE 'ALTER TABLE public.user_memories ADD COLUMN IF NOT EXISTS embedding_pgvec vector(512)';
                END IF;
            EXCEPTION WHEN OTHERS THEN
                NULL;
            END
            $$;
            """
        )
        cur.execute(
            """
            DO $$
            BEGIN
                EXECUTE 'CREATE INDEX IF NOT EXISTS user_memories_fts_idx ON public.user_memories USING GIN (to_tsvector(''simple'', coalesce(content, '''') || '' '' || coalesce(category, '''') || '' '' || coalesce(memory_key, '''')))';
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
        ('assistant', '0001_initial'),
        ('notifications', '0002_notification_action_url_notification_category_and_more'),
    ]

    operations = [
        migrations.RunPython(apply_assistant_postgres_rls_and_indexes, noop_reverse),
    ]
