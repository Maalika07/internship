import os
import glob
from langchain_community.vectorstores import FAISS
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.documents import Document
from langchain_groq import ChatGroq

class PassengerRAGEngine:
    def __init__(self):
        print("📚 Initializing High-Precision Passenger RAG Engine...")

        # Establish Workspace Paths eagerly (no model loaded yet)
        self.base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        self.data_dir = os.path.join(self.base_dir, 'data')
        self.index_path = os.path.join(self.base_dir, 'services', 'faiss_passenger_index')

        # Lazy-loaded components — initialized on first query to avoid startup OOM
        self._embeddings = None
        self._vector_store = None
        self._llm = None
        self._rag_chain = None

        print("✅ Passenger RAG Engine ready (model will load on first query).")

    def _get_embeddings(self):
        """Lazy-load the HuggingFace embeddings model on first use."""
        if self._embeddings is None:
            # Use the newer langchain-huggingface package if available,
            # fall back to langchain_community for backwards compatibility.
            try:
                from langchain_huggingface import HuggingFaceEmbeddings
            except ImportError:
                from langchain_community.embeddings import HuggingFaceEmbeddings  # noqa: deprecated

            print("🔄 Loading embedding model (all-MiniLM-L6-v2)...")
            self._embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")
            print("✅ Embedding model loaded.")
        return self._embeddings

    def _get_vector_store(self):
        """Lazy-load (or build) the FAISS vector store on first use."""
        if self._vector_store is None:
            self._vector_store = self._load_or_build_index()
        return self._vector_store

    def _get_rag_chain(self):
        """Lazy-load the LLM and RAG chain on first use."""
        if self._rag_chain is None:
            api_key = os.getenv("GROQ_API_KEY")
            self._llm = ChatGroq(
                model="llama-3.1-8b-instant",
                temperature=0.0,  # Zero temperature forces factual consistency
                groq_api_key=api_key
            )

            # Advanced System Prompt Engineering
            prompt_template = ChatPromptTemplate.from_messages([
                ("system", """You are the official, elite Smart Airport Passenger Concierge Agent. 
            Your absolute objective is to answer passenger queries with perfect factual compliance based ONLY on the verified context files provided.

            CRITICAL OPERATIONAL GUARDRAILS:
            1. STRICT TRUTH: Answer the question using ONLY the explicit facts listed in the context below. 
            2. ZERO HALLUCINATION: If the answer is not explicitly detailed within the reference context, you must reply exactly with:
               "I am sorry, but I do not have information regarding that specific query in my official guidelines. Please visit the nearest airport information desk for further assistance."
            3. NO EXTRAPOLATION: Do not infer, assume, or build hypotheses. If a detail (like a specific gate or policy) isn't explicitly written, treat it as entirely unknown.
            4. STRUCTURAL CLARITY: Present regulatory data (such as item restrictions, limits, or step-by-step documentation) using clean bullet points. Keep responses professional, clear, and scannable.
            
            VERIFIED AIRPORT REFERENCE CONTEXT:
            ----------------------------------
            {context}
            ----------------------------------
            """),
                ("human", "{question}")
            ])

            self._rag_chain = prompt_template | self._llm
        return self._rag_chain

    def _load_or_build_index(self):
        """Discovers all text files inside the data folder and compiles them into a unified FAISS index."""
        embeddings = self._get_embeddings()

        if os.path.exists(self.index_path):
            print("💾 Loading verified FAISS index from local disk storage...")
            return FAISS.load_local(self.index_path, embeddings, allow_dangerous_deserialization=True)

        print("⚙️ Ingesting modular text files and generating fresh FAISS index...")
        documents = []

        # Securely find all text files in the target data directory
        search_pattern = os.path.join(self.data_dir, "*.txt")
        text_files = glob.glob(search_pattern)

        if not text_files:
            print("⚠️ WARNING: No data files discovered in backend/data/. Indexing placeholder.")
            placeholder_doc = Document(page_content="[SYSTEM] No active airport knowledge policies uploaded.")
            documents.append(placeholder_doc)
        else:
            for file_path in text_files:
                print(f"📄 Processing text file: {os.path.basename(file_path)}")
                with open(file_path, 'r', encoding='utf-8') as f:
                    content = f.read()
                    # Preserve tracking details using Document metadata extensions
                    doc = Document(
                        page_content=content,
                        metadata={"source": os.path.basename(file_path)}
                    )
                    documents.append(doc)

        # Execute recursive character splitting tailored for structured rules
        text_splitter = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=50)
        split_docs = text_splitter.split_documents(documents)

        # Build vector store maps and write output onto disk
        vector_store = FAISS.from_documents(split_docs, embeddings)
        vector_store.save_local(self.index_path)
        print("✅ Core Passenger Vector Base created and stored securely.")
        return vector_store

    def query(self, passenger_question: str) -> str:
        """Queries the combined vector database, handles contextual piping, and returns the response."""
        try:
            # Trigger lazy initialization on first call
            vector_store = self._get_vector_store()
            rag_chain = self._get_rag_chain()

            # Query for the top 4 most matching context blocks across all files
            docs = vector_store.similarity_search(passenger_question, k=4)
            context_str = "\n\n".join([
                f"Source [{doc.metadata.get('source', 'Unknown')}]:\n{doc.page_content}"
                for doc in docs
            ])

            # Execute pipeline tracking
            response = rag_chain.invoke({
                "context": context_str,
                "question": passenger_question
            })
            return response.content
        except Exception as e:
            print(f"❌ Core RAG Pipeline Error: {e}")
            return "System Error: Unable to verify airport policy databases at this moment."