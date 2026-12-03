-- A card as a unit of parallel work (MI-109): the session holding it names the branch it works on,
-- and a worktree or sandbox when it has one, for as long as it holds it; and a pull request that
-- names the card says whether it is a draft and how its checks stand, as GitHub's check suites
-- report them (cloud/github.mjs). Nothing here moves a card.

alter table app.card_claims
  add column branch text not null default '' check (char_length(branch) <= 200),
  add column worktree text not null default '' check (char_length(worktree) <= 200);

alter table app.card_links
  add column draft boolean not null default false,
  -- A pull request's checks, the last suite reported: '', pending, passing or failing.
  add column checks text not null default '' check (checks in ('', 'pending', 'passing', 'failing'));
