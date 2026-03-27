export type SubmissionStatus = 'pending' | 'fetching' | 'analysing' | 'complete' | 'error';
export type WorkflowStatus = 'started' | 'fetching' | 'analysing' | 'categorising' | 'extracting' | 'complete' | 'error';
export type Sentiment = 'positive' | 'negative' | 'neutral' | 'mixed';

export interface Submission {
  id: string;
  url: string;
  title: string | null;
  content: string | null;
  status: SubmissionStatus;
  error_message: string | null;
  created_at: string;
}

export interface AiSummary {
  id: string;
  submission_id: string;
  summary: string | null;
  key_insights: string[] | null;
  model_used: string | null;
  created_at: string;
}

export interface DeepAnalysis {
  id: string;
  submission_id: string;
  categories: string[] | null;
  sentiment: Sentiment | null;
  sentiment_confidence: number | null;
  entities: {
    people: string[];
    companies: string[];
    technologies: string[];
  } | null;
  model_used: string | null;
  created_at: string;
}

export interface WorkflowRun {
  id: string;
  workflow_run_id: string;
  submission_id: string;
  status: WorkflowStatus;
  step: string | null;
  error: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface AiUsageLog {
  id: string;
  submission_id: string;
  endpoint: string | null;
  model: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  latency_ms: number | null;
  created_at: string;
}

export interface SubmissionListItem {
  id: string;
  url: string;
  title: string | null;
  status: SubmissionStatus;
  created_at: string;
  categories: string[] | null;
  sentiment: Sentiment | null;
  sentiment_confidence: number | null;
}

export interface SubmissionsResponse {
  submissions: SubmissionListItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface SubmissionDetailResponse {
  submission: Submission;
  summary: AiSummary | null;
  deep_analysis: DeepAnalysis | null;
  workflow_run: WorkflowRun | null;
}

export interface AnalyseRequest {
  url: string;
}

export interface WorkflowRequest {
  submissionId: string;
  workflowRunId: string;
}
