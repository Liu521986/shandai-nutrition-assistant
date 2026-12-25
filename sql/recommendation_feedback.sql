-- Structured user feedback for recommendation learning.
begin;

alter table public.takeout_feedback add column if not exists taste_rating smallint check (taste_rating is null or taste_rating between 1 and 5);
alter table public.takeout_feedback add column if not exists portion_rating smallint check (portion_rating is null or portion_rating between 1 and 5);
alter table public.takeout_feedback add column if not exists value_rating smallint check (value_rating is null or value_rating between 1 and 5);
alter table public.takeout_feedback add column if not exists health_fit_rating smallint check (health_fit_rating is null or health_fit_rating between 1 and 5);
alter table public.takeout_feedback add column if not exists delivery_rating smallint check (delivery_rating is null or delivery_rating between 1 and 5);
alter table public.takeout_feedback add column if not exists would_order_again boolean;
alter table public.takeout_feedback add column if not exists comment text;

alter table public.meals add column if not exists feedback_taste smallint check (feedback_taste is null or feedback_taste between 1 and 5);
alter table public.meals add column if not exists feedback_portion smallint check (feedback_portion is null or feedback_portion between 1 and 5);
alter table public.meals add column if not exists feedback_match smallint check (feedback_match is null or feedback_match between 1 and 5);
alter table public.meals add column if not exists feedback_comment text;

commit;
