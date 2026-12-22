from django.db import migrations


VOICE_TABLES = [
    'voice_challenges',
    'voice_verification_logs',
    'voice_settings',
]


def apply_voice_rls(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    with schema_editor.connection.cursor() as cur:
        for tbl in VOICE_TABLES:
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
        ('accounts', '0019_voiceprofile_created_at_and_more'),
    ]

    operations = [
        migrations.RunPython(apply_voice_rls, noop_reverse),
    ]
