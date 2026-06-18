import os
import json
from dotenv import load_dotenv
from langchain_groq import ChatGroq
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_astradb import AstraDBVectorStore 
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
load_dotenv()
from langchain_community.document_loaders import PyPDFLoader

try:
    pypdf_loader=PyPDFLoader("data/Disease_Reference_Guide.pdf")
    pypdf_docs=pypdf_loader.load()
    
except Exception as e:
    print(f"Error : {e}")

chunks=RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=100).split_documents(pypdf_docs)
embeddings=HuggingFaceEmbeddings(model_name="sentence-transformers/all-MiniLM-L6-v2")

vstore=AstraDBVectorStore(
    collection_name="disease_guide",
    embedding=embeddings,
    api_endpoint=os.getenv("ASTRA_DB_API_ENDPOINT"),
    token=os.getenv("ASTRA_DB_TOKEN"),
)

vstore.add_documents(chunks)
question="What is lung cancer? What are its symptoms, causes, treatment, and prevention methods?"
context="\n".join(d.page_content for d in vstore.similarity_search(question, k=3))


prompt=json.dumps({
    "instruction":"Answer using only the context. Reply ONLY with a JSON object. No extra text.",
    "output_format":{
        "disease_name":"string",
        "symptoms":["list"],
        "causes":["list"],
        "treatment":["list"],
        "prevention":["list"]
    },
    "context":context,
    "question":question
})

llm=ChatGroq(model="llama-3.1-8b-instant", api_key=os.getenv("GROQ_API_KEY"), temperature=0.8)
response=llm.invoke(prompt)

print(json.dumps(json.loads(response.content), indent=2))