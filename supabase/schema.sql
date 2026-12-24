-- まちきっぷ：データベースの構造（2026-12-24 時点の本番の写し）
--
-- ・本番に流すファイルではない。空のデータベースに同じ構造を作るとき（自動テスト・作り直し）に使う
-- ・本番の構造を変えたら、同じプルリクエストでこのファイルも直す
-- ・権限は、サーバー（service_role）だけが読み書きする形で書いている
-- ・定期処理（cron）と画像の保存場所は、このファイルに入れていない。supabase/README.md を参照


-- ===== 表 =====

create table public.ai_reviews (
  id uuid default gen_random_uuid() not null,
  target_type text not null,
  target_id uuid not null,
  kind text not null,
  verdict text not null,
  items jsonb default '[]'::jsonb not null,
  source_hash text,
  model text not null,
  admin_decision text,
  decided_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table public.app_settings (
  key text not null,
  value text,
  updated_at timestamp with time zone default now() not null
);

create table public.coupon_redemptions (
  redemption_id uuid default gen_random_uuid() not null,
  coupon_id uuid,
  user_id uuid,
  store_id uuid,
  redeemed_at timestamp with time zone default now()
);

create table public.coupon_uses (
  id uuid default gen_random_uuid() not null,
  coupon_id uuid not null,
  line_user_id text not null,
  used_at timestamp with time zone default now() not null,
  ticket_order_id uuid
);

create table public.coupons (
  coupon_id uuid default gen_random_uuid() not null,
  store_id uuid,
  title character varying(255) not null,
  discount_detail text not null,
  valid_until timestamp with time zone not null,
  created_at timestamp with time zone default now()
);

create table public.event_attendances (
  id uuid default gen_random_uuid() not null,
  user_id uuid,
  event_id character varying(100) not null,
  checked_in_at timestamp with time zone default now()
);

create table public.event_sponsorships (
  id uuid default gen_random_uuid() not null,
  sponsor_id uuid not null,
  event_id uuid not null,
  tier text not null,
  amount_jpy integer not null,
  status text default 'pending'::text not null,
  payment_method text not null,
  stripe_session_id text,
  stripe_payment_intent_id text,
  stripe_invoice_id text,
  stripe_refund_id text,
  paid_at timestamp with time zone,
  refunded_at timestamp with time zone,
  follow_end_date date not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table public.job_genres (
  id uuid default gen_random_uuid() not null,
  name text not null,
  sort_order integer default 0 not null,
  is_active boolean default true not null,
  created_at timestamp with time zone default now() not null
);

create table public.job_page_deliveries (
  id uuid default gen_random_uuid() not null,
  event_id uuid not null,
  line_user_id text not null,
  sent_at timestamp with time zone,
  opened_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table public.job_posting_events (
  id uuid default gen_random_uuid() not null,
  posting_id uuid not null,
  line_user_id text,
  event_type text not null,
  delivery_id uuid,
  created_at timestamp with time zone default now() not null,
  ip_hash text
);

create table public.job_posting_reports (
  id uuid default gen_random_uuid() not null,
  posting_id uuid not null,
  message text not null,
  contact text,
  line_user_id text,
  ip_hash text,
  status text default 'open'::text not null,
  created_at timestamp with time zone default now() not null
);

create table public.job_postings (
  id uuid default gen_random_uuid() not null,
  sponsor_id uuid not null,
  genre_id uuid not null,
  title text not null,
  employment_type text not null,
  description text default ''::text not null,
  location text default ''::text not null,
  wage text default ''::text not null,
  working_hours text default ''::text not null,
  holidays text default ''::text not null,
  requirements text default ''::text not null,
  age_condition text default 'none'::text not null,
  age_upper_limit integer,
  age_reason text,
  apply_method text default 'url'::text not null,
  apply_target text default ''::text not null,
  status text default 'draft'::text not null,
  reject_reason text,
  pending_changes jsonb,
  revision_status text,
  revision_reject_reason text,
  revision_submitted_at timestamp with time zone,
  submitted_at timestamp with time zone,
  published_at timestamp with time zone,
  content_updated_at timestamp with time zone,
  expires_at timestamp with time zone,
  closed_at timestamp with time zone,
  closed_reason text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  image_path text,
  easy_summary text,
  easy_glossary jsonb,
  easy_generated_at timestamp with time zone,
  easy_source_hash text
);

create table public.job_questions (
  id uuid default gen_random_uuid() not null,
  posting_id uuid not null,
  question text not null,
  answer text,
  status text default 'question_review'::text not null,
  admin_note text,
  sender_hash text,
  created_at timestamp with time zone default now() not null,
  answered_at timestamp with time zone,
  published_at timestamp with time zone,
  updated_at timestamp with time zone default now() not null,
  screening_at timestamp with time zone
);

create table public.line_user_settings (
  line_user_id text not null,
  job_info_opt_out boolean default false not null,
  job_info_opt_out_at timestamp with time zone,
  updated_at timestamp with time zone default now() not null,
  job_view_mode text default 'explain'::text not null
);

create table public.live_events (
  id uuid default gen_random_uuid() not null,
  title text not null,
  venue text not null,
  starts_at timestamp with time zone not null,
  price_jpy integer not null,
  capacity integer,
  description text default ''::text not null,
  is_published boolean default true not null,
  created_at timestamp with time zone default now() not null,
  recruit_performers boolean default false not null,
  recruit_deadline timestamp with time zone,
  presale_start timestamp with time zone,
  general_sale_start timestamp with time zone,
  stream_url text,
  stream_alert_sent_at timestamp with time zone,
  stream_enabled boolean default false not null,
  recruit_notified_at timestamp with time zone,
  sale_notified_at timestamp with time zone,
  recruit_act_types text[] default ARRAY['band'::text, 'dj'::text, 'performance'::text, 'other'::text] not null,
  recruit_note text,
  cancelled_at timestamp with time zone,
  cancel_reason text,
  cancel_notify boolean default true not null,
  recruit_public_notified_at timestamp with time zone,
  recruit_sponsors boolean default false not null,
  sponsor_cap_corporate integer default 6 not null,
  sponsor_cap_store integer default 20 not null,
  ends_at timestamp with time zone,
  job_delivery_enabled boolean default false not null,
  job_delivery_timing text default 'after_event'::text not null,
  job_delivery_scheduled_at timestamp with time zone,
  job_delivery_sent_at timestamp with time zone,
  job_delivery_note text
);

create table public.partner_banner_extras (
  id uuid default gen_random_uuid() not null,
  name text not null,
  logo_path text,
  is_active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  banner_sort integer,
  website_url text
);

create table public.performer_applications (
  id uuid default gen_random_uuid() not null,
  sponsor_id uuid,
  applicant_email text not null,
  act_type text not null,
  act_name text not null,
  representative_name text not null,
  member_count integer not null,
  member_names text default ''::text not null,
  all_members_sponsor_confirmed boolean default false not null,
  event_id uuid,
  genre text default ''::text not null,
  links text default ''::text not null,
  message text default ''::text not null,
  status text default 'submitted'::text not null,
  admin_note text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  members jsonb default '[]'::jsonb not null,
  source text default 'mypage'::text not null,
  ip_hash text
);

create table public.rate_limit_hits (
  id bigint generated always as identity not null,
  key text not null,
  hit_at timestamp with time zone default now() not null
);

create table public.sponsor_assets (
  id uuid default gen_random_uuid() not null,
  sponsor_id uuid not null,
  industry text,
  address text,
  contact_note text,
  pr_material_status text default 'pending'::text not null,
  created_at timestamp with time zone default now() not null
);

create table public.sponsor_coupons (
  id uuid default gen_random_uuid() not null,
  shop_name text not null,
  benefit_title text not null,
  benefit_detail text not null,
  is_published boolean default true not null,
  is_used boolean default false not null,
  used_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  sponsor_id uuid,
  review_status text default 'approved'::text not null,
  review_note text,
  updated_at timestamp with time zone default now() not null
);

create table public.sponsor_inquiries (
  id uuid default gen_random_uuid() not null,
  sponsor_id uuid not null,
  kind text not null,
  message text not null,
  contact_name text,
  phone text,
  status text default 'open'::text not null,
  created_at timestamp with time zone default now() not null
);

create table public.sponsor_line_links (
  sponsor_id uuid not null,
  line_user_id text not null,
  display_name text,
  linked_at timestamp with time zone default now() not null
);

create table public.sponsor_link_tokens (
  token text not null,
  sponsor_id uuid not null,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table public.sponsors (
  id uuid default gen_random_uuid() not null,
  tier text not null,
  applicant_name text not null,
  display_name text not null,
  is_public boolean default true not null,
  email text not null,
  payment_method text default 'card'::text not null,
  stripe_customer_id text,
  stripe_subscription_id text,
  status text default 'pending'::text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  logo_path text,
  banner_name text,
  banner_sort integer,
  website_url text
);

create table public.stores (
  store_id uuid default gen_random_uuid() not null,
  store_name character varying(255) not null,
  area_name character varying(100) not null,
  pin_code character varying(10) not null,
  created_at timestamp with time zone default now()
);

create table public.ticket_orders (
  id uuid default gen_random_uuid() not null,
  event_id uuid not null,
  line_user_id text not null,
  display_name text,
  status text default 'pending'::text not null,
  amount_jpy integer not null,
  stripe_session_id text,
  paid_at timestamp with time zone,
  used_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  refunded_at timestamp with time zone,
  stripe_refund_id text,
  refund_notified_at timestamp with time zone,
  disputed_at timestamp with time zone
);

create table public.users (
  user_id uuid default gen_random_uuid() not null,
  line_user_id character varying(255) not null,
  display_name character varying(255),
  age_group character varying(50),
  region_type character varying(50) default 'local'::character varying,
  created_at timestamp with time zone default now()
);

create table public.workplace_visit_events (
  id uuid default gen_random_uuid() not null,
  visit_id uuid not null,
  event_type text not null,
  line_user_id text,
  delivery_id uuid,
  ip_hash text,
  created_at timestamp with time zone default now() not null
);

create table public.workplace_visits (
  id uuid default gen_random_uuid() not null,
  sponsor_id uuid not null,
  kind text not null,
  title text not null,
  description text default ''::text not null,
  slots jsonb default '[]'::jsonb not null,
  place_type text default 'onsite'::text not null,
  place text default ''::text not null,
  capacity_note text default ''::text not null,
  belongings text default ''::text not null,
  transport_note text default ''::text not null,
  safety_note text default ''::text not null,
  apply_deadline timestamp with time zone,
  apply_method text default 'email'::text not null,
  apply_target text default ''::text not null,
  status text default 'draft'::text not null,
  reject_reason text,
  rules_confirmed_at timestamp with time zone,
  submitted_at timestamp with time zone,
  published_at timestamp with time zone,
  cancelled_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);


-- ===== 主キー・一意・値の決まり・表どうしのつながり =====

alter table public.ai_reviews add constraint ai_reviews_pkey PRIMARY KEY (id);
alter table public.app_settings add constraint app_settings_pkey PRIMARY KEY (key);
alter table public.coupon_redemptions add constraint coupon_redemptions_pkey PRIMARY KEY (redemption_id);
alter table public.coupon_uses add constraint coupon_uses_pkey PRIMARY KEY (id);
alter table public.coupons add constraint coupons_pkey PRIMARY KEY (coupon_id);
alter table public.event_attendances add constraint event_attendances_pkey PRIMARY KEY (id);
alter table public.event_sponsorships add constraint event_sponsorships_pkey PRIMARY KEY (id);
alter table public.job_genres add constraint job_genres_pkey PRIMARY KEY (id);
alter table public.job_page_deliveries add constraint job_page_deliveries_pkey PRIMARY KEY (id);
alter table public.job_posting_events add constraint job_posting_events_pkey PRIMARY KEY (id);
alter table public.job_posting_reports add constraint job_posting_reports_pkey PRIMARY KEY (id);
alter table public.job_postings add constraint job_postings_pkey PRIMARY KEY (id);
alter table public.job_questions add constraint job_questions_pkey PRIMARY KEY (id);
alter table public.line_user_settings add constraint line_user_settings_pkey PRIMARY KEY (line_user_id);
alter table public.live_events add constraint live_events_pkey PRIMARY KEY (id);
alter table public.partner_banner_extras add constraint partner_banner_extras_pkey PRIMARY KEY (id);
alter table public.performer_applications add constraint performer_applications_pkey PRIMARY KEY (id);
alter table public.rate_limit_hits add constraint rate_limit_hits_pkey PRIMARY KEY (id);
alter table public.sponsor_assets add constraint sponsor_assets_pkey PRIMARY KEY (id);
alter table public.sponsor_coupons add constraint sponsor_coupons_pkey PRIMARY KEY (id);
alter table public.sponsor_inquiries add constraint sponsor_inquiries_pkey PRIMARY KEY (id);
alter table public.sponsor_line_links add constraint sponsor_line_links_pkey PRIMARY KEY (sponsor_id);
alter table public.sponsor_link_tokens add constraint sponsor_link_tokens_pkey PRIMARY KEY (token);
alter table public.sponsors add constraint sponsors_pkey PRIMARY KEY (id);
alter table public.stores add constraint stores_pkey PRIMARY KEY (store_id);
alter table public.ticket_orders add constraint ticket_orders_pkey PRIMARY KEY (id);
alter table public.users add constraint users_pkey PRIMARY KEY (user_id);
alter table public.workplace_visit_events add constraint workplace_visit_events_pkey PRIMARY KEY (id);
alter table public.workplace_visits add constraint workplace_visits_pkey PRIMARY KEY (id);
alter table public.coupon_redemptions add constraint unique_user_coupon UNIQUE (coupon_id, user_id);
alter table public.event_attendances add constraint unique_user_event UNIQUE (user_id, event_id);
alter table public.event_sponsorships add constraint event_sponsorships_stripe_invoice_id_key UNIQUE (stripe_invoice_id);
alter table public.event_sponsorships add constraint event_sponsorships_stripe_session_id_key UNIQUE (stripe_session_id);
alter table public.job_genres add constraint job_genres_name_key UNIQUE (name);
alter table public.job_page_deliveries add constraint job_page_deliveries_event_id_line_user_id_key UNIQUE (event_id, line_user_id);
alter table public.sponsors add constraint sponsors_stripe_subscription_id_key UNIQUE (stripe_subscription_id);
alter table public.ticket_orders add constraint ticket_orders_stripe_session_id_key UNIQUE (stripe_session_id);
alter table public.users add constraint users_line_user_id_key UNIQUE (line_user_id);
alter table public.ai_reviews add constraint ai_reviews_admin_decision_check CHECK ((admin_decision = ANY (ARRAY['approved'::text, 'rejected'::text])));
alter table public.ai_reviews add constraint ai_reviews_items_check CHECK ((jsonb_typeof(items) = 'array'::text));
alter table public.ai_reviews add constraint ai_reviews_kind_check CHECK ((kind = ANY (ARRAY['pre_check'::text, 'review'::text])));
alter table public.ai_reviews add constraint ai_reviews_model_check CHECK ((char_length(model) <= 100));
alter table public.ai_reviews add constraint ai_reviews_source_hash_check CHECK (((source_hash IS NULL) OR (source_hash ~ '^[0-9a-f]{64}$'::text)));
alter table public.ai_reviews add constraint ai_reviews_target_type_check CHECK ((target_type = ANY (ARRAY['job_posting'::text, 'job_question'::text, 'job_answer'::text, 'workplace_visit'::text])));
alter table public.ai_reviews add constraint ai_reviews_verdict_check CHECK ((verdict = ANY (ARRAY['ok'::text, 'needs_check'::text, 'ng'::text])));
alter table public.event_sponsorships add constraint event_sponsorships_amount_jpy_check CHECK ((amount_jpy > 0));
alter table public.event_sponsorships add constraint event_sponsorships_payment_method_check CHECK ((payment_method = ANY (ARRAY['card'::text, 'invoice'::text])));
alter table public.event_sponsorships add constraint event_sponsorships_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'canceled'::text, 'refunded'::text])));
alter table public.event_sponsorships add constraint event_sponsorships_tier_check CHECK ((tier = ANY (ARRAY['corporate'::text, 'store'::text])));
alter table public.job_genres add constraint job_genres_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 30)));
alter table public.job_posting_events add constraint job_posting_events_event_type_check CHECK ((event_type = ANY (ARRAY['view'::text, 'apply_click'::text])));
alter table public.job_posting_reports add constraint job_posting_reports_contact_check CHECK (((contact IS NULL) OR (char_length(contact) <= 200)));
alter table public.job_posting_reports add constraint job_posting_reports_message_check CHECK (((char_length(message) >= 1) AND (char_length(message) <= 1000)));
alter table public.job_posting_reports add constraint job_posting_reports_status_check CHECK ((status = ANY (ARRAY['open'::text, 'resolved'::text])));
alter table public.job_postings add constraint job_postings_age_check CHECK ((((age_condition = 'none'::text) AND (age_upper_limit IS NULL) AND (age_reason IS NULL)) OR ((age_condition = 'youth_regular_upper_limit'::text) AND (employment_type = '正社員'::text) AND ((age_upper_limit >= 16) AND (age_upper_limit <= 64)) AND (age_reason IS NOT NULL) AND ((char_length(btrim(age_reason)) >= 1) AND (char_length(btrim(age_reason)) <= 500)))));
alter table public.job_postings add constraint job_postings_age_condition_check CHECK ((age_condition = ANY (ARRAY['none'::text, 'youth_regular_upper_limit'::text])));
alter table public.job_postings add constraint job_postings_apply_method_check CHECK ((apply_method = ANY (ARRAY['url'::text, 'email'::text, 'phone'::text])));
alter table public.job_postings add constraint job_postings_apply_target_check CHECK ((char_length(apply_target) <= 500));
alter table public.job_postings add constraint job_postings_closed_reason_check CHECK ((closed_reason = ANY (ARRAY['manual'::text, 'expired'::text, 'contract_ended'::text])));
alter table public.job_postings add constraint job_postings_description_check CHECK ((char_length(description) <= 3000));
alter table public.job_postings add constraint job_postings_easy_glossary_check CHECK (((easy_glossary IS NULL) OR ((jsonb_typeof(easy_glossary) = 'array'::text) AND (jsonb_array_length(easy_glossary) <= 20))));
alter table public.job_postings add constraint job_postings_easy_source_hash_check CHECK (((easy_source_hash IS NULL) OR (easy_source_hash ~ '^[0-9a-f]{64}$'::text)));
alter table public.job_postings add constraint job_postings_easy_summary_check CHECK (((easy_summary IS NULL) OR (char_length(easy_summary) <= 300)));
alter table public.job_postings add constraint job_postings_employment_type_check CHECK ((employment_type = ANY (ARRAY['正社員'::text, '契約社員'::text, 'パート・アルバイト'::text, '派遣社員'::text, '業務委託'::text, 'その他'::text])));
alter table public.job_postings add constraint job_postings_holidays_check CHECK ((char_length(holidays) <= 300));
alter table public.job_postings add constraint job_postings_image_path_check CHECK (((image_path IS NULL) OR (image_path ~ '^jobs/[0-9a-f-]{36}/[0-9a-f]{16}\.(jpg|png|webp)$'::text)));
alter table public.job_postings add constraint job_postings_location_check CHECK ((char_length(location) <= 200));
alter table public.job_postings add constraint job_postings_requirements_check CHECK ((char_length(requirements) <= 1000));
alter table public.job_postings add constraint job_postings_revision_status_check CHECK ((revision_status = ANY (ARRAY['pending'::text, 'rejected'::text])));
alter table public.job_postings add constraint job_postings_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'published'::text, 'rejected'::text, 'closed'::text])));
alter table public.job_postings add constraint job_postings_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 60)));
alter table public.job_postings add constraint job_postings_wage_check CHECK ((char_length(wage) <= 300));
alter table public.job_postings add constraint job_postings_working_hours_check CHECK ((char_length(working_hours) <= 300));
alter table public.job_questions add constraint job_questions_admin_note_check CHECK (((admin_note IS NULL) OR (char_length(admin_note) <= 1000)));
alter table public.job_questions add constraint job_questions_answer_check CHECK (((answer IS NULL) OR (char_length(answer) <= 2000)));
alter table public.job_questions add constraint job_questions_question_check CHECK (((char_length(question) >= 5) AND (char_length(question) <= 300)));
alter table public.job_questions add constraint job_questions_sender_hash_check CHECK (((sender_hash IS NULL) OR (sender_hash ~ '^[0-9a-f]{64}$'::text)));
alter table public.job_questions add constraint job_questions_status_check CHECK ((status = ANY (ARRAY['question_review'::text, 'awaiting_answer'::text, 'answer_review'::text, 'published'::text, 'rejected'::text, 'hidden'::text])));
alter table public.line_user_settings add constraint line_user_settings_job_view_mode_check CHECK ((job_view_mode = ANY (ARRAY['explain'::text, 'plain'::text])));
alter table public.live_events add constraint live_events_capacity_check CHECK (((capacity IS NULL) OR (capacity > 0)));
alter table public.live_events add constraint live_events_ends_after_start_check CHECK (((ends_at IS NULL) OR (ends_at > starts_at)));
alter table public.live_events add constraint live_events_job_delivery_scheduled_check CHECK (((job_delivery_timing <> 'scheduled'::text) OR (job_delivery_scheduled_at IS NOT NULL)));
alter table public.live_events add constraint live_events_job_delivery_timing_check CHECK ((job_delivery_timing = ANY (ARRAY['after_event'::text, 'scheduled'::text])));
alter table public.live_events add constraint live_events_presale_before_general CHECK (((presale_start IS NULL) OR (general_sale_start IS NULL) OR (presale_start < general_sale_start)));
alter table public.live_events add constraint live_events_presale_needs_general CHECK (((presale_start IS NULL) OR (general_sale_start IS NOT NULL)));
alter table public.live_events add constraint live_events_price_jpy_check CHECK ((price_jpy >= 50));
alter table public.live_events add constraint live_events_recruit_act_types_valid CHECK (((recruit_act_types <@ ARRAY['band'::text, 'dj'::text, 'performance'::text, 'other'::text]) AND (cardinality(recruit_act_types) > 0)));
alter table public.live_events add constraint live_events_recruit_deadline_required CHECK (((NOT recruit_performers) OR (recruit_deadline IS NOT NULL)));
alter table public.live_events add constraint live_events_sponsor_cap_corporate_check CHECK (((sponsor_cap_corporate >= 0) AND (sponsor_cap_corporate <= 100)));
alter table public.live_events add constraint live_events_sponsor_cap_store_check CHECK (((sponsor_cap_store >= 0) AND (sponsor_cap_store <= 100)));
alter table public.partner_banner_extras add constraint partner_banner_extras_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 40)));
alter table public.partner_banner_extras add constraint partner_banner_extras_website_url_check CHECK (((website_url IS NULL) OR ((website_url ~* '^https?://[^\s]+$'::text) AND (char_length(website_url) <= 500))));
alter table public.performer_applications add constraint performer_applications_act_type_check CHECK ((act_type = ANY (ARRAY['band'::text, 'dj'::text, 'performance'::text, 'other'::text])));
alter table public.performer_applications add constraint performer_applications_member_count_check CHECK (((member_count >= 1) AND (member_count <= 30)));
alter table public.performer_applications add constraint performer_applications_source_check CHECK ((source = ANY (ARRAY['mypage'::text, 'public'::text])));
alter table public.performer_applications add constraint performer_applications_status_check CHECK ((status = ANY (ARRAY['submitted'::text, 'reviewing'::text, 'accepted'::text, 'declined'::text])));
alter table public.rate_limit_hits add constraint rate_limit_hits_key_check CHECK ((char_length(key) <= 200));
alter table public.sponsor_assets add constraint sponsor_assets_pr_material_status_check CHECK ((pr_material_status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'completed'::text])));
alter table public.sponsor_coupons add constraint sponsor_coupons_review_status_check CHECK ((review_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));
alter table public.sponsor_inquiries add constraint sponsor_inquiries_kind_check CHECK ((kind = ANY (ARRAY['cm'::text, 'video'::text, 'other'::text])));
alter table public.sponsor_inquiries add constraint sponsor_inquiries_status_check CHECK ((status = ANY (ARRAY['open'::text, 'done'::text])));
alter table public.sponsors add constraint sponsors_banner_name_len CHECK (((banner_name IS NULL) OR (char_length(banner_name) <= 40)));
alter table public.sponsors add constraint sponsors_payment_method_check CHECK ((payment_method = ANY (ARRAY['card'::text, 'invoice'::text])));
alter table public.sponsors add constraint sponsors_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'past_due'::text, 'canceled'::text, 'ended'::text])));
alter table public.sponsors add constraint sponsors_tier_check CHECK ((tier = ANY (ARRAY['corporate'::text, 'store'::text, 'fan'::text])));
alter table public.sponsors add constraint sponsors_website_url_check CHECK (((website_url IS NULL) OR ((website_url ~* '^https?://[^\s]+$'::text) AND (char_length(website_url) <= 500))));
alter table public.ticket_orders add constraint ticket_orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'used'::text, 'canceled'::text, 'refunded'::text])));
alter table public.workplace_visit_events add constraint workplace_visit_events_event_type_check CHECK ((event_type = ANY (ARRAY['view'::text, 'apply_click'::text])));
alter table public.workplace_visits add constraint workplace_visits_apply_method_check CHECK ((apply_method = ANY (ARRAY['url'::text, 'email'::text, 'phone'::text])));
alter table public.workplace_visits add constraint workplace_visits_apply_target_check CHECK ((char_length(apply_target) <= 500));
alter table public.workplace_visits add constraint workplace_visits_belongings_check CHECK ((char_length(belongings) <= 500));
alter table public.workplace_visits add constraint workplace_visits_capacity_note_check CHECK ((char_length(capacity_note) <= 100));
alter table public.workplace_visits add constraint workplace_visits_description_check CHECK ((char_length(description) <= 3000));
alter table public.workplace_visits add constraint workplace_visits_kind_check CHECK ((kind = ANY (ARRAY['tour'::text, 'talk'::text, 'trial'::text, 'other'::text])));
alter table public.workplace_visits add constraint workplace_visits_place_check CHECK ((char_length(place) <= 200));
alter table public.workplace_visits add constraint workplace_visits_place_type_check CHECK ((place_type = ANY (ARRAY['onsite'::text, 'online'::text])));
alter table public.workplace_visits add constraint workplace_visits_reject_reason_check CHECK (((reject_reason IS NULL) OR (char_length(reject_reason) <= 1000)));
alter table public.workplace_visits add constraint workplace_visits_safety_note_check CHECK ((char_length(safety_note) <= 500));
alter table public.workplace_visits add constraint workplace_visits_slots_check CHECK (((jsonb_typeof(slots) = 'array'::text) AND (jsonb_array_length(slots) <= 10)));
alter table public.workplace_visits add constraint workplace_visits_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'published'::text, 'rejected'::text, 'cancelled'::text])));
alter table public.workplace_visits add constraint workplace_visits_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 60)));
alter table public.workplace_visits add constraint workplace_visits_transport_note_check CHECK ((char_length(transport_note) <= 200));
alter table public.coupon_redemptions add constraint coupon_redemptions_coupon_id_fkey FOREIGN KEY (coupon_id) REFERENCES coupons(coupon_id) ON DELETE CASCADE;
alter table public.coupon_redemptions add constraint coupon_redemptions_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(store_id) ON DELETE CASCADE;
alter table public.coupon_redemptions add constraint coupon_redemptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE;
alter table public.coupon_uses add constraint coupon_uses_coupon_id_fkey FOREIGN KEY (coupon_id) REFERENCES sponsor_coupons(id) ON DELETE CASCADE;
alter table public.coupon_uses add constraint coupon_uses_ticket_order_id_fkey FOREIGN KEY (ticket_order_id) REFERENCES ticket_orders(id) ON DELETE RESTRICT;
alter table public.coupons add constraint coupons_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(store_id) ON DELETE CASCADE;
alter table public.event_attendances add constraint event_attendances_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE;
alter table public.event_sponsorships add constraint event_sponsorships_event_id_fkey FOREIGN KEY (event_id) REFERENCES live_events(id) ON DELETE RESTRICT;
alter table public.event_sponsorships add constraint event_sponsorships_sponsor_id_fkey FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE RESTRICT;
alter table public.job_page_deliveries add constraint job_page_deliveries_event_id_fkey FOREIGN KEY (event_id) REFERENCES live_events(id) ON DELETE CASCADE;
alter table public.job_posting_events add constraint job_posting_events_delivery_id_fkey FOREIGN KEY (delivery_id) REFERENCES job_page_deliveries(id) ON DELETE SET NULL;
alter table public.job_posting_events add constraint job_posting_events_posting_id_fkey FOREIGN KEY (posting_id) REFERENCES job_postings(id) ON DELETE CASCADE;
alter table public.job_posting_reports add constraint job_posting_reports_posting_id_fkey FOREIGN KEY (posting_id) REFERENCES job_postings(id) ON DELETE CASCADE;
alter table public.job_postings add constraint job_postings_genre_id_fkey FOREIGN KEY (genre_id) REFERENCES job_genres(id);
alter table public.job_postings add constraint job_postings_sponsor_id_fkey FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE CASCADE;
alter table public.job_questions add constraint job_questions_posting_id_fkey FOREIGN KEY (posting_id) REFERENCES job_postings(id) ON DELETE CASCADE;
alter table public.performer_applications add constraint performer_applications_event_id_fkey FOREIGN KEY (event_id) REFERENCES live_events(id) ON DELETE SET NULL;
alter table public.performer_applications add constraint performer_applications_sponsor_id_fkey FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE RESTRICT;
alter table public.sponsor_assets add constraint sponsor_assets_sponsor_id_fkey FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE CASCADE;
alter table public.sponsor_coupons add constraint sponsor_coupons_sponsor_id_fkey FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE SET NULL;
alter table public.sponsor_inquiries add constraint sponsor_inquiries_sponsor_id_fkey FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE CASCADE;
alter table public.sponsor_line_links add constraint sponsor_line_links_sponsor_id_fkey FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE CASCADE;
alter table public.sponsor_link_tokens add constraint sponsor_link_tokens_sponsor_id_fkey FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE CASCADE;
alter table public.ticket_orders add constraint ticket_orders_event_id_fkey FOREIGN KEY (event_id) REFERENCES live_events(id) ON DELETE RESTRICT;
alter table public.workplace_visit_events add constraint workplace_visit_events_delivery_id_fkey FOREIGN KEY (delivery_id) REFERENCES job_page_deliveries(id) ON DELETE SET NULL;
alter table public.workplace_visit_events add constraint workplace_visit_events_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES workplace_visits(id) ON DELETE CASCADE;
alter table public.workplace_visits add constraint workplace_visits_sponsor_id_fkey FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE CASCADE;

-- ===== 索引 =====

CREATE INDEX ai_reviews_target_idx ON public.ai_reviews USING btree (target_type, target_id, created_at DESC);
CREATE INDEX coupon_uses_line_user_idx ON public.coupon_uses USING btree (line_user_id);
CREATE UNIQUE INDEX coupon_uses_one_per_shop_per_entry ON public.coupon_uses USING btree (ticket_order_id, coupon_id) WHERE (ticket_order_id IS NOT NULL);
CREATE INDEX coupon_uses_ticket_order_idx ON public.coupon_uses USING btree (ticket_order_id);
CREATE INDEX event_sponsorships_event ON public.event_sponsorships USING btree (event_id, status);
CREATE UNIQUE INDEX event_sponsorships_one_per_event ON public.event_sponsorships USING btree (sponsor_id, event_id) WHERE (status = ANY (ARRAY['pending'::text, 'paid'::text]));
CREATE INDEX event_sponsorships_sponsor ON public.event_sponsorships USING btree (sponsor_id, status, follow_end_date);
CREATE INDEX idx_attendances_event_user ON public.event_attendances USING btree (event_id, user_id);
CREATE INDEX idx_users_line_id ON public.users USING btree (line_user_id);
CREATE INDEX job_posting_events_ip_idx ON public.job_posting_events USING btree (ip_hash, created_at) WHERE (ip_hash IS NOT NULL);
CREATE INDEX job_posting_events_posting_idx ON public.job_posting_events USING btree (posting_id, event_type);
CREATE INDEX job_posting_reports_status_idx ON public.job_posting_reports USING btree (status, created_at);
CREATE INDEX job_postings_sponsor_idx ON public.job_postings USING btree (sponsor_id);
CREATE INDEX job_postings_status_idx ON public.job_postings USING btree (status, expires_at);
CREATE INDEX job_questions_posting_status_idx ON public.job_questions USING btree (posting_id, status, published_at DESC);
CREATE INDEX job_questions_sender_created_idx ON public.job_questions USING btree (sender_hash, created_at DESC);
CREATE INDEX job_questions_status_created_idx ON public.job_questions USING btree (status, created_at);
CREATE INDEX performer_applications_email_status ON public.performer_applications USING btree (applicant_email, status);
CREATE INDEX performer_applications_ip_recent ON public.performer_applications USING btree (ip_hash, created_at);
CREATE INDEX performer_applications_sponsor_idx ON public.performer_applications USING btree (sponsor_id);
CREATE INDEX performer_applications_status_idx ON public.performer_applications USING btree (status);
CREATE INDEX rate_limit_hits_at_idx ON public.rate_limit_hits USING btree (hit_at);
CREATE INDEX rate_limit_hits_key_idx ON public.rate_limit_hits USING btree (key, hit_at);
CREATE INDEX sponsor_coupons_sponsor_idx ON public.sponsor_coupons USING btree (sponsor_id);
CREATE INDEX sponsor_inquiries_sponsor_idx ON public.sponsor_inquiries USING btree (sponsor_id);
CREATE INDEX sponsor_line_links_line_user_idx ON public.sponsor_line_links USING btree (line_user_id);
CREATE INDEX ticket_orders_line_user_idx ON public.ticket_orders USING btree (line_user_id);
CREATE UNIQUE INDEX ticket_orders_one_per_user ON public.ticket_orders USING btree (event_id, line_user_id) WHERE (status = ANY (ARRAY['paid'::text, 'used'::text]));
CREATE INDEX workplace_visit_events_ip_idx ON public.workplace_visit_events USING btree (ip_hash, created_at DESC);
CREATE INDEX workplace_visit_events_visit_idx ON public.workplace_visit_events USING btree (visit_id, event_type, created_at DESC);
CREATE INDEX workplace_visits_sponsor_idx ON public.workplace_visits USING btree (sponsor_id, created_at DESC);
CREATE INDEX workplace_visits_status_idx ON public.workplace_visits USING btree (status);

-- ===== 関数 =====

CREATE OR REPLACE FUNCTION public.event_sponsorships_set_follow_end()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  select public.machikippu_follow_end(e.starts_at) into new.follow_end_date
  from public.live_events e where e.id = new.event_id;
  if new.follow_end_date is null then
    raise exception 'event not found: %', new.event_id;
  end if;
  new.updated_at := now();
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.live_events_sync_follow_end()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  update public.event_sponsorships
     set follow_end_date = public.machikippu_follow_end(new.starts_at), updated_at = now()
   where event_id = new.id;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.machikippu_claim_question(p_id uuid, p_retry_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  update job_questions set screening_at = now()
   where id = p_id and status = 'question_review'
     and (screening_at is null or screening_at < now() - make_interval(secs => p_retry_seconds));
  return found;
end;
$function$;

CREATE OR REPLACE FUNCTION public.machikippu_close_expired_job_postings()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n1 integer; n2 integer;
begin
  update public.job_postings
     set status = 'closed', closed_at = now(), closed_reason = 'expired',
         pending_changes = null, revision_status = null, updated_at = now()
   where status = 'published' and expires_at is not null and expires_at < now();
  get diagnostics n1 = row_count;

  update public.job_postings p
     set status = 'closed', closed_at = now(), closed_reason = 'contract_ended',
         pending_changes = null, revision_status = null, updated_at = now()
   where p.status in ('draft', 'pending', 'published', 'rejected')
     and not exists (
       select 1 from public.sponsors s
        join public.event_sponsorships x on x.sponsor_id = s.id
       where s.id = p.sponsor_id and s.tier = 'corporate' and s.status = 'active'
         and x.tier = 'corporate' and x.status = 'paid'
         and x.follow_end_date >= (now() at time zone 'Asia/Tokyo')::date
     );
  get diagnostics n2 = row_count;
  return n1 + n2;
end;
$function$;

CREATE OR REPLACE FUNCTION public.machikippu_confirm_ticket(p_order uuid, p_session text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  ev_id uuid;
  cap integer;
  st text;
  sold integer;
begin
  select event_id into ev_id from ticket_orders where id = p_order and stripe_session_id = p_session;
  if not found then return 'not_found'; end if;
  select capacity into cap from live_events where id = ev_id for update;
  select status into st from ticket_orders where id = p_order for update;
  if st in ('paid', 'used') then return 'paid'; end if;
  if st <> 'pending' then return 'canceled'; end if;
  if exists (
    select 1 from ticket_orders a join ticket_orders b on b.event_id = a.event_id and b.line_user_id = a.line_user_id
     where a.id = p_order and b.id <> a.id and b.status in ('paid', 'used')
  ) then
    return 'duplicate';
  end if;
  if coalesce(cap, 0) > 0 then
    select count(*) into sold from ticket_orders where event_id = ev_id and status in ('paid', 'used');
    if sold >= cap then return 'sold_out'; end if;
  end if;
  update ticket_orders set status = 'paid', paid_at = now() where id = p_order;
  return 'paid';
end;
$function$;

CREATE OR REPLACE FUNCTION public.machikippu_end_finished_sponsors()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n integer;
begin
  update public.sponsors s
     set status = 'ended', updated_at = now()
   where s.tier in ('corporate', 'store')
     and s.status = 'active'
     and exists (select 1 from public.event_sponsorships x where x.sponsor_id = s.id)
     and not exists (
       select 1 from public.event_sponsorships x
        where x.sponsor_id = s.id and x.status = 'paid'
          and x.follow_end_date >= (now() at time zone 'Asia/Tokyo')::date
     );
  get diagnostics n = row_count;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.machikippu_follow_end(starts timestamp with time zone)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select ((starts at time zone 'Asia/Tokyo')::date + interval '3 months')::date
$function$;

CREATE OR REPLACE FUNCTION public.machikippu_hit_rate_limit(p_key text, p_max integer, p_window_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('rate:' || p_key, 0));
  select count(*) into n from rate_limit_hits
   where key = p_key and hit_at > clock_timestamp() - make_interval(secs => p_window_seconds);
  if n >= p_max then
    return false;
  end if;
  insert into rate_limit_hits (key, hit_at) values (p_key, clock_timestamp());
  -- 2日より古い記録を少しずつ片づける
  delete from rate_limit_hits where id in (
    select id from rate_limit_hits where hit_at < now() - interval '2 days' order by hit_at limit 100 for update skip locked
  );
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.machikippu_job_delivery_targets(ev uuid)
 RETURNS TABLE(line_user_id text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select distinct o.line_user_id
    from public.ticket_orders o
   where o.event_id = ev
     and o.status = 'used'
     and not exists (
       select 1 from public.line_user_settings s
        where s.line_user_id = o.line_user_id and s.job_info_opt_out
     );
$function$;

CREATE OR REPLACE FUNCTION public.machikippu_reserve_ticket(p_event uuid, p_line_user text, p_display_name text)
 RETURNS TABLE(result text, order_id uuid)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  ev record;
  sold integer;
  held integer;
  new_id uuid;
begin
  select capacity, price_jpy, cancelled_at into ev from live_events where id = p_event and is_published for update;
  if not found or ev.cancelled_at is not null then
    return query select 'not_on_sale'::text, null::uuid; return;
  end if;
  if exists (select 1 from ticket_orders o where o.event_id = p_event and o.line_user_id = p_line_user and o.status in ('paid', 'used')) then
    return query select 'owned'::text, null::uuid; return;
  end if;
  if coalesce(ev.capacity, 0) > 0 then
    select count(*) into sold from ticket_orders o where o.event_id = p_event and o.status in ('paid', 'used');
    if sold >= ev.capacity then
      return query select 'sold_out'::text, null::uuid; return;
    end if;
    select count(distinct o.line_user_id) into held from ticket_orders o
     where o.event_id = p_event and o.status = 'pending' and o.line_user_id <> p_line_user
       and o.created_at > now() - interval '35 minutes'
       and not exists (select 1 from ticket_orders p where p.event_id = p_event and p.line_user_id = o.line_user_id and p.status in ('paid', 'used'));
    if sold + held >= ev.capacity then
      return query select 'held'::text, null::uuid; return;
    end if;
  end if;
  insert into ticket_orders (event_id, line_user_id, display_name, status, amount_jpy)
  values (p_event, p_line_user, p_display_name, 'pending', ev.price_jpy)
  returning id into new_id;
  return query select 'ok'::text, new_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.machikippu_set_banner_order(items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if jsonb_typeof(items) <> 'array' then
    raise exception 'items must be an array';
  end if;

  with x as (
    select (e->>'id')::uuid as id, ord::int as pos
    from jsonb_array_elements(items) with ordinality as t(e, ord)
    where e->>'kind' = 'sponsor'
  )
  update public.sponsors s
     set banner_sort = x.pos
    from x
   where s.id = x.id;

  update public.sponsors s
     set banner_sort = null
   where s.banner_sort is not null
     and not exists (
       select 1 from jsonb_array_elements(items) e
        where e->>'kind' = 'sponsor' and (e->>'id')::uuid = s.id
     );

  with x as (
    select (e->>'id')::uuid as id, ord::int as pos
    from jsonb_array_elements(items) with ordinality as t(e, ord)
    where e->>'kind' = 'extra'
  )
  update public.partner_banner_extras b
     set banner_sort = x.pos
    from x
   where b.id = x.id;

  update public.partner_banner_extras b
     set banner_sort = null
   where b.banner_sort is not null
     and not exists (
       select 1 from jsonb_array_elements(items) e
        where e->>'kind' = 'extra' and (e->>'id')::uuid = b.id
     );
end;
$function$;


-- ===== 自動で動く処理（トリガー） =====

CREATE TRIGGER event_sponsorships_follow_end BEFORE INSERT OR UPDATE OF event_id ON public.event_sponsorships FOR EACH ROW EXECUTE FUNCTION event_sponsorships_set_follow_end();
CREATE TRIGGER live_events_follow_end_sync AFTER UPDATE OF starts_at ON public.live_events FOR EACH ROW WHEN ((old.starts_at IS DISTINCT FROM new.starts_at)) EXECUTE FUNCTION live_events_sync_follow_end();

-- ===== 説明 =====

comment on column public.live_events.recruit_public_notified_at is '出演者募集の一般告知（公式LINE友だち全員）を送った時刻。スポンサーへの先行お知らせ（recruit_notified_at）の24時間後に送る';
comment on column public.live_events.recruit_sponsors is '企業・お店の協賛を募集するか（オンの公開中イベントだけ、協賛の申込画面で選べる）';
comment on column public.live_events.sponsor_cap_corporate is 'このイベントの企業の協賛の上限（0＝企業の協賛は募集しない）';
comment on column public.live_events.sponsor_cap_store is 'このイベントのお店の協賛の上限（0＝お店の協賛は募集しない）';
comment on table public.partner_banner_extras is '横スクロールに管理者が足す掲示（契約外。サーバーのみが読む）';
comment on column public.performer_applications.ip_hash is '公開ページからの応募の連投防止用（IPのハッシュ。IPそのものは保存しない）';
comment on column public.performer_applications.source is 'mypage=スポンサーのマイページから / public=公開の応募ページから（契約なしでも可）';

-- ===== 外から直接読み書きさせない（RLS と権限） =====

alter table public.ai_reviews enable row level security;
alter table public.app_settings enable row level security;
alter table public.coupon_redemptions enable row level security;
alter table public.coupon_uses enable row level security;
alter table public.coupons enable row level security;
alter table public.event_attendances enable row level security;
alter table public.event_sponsorships enable row level security;
alter table public.job_genres enable row level security;
alter table public.job_page_deliveries enable row level security;
alter table public.job_posting_events enable row level security;
alter table public.job_posting_reports enable row level security;
alter table public.job_postings enable row level security;
alter table public.job_questions enable row level security;
alter table public.line_user_settings enable row level security;
alter table public.live_events enable row level security;
alter table public.partner_banner_extras enable row level security;
alter table public.performer_applications enable row level security;
alter table public.rate_limit_hits enable row level security;
alter table public.sponsor_assets enable row level security;
alter table public.sponsor_coupons enable row level security;
alter table public.sponsor_inquiries enable row level security;
alter table public.sponsor_line_links enable row level security;
alter table public.sponsor_link_tokens enable row level security;
alter table public.sponsors enable row level security;
alter table public.stores enable row level security;
alter table public.ticket_orders enable row level security;
alter table public.users enable row level security;
alter table public.workplace_visit_events enable row level security;
alter table public.workplace_visits enable row level security;

revoke all on all tables in schema public from public, anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- 協賛者の一覧だけは、公開してよい列に限って読める
grant select (id, tier, display_name, is_public, status, created_at) on public.sponsors to anon, authenticated;
create policy "Public active sponsors are viewable by everyone" on public.sponsors
  for select using (status = 'active' and is_public = true);

revoke all on function public.event_sponsorships_set_follow_end() from public, anon, authenticated;
grant execute on function public.event_sponsorships_set_follow_end() to service_role;
revoke all on function public.live_events_sync_follow_end() from public, anon, authenticated;
grant execute on function public.live_events_sync_follow_end() to service_role;
revoke all on function public.machikippu_claim_question(p_id uuid, p_retry_seconds integer) from public, anon, authenticated;
grant execute on function public.machikippu_claim_question(p_id uuid, p_retry_seconds integer) to service_role;
revoke all on function public.machikippu_close_expired_job_postings() from public, anon, authenticated;
grant execute on function public.machikippu_close_expired_job_postings() to service_role;
revoke all on function public.machikippu_confirm_ticket(p_order uuid, p_session text) from public, anon, authenticated;
grant execute on function public.machikippu_confirm_ticket(p_order uuid, p_session text) to service_role;
revoke all on function public.machikippu_end_finished_sponsors() from public, anon, authenticated;
grant execute on function public.machikippu_end_finished_sponsors() to service_role;
revoke all on function public.machikippu_follow_end(starts timestamp with time zone) from public, anon, authenticated;
grant execute on function public.machikippu_follow_end(starts timestamp with time zone) to service_role;
revoke all on function public.machikippu_hit_rate_limit(p_key text, p_max integer, p_window_seconds integer) from public, anon, authenticated;
grant execute on function public.machikippu_hit_rate_limit(p_key text, p_max integer, p_window_seconds integer) to service_role;
revoke all on function public.machikippu_job_delivery_targets(ev uuid) from public, anon, authenticated;
grant execute on function public.machikippu_job_delivery_targets(ev uuid) to service_role;
revoke all on function public.machikippu_reserve_ticket(p_event uuid, p_line_user text, p_display_name text) from public, anon, authenticated;
grant execute on function public.machikippu_reserve_ticket(p_event uuid, p_line_user text, p_display_name text) to service_role;
revoke all on function public.machikippu_set_banner_order(items jsonb) from public, anon, authenticated;
grant execute on function public.machikippu_set_banner_order(items jsonb) to service_role;
