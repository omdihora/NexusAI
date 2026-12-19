from django.db import migrations


INTERVIEW_TABLES = [
    'interview_sessions',
    'interview_questions',
    'interview_answers',
    'interview_coaching_events',
    'interview_reports',
    'interview_recordings',
]


def apply_interview_rls(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    with schema_editor.connection.cursor() as cur:
        for tbl in INTERVIEW_TABLES:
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


def noop_reverse(apps, schema_editor):
    return


class Migration(migrations.Migration):
    dependencies = [
        ('interviews', '0001_initial'),
    ]

    operations = [
        migrations.RunPython(apply_interview_rls, noop_reverse),
    ]
