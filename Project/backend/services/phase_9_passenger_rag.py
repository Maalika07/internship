from __future__ import annotations

import glob
import logging
import math
import os
import re
import threading
from collections import Counter
from pathlib import Path

logger = logging.getLogger(__name__)

_STOPWORDS = {
    "a", "an", "the", "is", "are", "am", "be", "was", "were", "do", "does",
    "did", "can", "could", "should", "would", "will", "i", "we", "you", "my",
    "your", "our", "me", "us", "of", "to", "in", "on", "at", "for", "and",
    "or", "if", "how", "what", "where", "when", "which", "who", "why", "it",
    "this", "that", "these", "those", "with", "have", "has", "had", "about",
    "from", "any", "there", "please", "tell", "need",
}

_METADATA_LINE = re.compile(
    r"^\[(?:SECTION|RULE_ID|SCOPE|HUB|AGENCY|FILE|DOCUMENT_TYPE|LAST_UPDATED|SYSTEM)\b",
    re.IGNORECASE,
)

NO_ANSWER_MESSAGE = (
    "I am sorry, but I do not have information regarding that specific query "
    "in my official guidelines. Please visit the nearest airport information "
    "desk for further assistance."
)

SYSTEM_PROMPT = """You are the official Smart Airport Passenger Concierge Agent.
Answer passenger queries with factual compliance based ONLY on the verified context provided.

CRITICAL OPERATIONAL GUARDRAILS:
1. STRICT TRUTH: Answer using ONLY the explicit facts listed in the context.
2. ZERO HALLUCINATION: If the answer is not explicitly detailed in the context, reply exactly with:
   "I am sorry, but I do not have information regarding that specific query in my official guidelines. Please visit the nearest airport information desk for further assistance."
3. NO EXTRAPOLATION: Never infer or assume details that are not written.
4. STRUCTURAL CLARITY: Present regulatory data using clean bullet points.

VERIFIED AIRPORT REFERENCE CONTEXT:
----------------------------------
{context}
----------------------------------
"""


def _stem(token: str) -> str:
    if len(token) > 4 and token.endswith(("ied", "ies")):
        token = token[:-3] + "y"
    elif len(token) > 3 and token.endswith("s") and not token.endswith(("ss", "us", "is")):
        token = token[:-1]
    if len(token) > 5 and token.endswith("ing"):
        token = token[:-3]
    elif len(token) > 4 and token.endswith("ed"):
        token = token[:-2]
    if len(token) > 5 and token.endswith("al"):
        token = token[:-2]
    if len(token) > 4 and token.endswith("e"):
        token = token[:-1]
    return token


def _search_terms(text: str) -> list[str]:
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    return [_stem(token) for token in tokens if token not in _STOPWORDS and len(token) > 1]


def _is_boilerplate(chunk: str) -> bool:
    lines = [line.strip() for line in chunk.splitlines() if line.strip()]
    if not lines:
        return True
    meaningful = [line for line in lines if set(line) - set("=-")]
    if not meaningful:
        return True
    return all(
        line.startswith(("FILE:", "DOCUMENT_TYPE:", "LAST_UPDATED:"))
        for line in meaningful
    )


class PassengerRAGEngine:
    def __init__(self) -> None:
        self.base_dir = Path(__file__).resolve().parent.parent
        self.data_dir = self.base_dir / "data"
        self.index_path = self.base_dir / "services" / "faiss_passenger_index"

        self._lock = threading.Lock()
        self._embeddings = None
        self._vector_store = None
        self._vector_store_failed = False
        self._llm = None
        self._llm_failed = False
        self._chunks: list[tuple[str, str]] = []
        self._chunks_loaded = False

        logger.info("Passenger RAG engine initialised (models load on first query).")

    # ------------------------------------------------------------------
    # Document loading
    # ------------------------------------------------------------------
    def _load_chunks(self) -> list[tuple[str, str]]:
        if self._chunks_loaded:
            return self._chunks

        documents: list[tuple[str, str]] = []
        for file_path in sorted(glob.glob(str(self.data_dir / "*.txt"))):
            try:
                content = Path(file_path).read_text(encoding="utf-8", errors="replace")
            except OSError as exc:
                logger.warning("Could not read %s: %s", file_path, exc)
                continue
            source = os.path.basename(file_path)
            documents.extend(
                (source, chunk)
                for chunk in self._split(content)
                if not _is_boilerplate(chunk)
            )

        if not documents:
            documents = [("system", "[SYSTEM] No active airport knowledge policies uploaded.")]

        self._chunks = documents
        self._chunks_loaded = True
        return self._chunks

    @staticmethod
    def _split(text: str, chunk_size: int = 700, overlap: int = 80) -> list[str]:
        paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
        if not paragraphs:
            paragraphs = [text.strip()] if text.strip() else []
        chunks: list[str] = []
        current = ""
        for paragraph in paragraphs:
            if len(current) + len(paragraph) + 2 <= chunk_size:
                current = f"{current}\n\n{paragraph}".strip()
                continue
            if current:
                chunks.append(current)
            if len(paragraph) <= chunk_size:
                current = paragraph
            else:
                step = max(1, chunk_size - overlap)
                for start in range(0, len(paragraph), step):
                    chunks.append(paragraph[start:start + chunk_size])
                current = ""
        if current:
            chunks.append(current)
        return chunks

    # ------------------------------------------------------------------
    # Lazy components
    # ------------------------------------------------------------------
    def _get_embeddings(self):
        if self._embeddings is not None:
            return self._embeddings
        try:
            from langchain_huggingface import HuggingFaceEmbeddings
        except ImportError:
            try:
                from langchain_community.embeddings import HuggingFaceEmbeddings
            except ImportError as exc:
                raise RuntimeError(f"Embedding backend unavailable: {exc}") from exc

        model = os.getenv("PASSENGER_EMBEDDING_MODEL", "all-MiniLM-L6-v2")
        logger.info("Loading passenger embedding model %s ...", model)
        self._embeddings = HuggingFaceEmbeddings(model_name=model)
        return self._embeddings

    def _get_vector_store(self):
        if self._vector_store is not None or self._vector_store_failed:
            return self._vector_store
        with self._lock:
            if self._vector_store is not None or self._vector_store_failed:
                return self._vector_store
            try:
                self._vector_store = self._load_or_build_index()
            except Exception as exc:  # model download, FAISS, torch, disk issues
                logger.warning(
                    "Vector search unavailable (%s); using keyword retrieval.", exc
                )
                self._vector_store_failed = True
        return self._vector_store

    def _load_or_build_index(self):
        from langchain_community.vectorstores import FAISS
        from langchain_core.documents import Document

        embeddings = self._get_embeddings()

        if self.index_path.exists() and not self._index_is_stale():
            logger.info("Loading FAISS index from %s", self.index_path)
            return FAISS.load_local(
                str(self.index_path), embeddings, allow_dangerous_deserialization=True
            )

        logger.info("Building FAISS index from %s", self.data_dir)
        documents = [
            Document(page_content=text, metadata={"source": source})
            for source, text in self._load_chunks()
        ]
        vector_store = FAISS.from_documents(documents, embeddings)
        vector_store.save_local(str(self.index_path))
        return vector_store

    def _index_is_stale(self) -> bool:
        index_file = self.index_path / "index.pkl"
        if not index_file.exists():
            return False
        latest_source = max(
            (path.stat().st_mtime for path in self.data_dir.glob("*.txt")),
            default=0.0,
        )
        return index_file.stat().st_mtime < latest_source

    def _get_llm(self):
        if self._llm is not None or self._llm_failed:
            return self._llm
        api_key = os.getenv("GROQ_API_KEY")
        if not api_key:
            logger.warning("GROQ_API_KEY not set; passenger RAG will answer extractively.")
            self._llm_failed = True
            return None
        try:
            from langchain_groq import ChatGroq

            self._llm = ChatGroq(
                model=os.getenv("PASSENGER_RAG_MODEL", "llama-3.1-8b-instant"),
                temperature=0.0,
                groq_api_key=api_key,
            )
        except Exception as exc:
            logger.warning("Passenger LLM unavailable (%s); answering extractively.", exc)
            self._llm_failed = True
            self._llm = None
        return self._llm

    # ------------------------------------------------------------------
    # Retrieval
    # ------------------------------------------------------------------
    def _retrieve(self, question: str, k: int = 4) -> list[tuple[str, str]]:
        store = self._get_vector_store()
        if store is not None:
            try:
                docs = store.similarity_search(question, k=k)
                return [
                    (doc.metadata.get("source", "Unknown"), doc.page_content)
                    for doc in docs
                ]
            except Exception as exc:
                logger.warning("Vector similarity search failed (%s); falling back.", exc)
        return self._keyword_search(question, k=k)

    def _keyword_search(self, question: str, k: int = 4) -> list[tuple[str, str]]:
        """BM25 retrieval used whenever the dense index is unavailable."""
        query_terms = _search_terms(question)
        chunks = self._load_chunks()
        if not query_terms:
            return chunks[:k]

        doc_terms = [_search_terms(text) for _, text in chunks]
        lengths = [len(terms) for terms in doc_terms]
        avg_length = sum(lengths) / len(lengths) if lengths else 0.0
        doc_freq = Counter(term for terms in doc_terms for term in set(terms))
        total_docs = len(chunks)
        k1, b = 1.5, 0.75

        scored: list[tuple[float, str, str]] = []
        for (source, text), terms in zip(chunks, doc_terms):
            if not terms:
                continue
            counts = Counter(terms)
            length = len(terms)
            score = 0.0
            for term in query_terms:
                tf = counts.get(term, 0)
                if not tf:
                    continue
                idf = math.log(
                    1 + (total_docs - doc_freq[term] + 0.5) / (doc_freq[term] + 0.5)
                )
                norm = k1 * (1 - b + b * (length / avg_length if avg_length else 1.0))
                score += idf * (tf * (k1 + 1)) / (tf + norm)
            if not score:
                continue
            bigrams = set(zip(terms, terms[1:]))
            score += 1.5 * sum(
                1
                for pair in zip(query_terms, query_terms[1:])
                if pair in bigrams or (pair[1], pair[0]) in bigrams
            )
            scored.append((score, source, text))

        scored.sort(key=lambda item: item[0], reverse=True)
        return [(source, text) for _, source, text in scored[:k]]

    # ------------------------------------------------------------------
    # Answer generation
    # ------------------------------------------------------------------
    def _extractive_answer(self, question: str, contexts: list[tuple[str, str]]) -> str:
        if not contexts:
            return NO_ANSWER_MESSAGE

        lines = [
            "Based on the official airport guidance I have on file:",
            "",
        ]
        for source, text in contexts[:2]:
            cleaned = "\n".join(
                line.strip()
                for line in text.splitlines()
                if line.strip()
                and set(line.strip()) - set("=-")
                and not _METADATA_LINE.match(line.strip())
            )
            if not cleaned:
                continue
            lines.append(cleaned[:900])
            lines.append(f"(Source: {source})")
            lines.append("")
        if len(lines) <= 3:
            return NO_ANSWER_MESSAGE
        lines.append("")
        lines.append("For anything not covered above, please visit the nearest information desk.")
        return "\n".join(lines)

    def query(self, passenger_question: str) -> str:
        question = (passenger_question or "").strip()
        if not question:
            return "Please share your question about airport services and I will help."

        try:
            contexts = self._retrieve(question, k=4)
        except Exception as exc:
            logger.warning("Passenger retrieval failed (%s); answering without context.", exc)
            contexts = []

        if not contexts:
            return NO_ANSWER_MESSAGE

        llm = self._get_llm()
        if llm is None:
            return self._extractive_answer(question, contexts)

        context_str = "\n\n".join(
            f"Source [{source}]:\n{text}" for source, text in contexts
        )
        try:
            from langchain_core.prompts import ChatPromptTemplate

            prompt = ChatPromptTemplate.from_messages(
                [("system", SYSTEM_PROMPT), ("human", "{question}")]
            )
            response = (prompt | llm).invoke(
                {"context": context_str, "question": question}
            )
            content = getattr(response, "content", response)
            return str(content).strip() or self._extractive_answer(question, contexts)
        except Exception as exc:
            logger.warning("Passenger LLM call failed (%s); answering extractively.", exc)
            return self._extractive_answer(question, contexts)
