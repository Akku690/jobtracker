import json
import re

import httpx
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from app.config import settings

TOKEN_RE = re.compile(r"[a-z][a-z+#.]{1,}", re.IGNORECASE)
STOPWORDS = {
    "about", "across", "after", "also", "and", "are", "being", "both", "can", "company",
    "could", "data", "day", "develop", "different", "experience", "for", "from", "have",
    "into", "job", "more", "must", "our", "role", "should", "skill", "skills", "team",
    "that", "the", "their", "this", "those", "through", "using", "will", "with", "you",
}


def extract_keywords(text: str, limit: int = 24) -> list[str]:
    words = [token.lower() for token in TOKEN_RE.findall(text) if token.lower() not in STOPWORDS]
    frequencies: dict[str, int] = {}
    for word in words:
        frequencies[word] = frequencies.get(word, 0) + 1
    ranked = sorted(frequencies, key=lambda word: (frequencies[word], len(word)), reverse=True)
    return ranked[:limit]


def compare_resume(resume_text: str, job_description: str) -> tuple[float, list[str], list[str]]:
    keywords = extract_keywords(job_description)
    resume_words = {token.lower() for token in TOKEN_RE.findall(resume_text)}
    matched = [word for word in keywords if word in resume_words]
    missing = [word for word in keywords if word not in resume_words]
    keyword_score = len(matched) / len(keywords) if keywords else 0.0
    try:
        vectors = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), max_features=5000).fit_transform(
            [resume_text, job_description]
        )
        semantic_score = float(cosine_similarity(vectors[0:1], vectors[1:2])[0][0])
    except ValueError:
        semantic_score = 0.0
    return round((0.4 * keyword_score + 0.6 * semantic_score) * 100, 1), matched, missing


def local_suggestions(missing: list[str], score: float) -> list[str]:
    suggestions = []
    if missing:
        suggestions.append(f"Add truthful examples that demonstrate relevant experience with: {', '.join(missing[:5])}.")
    suggestions.append("Tailor the summary and most recent role to the responsibilities emphasized in this job description.")
    suggestions.append("Quantify relevant outcomes with concrete metrics, such as time saved, revenue, scale, or reliability.")
    if score < 55:
        suggestions.append("Move your strongest directly relevant project or experience higher on the resume for faster recruiter scanning.")
    return suggestions[:5]


async def generate_suggestions(resume_text: str, job_description: str, missing: list[str], score: float) -> tuple[list[str], str]:
    if not settings.openai_api_key:
        return local_suggestions(missing, score), "local"
    prompt = (
        "Return only a JSON object with a 'suggestions' array of 3 to 5 concise, specific resume improvements. "
        "Do not invent qualifications; use only the supplied resume and job description. "
        f"Match score: {score}. Missing keywords: {', '.join(missing[:15])}.\n"
        f"RESUME:\n{resume_text[:12000]}\nJOB DESCRIPTION:\n{job_description[:12000]}"
    )
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
            json={
                "model": settings.openai_model,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [{"role": "user", "content": prompt}],
            },
        )
        response.raise_for_status()
    payload = response.json()
    try:
        suggestions = json.loads(payload["choices"][0]["message"]["content"])["suggestions"]
    except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
        raise ValueError("The suggestions service returned an invalid response") from exc
    if not isinstance(suggestions, list) or not all(isinstance(item, str) for item in suggestions):
        raise ValueError("The suggestions service returned an invalid response")
    return suggestions[:5], "llm"


async def embedding_similarity(resume_text: str, job_description: str) -> float | None:
    if not settings.openai_api_key:
        return None
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            "https://api.openai.com/v1/embeddings",
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
            json={
                "model": "text-embedding-3-small",
                "input": [resume_text[:12000], job_description[:12000]],
            },
        )
        response.raise_for_status()
    try:
        embeddings = response.json()["data"]
        first = embeddings[0]["embedding"]
        second = embeddings[1]["embedding"]
        if not first or len(first) != len(second):
            raise ValueError
        numerator = sum(left * right for left, right in zip(first, second))
        first_norm = sum(value * value for value in first) ** 0.5
        second_norm = sum(value * value for value in second) ** 0.5
        return numerator / (first_norm * second_norm) if first_norm and second_norm else 0.0
    except (KeyError, IndexError, TypeError, ValueError, ZeroDivisionError) as exc:
        raise ValueError("The embeddings service returned an invalid response") from exc
