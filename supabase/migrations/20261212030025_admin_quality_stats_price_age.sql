-- P5.5: a price's age counts from its last confirmation, or its observation date when none was
-- recorded (489 of the 528 dev observations have no last_confirmed_on).
do $fix$
declare
  v_def text := pg_get_functiondef('private.admin_quality_stats(integer)'::regprocedure);
begin
  v_def := replace(v_def, 'last_confirmed_on <', 'coalesce(last_confirmed_on, observed_on) <');
  v_def := replace(v_def, 'last_confirmed_on >=', 'coalesce(last_confirmed_on, observed_on) >=');
  execute v_def;
end
$fix$;
