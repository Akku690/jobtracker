import type { Application, Reminder, Resume, ScoreResult, Stage, Summary, User } from "./types";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000";
const TOKEN_KEY = "jobtrackr_token";

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (getToken()) headers.set("Authorization", `Bearer ${getToken()}`);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function authenticate(path: "/auth/login" | "/auth/signup", payload: object) {
  const result = await request<{ access_token: string; user: User }>(path, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  localStorage.setItem(TOKEN_KEY, result.access_token);
  return result.user;
}

export async function authenticateGoogle(credential: string) {
  const result = await request<{ access_token: string; user: User }>("/auth/google", {
    method: "POST",
    body: JSON.stringify({ credential }),
  });
  localStorage.setItem(TOKEN_KEY, result.access_token);
  return result.user;
}

export const fetchMe = () => request<User>("/auth/me");
export const fetchApplications = () => request<Application[]>("/applications");
export const fetchResumes = () => request<Resume[]>("/resumes");
export const fetchSummary = () => request<Summary>("/analytics/summary");

export const createApplication = (payload: Partial<Application>) =>
  request<Application>("/applications", { method: "POST", body: JSON.stringify(payload) });

export const updateApplication = (id: number, payload: Partial<Application>) =>
  request<Application>(`/applications/${id}`, { method: "PATCH", body: JSON.stringify(payload) });

export const deleteApplication = (id: number) =>
  request<void>(`/applications/${id}`, { method: "DELETE" });

export async function uploadResume(file: File) {
  const body = new FormData();
  body.append("file", file);
  return request<Resume>("/resumes/upload", { method: "POST", body });
}

export const deleteResume = (id: number) =>
  request<void>(`/resumes/${id}`, { method: "DELETE" });

export const scoreResume = (resume_id: number, job_description: string) =>
  request<ScoreResult>("/score", {
    method: "POST",
    body: JSON.stringify({ resume_id, job_description }),
  });

export const moveApplication = (id: number, status: Stage) => updateApplication(id, { status });

export const fetchReminders = () => request<Reminder[]>("/reminders");

export const createReminder = (payload: { application_id: number; remind_at: string; kind: string }) =>
  request<Reminder>("/reminders", { method: "POST", body: JSON.stringify(payload) });

export const deleteReminder = (id: number) =>
  request<void>(`/reminders/${id}`, { method: "DELETE" });
