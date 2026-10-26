from django.db import migrations

FORWARD = """
CREATE OR REPLACE FUNCTION activity_auditevent_append_only() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'activity_auditevent is append-only (% rejected)', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER activity_auditevent_append_only
    BEFORE UPDATE OR DELETE ON activity_auditevent
    FOR EACH ROW EXECUTE FUNCTION activity_auditevent_append_only();
"""

REVERSE = """
DROP TRIGGER IF EXISTS activity_auditevent_append_only ON activity_auditevent;
DROP FUNCTION IF EXISTS activity_auditevent_append_only();
"""


class Migration(migrations.Migration):
    dependencies = [("activity", "0001_initial")]
    operations = [migrations.RunSQL(FORWARD, REVERSE)]
