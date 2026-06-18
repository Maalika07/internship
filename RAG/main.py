from flask import Flask, request, jsonify, send_from_directory, Response, stream_with_context
from flask_cors import CORS
from RAG.rag_chain import retriever, llm, contextualize_prompt, qa_prompt, get_session_history, format_doc, embeddings, CONNECTION_STRING, COLLECTION_NAME
from langchain_core.output_parsers import StrOutputParser

app = Flask(__name__)
CORS(app)

def ingest():
    from langchain_community.document_loaders import PyPDFLoader
    from langchain_experimental.text_splitter import SemanticChunker
    from langchain_community.vectorstores import PGVector

    pypdf_loader = PyPDFLoader("data/Disease_Reference_Guide.pdf")
    pypdf_docs = pypdf_loader.load()
    print(f"Loaded {len(pypdf_docs)} pages")

    semantic_chunker = SemanticChunker(embeddings=embeddings)
    semantic_chunks = semantic_chunker.create_documents(
        [doc.page_content for doc in pypdf_docs]
    )
    print(f"Created {len(semantic_chunks)} chunks")

    PGVector.from_documents(
        documents=semantic_chunks,
        embedding=embeddings,
        collection_name=COLLECTION_NAME,
        connection_string=CONNECTION_STRING,
    )
    print("Ingestion complete!")

@app.route("/")
def home():
    return send_from_directory(".", "index.html")

@app.post("/ask")
def ask():
    data       = request.get_json()
    question   = data.get("question")
    session_id = data.get("session_id", "user_1")
    history    = get_session_history(session_id)
    chat_history = history.messages

    # ── API Call 1: Fast model rewrites question ──────────────
    if chat_history:
        rewrite_chain = contextualize_prompt | llm | StrOutputParser()
        rewritten = rewrite_chain.invoke({
            "input": question,
            "chat_history": chat_history
        })
    else:
        rewritten = question

    # Retrieve context using rewritten question
    docs    = retriever.invoke(rewritten)
    context = format_doc(docs)

    # ── API Call 2: Main model streams the answer ─────────────
    def generate():
        full_response = ""
        for chunk in qa_prompt.stream({
            "context": context,
            "chat_history": chat_history,
            "input": question,
        }):
            pass  # prompt doesn't stream, just format it

        # Stream LLM response
        prompt_value = qa_prompt.invoke({
            "context": context,
            "chat_history": chat_history,
            "input": question,
        })
        for chunk in llm.stream(prompt_value):
            text = chunk.content
            if text:
                full_response += text
                yield text

        # Save to history after full response
        from langchain_core.messages import HumanMessage, AIMessage
        history.add_message(HumanMessage(content=question))
        history.add_message(AIMessage(content=full_response))

    return Response(stream_with_context(generate()), mimetype="text/plain")

if __name__ == "__main__":
    app.run(debug=True, port=5000)