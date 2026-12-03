-- MI-136: a user reads when the notifications last told them of something (app.notified.at), so
-- that Account → Notifications marks a device nothing reached for days while news went out. Their
-- own rows alone, and only to read: the job (as the owner) keeps writing them.
create policy notified_own on app.notified for select to mem_island_app using (user_id = app.uid());
grant select on app.notified to mem_island_app;
