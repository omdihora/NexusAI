from django.db import migrations

DEVICE_PROTECTED_TABLES = [
    'user_devices',
    'user_sessions',
    'login_history',
    'analytics_emaildeliverylog',
    'analytics_websearchlog',
]


def apply_device_postgres_rls(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    with schema_editor.connection.cursor() as cur:
        for tbl in DEVICE_PROTECTED_TABLES:
            if not tbl.replace('_', '').isalnum():
                continue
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
        ('accounts', '0012_userdevice_usersession_loginhistory_and_more'),
        ('analytics', '0010_platformsettings_device_retention_days'),
    ]

    operations = [
        migrations.RunPython(apply_device_postgres_rls, noop_reverse),
    ]
