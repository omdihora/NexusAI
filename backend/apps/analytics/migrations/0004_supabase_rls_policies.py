from django.db import migrations


PROTECTED_TABLES = [
    'analytics_useractivityevent',
    'analytics_adminauditlog',
    'analytics_apiusagerecord',
    'analytics_platformsettings',
    'accounts_userprofile',
    'accounts_usersessionmeta',
    'accounts_facetemplate',
    'accounts_passkeycredential',
    'accounts_auditlog',
    'accounts_passwordresettoken',
    'core_conversation',
    'core_message',
    'core_conversationattachment',
    'core_attachmentvisualasset',
    'knowledge_base_knowledgedocument',
    'knowledge_base_documentchunk',
]


def apply_postgres_rls(apps, schema_editor):
    if schema_editor.connection.vendor != 'postgresql':
        return
    with schema_editor.connection.cursor() as cur:
        for tbl in PROTECTED_TABLES:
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
        ('analytics', '0003_useractivityevent_analytics_u_user_id_5d84e7_idx_and_more'),
        ('accounts', '0008_userprofile_search_analytics_consent_and_more'),
        ('core', '0005_conversation_shared_with_admin'),
    ]

    operations = [
        migrations.RunPython(apply_postgres_rls, noop_reverse),
    ]
