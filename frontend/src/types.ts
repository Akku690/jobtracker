export const stages = ["Wishlist", "Applied", "OA", "Interview", "Offer", "Rejected"] as const;
export type Stage = (typeof stages)[number];

export interface User {
  id: number;
  email: string;
  name: string;
}

export interface Application {
  id: number;
  company: string;
  role: string;
  status: Stage;
  applied_date: string | null;
  job_url: string | null;
  salary: string | null;
  notes: string | null;
  created_at: string;
}

export interface Resume {
  id: number;
  file_name: string;
  uploaded_at: string;
}

export interface ScoreResult {
  id: number;
  score: number;
  matched_keywords: string[];
  missing_keywords: string[];
  suggestions: string[];
  generated_by: "llm" | "local";
}

export interface Summary {
  total_applications: number;
  response_rate: number;
  weekly_applications: { week: string; count: number }[];
  stage_funnel: { stage: Stage; count: number }[];
}

export interface Reminder {
  id: number;
  application_id: number;
  remind_at: string;
  sent: boolean;
  kind: string;
}
