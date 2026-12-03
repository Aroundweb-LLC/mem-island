-- The memory's budget is the core's limit, in tokens (ADR-28, MI-152), where it was a number of
-- characters (10,000 to 400,000, 100,000 by default): what a project's owners set in characters
-- would mean far more as tokens, so the stored budgets go and the default (8,000 tokens) applies,
-- until its owners set one on the Memory page. The order stays.

update app.projects set memory = memory - 'budget' where memory ? 'budget';
