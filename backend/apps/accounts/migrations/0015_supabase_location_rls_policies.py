from django.db import migrations


def apply_location_postgres_rls(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    with schema_editor.connection.cursor() as cur:
        cur.execute(
            """
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'login_locations') THEN
                    EXECUTE 'ALTER TABLE public."login_locations" ENABLE ROW LEVEL SECURITY';
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                        EXECUTE 'REVOKE ALL ON TABLE public."login_locations" FROM anon';
                    END IF;
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                        EXECUTE 'REVOKE ALL ON TABLE public."login_locations" FROM authenticated';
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
        ('accounts', '0014_userprofile_location_consent_status_and_more'),
        ('analytics', '0012_platformsettings_location_retention_days'),
    ]

    operations = [
        migrations.RunPython(apply_location_postgres_rls, noop_reverse),
    ]
