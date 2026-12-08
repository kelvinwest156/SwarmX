export interface SystemLog {
  timestamp: string;
  level: string;
  message: string;
}

export interface AgentStatus {
  is_active: boolean;
  auto_pilot_mode: boolean;
  daily_action_cap: number;
  daily_actions_used: number;
  daily_tokens_used?: number;
  daily_token_cap?: number;
  hourly_action_cap?: number;
  hourly_actions_used?: number;
  smart_query_enabled?: boolean;
  warmup_mode?: boolean;
  active_search_query?: string | null;
  learned_examples_count?: number;
  cooldown_active: boolean;
  cooldown_seconds_remaining: number;
  within_active_hours: boolean;
  active_hours_start?: number;
  active_hours_end?: number;
  scheduled_count: number;
  is_logged_in: boolean;
  supports_interactive_browser?: boolean;
  linked_username?: string | null;
  pending_approvals_count: number;
  total_processed_count: number;
  selected_model: string;
  plan_tier?: string;
  subscription_status?: string;
  trial_days_remaining?: number | null;
  daily_original_post_cap?: number;
  recent_logs: SystemLog[];
}

export interface AgentConfig {
  masked_api_key?: string | null;
  [k: string]: unknown;
}

export interface TweetItem {
  tweet_id: string;
  action_type: string;
  tweet_text?: string | null;
  tweet_author?: string | null;
  tweet_url?: string | null;
  media_url?: string | null;
  generated_text?: string | null;
  variants_json?: string | null;
  tweet_metrics?: string | null;
  should_like?: boolean | null;
  urgency_score?: number | null;
  user_edited?: boolean | null;
  status: string;
  scheduled_for?: string | null;
  error_message?: string | null;
  timestamp: string;
}

export interface AnalyticsData {
  kpis: {
    total_evaluated: number;
    published_count: number;
    scheduled_count: number;
    pending_count: number;
    skipped_count: number;
    failed_count: number;
    approval_rate: number;
    feed_likes_captured: number;
    feed_replies_captured: number;
    avg_engagement_score: number;
    avg_draft_length: number;
    daily_used: number;
    daily_cap: number;
    hourly_used?: number;
    hourly_cap?: number;
    learned_examples_count?: number;
    estimated_reach?: number;
    estimated_reach_growth?: string;
    engagement_rate?: number;
    resonance_benchmark?: string;
    consistency_streak?: number;
    account_health_score?: number;
    account_health_label?: string;
  };
  creator_vitals?: {
    estimated_reach: number;
    estimated_reach_growth: string;
    engagement_rate: number;
    resonance_benchmark: string;
    consistency_streak: number;
    account_health_score: number;
    account_health_label: string;
    daily_actions_used: number;
    daily_action_cap: number;
  };
  strategy_brief?: {
    headline: string;
    insight: string;
    recommended_action: string;
    suggested_query: string;
  };
  top_bangers?: Array<{
    tweet_id: string;
    text: string;
    action_type: string;
    status: string;
    likes: number;
    replies: number;
    estimated_impressions: number;
    timestamp: string;
    target_author?: string;
  }>;
  reply_guy_targets?: Array<{
    author: string;
    interactions: number;
    likes_captured: number;
    replies_captured: number;
    resonance_score: number;
    status: string;
    action: string;
  }>;
  format_roi?: Array<{
    format: string;
    count: number;
    multiplier: string;
    role: string;
    color: string;
  }>;
  daily_growth?: Array<{
    date: string;
    impressions: number;
    interactions: number;
    published: number;
  }>;
  learning_memory?: {
    approved: Array<{ tweet_text: string; reply_text: string; user_edited: boolean }>;
    skipped: Array<{ tweet_text: string; reason: string }>;
    total_learned: number;
  };
  velocity_shield?: {
    hourly_used: number;
    hourly_cap: number;
    daily_used: number;
    daily_cap: number;
    warmup_mode: boolean;
    smart_query_enabled: boolean;
    active_search_query: string;
    learned_examples_count: number;
  };
  content_mix: Array<{ label: string; key: string; count: number; color?: string }>;
}

export interface SwarmAgentItem {
  agent_name: string;
  display_name: string;
  role_summary: string;
  is_enabled: boolean;
  cron_expr: string;
  cron_human: string;
  timezone: string;
  settings: Record<string, any>;
  status: string;
  last_run_at: string | null;
  next_run_at: string | null;
  last_summary: string | null;
  last_error: string | null;
  runs_today: number;
  tokens_today: number;
  cost_usd_today: number;
}

export interface RadarTopic {
  title: string;
  source?: string;
  url: string;
  summary?: string;
  hook_summary?: string;
  suggested_query?: string;
  angle?: string;
  relevance_score?: number;
}
