-- Structural snapshot only. Use Alembic for installation.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TYPE coursestatus AS ENUM ('draft', 'published', 'archived', 'in_review');
CREATE TYPE userrole AS ENUM ('student', 'instructor', 'admin');
CREATE SEQUENCE "academic_catalog_id_seq" AS integer;
CREATE SEQUENCE "ai_message_feedback_id_seq" AS integer;
CREATE SEQUENCE "ai_usage_logs_id_seq" AS integer;
CREATE SEQUENCE "assignment_submissions_id_seq" AS integer;
CREATE SEQUENCE "assignments_id_seq" AS integer;
CREATE SEQUENCE "audit_logs_id_seq" AS integer;
CREATE SEQUENCE "bank_question_versions_id_seq" AS integer;
CREATE SEQUENCE "bank_questions_id_seq" AS integer;
CREATE SEQUENCE "chat_messages_id_seq" AS integer;
CREATE SEQUENCE "class_meetings_id_seq" AS integer;
CREATE SEQUENCE "course_certificates_id_seq" AS integer;
CREATE SEQUENCE "course_classes_id_seq" AS integer;
CREATE SEQUENCE "course_reviews_id_seq" AS integer;
CREATE SEQUENCE "course_sections_id_seq" AS integer;
CREATE SEQUENCE "courses_id_seq" AS integer;
CREATE SEQUENCE "education_levels_id_seq" AS integer;
CREATE SEQUENCE "enrollments_id_seq" AS integer;
CREATE SEQUENCE "essay_gradings_id_seq" AS integer;
CREATE SEQUENCE "learning_categories_id_seq" AS integer;
CREATE SEQUENCE "learning_events_id_seq" AS integer;
CREATE SEQUENCE "lesson_materials_id_seq" AS integer;
CREATE SEQUENCE "lessons_id_seq" AS integer;
CREATE SEQUENCE "library_assets_id_seq" AS integer;
CREATE SEQUENCE "library_versions_id_seq" AS integer;
CREATE SEQUENCE "notifications_id_seq" AS integer;
CREATE SEQUENCE "password_reset_tokens_id_seq" AS integer;
CREATE SEQUENCE "profile_change_requests_id_seq" AS integer;
CREATE SEQUENCE "progress_id_seq" AS integer;
CREATE SEQUENCE "quiz_questions_id_seq" AS integer;
CREATE SEQUENCE "quiz_submissions_id_seq" AS integer;
CREATE SEQUENCE "quizzes_id_seq" AS integer;
CREATE SEQUENCE "student_topic_mastery_id_seq" AS integer;
CREATE SEQUENCE "study_cards_id_seq" AS integer;
CREATE SEQUENCE "support_tickets_id_seq" AS integer;
CREATE SEQUENCE "users_id_seq" AS integer;
CREATE TABLE "academic_catalog" (
  "id" integer DEFAULT nextval('academic_catalog_id_seq'::regclass) NOT NULL,
  "kind" character varying(30) NOT NULL,
  "parent_id" integer,
  "code" character varying(40) NOT NULL,
  "name" character varying(180) NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "starts_on" date,
  "ends_on" date
);
CREATE TABLE "academic_profile_topics" (
  "user_id" integer NOT NULL,
  "topic_id" integer NOT NULL
);
CREATE TABLE "academic_profiles" (
  "user_id" integer NOT NULL,
  "organization_id" integer,
  "faculty_id" integer,
  "department_id" integer,
  "major_id" integer,
  "title_id" integer,
  "degree_id" integer,
  "admission_year_id" integer,
  "student_group_id" integer,
  "institutional_code" character varying(60),
  "verified_at" timestamp with time zone,
  "is_public" boolean DEFAULT false NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "ai_message_feedback" (
  "id" integer DEFAULT nextval('ai_message_feedback_id_seq'::regclass) NOT NULL,
  "message_id" integer NOT NULL,
  "user_id" integer NOT NULL,
  "rating" character varying(8) NOT NULL,
  "comment" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "ai_usage_logs" (
  "id" integer DEFAULT nextval('ai_usage_logs_id_seq'::regclass) NOT NULL,
  "feature" character varying(32) NOT NULL,
  "provider" character varying(32) DEFAULT 'gemini'::character varying NOT NULL,
  "model" character varying(128),
  "prompt_tokens" integer DEFAULT 0 NOT NULL,
  "completion_tokens" integer DEFAULT 0 NOT NULL,
  "total_tokens" integer DEFAULT 0 NOT NULL,
  "is_estimated" boolean DEFAULT false NOT NULL,
  "user_id" integer,
  "lesson_id" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "alembic_version" (
  "version_num" character varying(32) NOT NULL
);
CREATE TABLE "assignment_submissions" (
  "id" integer DEFAULT nextval('assignment_submissions_id_seq'::regclass) NOT NULL,
  "assignment_id" integer NOT NULL,
  "student_id" integer NOT NULL,
  "attempt" integer NOT NULL,
  "content" text,
  "repository_url" character varying(1024),
  "submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
  "score" integer,
  "feedback" text,
  "graded_by" integer,
  "graded_at" timestamp with time zone,
  "draft_grade" json,
  "rubric_scores" json
);
CREATE TABLE "assignments" (
  "id" integer DEFAULT nextval('assignments_id_seq'::regclass) NOT NULL,
  "course_id" integer NOT NULL,
  "title" character varying(180) NOT NULL,
  "instructions" text NOT NULL,
  "due_at" timestamp with time zone,
  "max_attempts" integer NOT NULL,
  "max_score" integer NOT NULL,
  "class_id" integer,
  "rubric" json,
  "late_until" timestamp with time zone
);
CREATE TABLE "audit_logs" (
  "id" integer DEFAULT nextval('audit_logs_id_seq'::regclass) NOT NULL,
  "actor_id" integer,
  "action" character varying(64) NOT NULL,
  "target_type" character varying(32) NOT NULL,
  "target_id" character varying(64) NOT NULL,
  "details" json NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "bank_question_versions" (
  "id" integer DEFAULT nextval('bank_question_versions_id_seq'::regclass) NOT NULL,
  "question_id" integer NOT NULL,
  "version" integer NOT NULL,
  "content" json NOT NULL,
  "source" character varying(20) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "bank_questions" (
  "id" integer DEFAULT nextval('bank_questions_id_seq'::regclass) NOT NULL,
  "course_id" integer NOT NULL,
  "section_id" integer,
  "difficulty" character varying(20) NOT NULL,
  "bloom" character varying(20) NOT NULL,
  "status" character varying(20) NOT NULL,
  "shared" boolean NOT NULL,
  "tags" json NOT NULL,
  "version" integer NOT NULL
);
CREATE TABLE "card_set_progress" (
  "user_id" integer NOT NULL,
  "set_id" bigint NOT NULL,
  "position" integer NOT NULL,
  "version" integer NOT NULL,
  "step" integer NOT NULL,
  "due_at" timestamp with time zone NOT NULL
);
CREATE TABLE "card_set_saves" (
  "user_id" integer NOT NULL,
  "set_id" bigint NOT NULL
);
CREATE TABLE "card_sets" (
  "id" bigint NOT NULL,
  "owner_id" integer,
  "title" character varying(150),
  "subject" character varying(80),
  "cards" jsonb,
  "visibility" text NOT NULL,
  "org_id" integer,
  "class_id" integer,
  "lesson_id" integer,
  "version" integer DEFAULT 1 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "chat_frames" (
  "message_id" integer NOT NULL,
  "second" integer NOT NULL,
  "jpeg" bytea NOT NULL,
  "expires_at" timestamp with time zone NOT NULL
);
CREATE TABLE "chat_messages" (
  "id" integer DEFAULT nextval('chat_messages_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "course_id" integer,
  "lesson_id" integer NOT NULL,
  "role" character varying(16) NOT NULL,
  "content" text NOT NULL,
  "sources" json,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "class_grade_appeals" (
  "class_id" integer NOT NULL,
  "student_id" integer NOT NULL,
  "published_at" timestamp with time zone NOT NULL,
  "reason" character varying(2000) NOT NULL,
  "response" character varying(2000),
  "reviewer_id" integer,
  "reviewed_at" timestamp with time zone
);
CREATE TABLE "class_grade_exemptions" (
  "class_id" integer NOT NULL,
  "student_id" integer NOT NULL,
  "assignment_id" integer NOT NULL,
  "reason" character varying(2000) NOT NULL
);
CREATE TABLE "class_grade_policies" (
  "class_id" integer NOT NULL,
  "weights" json NOT NULL,
  "final_quiz_id" integer,
  "midterm_quiz_id" integer
);
CREATE TABLE "class_meetings" (
  "id" integer DEFAULT nextval('class_meetings_id_seq'::regclass) NOT NULL,
  "class_id" integer NOT NULL,
  "title" character varying(180) NOT NULL,
  "starts_at" timestamp with time zone NOT NULL,
  "ends_at" timestamp with time zone NOT NULL
);
CREATE TABLE "class_memberships" (
  "class_id" integer NOT NULL,
  "enrollment_id" integer NOT NULL,
  "joined_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "course_certificates" (
  "id" integer DEFAULT nextval('course_certificates_id_seq'::regclass) NOT NULL,
  "course_id" integer NOT NULL,
  "user_id" integer NOT NULL,
  "code" character varying(80) NOT NULL,
  "issued_at" timestamp with time zone DEFAULT now() NOT NULL,
  "revoked_at" timestamp with time zone,
  "reason" text
);
CREATE TABLE "course_classes" (
  "id" integer DEFAULT nextval('course_classes_id_seq'::regclass) NOT NULL,
  "course_id" integer NOT NULL,
  "semester_id" integer NOT NULL,
  "name" character varying(180) NOT NULL,
  "code" character varying(24) NOT NULL,
  "invite_hash" character varying(64) NOT NULL,
  "starts_on" date NOT NULL,
  "ends_on" date NOT NULL,
  "is_open" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "facilitator_id" integer
);
CREATE TABLE "course_reviews" (
  "id" integer DEFAULT nextval('course_reviews_id_seq'::regclass) NOT NULL,
  "course_id" integer NOT NULL,
  "user_id" integer NOT NULL,
  "rating" integer NOT NULL,
  "comment" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "course_sections" (
  "id" integer DEFAULT nextval('course_sections_id_seq'::regclass) NOT NULL,
  "course_id" integer NOT NULL,
  "title" character varying(180) NOT NULL,
  "order_index" integer NOT NULL
);
CREATE TABLE "courses" (
  "id" integer DEFAULT nextval('courses_id_seq'::regclass) NOT NULL,
  "title" character varying(512) NOT NULL,
  "description" text,
  "instructor_id" integer NOT NULL,
  "price" numeric(12,2) NOT NULL,
  "thumbnail" character varying(512),
  "status" coursestatus NOT NULL,
  "category" character varying(255),
  "level" character varying(50),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "slug" character varying(255) NOT NULL,
  "outcomes" json,
  "prerequisites" json,
  "category_id" integer,
  "education_level_id" integer,
  "grade_label" character varying(100),
  "proficiency_level" character varying(50),
  "target_audience" character varying(255),
  "language" character varying(20) DEFAULT 'vi'::character varying,
  "review_note" text,
  "is_internal" boolean DEFAULT false NOT NULL,
  "certificate_enabled" boolean DEFAULT true NOT NULL,
  "minimum_grade" integer DEFAULT 5 NOT NULL,
  "enrollment_limit" integer,
  "enrollment_deadline" timestamp with time zone,
  "approval_required" boolean DEFAULT false NOT NULL,
  "prerequisite_id" integer
);
CREATE TABLE "document_chunks" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "lesson_id" integer NOT NULL,
  "document_id" character varying(255),
  "content" text NOT NULL,
  "chunk_index" integer DEFAULT 0 NOT NULL,
  "embedding" vector(768) NOT NULL,
  "chunk_metadata" json
);
CREATE TABLE "education_levels" (
  "id" integer DEFAULT nextval('education_levels_id_seq'::regclass) NOT NULL,
  "name" character varying(100) NOT NULL,
  "code" character varying(50) NOT NULL,
  "description" text,
  "order_index" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "email_changes" (
  "user_id" integer NOT NULL,
  "new_email" character varying(255) NOT NULL,
  "token_hash" character varying(64) NOT NULL,
  "token_version" integer NOT NULL,
  "expires_at" timestamp with time zone NOT NULL
);
CREATE TABLE "enrollment_requests" (
  "course_id" integer NOT NULL,
  "user_id" integer NOT NULL,
  "state" character varying(16) DEFAULT 'pending'::character varying NOT NULL,
  "requested_at" timestamp with time zone DEFAULT now() NOT NULL,
  "reviewer_id" integer,
  "reviewed_at" timestamp with time zone
);
CREATE TABLE "enrollments" (
  "id" integer DEFAULT nextval('enrollments_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "course_id" integer NOT NULL,
  "enrolled_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "essay_gradings" (
  "id" integer DEFAULT nextval('essay_gradings_id_seq'::regclass) NOT NULL,
  "instructor_id" integer NOT NULL,
  "course_id" integer,
  "lesson_id" integer,
  "student_name" character varying(255) NOT NULL,
  "student_email" character varying(255),
  "question" text,
  "student_answer" text NOT NULL,
  "reference_answer" text,
  "rubric" json NOT NULL,
  "total_score" double precision NOT NULL,
  "max_total_score" double precision DEFAULT '10'::double precision NOT NULL,
  "percentage" double precision DEFAULT '0'::double precision NOT NULL,
  "grade_level" character varying(8) DEFAULT 'C'::character varying NOT NULL,
  "criteria_scores" json NOT NULL,
  "overall_feedback" text,
  "strengths" json NOT NULL,
  "improvements" json NOT NULL,
  "provider" character varying(32) DEFAULT 'gemini'::character varying NOT NULL,
  "model" character varying(128),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "learning_categories" (
  "id" integer DEFAULT nextval('learning_categories_id_seq'::regclass) NOT NULL,
  "name" character varying(255) NOT NULL,
  "slug" character varying(255) NOT NULL,
  "description" text,
  "icon" character varying(64),
  "parent_id" integer,
  "order_index" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "learning_events" (
  "id" integer DEFAULT nextval('learning_events_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "course_id" integer,
  "lesson_id" integer,
  "event_type" character varying(40) NOT NULL,
  "duration_seconds" integer,
  "metadata" json,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "lesson_materials" (
  "id" integer DEFAULT nextval('lesson_materials_id_seq'::regclass) NOT NULL,
  "lesson_id" integer NOT NULL,
  "kind" character varying(20) NOT NULL,
  "title" character varying(512) NOT NULL,
  "file_url" character varying(1024) NOT NULL,
  "mime_type" character varying(255),
  "size_bytes" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "storage_key" character varying(1024),
  "status" character varying(20) DEFAULT 'ready'::character varying NOT NULL,
  "error_message" character varying(1024),
  "library_version_id" integer
);
CREATE TABLE "lesson_reviews" (
  "lesson_id" integer NOT NULL,
  "revision" uuid DEFAULT gen_random_uuid() NOT NULL,
  "state" text DEFAULT 'queued'::text NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "due_at" timestamp with time zone DEFAULT now() NOT NULL,
  "result" jsonb
);
CREATE TABLE "lessons" (
  "id" integer DEFAULT nextval('lessons_id_seq'::regclass) NOT NULL,
  "course_id" integer NOT NULL,
  "title" character varying(512) NOT NULL,
  "description" text,
  "video_url" character varying(1024),
  "duration" integer NOT NULL,
  "order_index" integer NOT NULL,
  "transcript" text,
  "resources_url" character varying(1024),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "youtube_video_id" character varying(32),
  "subtitle_status" character varying(20) DEFAULT 'none'::character varying NOT NULL,
  "subtitle_language" character varying(16),
  "subtitle_srt" text,
  "subtitle_checksum" character varying(64),
  "subtitle_error" text,
  "source_type" character varying(20) DEFAULT 'manual'::character varying NOT NULL,
  "section_id" integer,
  "is_required" boolean DEFAULT true NOT NULL
);
CREATE TABLE "library_assets" (
  "id" integer DEFAULT nextval('library_assets_id_seq'::regclass) NOT NULL,
  "owner_id" integer NOT NULL,
  "title" character varying(180) NOT NULL,
  "shared" boolean NOT NULL,
  "archived" boolean NOT NULL,
  "version" integer NOT NULL
);
CREATE TABLE "library_versions" (
  "id" integer DEFAULT nextval('library_versions_id_seq'::regclass) NOT NULL,
  "asset_id" integer NOT NULL,
  "version" integer NOT NULL,
  "filename" character varying(255) NOT NULL,
  "file_url" text NOT NULL,
  "storage_key" character varying(255) NOT NULL,
  "mime_type" character varying(160) NOT NULL,
  "size_bytes" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "meeting_attendance" (
  "meeting_id" integer NOT NULL,
  "user_id" integer NOT NULL,
  "state" character varying(16) NOT NULL,
  "recorded_by" integer NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "notifications" (
  "id" integer DEFAULT nextval('notifications_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "title" character varying(240) NOT NULL,
  "href" character varying(300) NOT NULL,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "password_reset_tokens" (
  "id" integer DEFAULT nextval('password_reset_tokens_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "token_hash" character varying(64) NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "profile_change_requests" (
  "id" integer DEFAULT nextval('profile_change_requests_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "proposed" json NOT NULL,
  "reason" text NOT NULL,
  "status" character varying(20) DEFAULT 'pending'::character varying NOT NULL,
  "reviewer_id" integer,
  "review_note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "reviewed_at" timestamp with time zone
);
CREATE TABLE "progress" (
  "id" integer DEFAULT nextval('progress_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "lesson_id" integer NOT NULL,
  "percent_complete" double precision NOT NULL,
  "is_completed" boolean NOT NULL,
  "last_position" integer NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "published_class_grades" (
  "class_id" integer NOT NULL,
  "student_id" integer NOT NULL,
  "result" json NOT NULL,
  "published_at" timestamp with time zone NOT NULL
);
CREATE TABLE "quiz_questions" (
  "id" integer DEFAULT nextval('quiz_questions_id_seq'::regclass) NOT NULL,
  "quiz_id" integer NOT NULL,
  "question_text" text NOT NULL,
  "options" json NOT NULL,
  "correct_answer" text NOT NULL,
  "explanation" text,
  "order_index" integer NOT NULL,
  "bank_version_id" integer,
  "kind" character varying(16) DEFAULT 'single'::character varying NOT NULL
);
CREATE TABLE "quiz_sessions" (
  "quiz_id" integer NOT NULL,
  "user_id" integer NOT NULL,
  "token" character varying(32) NOT NULL,
  "started_at" timestamp with time zone NOT NULL,
  "deadline" timestamp with time zone,
  "submission_id" integer,
  "draft_answers" json,
  "draft_version" integer DEFAULT 0 NOT NULL
);
CREATE TABLE "quiz_submissions" (
  "id" integer DEFAULT nextval('quiz_submissions_id_seq'::regclass) NOT NULL,
  "quiz_id" integer NOT NULL,
  "user_id" integer NOT NULL,
  "answers" json NOT NULL,
  "score" double precision NOT NULL,
  "passed" boolean NOT NULL,
  "time_spent" integer,
  "submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
  "pending_review" boolean DEFAULT false NOT NULL,
  "review" json
);
CREATE TABLE "quizzes" (
  "id" integer DEFAULT nextval('quizzes_id_seq'::regclass) NOT NULL,
  "course_id" integer NOT NULL,
  "title" character varying(512) NOT NULL,
  "description" text,
  "time_limit" integer,
  "pass_score" double precision NOT NULL,
  "is_ai_generated" boolean NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "lesson_id" integer,
  "opens_at" timestamp with time zone,
  "closes_at" timestamp with time zone,
  "max_attempts" integer,
  "shuffle" boolean DEFAULT false NOT NULL,
  "is_required" boolean DEFAULT true NOT NULL
);
CREATE TABLE "student_topic_mastery" (
  "id" integer DEFAULT nextval('student_topic_mastery_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "course_id" integer NOT NULL,
  "topic_name" character varying(255) NOT NULL,
  "mastery_score" double precision DEFAULT 0.0 NOT NULL,
  "attempts_count" integer DEFAULT 0 NOT NULL,
  "weak_points" json,
  "strong_points" json,
  "recommended_next_step" character varying(512),
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "study_cards" (
  "id" integer DEFAULT nextval('study_cards_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "lesson_id" integer NOT NULL,
  "question" character varying(400) NOT NULL,
  "answer" character varying(2000) NOT NULL,
  "step" integer DEFAULT 0 NOT NULL,
  "revision" integer DEFAULT 1 NOT NULL,
  "due_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "study_prompts" (
  "source_id" bigint NOT NULL,
  "position" integer NOT NULL,
  "question" text NOT NULL,
  "answer" text NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "mistakes" integer DEFAULT 0 NOT NULL,
  "streak" integer DEFAULT 0 NOT NULL,
  "due_at" timestamp with time zone DEFAULT now() NOT NULL,
  "first_attempt" timestamp with time zone,
  "last_attempt" timestamp with time zone
);
CREATE TABLE "study_sources" (
  "id" bigint NOT NULL,
  "user_id" integer NOT NULL,
  "title" character varying(140) NOT NULL,
  "goal_date" date,
  "notes" text DEFAULT ''::text NOT NULL,
  "passages" jsonb NOT NULL,
  "bookmark" integer,
  "digest" character varying(64) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "support_tickets" (
  "id" integer DEFAULT nextval('support_tickets_id_seq'::regclass) NOT NULL,
  "owner_id" integer NOT NULL,
  "subject" character varying(160) NOT NULL,
  "message" text NOT NULL,
  "response" text,
  "reviewer_id" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "resolved_at" timestamp with time zone
);
CREATE TABLE "user_avatar_objects" (
  "user_id" integer NOT NULL,
  "key" character varying(180) NOT NULL,
  "remote" boolean NOT NULL
);
CREATE TABLE "users" (
  "id" integer DEFAULT nextval('users_id_seq'::regclass) NOT NULL,
  "email" character varying(255) NOT NULL,
  "name" character varying(255) NOT NULL,
  "hashed_password" character varying(255) NOT NULL,
  "role" userrole NOT NULL,
  "is_active" boolean NOT NULL,
  "avatar_url" character varying(512),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "token_version" integer DEFAULT 0 NOT NULL,
  "profile_fields" json
);
ALTER SEQUENCE "academic_catalog_id_seq" OWNED BY "academic_catalog"."id";
ALTER SEQUENCE "ai_message_feedback_id_seq" OWNED BY "ai_message_feedback"."id";
ALTER SEQUENCE "ai_usage_logs_id_seq" OWNED BY "ai_usage_logs"."id";
ALTER SEQUENCE "assignment_submissions_id_seq" OWNED BY "assignment_submissions"."id";
ALTER SEQUENCE "assignments_id_seq" OWNED BY "assignments"."id";
ALTER SEQUENCE "audit_logs_id_seq" OWNED BY "audit_logs"."id";
ALTER SEQUENCE "bank_question_versions_id_seq" OWNED BY "bank_question_versions"."id";
ALTER SEQUENCE "bank_questions_id_seq" OWNED BY "bank_questions"."id";
ALTER SEQUENCE "chat_messages_id_seq" OWNED BY "chat_messages"."id";
ALTER SEQUENCE "class_meetings_id_seq" OWNED BY "class_meetings"."id";
ALTER SEQUENCE "course_certificates_id_seq" OWNED BY "course_certificates"."id";
ALTER SEQUENCE "course_classes_id_seq" OWNED BY "course_classes"."id";
ALTER SEQUENCE "course_reviews_id_seq" OWNED BY "course_reviews"."id";
ALTER SEQUENCE "course_sections_id_seq" OWNED BY "course_sections"."id";
ALTER SEQUENCE "courses_id_seq" OWNED BY "courses"."id";
ALTER SEQUENCE "education_levels_id_seq" OWNED BY "education_levels"."id";
ALTER SEQUENCE "enrollments_id_seq" OWNED BY "enrollments"."id";
ALTER SEQUENCE "essay_gradings_id_seq" OWNED BY "essay_gradings"."id";
ALTER SEQUENCE "learning_categories_id_seq" OWNED BY "learning_categories"."id";
ALTER SEQUENCE "learning_events_id_seq" OWNED BY "learning_events"."id";
ALTER SEQUENCE "lesson_materials_id_seq" OWNED BY "lesson_materials"."id";
ALTER SEQUENCE "lessons_id_seq" OWNED BY "lessons"."id";
ALTER SEQUENCE "library_assets_id_seq" OWNED BY "library_assets"."id";
ALTER SEQUENCE "library_versions_id_seq" OWNED BY "library_versions"."id";
ALTER SEQUENCE "notifications_id_seq" OWNED BY "notifications"."id";
ALTER SEQUENCE "password_reset_tokens_id_seq" OWNED BY "password_reset_tokens"."id";
ALTER SEQUENCE "profile_change_requests_id_seq" OWNED BY "profile_change_requests"."id";
ALTER SEQUENCE "progress_id_seq" OWNED BY "progress"."id";
ALTER SEQUENCE "quiz_questions_id_seq" OWNED BY "quiz_questions"."id";
ALTER SEQUENCE "quiz_submissions_id_seq" OWNED BY "quiz_submissions"."id";
ALTER SEQUENCE "quizzes_id_seq" OWNED BY "quizzes"."id";
ALTER SEQUENCE "student_topic_mastery_id_seq" OWNED BY "student_topic_mastery"."id";
ALTER SEQUENCE "study_cards_id_seq" OWNED BY "study_cards"."id";
ALTER SEQUENCE "support_tickets_id_seq" OWNED BY "support_tickets"."id";
ALTER SEQUENCE "users_id_seq" OWNED BY "users"."id";
ALTER TABLE "academic_catalog" ADD CONSTRAINT "academic_catalog_pkey" PRIMARY KEY (id);
ALTER TABLE "academic_catalog" ADD CONSTRAINT "ck_academic_period" CHECK ((((starts_on IS NULL) AND (ends_on IS NULL)) OR ((starts_on IS NOT NULL) AND (ends_on IS NOT NULL) AND (starts_on <= ends_on) AND ((kind)::text = ANY ((ARRAY['semester'::character varying, 'academic_year'::character varying])::text[])))));
ALTER TABLE "academic_profile_topics" ADD CONSTRAINT "academic_profile_topics_pkey" PRIMARY KEY (user_id, topic_id);
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_pkey" PRIMARY KEY (user_id);
ALTER TABLE "ai_message_feedback" ADD CONSTRAINT "ai_message_feedback_pkey" PRIMARY KEY (id);
ALTER TABLE "ai_message_feedback" ADD CONSTRAINT "uq_ai_feedback_message_user" UNIQUE (message_id, user_id);
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_pkey" PRIMARY KEY (id);
ALTER TABLE "alembic_version" ADD CONSTRAINT "alembic_version_pkc" PRIMARY KEY (version_num);
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_assignment_id_student_id_attempt_key" UNIQUE (assignment_id, student_id, attempt);
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_pkey" PRIMARY KEY (id);
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_pkey" PRIMARY KEY (id);
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_pkey" PRIMARY KEY (id);
ALTER TABLE "bank_question_versions" ADD CONSTRAINT "bank_question_versions_pkey" PRIMARY KEY (id);
ALTER TABLE "bank_question_versions" ADD CONSTRAINT "bank_question_versions_question_id_version_key" UNIQUE (question_id, version);
ALTER TABLE "bank_questions" ADD CONSTRAINT "bank_questions_pkey" PRIMARY KEY (id);
ALTER TABLE "card_set_progress" ADD CONSTRAINT "card_set_progress_pkey" PRIMARY KEY (user_id, set_id, "position");
ALTER TABLE "card_set_saves" ADD CONSTRAINT "card_set_saves_pkey" PRIMARY KEY (user_id, set_id);
ALTER TABLE "card_sets" ADD CONSTRAINT "card_sets_check" CHECK ((((visibility = 'lesson'::text) AND (lesson_id IS NOT NULL) AND (owner_id IS NULL) AND (cards IS NULL)) OR ((visibility = ANY (ARRAY['private'::text, 'public'::text, 'org'::text, 'class'::text])) AND (lesson_id IS NULL) AND (owner_id IS NOT NULL) AND (title IS NOT NULL) AND (cards IS NOT NULL) AND ((jsonb_array_length(cards) >= 2) AND (jsonb_array_length(cards) <= 60)))));
ALTER TABLE "card_sets" ADD CONSTRAINT "card_sets_check1" CHECK (((visibility = 'org'::text) = (org_id IS NOT NULL)));
ALTER TABLE "card_sets" ADD CONSTRAINT "card_sets_check2" CHECK (((visibility = 'class'::text) = (class_id IS NOT NULL)));
ALTER TABLE "card_sets" ADD CONSTRAINT "card_sets_lesson_id_key" UNIQUE (lesson_id);
ALTER TABLE "card_sets" ADD CONSTRAINT "card_sets_pkey" PRIMARY KEY (id);
ALTER TABLE "card_sets" ADD CONSTRAINT "card_sets_retired_org" CHECK ((org_id IS NULL));
ALTER TABLE "chat_frames" ADD CONSTRAINT "chat_frames_pkey" PRIMARY KEY (message_id);
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_pkey" PRIMARY KEY (id);
ALTER TABLE "class_grade_appeals" ADD CONSTRAINT "class_grade_appeals_pkey" PRIMARY KEY (class_id, student_id, published_at);
ALTER TABLE "class_grade_exemptions" ADD CONSTRAINT "class_grade_exemptions_pkey" PRIMARY KEY (class_id, student_id, assignment_id);
ALTER TABLE "class_grade_policies" ADD CONSTRAINT "class_grade_policies_pkey" PRIMARY KEY (class_id);
ALTER TABLE "class_meetings" ADD CONSTRAINT "ck_class_meeting_interval" CHECK ((ends_at > starts_at));
ALTER TABLE "class_meetings" ADD CONSTRAINT "class_meetings_pkey" PRIMARY KEY (id);
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_pkey" PRIMARY KEY (class_id, enrollment_id);
ALTER TABLE "course_certificates" ADD CONSTRAINT "course_certificates_code_key" UNIQUE (code);
ALTER TABLE "course_certificates" ADD CONSTRAINT "course_certificates_course_id_user_id_key" UNIQUE (course_id, user_id);
ALTER TABLE "course_certificates" ADD CONSTRAINT "course_certificates_pkey" PRIMARY KEY (id);
ALTER TABLE "course_classes" ADD CONSTRAINT "ck_course_class_dates" CHECK ((ends_on >= starts_on));
ALTER TABLE "course_classes" ADD CONSTRAINT "course_classes_code_key" UNIQUE (code);
ALTER TABLE "course_classes" ADD CONSTRAINT "course_classes_invite_hash_key" UNIQUE (invite_hash);
ALTER TABLE "course_classes" ADD CONSTRAINT "course_classes_pkey" PRIMARY KEY (id);
ALTER TABLE "course_reviews" ADD CONSTRAINT "ck_course_review_rating" CHECK (((rating >= 1) AND (rating <= 5)));
ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_pkey" PRIMARY KEY (id);
ALTER TABLE "course_reviews" ADD CONSTRAINT "uq_course_review_user" UNIQUE (course_id, user_id);
ALTER TABLE "course_sections" ADD CONSTRAINT "course_sections_pkey" PRIMARY KEY (id);
ALTER TABLE "courses" ADD CONSTRAINT "courses_pkey" PRIMARY KEY (id);
ALTER TABLE "document_chunks" ADD CONSTRAINT "document_chunks_pkey" PRIMARY KEY (id);
ALTER TABLE "education_levels" ADD CONSTRAINT "education_levels_code_key" UNIQUE (code);
ALTER TABLE "education_levels" ADD CONSTRAINT "education_levels_pkey" PRIMARY KEY (id);
ALTER TABLE "email_changes" ADD CONSTRAINT "email_changes_pkey" PRIMARY KEY (user_id);
ALTER TABLE "email_changes" ADD CONSTRAINT "email_changes_token_hash_key" UNIQUE (token_hash);
ALTER TABLE "enrollment_requests" ADD CONSTRAINT "enrollment_requests_pkey" PRIMARY KEY (course_id, user_id);
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_pkey" PRIMARY KEY (id);
ALTER TABLE "enrollments" ADD CONSTRAINT "uq_user_course_enrollment" UNIQUE (user_id, course_id);
ALTER TABLE "essay_gradings" ADD CONSTRAINT "essay_gradings_pkey" PRIMARY KEY (id);
ALTER TABLE "learning_categories" ADD CONSTRAINT "learning_categories_pkey" PRIMARY KEY (id);
ALTER TABLE "learning_categories" ADD CONSTRAINT "learning_categories_slug_key" UNIQUE (slug);
ALTER TABLE "learning_events" ADD CONSTRAINT "learning_events_pkey" PRIMARY KEY (id);
ALTER TABLE "lesson_materials" ADD CONSTRAINT "lesson_materials_pkey" PRIMARY KEY (id);
ALTER TABLE "lesson_materials" ADD CONSTRAINT "uq_lesson_materials_storage_key" UNIQUE (storage_key);
ALTER TABLE "lesson_reviews" ADD CONSTRAINT "lesson_reviews_check" CHECK (((state = 'ready'::text) = (result IS NOT NULL)));
ALTER TABLE "lesson_reviews" ADD CONSTRAINT "lesson_reviews_pkey" PRIMARY KEY (lesson_id);
ALTER TABLE "lesson_reviews" ADD CONSTRAINT "lesson_reviews_state_check" CHECK ((state = ANY (ARRAY['queued'::text, 'processing'::text, 'ready'::text, 'empty'::text, 'failed'::text, 'quota'::text])));
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_pkey" PRIMARY KEY (id);
ALTER TABLE "library_assets" ADD CONSTRAINT "library_assets_pkey" PRIMARY KEY (id);
ALTER TABLE "library_versions" ADD CONSTRAINT "library_versions_asset_id_version_key" UNIQUE (asset_id, version);
ALTER TABLE "library_versions" ADD CONSTRAINT "library_versions_pkey" PRIMARY KEY (id);
ALTER TABLE "library_versions" ADD CONSTRAINT "library_versions_storage_key_key" UNIQUE (storage_key);
ALTER TABLE "meeting_attendance" ADD CONSTRAINT "meeting_attendance_pkey" PRIMARY KEY (meeting_id, user_id);
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_pkey" PRIMARY KEY (id);
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY (id);
ALTER TABLE "profile_change_requests" ADD CONSTRAINT "profile_change_requests_pkey" PRIMARY KEY (id);
ALTER TABLE "progress" ADD CONSTRAINT "progress_pkey" PRIMARY KEY (id);
ALTER TABLE "progress" ADD CONSTRAINT "uq_user_lesson_progress" UNIQUE (user_id, lesson_id);
ALTER TABLE "published_class_grades" ADD CONSTRAINT "published_class_grades_pkey" PRIMARY KEY (class_id, student_id);
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_pkey" PRIMARY KEY (id);
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_pkey" PRIMARY KEY (quiz_id, user_id);
ALTER TABLE "quiz_submissions" ADD CONSTRAINT "quiz_submissions_pkey" PRIMARY KEY (id);
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_pkey" PRIMARY KEY (id);
ALTER TABLE "student_topic_mastery" ADD CONSTRAINT "student_topic_mastery_pkey" PRIMARY KEY (id);
ALTER TABLE "student_topic_mastery" ADD CONSTRAINT "uq_user_course_topic_mastery" UNIQUE (user_id, course_id, topic_name);
ALTER TABLE "study_cards" ADD CONSTRAINT "study_cards_pkey" PRIMARY KEY (id);
ALTER TABLE "study_cards" ADD CONSTRAINT "uq_card_question" UNIQUE (user_id, lesson_id, question);
ALTER TABLE "study_prompts" ADD CONSTRAINT "study_prompts_check" CHECK (((attempts >= mistakes) AND (mistakes >= 0) AND ((streak >= 0) AND (streak <= attempts))));
ALTER TABLE "study_prompts" ADD CONSTRAINT "study_prompts_pkey" PRIMARY KEY (source_id, "position");
ALTER TABLE "study_prompts" ADD CONSTRAINT "study_prompts_position_check" CHECK (("position" >= 0));
ALTER TABLE "study_sources" ADD CONSTRAINT "study_sources_check" CHECK (((bookmark >= 0) AND (bookmark < jsonb_array_length(passages))));
ALTER TABLE "study_sources" ADD CONSTRAINT "study_sources_passages_check" CHECK ((jsonb_typeof(passages) = 'array'::text));
ALTER TABLE "study_sources" ADD CONSTRAINT "study_sources_pkey" PRIMARY KEY (id);
ALTER TABLE "study_sources" ADD CONSTRAINT "study_sources_user_id_digest_key" UNIQUE (user_id, digest);
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_pkey" PRIMARY KEY (id);
ALTER TABLE "user_avatar_objects" ADD CONSTRAINT "user_avatar_objects_key_key" UNIQUE (key);
ALTER TABLE "user_avatar_objects" ADD CONSTRAINT "user_avatar_objects_pkey" PRIMARY KEY (user_id);
ALTER TABLE "users" ADD CONSTRAINT "users_pkey" PRIMARY KEY (id);
ALTER TABLE "academic_catalog" ADD CONSTRAINT "academic_catalog_parent_id_fkey" FOREIGN KEY (parent_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profile_topics" ADD CONSTRAINT "academic_profile_topics_topic_id_fkey" FOREIGN KEY (topic_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profile_topics" ADD CONSTRAINT "academic_profile_topics_user_id_fkey" FOREIGN KEY (user_id) REFERENCES academic_profiles(user_id) ON DELETE CASCADE;
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_admission_year_id_fkey" FOREIGN KEY (admission_year_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_degree_id_fkey" FOREIGN KEY (degree_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_department_id_fkey" FOREIGN KEY (department_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_faculty_id_fkey" FOREIGN KEY (faculty_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_major_id_fkey" FOREIGN KEY (major_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_organization_id_fkey" FOREIGN KEY (organization_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_student_group_id_fkey" FOREIGN KEY (student_group_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_title_id_fkey" FOREIGN KEY (title_id) REFERENCES academic_catalog(id);
ALTER TABLE "academic_profiles" ADD CONSTRAINT "academic_profiles_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "ai_message_feedback" ADD CONSTRAINT "ai_message_feedback_message_id_fkey" FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE;
ALTER TABLE "ai_message_feedback" ADD CONSTRAINT "ai_message_feedback_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_assignment_id_fkey" FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE;
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_graded_by_fkey" FOREIGN KEY (graded_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_student_id_fkey" FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE "assignments" ADD CONSTRAINT "fk_assignments_class" FOREIGN KEY (class_id) REFERENCES course_classes(id);
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE "bank_question_versions" ADD CONSTRAINT "bank_question_versions_question_id_fkey" FOREIGN KEY (question_id) REFERENCES bank_questions(id);
ALTER TABLE "bank_questions" ADD CONSTRAINT "bank_questions_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id);
ALTER TABLE "bank_questions" ADD CONSTRAINT "bank_questions_section_id_fkey" FOREIGN KEY (section_id) REFERENCES course_sections(id) ON DELETE SET NULL;
ALTER TABLE "card_set_progress" ADD CONSTRAINT "card_set_progress_set_id_fkey" FOREIGN KEY (set_id) REFERENCES card_sets(id) ON DELETE CASCADE;
ALTER TABLE "card_set_progress" ADD CONSTRAINT "card_set_progress_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "card_set_saves" ADD CONSTRAINT "card_set_saves_set_id_fkey" FOREIGN KEY (set_id) REFERENCES card_sets(id) ON DELETE CASCADE;
ALTER TABLE "card_set_saves" ADD CONSTRAINT "card_set_saves_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "card_sets" ADD CONSTRAINT "card_sets_class_id_fkey" FOREIGN KEY (class_id) REFERENCES course_classes(id) ON DELETE CASCADE;
ALTER TABLE "card_sets" ADD CONSTRAINT "card_sets_lesson_id_fkey" FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE;
ALTER TABLE "card_sets" ADD CONSTRAINT "card_sets_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "chat_frames" ADD CONSTRAINT "chat_frames_message_id_fkey" FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE;
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL;
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_lesson_id_fkey" FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE;
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "class_grade_appeals" ADD CONSTRAINT "class_grade_appeals_class_id_fkey" FOREIGN KEY (class_id) REFERENCES course_classes(id) ON DELETE CASCADE;
ALTER TABLE "class_grade_appeals" ADD CONSTRAINT "class_grade_appeals_reviewer_id_fkey" FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE "class_grade_appeals" ADD CONSTRAINT "class_grade_appeals_student_id_fkey" FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "class_grade_exemptions" ADD CONSTRAINT "class_grade_exemptions_assignment_id_fkey" FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE;
ALTER TABLE "class_grade_exemptions" ADD CONSTRAINT "class_grade_exemptions_class_id_fkey" FOREIGN KEY (class_id) REFERENCES course_classes(id) ON DELETE CASCADE;
ALTER TABLE "class_grade_exemptions" ADD CONSTRAINT "class_grade_exemptions_student_id_fkey" FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "class_grade_policies" ADD CONSTRAINT "class_grade_policies_class_id_fkey" FOREIGN KEY (class_id) REFERENCES course_classes(id) ON DELETE CASCADE;
ALTER TABLE "class_grade_policies" ADD CONSTRAINT "class_grade_policies_final_quiz_id_fkey" FOREIGN KEY (final_quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL;
ALTER TABLE "class_grade_policies" ADD CONSTRAINT "class_grade_policies_midterm_quiz_id_fkey" FOREIGN KEY (midterm_quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL;
ALTER TABLE "class_meetings" ADD CONSTRAINT "class_meetings_class_id_fkey" FOREIGN KEY (class_id) REFERENCES course_classes(id) ON DELETE CASCADE;
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_class_id_fkey" FOREIGN KEY (class_id) REFERENCES course_classes(id) ON DELETE CASCADE;
ALTER TABLE "class_memberships" ADD CONSTRAINT "class_memberships_enrollment_id_fkey" FOREIGN KEY (enrollment_id) REFERENCES enrollments(id) ON DELETE CASCADE;
ALTER TABLE "course_certificates" ADD CONSTRAINT "course_certificates_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id);
ALTER TABLE "course_certificates" ADD CONSTRAINT "course_certificates_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE "course_classes" ADD CONSTRAINT "course_classes_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE "course_classes" ADD CONSTRAINT "course_classes_facilitator_id_fkey" FOREIGN KEY (facilitator_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE "course_classes" ADD CONSTRAINT "course_classes_semester_id_fkey" FOREIGN KEY (semester_id) REFERENCES academic_catalog(id);
ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE "course_reviews" ADD CONSTRAINT "course_reviews_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "course_sections" ADD CONSTRAINT "course_sections_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE "courses" ADD CONSTRAINT "courses_category_id_fkey" FOREIGN KEY (category_id) REFERENCES learning_categories(id) ON DELETE SET NULL;
ALTER TABLE "courses" ADD CONSTRAINT "courses_education_level_id_fkey" FOREIGN KEY (education_level_id) REFERENCES education_levels(id) ON DELETE SET NULL;
ALTER TABLE "courses" ADD CONSTRAINT "courses_instructor_id_fkey" FOREIGN KEY (instructor_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "courses" ADD CONSTRAINT "courses_prerequisite_id_fkey" FOREIGN KEY (prerequisite_id) REFERENCES courses(id);
ALTER TABLE "email_changes" ADD CONSTRAINT "email_changes_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "enrollment_requests" ADD CONSTRAINT "enrollment_requests_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE "enrollment_requests" ADD CONSTRAINT "enrollment_requests_reviewer_id_fkey" FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE "enrollment_requests" ADD CONSTRAINT "enrollment_requests_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "essay_gradings" ADD CONSTRAINT "essay_gradings_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL;
ALTER TABLE "essay_gradings" ADD CONSTRAINT "essay_gradings_instructor_id_fkey" FOREIGN KEY (instructor_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "essay_gradings" ADD CONSTRAINT "essay_gradings_lesson_id_fkey" FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE SET NULL;
ALTER TABLE "learning_categories" ADD CONSTRAINT "learning_categories_parent_id_fkey" FOREIGN KEY (parent_id) REFERENCES learning_categories(id) ON DELETE SET NULL;
ALTER TABLE "learning_events" ADD CONSTRAINT "learning_events_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL;
ALTER TABLE "learning_events" ADD CONSTRAINT "learning_events_lesson_id_fkey" FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE SET NULL;
ALTER TABLE "learning_events" ADD CONSTRAINT "learning_events_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "lesson_materials" ADD CONSTRAINT "fk_material_library_version" FOREIGN KEY (library_version_id) REFERENCES library_versions(id);
ALTER TABLE "lesson_materials" ADD CONSTRAINT "lesson_materials_lesson_id_fkey" FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE;
ALTER TABLE "lesson_reviews" ADD CONSTRAINT "lesson_reviews_lesson_id_fkey" FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE;
ALTER TABLE "lessons" ADD CONSTRAINT "fk_lessons_section" FOREIGN KEY (section_id) REFERENCES course_sections(id) ON DELETE SET NULL;
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE "library_assets" ADD CONSTRAINT "library_assets_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES users(id);
ALTER TABLE "library_versions" ADD CONSTRAINT "library_versions_asset_id_fkey" FOREIGN KEY (asset_id) REFERENCES library_assets(id);
ALTER TABLE "meeting_attendance" ADD CONSTRAINT "meeting_attendance_meeting_id_fkey" FOREIGN KEY (meeting_id) REFERENCES class_meetings(id);
ALTER TABLE "meeting_attendance" ADD CONSTRAINT "meeting_attendance_recorded_by_fkey" FOREIGN KEY (recorded_by) REFERENCES users(id);
ALTER TABLE "meeting_attendance" ADD CONSTRAINT "meeting_attendance_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "profile_change_requests" ADD CONSTRAINT "profile_change_requests_reviewer_id_fkey" FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE "profile_change_requests" ADD CONSTRAINT "profile_change_requests_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "progress" ADD CONSTRAINT "progress_lesson_id_fkey" FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE;
ALTER TABLE "progress" ADD CONSTRAINT "progress_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "published_class_grades" ADD CONSTRAINT "published_class_grades_class_id_fkey" FOREIGN KEY (class_id) REFERENCES course_classes(id) ON DELETE CASCADE;
ALTER TABLE "published_class_grades" ADD CONSTRAINT "published_class_grades_student_id_fkey" FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "quiz_questions" ADD CONSTRAINT "fk_quiz_bank_version" FOREIGN KEY (bank_version_id) REFERENCES bank_question_versions(id);
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_quiz_id_fkey" FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_quiz_id_fkey" FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_submission_id_fkey" FOREIGN KEY (submission_id) REFERENCES quiz_submissions(id) ON DELETE SET NULL;
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "quiz_submissions" ADD CONSTRAINT "quiz_submissions_quiz_id_fkey" FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;
ALTER TABLE "quiz_submissions" ADD CONSTRAINT "quiz_submissions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "quizzes" ADD CONSTRAINT "fk_quizzes_lesson_id_lessons" FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE SET NULL;
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE "student_topic_mastery" ADD CONSTRAINT "student_topic_mastery_course_id_fkey" FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE;
ALTER TABLE "student_topic_mastery" ADD CONSTRAINT "student_topic_mastery_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "study_cards" ADD CONSTRAINT "study_cards_lesson_id_fkey" FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE;
ALTER TABLE "study_cards" ADD CONSTRAINT "study_cards_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "study_prompts" ADD CONSTRAINT "study_prompts_source_id_fkey" FOREIGN KEY (source_id) REFERENCES study_sources(id) ON DELETE CASCADE;
ALTER TABLE "study_sources" ADD CONSTRAINT "study_sources_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_reviewer_id_fkey" FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE "user_avatar_objects" ADD CONSTRAINT "user_avatar_objects_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX card_sets_owner ON public.card_sets USING btree (owner_id, updated_at DESC);
CREATE INDEX card_sets_scope ON public.card_sets USING btree (visibility, updated_at DESC);
CREATE INDEX idx_document_chunks_embedding_hnsw ON public.document_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX ix_academic_catalog_lookup ON public.academic_catalog USING btree (kind, parent_id, active);
CREATE INDEX ix_ai_message_feedback_message_id ON public.ai_message_feedback USING btree (message_id);
CREATE INDEX ix_ai_message_feedback_user_id ON public.ai_message_feedback USING btree (user_id);
CREATE INDEX ix_ai_usage_logs_created_at ON public.ai_usage_logs USING btree (created_at);
CREATE INDEX ix_ai_usage_logs_feature ON public.ai_usage_logs USING btree (feature);
CREATE INDEX ix_ai_usage_logs_lesson_id ON public.ai_usage_logs USING btree (lesson_id);
CREATE INDEX ix_ai_usage_logs_user_id ON public.ai_usage_logs USING btree (user_id);
CREATE INDEX ix_assignment_submissions_assignment_id ON public.assignment_submissions USING btree (assignment_id);
CREATE INDEX ix_assignments_class_id ON public.assignments USING btree (class_id);
CREATE INDEX ix_assignments_course_id ON public.assignments USING btree (course_id);
CREATE INDEX ix_bank_question_versions_question_id ON public.bank_question_versions USING btree (question_id);
CREATE INDEX ix_bank_questions_course_id ON public.bank_questions USING btree (course_id);
CREATE INDEX ix_cards_lesson ON public.study_cards USING btree (lesson_id);
CREATE INDEX ix_cards_schedule ON public.study_cards USING btree (user_id, due_at, id);
CREATE INDEX ix_chat_frames_expires_at ON public.chat_frames USING btree (expires_at);
CREATE INDEX ix_chat_messages_lesson_id ON public.chat_messages USING btree (lesson_id);
CREATE INDEX ix_chat_messages_user_id ON public.chat_messages USING btree (user_id);
CREATE INDEX ix_chat_messages_user_lesson_created ON public.chat_messages USING btree (user_id, lesson_id, created_at);
CREATE INDEX ix_class_meetings_class_id ON public.class_meetings USING btree (class_id);
CREATE INDEX ix_class_meetings_starts_at ON public.class_meetings USING btree (starts_at);
CREATE INDEX ix_class_memberships_enrollment_id ON public.class_memberships USING btree (enrollment_id);
CREATE INDEX ix_course_certificates_user_id ON public.course_certificates USING btree (user_id);
CREATE INDEX ix_course_classes_course_id ON public.course_classes USING btree (course_id);
CREATE INDEX ix_course_classes_facilitator_id ON public.course_classes USING btree (facilitator_id);
CREATE INDEX ix_course_reviews_course_id ON public.course_reviews USING btree (course_id);
CREATE INDEX ix_course_reviews_created_at ON public.course_reviews USING btree (created_at);
CREATE INDEX ix_course_reviews_user_id ON public.course_reviews USING btree (user_id);
CREATE INDEX ix_course_sections_course_id ON public.course_sections USING btree (course_id);
CREATE INDEX ix_courses_category_id ON public.courses USING btree (category_id);
CREATE INDEX ix_courses_education_level_id ON public.courses USING btree (education_level_id);
CREATE INDEX ix_courses_id ON public.courses USING btree (id);
CREATE INDEX ix_courses_instructor_id ON public.courses USING btree (instructor_id);
CREATE INDEX ix_document_chunks_lesson_id ON public.document_chunks USING btree (lesson_id);
CREATE INDEX ix_education_levels_code ON public.education_levels USING btree (code);
CREATE INDEX ix_enrollments_course_id ON public.enrollments USING btree (course_id);
CREATE INDEX ix_enrollments_id ON public.enrollments USING btree (id);
CREATE INDEX ix_enrollments_user_id ON public.enrollments USING btree (user_id);
CREATE INDEX ix_essay_gradings_course_id ON public.essay_gradings USING btree (course_id);
CREATE INDEX ix_essay_gradings_created_at ON public.essay_gradings USING btree (created_at);
CREATE INDEX ix_essay_gradings_instructor_id ON public.essay_gradings USING btree (instructor_id);
CREATE INDEX ix_essay_gradings_lesson_id ON public.essay_gradings USING btree (lesson_id);
CREATE INDEX ix_learning_categories_parent_id ON public.learning_categories USING btree (parent_id);
CREATE INDEX ix_learning_categories_slug ON public.learning_categories USING btree (slug);
CREATE INDEX ix_learning_events_course_id ON public.learning_events USING btree (course_id);
CREATE INDEX ix_learning_events_course_type_created ON public.learning_events USING btree (course_id, event_type, created_at);
CREATE INDEX ix_learning_events_created_at ON public.learning_events USING btree (created_at);
CREATE INDEX ix_learning_events_event_type ON public.learning_events USING btree (event_type);
CREATE INDEX ix_learning_events_lesson_id ON public.learning_events USING btree (lesson_id);
CREATE INDEX ix_learning_events_user_created ON public.learning_events USING btree (user_id, created_at);
CREATE INDEX ix_learning_events_user_id ON public.learning_events USING btree (user_id);
CREATE INDEX ix_lesson_materials_id ON public.lesson_materials USING btree (id);
CREATE INDEX ix_lesson_materials_lesson_id ON public.lesson_materials USING btree (lesson_id);
CREATE INDEX ix_lesson_materials_library_version_id ON public.lesson_materials USING btree (library_version_id);
CREATE INDEX ix_lessons_course_id ON public.lessons USING btree (course_id);
CREATE INDEX ix_lessons_id ON public.lessons USING btree (id);
CREATE INDEX ix_lessons_section_id ON public.lessons USING btree (section_id);
CREATE INDEX ix_lessons_youtube_video_id ON public.lessons USING btree (youtube_video_id);
CREATE INDEX ix_library_assets_owner_id ON public.library_assets USING btree (owner_id);
CREATE INDEX ix_library_versions_asset_id ON public.library_versions USING btree (asset_id);
CREATE INDEX ix_notifications_user_id ON public.notifications USING btree (user_id);
CREATE INDEX ix_password_reset_tokens_id ON public.password_reset_tokens USING btree (id);
CREATE INDEX ix_password_reset_tokens_user_created ON public.password_reset_tokens USING btree (user_id, created_at);
CREATE INDEX ix_password_reset_tokens_user_id ON public.password_reset_tokens USING btree (user_id);
CREATE INDEX ix_profile_change_queue ON public.profile_change_requests USING btree (status, id);
CREATE INDEX ix_profile_change_requests_user_id ON public.profile_change_requests USING btree (user_id);
CREATE INDEX ix_progress_id ON public.progress USING btree (id);
CREATE INDEX ix_progress_lesson_id ON public.progress USING btree (lesson_id);
CREATE INDEX ix_progress_user_id ON public.progress USING btree (user_id);
CREATE INDEX ix_quiz_pending_deadlines ON public.quiz_sessions USING btree (deadline) WHERE (submission_id IS NULL);
CREATE INDEX ix_quiz_questions_id ON public.quiz_questions USING btree (id);
CREATE INDEX ix_quiz_questions_quiz_id ON public.quiz_questions USING btree (quiz_id);
CREATE INDEX ix_quiz_student_attempts ON public.quiz_submissions USING btree (quiz_id, user_id);
CREATE INDEX ix_quiz_submissions_id ON public.quiz_submissions USING btree (id);
CREATE INDEX ix_quiz_submissions_quiz_id ON public.quiz_submissions USING btree (quiz_id);
CREATE INDEX ix_quiz_submissions_user_id ON public.quiz_submissions USING btree (user_id);
CREATE INDEX ix_quizzes_course_id ON public.quizzes USING btree (course_id);
CREATE INDEX ix_quizzes_id ON public.quizzes USING btree (id);
CREATE INDEX ix_quizzes_lesson_id ON public.quizzes USING btree (lesson_id);
CREATE INDEX ix_review_due ON public.lesson_reviews USING btree (due_at) WHERE (state = ANY (ARRAY['queued'::text, 'processing'::text, 'quota'::text]));
CREATE INDEX ix_student_topic_mastery_course_id ON public.student_topic_mastery USING btree (course_id);
CREATE INDEX ix_student_topic_mastery_user_id ON public.student_topic_mastery USING btree (user_id);
CREATE INDEX ix_support_tickets_owner_id ON public.support_tickets USING btree (owner_id);
CREATE INDEX ix_support_tickets_resolved_at ON public.support_tickets USING btree (resolved_at);
CREATE INDEX ix_users_id ON public.users USING btree (id);
CREATE INDEX study_prompts_due ON public.study_prompts USING btree (source_id, due_at);
CREATE INDEX study_sources_recent ON public.study_sources USING btree (user_id, updated_at DESC, id DESC);
CREATE UNIQUE INDEX ix_courses_slug ON public.courses USING btree (slug);
CREATE UNIQUE INDEX ix_password_reset_tokens_token_hash ON public.password_reset_tokens USING btree (token_hash);
CREATE UNIQUE INDEX ix_users_email ON public.users USING btree (email);
CREATE UNIQUE INDEX uq_academic_catalog_code ON public.academic_catalog USING btree (kind, COALESCE(parent_id, 0), lower((code)::text));
CREATE UNIQUE INDEX uq_lessons_course_youtube_video ON public.lessons USING btree (course_id, youtube_video_id) WHERE (youtube_video_id IS NOT NULL);
CREATE UNIQUE INDEX uq_pending_profile_change ON public.profile_change_requests USING btree (user_id) WHERE ((status)::text = 'pending'::text);
